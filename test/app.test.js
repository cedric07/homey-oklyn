'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHomey } = require('./helpers/setup');
const OklynApp = require('../app');
const { OklynApi } = require('../lib/OklynApi');

function createApp(settings) {
  return new OklynApp({ homey: createHomey({ settings }) });
}

test('getApiToken trims and defaults to an empty string', () => {
  assert.equal(createApp({ apiToken: '  abc  ' }).getApiToken(), 'abc');
  assert.equal(createApp({}).getApiToken(), '');
});

test('getPollIntervalMinutes only accepts 5, 10 or 15', () => {
  assert.equal(createApp({ pollInterval: 10 }).getPollIntervalMinutes(), 10);
  assert.equal(createApp({ pollInterval: '15' }).getPollIntervalMinutes(), 15);
  assert.equal(createApp({ pollInterval: 7 }).getPollIntervalMinutes(), 5);
  assert.equal(createApp({}).getPollIntervalMinutes(), 5);
});

test('createApi requires a token', () => {
  assert.throws(() => createApp({}).createApi(), { message: 'errors.missing_token' });
  const api = createApp({ apiToken: 'abc' }).createApi();
  assert.ok(api instanceof OklynApi);
  assert.equal(api.token, 'abc');
});
