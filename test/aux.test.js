'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  auxOnoffId,
  auxContactId,
  mapApiAuxToHomeyMode,
  resolveAuxReportedState,
} = require('../lib/aux');

test('auxOnoffId / auxContactId map aux1 and aux2', () => {
  assert.equal(auxOnoffId('aux1'), 'onoff.aux1');
  assert.equal(auxOnoffId('aux2'), 'onoff.aux2');
  assert.equal(auxContactId('aux1'), 'oklyn_aux_contact.aux1');
  assert.equal(auxContactId('aux2'), 'oklyn_aux_contact.aux2');
});

test('mapApiAuxToHomeyMode: switch and pulse modes are switchable', () => {
  assert.equal(mapApiAuxToHomeyMode({ enabled: true, mode: 'switch' }), 'switch');
  assert.equal(mapApiAuxToHomeyMode({ enabled: true, mode: 'pulse' }), 'switch');
  assert.equal(mapApiAuxToHomeyMode({ mode: 'pulse30' }), 'switch');
});

test('mapApiAuxToHomeyMode: regul modes', () => {
  assert.equal(mapApiAuxToHomeyMode({ enabled: true, mode: 'regulredox' }), 'regul');
  assert.equal(mapApiAuxToHomeyMode({ mode: 'regulph' }), 'regul');
});

test('mapApiAuxToHomeyMode: disabled aux is unused whatever the mode', () => {
  assert.equal(mapApiAuxToHomeyMode({ enabled: false, mode: 'switch' }), 'unused');
  assert.equal(mapApiAuxToHomeyMode({ enabled: false }), 'unused');
});

test('mapApiAuxToHomeyMode: missing or unknown data returns null', () => {
  assert.equal(mapApiAuxToHomeyMode(null), null);
  assert.equal(mapApiAuxToHomeyMode('switch'), null);
  assert.equal(mapApiAuxToHomeyMode({}), null);
  assert.equal(mapApiAuxToHomeyMode({ status: 'on' }), null);
  assert.equal(mapApiAuxToHomeyMode({ enabled: true, mode: 'timer' }), null);
  assert.equal(mapApiAuxToHomeyMode({ enabled: true }), null);
});

test('resolveAuxReportedState prefers status, then aux / aux2', () => {
  assert.equal(resolveAuxReportedState({ status: 'on', aux: 'off' }), 'on');
  assert.equal(resolveAuxReportedState({ status: 'off' }), 'off');
  assert.equal(resolveAuxReportedState({ aux: 'on' }), 'on');
  assert.equal(resolveAuxReportedState({ aux2: 'off' }), 'off');
});

test('resolveAuxReportedState never treats a mode value as on', () => {
  assert.equal(resolveAuxReportedState({ status: 'regulredox' }), null);
  assert.equal(resolveAuxReportedState({ aux: 'regulredox' }), null);
  assert.equal(resolveAuxReportedState({}), null);
  assert.equal(resolveAuxReportedState(null), null);
});
