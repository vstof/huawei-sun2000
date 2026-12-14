// -----------------------------------------------------------------------------
// Integration configuration.
//
// Filled in by the user in Gladys from the `config_schema` of
// `gladys-assistant-integration.json`. The SDK fetches it (`gladys.getConfig()`)
// and notifies every change through `gladys.onConfigUpdated()`.
//
// This module only provides defaults and normalizes the received object, so the
// rest of the code never has to deal with `undefined`.
// -----------------------------------------------------------------------------

// Defaults: they MUST stay consistent with the `default` values declared in
// the `config_schema` of the manifest (test/manifest.test.js pins it).
export const DEFAULT_CONFIG = {
  host: '',
  // Modbus TCP port of the Smart Dongle / SmartLogger (502 is the standard).
  port: 502,
  // Modbus slave id. Huawei's interface definitions use 0 for the directly
  // connected device (the dongle itself answers there); some dongle firmwares
  // answer on 1 instead — both are one field away.
  unit_id: 0,
  // Seconds between two reads of the polled values. Gladys polls at most once
  // a minute: slower intervals are applied by skipping polls (see createPoller
  // in src/devices/index.js). A fast inverter read is cheap, but the dongle is
  // a small embedded server: leave it some air.
  poll_frequency: 60,
  // Optional MQTT bridge: publish production so another integration (the P1
  // meter plugin) can compute autoconsumption without reading Modbus itself.
  mqtt_publish_enabled: false,
  mqtt_publish_host: '',
  mqtt_publish_port: 1883,
  mqtt_publish_topic: 'gladys/solar/huawei',
  mqtt_publish_username: '',
  mqtt_publish_password: '',
};

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const port = Number(raw.port ?? DEFAULT_CONFIG.port);
  const unitId = Number(raw.unit_id ?? DEFAULT_CONFIG.unit_id);
  const publishPort = Number(raw.mqtt_publish_port ?? DEFAULT_CONFIG.mqtt_publish_port);
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    host: String(raw.host ?? DEFAULT_CONFIG.host).trim(),
    port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_CONFIG.port,
    unit_id: Number.isInteger(unitId) && unitId >= 0 && unitId <= 247 ? unitId : DEFAULT_CONFIG.unit_id,
    poll_frequency: Number(raw.poll_frequency ?? DEFAULT_CONFIG.poll_frequency),
    mqtt_publish_enabled: raw.mqtt_publish_enabled === true || raw.mqtt_publish_enabled === 'true',
    mqtt_publish_host: String(raw.mqtt_publish_host ?? DEFAULT_CONFIG.mqtt_publish_host).trim(),
    mqtt_publish_port:
      Number.isInteger(publishPort) && publishPort >= 1 && publishPort <= 65535
        ? publishPort
        : DEFAULT_CONFIG.mqtt_publish_port,
    mqtt_publish_topic: String(raw.mqtt_publish_topic ?? DEFAULT_CONFIG.mqtt_publish_topic).trim(),
    mqtt_publish_username: String(raw.mqtt_publish_username ?? DEFAULT_CONFIG.mqtt_publish_username).trim(),
    // Never logged: only used to open the broker session.
    mqtt_publish_password: String(raw.mqtt_publish_password ?? DEFAULT_CONFIG.mqtt_publish_password),
  };
}
