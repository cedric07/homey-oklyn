'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { OklynApi } = require('../lib/OklynApi');

const BASE_URL = 'https://api.oklyn.fr/public/v1';
const originalFetch = global.fetch;
let calls;
let routes;

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  };
}

beforeEach(() => {
  calls = [];
  routes = {};
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    const key = `${options.method} ${url.replace(BASE_URL, '')}`;
    const handler = routes[key];
    if (!handler) return jsonResponse(404, { message: 'Not found' });
    return handler(options);
  };
});

afterEach(() => {
  global.fetch = originalFetch;
});

test('request sends the token and parses JSON', async () => {
  routes['GET /devices'] = () => jsonResponse(200, [{ id: 1 }]);
  const api = new OklynApi('secret');

  assert.deepEqual(await api.getDevices(), [{ id: 1 }]);
  assert.equal(calls[0].url, `${BASE_URL}/devices`);
  assert.equal(calls[0].options.headers['X-API-TOKEN'], 'secret');
  assert.equal(calls[0].options.body, undefined);
  assert.equal(calls[0].options.headers['Content-Type'], undefined);
});

test('request sends a JSON body on PUT', async () => {
  routes['PUT /device/42/pump'] = () => jsonResponse(200, { pump: 'auto' });
  const api = new OklynApi('secret');

  await api.setPump(42, 'auto');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].options.body), { pump: 'auto' });
});

test('request returns null on empty body and text on non-JSON body', async () => {
  routes['GET /device/1/pump'] = () => jsonResponse(200);
  routes['GET /device/1/aux'] = () => ({ ok: true, status: 200, text: async () => 'plain' });
  const api = new OklynApi('secret');

  assert.equal(await api.getPump(1), null);
  assert.equal(await api.getAux(1, 'aux'), 'plain');
});

test('request turns HTTP errors into OklynApiError', async () => {
  routes['GET /devices'] = () => jsonResponse(401, { message: 'Invalid token' });
  const api = new OklynApi('bad');

  await assert.rejects(api.getDevices(), (err) => {
    assert.equal(err.name, 'OklynApiError');
    assert.equal(err.message, 'Invalid token');
    assert.equal(err.statusCode, 401);
    assert.ok(OklynApi.isAuthError(err));
    return true;
  });
});

test('request falls back to HTTP status message and wraps network errors', async () => {
  routes['GET /devices'] = () => jsonResponse(500);
  const api = new OklynApi('secret');
  await assert.rejects(api.getDevices(), { message: 'HTTP 500', statusCode: 500 });

  global.fetch = async () => {
    throw new Error('ECONNRESET');
  };
  await assert.rejects(api.getDevices(), { name: 'OklynApiError', message: 'ECONNRESET' });
});

test('isAuthError only matches 401 and 403', () => {
  assert.ok(OklynApi.isAuthError({ statusCode: 401 }));
  assert.ok(OklynApi.isAuthError({ statusCode: 403 }));
  assert.ok(!OklynApi.isAuthError({ statusCode: 404 }));
  assert.ok(!OklynApi.isAuthError(null));
});

test('setAux uses { aux } for aux1', async () => {
  routes['PUT /device/1/aux'] = () => jsonResponse(200, { status: 'on' });
  const api = new OklynApi('secret');

  assert.deepEqual(await api.setAux(1, 'aux', 'on'), { status: 'on' });
  assert.deepEqual(JSON.parse(calls[0].options.body), { aux: 'on' });
});

test('setAux on aux2 retries with { aux2 } when { aux } is rejected', async () => {
  routes['PUT /device/1/aux2'] = (options) => {
    const body = JSON.parse(options.body);
    return body.aux2 ? jsonResponse(200, { status: 'off' }) : jsonResponse(400, { message: 'bad body' });
  };
  const api = new OklynApi('secret');

  assert.deepEqual(await api.setAux(1, 'aux2', 'off'), { status: 'off' });
  assert.deepEqual(calls.map((c) => JSON.parse(c.options.body)), [{ aux: 'off' }, { aux2: 'off' }]);
});

function setupFullDevice(id) {
  for (const type of ['air', 'water', 'ph', 'orp']) {
    routes[`GET /device/${id}/data/${type}`] = () => jsonResponse(200, { value: 7, status: 'normal' });
  }
  routes[`GET /device/${id}/pump`] = () => jsonResponse(200, { pump: 'auto', status: 'on' });
  routes[`GET /device/${id}/aux`] = () => jsonResponse(200, { enabled: true, mode: 'switch', status: 'off' });
}

test('getSnapshot marks missing hardware as unavailable', async () => {
  setupFullDevice(7);
  const api = new OklynApi('secret');
  const snapshot = await api.getSnapshot(7);

  assert.equal(snapshot.measurements.ph.available, true);
  assert.equal(snapshot.measurements.ph.value, 7);
  assert.deepEqual(snapshot.measurements.salt, { available: false, error: 'Not found', statusCode: 404 });
  assert.deepEqual(snapshot.pump, { pump: 'auto', status: 'on' });
  assert.equal(snapshot.aux.aux.available, true);
  assert.equal(snapshot.aux.aux2.available, false);
});

test('getSnapshot keeps a pump error instead of throwing', async () => {
  setupFullDevice(7);
  routes['GET /device/7/pump'] = () => jsonResponse(500, { message: 'boom' });
  const api = new OklynApi('secret');

  const snapshot = await api.getSnapshot(7);
  assert.deepEqual(snapshot.pump, { error: 'boom', statusCode: 500 });
});

test('getSnapshot rethrows auth errors', async () => {
  setupFullDevice(7);
  routes['GET /device/7/data/ph'] = () => jsonResponse(403, { message: 'Forbidden' });
  const api = new OklynApi('secret');

  await assert.rejects(api.getSnapshot(7), { statusCode: 403 });
});

test('getSnapshot rethrows auth errors from pump and aux', async () => {
  setupFullDevice(7);
  routes['GET /device/7/pump'] = () => jsonResponse(401, { message: 'nope' });
  await assert.rejects(new OklynApi('secret').getSnapshot(7), { statusCode: 401 });

  setupFullDevice(7);
  routes['GET /device/7/aux2'] = () => jsonResponse(401, { message: 'nope' });
  await assert.rejects(new OklynApi('secret').getSnapshot(7), { statusCode: 401 });
});
