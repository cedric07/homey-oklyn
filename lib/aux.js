'use strict';

function auxOnoffId(aux) {
  return aux === 'aux2' ? 'onoff.aux2' : 'onoff.aux1';
}

function auxContactId(aux) {
  return aux === 'aux2' ? 'oklyn_aux_contact.aux2' : 'oklyn_aux_contact.aux1';
}

/**
 * Map Aux API fields to Homey mode.
 * @returns {'switch'|'regul'|'unused'|null} null when enabled/mode are absent
 */
function mapApiAuxToHomeyMode(data) {
  if (!data || typeof data !== 'object') return null;

  const hasEnabled = typeof data.enabled === 'boolean';
  const mode = typeof data.mode === 'string' ? data.mode : '';
  const hasMode = mode.length > 0;
  if (!hasEnabled && !hasMode) return null;

  if (hasEnabled && data.enabled === false) return 'unused';

  if (mode === 'switch' || mode.startsWith('pulse')) return 'switch';
  if (mode === 'regulredox' || mode.startsWith('regul')) return 'regul';

  return null;
}

/**
 * Prefer `status` when it is on/off; never treat values like "regulredox" as on.
 * @returns {'on'|'off'|null}
 */
function resolveAuxReportedState(data) {
  if (!data || typeof data !== 'object') return null;

  if (data.status === 'on' || data.status === 'off') {
    return data.status;
  }

  const raw = data.aux || data.aux2;
  if (raw === 'on' || raw === 'off') {
    return raw;
  }

  return null;
}

module.exports = {
  auxOnoffId,
  auxContactId,
  mapApiAuxToHomeyMode,
  resolveAuxReportedState,
};
