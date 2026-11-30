'use strict';

// Resolve `require('homey')` to the in-memory stub (the real module only
// exists on a Homey).
const Module = require('node:module');
const path = require('node:path');

const stubPath = path.join(__dirname, 'homeyStub.js');
const originalResolve = Module._resolveFilename;

Module._resolveFilename = function resolveFilename(request, ...rest) {
  if (request === 'homey') return stubPath;
  return originalResolve.call(this, request, ...rest);
};

module.exports = require('./homeyStub');
