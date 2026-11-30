'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const widgetApi = require('../widgets/oklyn-dashboard/api');

function fakeDevice(id, extra = {}) {
  const calls = [];
  return {
    calls,
    getId: () => id,
    getName: () => `Pool ${id}`,
    getAvailable: () => true,
    getCapabilities: () => ['measure_ph', 'onoff.aux1'],
    getCapabilityValue: (cap) => ({ measure_ph: 7.1, 'onoff.aux1': true })[cap],
    hasCapability: (cap) => ['measure_ph', 'onoff.aux1'].includes(cap),
    getAuxMode: (aux) => (aux === 'aux1' ? 'switch' : 'unused'),
    _resolveAuxTitle: (aux) => `Title ${aux}`,
    _measureStatuses: { ph: 'normal' },
    _lastSyncAt: '2026-01-01T00:00:00.000Z',
    setPumpMode: async (mode) => calls.push(['pump', mode]),
    setAuxSwitch: async (aux, on) => calls.push(['aux', aux, on]),
    ...extra,
  };
}

function homeyWith(devices) {
  return { drivers: { getDriver: () => ({ getDevices: () => devices }) } };
}

test('getStatus returns no_device when the device cannot be chosen', async () => {
  const homey = homeyWith([fakeDevice('a'), fakeDevice('b')]);
  assert.deepEqual(await widgetApi.getStatus({ homey, query: {} }), { error: 'no_device' });
  assert.deepEqual(await widgetApi.getStatus({ homey, query: { deviceId: 'zzz' } }), { error: 'no_device' });
});

test('getStatus picks the only device when no id is given', async () => {
  const status = await widgetApi.getStatus({ homey: homeyWith([fakeDevice('a')]), query: {} });

  assert.equal(status.id, 'a');
  assert.equal(status.unavailableMessage, null);
  assert.deepEqual(status.settings, {
    aux1_mode: 'switch', aux2_mode: 'unused', aux1_title: 'Title aux1', aux2_title: 'Title aux2',
  });
  assert.equal(status.presence.ph, true);
  assert.equal(status.presence.salt, false);
  assert.equal(status.presence.aux1, true);
  assert.equal(status.presence.aux2, false);
  assert.deepEqual(status.capabilities, { measure_ph: 7.1, 'onoff.aux1': true });
  assert.deepEqual(status.statuses, { ph: 'normal' });
});

test('getStatus accepts deviceId or an id array', async () => {
  const homey = homeyWith([fakeDevice('a'), fakeDevice('b')]);
  assert.equal((await widgetApi.getStatus({ homey, query: { deviceId: 'b' } })).id, 'b');
  assert.equal((await widgetApi.getStatus({ homey, query: { id: ['a'] } })).id, 'a');
});

test('setPumpMode and setAux forward to the device', async () => {
  const device = fakeDevice('a');
  const homey = homeyWith([device]);

  await widgetApi.setPumpMode({ homey, query: {}, body: { mode: 'auto' } });
  await widgetApi.setAux({ homey, query: {}, body: { aux: 'aux1', on: 'yes' } });

  assert.deepEqual(device.calls, [['pump', 'auto'], ['aux', 'aux1', false]]);
});

test('setPumpMode throws when the device is missing', async () => {
  await assert.rejects(
    widgetApi.setPumpMode({ homey: homeyWith([]), query: { deviceId: 'x' }, body: { mode: 'on' } }),
    { message: 'Device not found' },
  );
});
