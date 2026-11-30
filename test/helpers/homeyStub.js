'use strict';

/**
 * Minimal in-memory stand-in for the `homey` SDK module, enough to unit test
 * the app, driver device and widget API without a Homey.
 */

function createHomey({ settings = {}, appToken = 'token', pollInterval = 5 } = {}) {
  const triggers = [];
  const sentNotifications = [];
  const timeouts = [];
  const settingsStore = { ...settings };

  return {
    triggers,
    sentNotifications,
    timeouts,
    __: (key) => key,
    app: {
      getApiToken: () => appToken,
      getPollIntervalMinutes: () => pollInterval,
    },
    settings: {
      get: (key) => settingsStore[key],
      set: (key, value) => {
        settingsStore[key] = value;
      },
      on: () => {},
    },
    flow: {
      getDeviceTriggerCard: (id) => ({
        trigger: async (device, tokens) => {
          triggers.push({ id, tokens });
        },
      }),
    },
    notifications: {
      createNotification: async (notification) => {
        sentNotifications.push(notification);
      },
    },
    setTimeout: (fn, ms) => {
      const handle = { fn, ms };
      timeouts.push(handle);
      return handle;
    },
    clearTimeout: (handle) => {
      const index = timeouts.indexOf(handle);
      if (index !== -1) timeouts.splice(index, 1);
    },
  };
}

class Device {

  constructor({
    homey = createHomey(),
    capabilities = [],
    values = {},
    store = {},
    settings = {},
    data = { id: 'dev-1' },
    name = 'Pool',
    id = 'device-1',
  } = {}) {
    this.homey = homey;
    this._capabilities = [...capabilities];
    this._values = { ...values };
    this._store = { ...store };
    this._settings = { ...settings };
    this._data = data;
    this._name = name;
    this._id = id;
    this._available = true;
    this._unavailableMessage = null;
    this.capabilityOptions = {};
    this.capabilityListeners = {};
    this.logs = [];
    this.errors = [];
    this.log = (...args) => this.logs.push(args);
    this.error = (...args) => this.errors.push(args);
  }

  getId() {
    return this._id;
  }

  getName() {
    return this._name;
  }

  getData() {
    return this._data;
  }

  getSettings() {
    return { ...this._settings };
  }

  getCapabilities() {
    return [...this._capabilities];
  }

  hasCapability(id) {
    return this._capabilities.includes(id);
  }

  async addCapability(id) {
    if (!this.hasCapability(id)) this._capabilities.push(id);
    if (!(id in this._values)) this._values[id] = null;
  }

  async removeCapability(id) {
    this._capabilities = this._capabilities.filter((c) => c !== id);
    delete this._values[id];
  }

  getCapabilityValue(id) {
    return id in this._values ? this._values[id] : null;
  }

  async setCapabilityValue(id, value) {
    if (!this.hasCapability(id)) throw new Error(`Missing capability ${id}`);
    this._values[id] = value;
  }

  async setCapabilityOptions(id, options) {
    this.capabilityOptions[id] = options;
  }

  registerCapabilityListener(id, fn) {
    this.capabilityListeners[id] = fn;
  }

  getStoreValue(key) {
    return key in this._store ? this._store[key] : null;
  }

  async setStoreValue(key, value) {
    this._store[key] = value;
  }

  async unsetStoreValue(key) {
    delete this._store[key];
  }

  getAvailable() {
    return this._available;
  }

  getUnavailableMessage() {
    return this._unavailableMessage;
  }

  async setAvailable() {
    this._available = true;
    this._unavailableMessage = null;
  }

  async setUnavailable(message) {
    this._available = false;
    this._unavailableMessage = message;
  }

}

class App {

  constructor({ homey = createHomey() } = {}) {
    this.homey = homey;
    this.log = () => {};
    this.error = () => {};
  }

}

class Driver {}

module.exports = {
  App, Device, Driver, createHomey,
};
