'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHomey } = require('./helpers/setup');
const OklynDevice = require('../drivers/oklyn/device');

const BASE_CAPABILITIES = [
  'measure_temperature.water',
  'measure_temperature.air',
  'measure_ph',
  'measure_orp',
  'oklyn_pump_mode',
  'oklyn_filtration_running',
];

function measure(value, status = 'normal') {
  return { value, status, available: true };
}

function snapshot(overrides = {}) {
  return {
    measurements: {
      water: measure(26.5),
      air: measure(22),
      ph: measure(7.2),
      orp: measure(700),
      salt: { available: false, statusCode: 404 },
      ...overrides.measurements,
    },
    pump: overrides.pump || { pump: 'auto', status: 'on' },
    aux: {
      aux: { available: false },
      aux2: { available: false },
      ...overrides.aux,
    },
  };
}

function fakeApi(overrides = {}) {
  const calls = [];
  return {
    calls,
    getSnapshot: async () => snapshot(),
    setPump: async (id, mode) => {
      calls.push(['setPump', id, mode]); return {};
    },
    getPump: async () => ({ pump: 'auto', status: 'off' }),
    setAux: async (id, aux, value) => {
      calls.push(['setAux', id, aux, value]); return {};
    },
    ...overrides,
  };
}

function createDevice({ api = fakeApi(), ...options } = {}) {
  const homey = options.homey || createHomey();
  const device = new OklynDevice({ capabilities: BASE_CAPABILITIES, ...options, homey });
  device.getApi = () => api;
  return { device, homey, api };
}

async function initDevice(options = {}) {
  const ctx = createDevice(options);
  await ctx.device.onInit();
  return ctx;
}

test('onInit syncs measurements and schedules the next poll', async () => {
  const { device, homey } = await initDevice();

  assert.equal(device.getCapabilityValue('measure_temperature.water'), 26.5);
  assert.equal(device.getCapabilityValue('measure_ph'), 7.2);
  assert.equal(device.getCapabilityValue('oklyn_pump_mode'), 'auto');
  assert.equal(device.getCapabilityValue('oklyn_filtration_running'), true);
  assert.equal(device.getAvailable(), true);
  assert.ok(device._lastSyncAt);
  assert.equal(homey.timeouts.length, 1);
  assert.equal(homey.timeouts[0].ms, 5 * 60 * 1000);
});

test('onInit removes the legacy filtration_state capability', async () => {
  const { device } = await initDevice({
    capabilities: [...BASE_CAPABILITIES, 'oklyn_filtration_state'],
    store: { lastSyncAt: 'old' },
  });

  assert.ok(!device.hasCapability('oklyn_filtration_state'));
  assert.equal(device.getStoreValue('lastSyncAt'), null);
});

test('sync failure marks the device unavailable', async () => {
  const api = fakeApi({
    getSnapshot: async () => {
      throw new Error('Invalid token');
    },
  });
  const { device } = await initDevice({ api });

  assert.equal(device.getAvailable(), false);
  assert.equal(device.getUnavailableMessage(), 'Invalid token');
});

test('syncNow shares a running sync and skips while writing', async () => {
  let count = 0;
  const api = fakeApi({
    getSnapshot: async () => {
      count += 1; return snapshot();
    },
  });
  const { device } = createDevice({ api });
  device._measureStatuses = {};

  await Promise.all([device.syncNow(), device.syncNow()]);
  assert.equal(count, 1);

  device._writing = true;
  assert.equal(await device.syncNow(), undefined);
  assert.equal(count, 1);
});

test('salt sensor is added when present and removed when missing', async () => {
  const withSalt = snapshot({ measurements: { salt: measure(4.5, 'warning') } });
  const api = fakeApi({ getSnapshot: async () => withSalt });
  const { device } = await initDevice({ api });

  assert.equal(device.getCapabilityValue('measure_salt'), 4.5);
  assert.equal(device.getCapabilityValue('alarm_generic.salt'), true);

  await device._applySnapshot(snapshot());
  assert.ok(!device.hasCapability('measure_salt'));
  assert.ok(!device.hasCapability('alarm_generic.salt'));
  assert.equal(device.getMeasureStatus('salt'), null);
});

test('unavailable measurement keeps the value but clears status and alarm', async () => {
  const { device } = await initDevice({
    api: fakeApi({ getSnapshot: async () => snapshot({ measurements: { ph: measure(8.1, 'danger') } }) }),
  });
  assert.equal(device.getCapabilityValue('alarm_generic.ph'), true);

  await device._applySnapshot(snapshot({ measurements: { ph: { available: false } } }));
  assert.equal(device.getCapabilityValue('measure_ph'), 8.1);
  assert.equal(device.getMeasureStatus('ph'), null);
  assert.equal(device.getCapabilityValue('alarm_generic.ph'), false);
});

test('status change triggers the flow and a notification when enabled', async () => {
  const { device, homey } = await initDevice({ settings: { notify_warning: true, notify_danger: false } });
  assert.deepEqual(homey.triggers, [], 'first known status must not trigger');

  await device._applySnapshot(snapshot({ measurements: { ph: measure(7.8, 'warning') } }));

  assert.deepEqual(homey.triggers, [{
    id: 'measure_status_changed',
    tokens: { measure: 'ph', status: 'warning', value: 7.8 },
  }]);
  assert.equal(device.getCapabilityValue('alarm_generic.ph'), true);
  assert.equal(homey.sentNotifications.length, 1);
  assert.equal(homey.sentNotifications[0].excerpt, 'notifications.measure_alert');
  assert.deepEqual(device.getStoreValue('measureStatuses').ph, 'warning');
});

test('status change without matching notification setting only triggers the flow', async () => {
  const { device, homey } = await initDevice({ settings: { notify_warning: false, notify_danger: false } });

  await device._applySnapshot(snapshot({ measurements: { orp: measure(500, 'danger') } }));
  assert.equal(homey.triggers.length, 1);
  assert.equal(homey.sentNotifications.length, 0);
});

test('same status on next poll does not trigger again', async () => {
  const { device, homey } = await initDevice();
  await device._applySnapshot(snapshot());
  assert.equal(homey.triggers.length, 0);
});

test('stored statuses survive a restart so changes are still detected', async () => {
  const { device, homey } = await initDevice({
    store: { measureStatuses: { ph: 'warning' } },
  });
  assert.deepEqual(homey.triggers.map((t) => t.tokens.status), ['normal']);
  assert.equal(device.getMeasureStatus('ph'), 'normal');
});

test('filtration start / stop triggers flows only on change', async () => {
  const { device, homey } = await initDevice();
  assert.equal(homey.triggers.length, 0, 'initial state must not trigger');

  await device._applyPump({ pump: 'auto', status: 'off' });
  await device._applyPump({ pump: 'auto', status: 'off' });
  await device._applyPump({ pump: 'auto', status: 'on' });

  assert.deepEqual(homey.triggers.map((t) => t.id), ['filtration_stopped', 'filtration_started']);
});

test('pump error in snapshot leaves pump capabilities untouched', async () => {
  const { device } = await initDevice();
  await device._applySnapshot(snapshot({ pump: { error: 'boom' } }));
  assert.equal(device.getCapabilityValue('oklyn_filtration_running'), true);
});

test('aux in switch mode exposes onoff with the API name as title', async () => {
  const { device } = await initDevice({
    api: fakeApi({
      getSnapshot: async () => snapshot({
        aux: {
          aux: {
            available: true, enabled: true, mode: 'switch', name: ' Lights ', status: 'on',
          },
        },
      }),
    }),
  });

  assert.equal(device.getAuxMode('aux1'), 'switch');
  assert.equal(device.getCapabilityValue('onoff.aux1'), true);
  assert.ok(device.isAuxOn('aux1'));
  assert.deepEqual(device.capabilityOptions['onoff.aux1'].title, { en: 'Lights', fr: 'Lights' });
  assert.ok(!device.hasCapability('oklyn_aux_contact.aux1'));
  assert.ok(!device.hasCapability('onoff.aux2'));
});

test('aux in regul mode exposes a read-only contact with default title', async () => {
  const { device } = await initDevice({
    api: fakeApi({
      getSnapshot: async () => snapshot({
        aux: {
          aux2: {
            available: true, enabled: true, mode: 'regulredox', status: 'off',
          },
        },
      }),
    }),
  });

  assert.equal(device.getAuxMode('aux2'), 'regul');
  assert.equal(device.getCapabilityValue('oklyn_aux_contact.aux2'), false);
  assert.ok(!device.isAuxOn('aux2'));
  assert.equal(device.capabilityOptions['oklyn_aux_contact.aux2'].title.en, 'settings.aux2_default_title');
});

test('aux switching from switch to regul swaps capabilities', async () => {
  const { device } = await initDevice();
  await device._applyAux('aux1', { enabled: true, mode: 'switch', status: 'on' });
  await device._applyAux('aux1', { enabled: true, mode: 'regulph', status: 'on' });

  assert.ok(!device.hasCapability('onoff.aux1'));
  assert.equal(device.getCapabilityValue('oklyn_aux_contact.aux1'), true);
});

test('disabled or unknown aux removes its capabilities', async () => {
  const { device } = await initDevice();
  await device._applyAux('aux1', { enabled: true, mode: 'switch', status: 'on' });
  await device._applyAux('aux1', { enabled: false, mode: 'switch' });

  assert.equal(device.getAuxMode('aux1'), 'unused');
  assert.ok(!device.hasCapability('onoff.aux1'));

  await device._applyAux('aux1', { enabled: true, mode: 'switch', status: 'on' });
  await device._applyAux('aux1', { status: 'on' });
  assert.ok(!device.hasCapability('onoff.aux1'));
});

test('aux without usable state does not force the switch off', async () => {
  const { device } = await initDevice();
  await device._applyAux('aux1', { enabled: true, mode: 'switch', status: 'on' });
  await device._applyAux('aux1', { enabled: true, mode: 'switch', status: 'regulredox' });

  assert.equal(device.getCapabilityValue('onoff.aux1'), true);
});

test('onInit restores aux capabilities from the stored API mode', async () => {
  const { device } = createDevice({
    store: { auxApi: { aux1: { mode: 'regul', name: 'Chlore', enabled: true } } },
  });
  device._measureStatuses = {};
  await device._applyAuxCapabilities();

  assert.ok(device.hasCapability('oklyn_aux_contact.aux1'));
  assert.equal(device.capabilityOptions['oklyn_aux_contact.aux1'].titleTrue.fr, 'Chlore en marche');
});

test('setPumpMode on/off sets running state without refetching', async () => {
  const api = fakeApi({
    getPump: async () => {
      throw new Error('should not be called');
    },
  });
  const { device } = await initDevice({ api });

  await device.setPumpMode('off');
  assert.deepEqual(api.calls, [['setPump', 'dev-1', 'off']]);
  assert.equal(device.getCapabilityValue('oklyn_pump_mode'), 'off');
  assert.equal(device.getCapabilityValue('oklyn_filtration_running'), false);
  assert.equal(device._writing, false);
});

test('setPumpMode auto refreshes the running state from the API', async () => {
  const { device } = await initDevice();

  await device.setPumpMode('auto');
  assert.equal(device.getCapabilityValue('oklyn_pump_mode'), 'auto');
  assert.equal(device.getCapabilityValue('oklyn_filtration_running'), false);
});

test('setPumpMode resets the writing flag when the API fails', async () => {
  const api = fakeApi({
    setPump: async () => {
      throw new Error('offline');
    },
  });
  const { device } = await initDevice({ api });

  await assert.rejects(device.setPumpMode('on'), { message: 'offline' });
  assert.equal(device._writing, false);
});

test('pump capability listener calls setPumpMode', async () => {
  const { device, api } = await initDevice();
  await device.capabilityListeners.oklyn_pump_mode('on');
  assert.deepEqual(api.calls, [['setPump', 'dev-1', 'on']]);
});

test('setAuxSwitch refuses an aux that is not in switch mode', async () => {
  const { device, api } = await initDevice();
  await assert.rejects(device.setAuxSwitch('aux1', true), { message: 'errors.aux_not_switchable' });
  assert.deepEqual(api.calls, []);
});

test('setAuxSwitch sends the right key and updates the UI optimistically', async () => {
  const { device, api } = await initDevice({
    api: fakeApi({
      getSnapshot: async () => snapshot({
        aux: {
          aux2: {
            available: true, enabled: true, mode: 'switch', name: 'Spots', status: 'off',
          },
        },
      }),
    }),
  });

  await device.capabilityListeners['onoff.aux2'](true);
  assert.deepEqual(api.calls, [['setAux', 'dev-1', 'aux2', 'on']]);
  assert.equal(device.getCapabilityValue('onoff.aux2'), true);
  assert.equal(device.getAuxMode('aux2'), 'switch');
  assert.equal(device._resolveAuxTitle('aux2'), 'Spots');
});

test('poll timer syncs and reschedules itself', async () => {
  let count = 0;
  const api = fakeApi({
    getSnapshot: async () => {
      count += 1; return snapshot();
    },
  });
  const { device, homey } = await initDevice({ api });

  await homey.timeouts[0].fn();
  assert.equal(count, 2);
  assert.equal(homey.timeouts.length, 1);

  await device.onDeleted();
  assert.equal(homey.timeouts.length, 0);
});

test('getApi prefers the app token and falls back to the device store', () => {
  const homey = createHomey({ appToken: '' });
  const device = new OklynDevice({ homey, store: { apiToken: ' legacy ' } });
  assert.equal(device.getApi().token, 'legacy');

  const withApp = new OklynDevice({ homey: createHomey({ appToken: 'app' }) });
  assert.equal(withApp.getApi().token, 'app');

  const none = new OklynDevice({ homey });
  assert.throws(() => none.getApi(), { message: 'errors.missing_token' });
});
