// -----------------------------------------------------------------------------
// Optional MQTT bridge: publish the inverter's solar production for other
// integrations (e.g. the P1 meter plugin) to consume.
//
// The Gladys external-integration API is scoped to its own devices: a plugin
// cannot read another plugin's device states. Publishing the production on the
// local MQTT broker is the bridge — the consumer only needs a topic and a
// number, no Modbus code and no Gladys scene.
//
// Payload on `mqtt_publish_topic`, QoS 0, retained (the latest production is
// immediately available to a subscriber that starts later):
//
//   { "source": "huawei-sun2000",
//     "power": 1234.5,        // AC production, W
//     "total": 12345.67,      // lifetime production index, kWh
//     "daily": 4.2,           // today's production, kWh
//     "ts": "2026-12-14T12:00:00.000Z" }
//
// Failing to publish is never fatal: a broker outage must not stop the Modbus
// polling or the Gladys states. The client reconnects on the next successful
// publish attempt.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'mqtt-publisher' });

let client = null;
let clientKey = null;
let connectFactory = null;

/**
 * @description Inject a `connect` factory (tests: a fake client, no broker).
 * @param {Function|null} factory
 */
export function setMqttFactoryForTests(factory) {
  connectFactory = factory;
  client = null;
  clientKey = null;
}

/** Forget the current client without closing it (tests only). */
export function resetMqttPublisherForTests() {
  client = null;
  clientKey = null;
}

const keyOf = (config) => `${config.mqtt_publish_host}:${config.mqtt_publish_port}:${config.mqtt_publish_topic}`;

async function createClient(config) {
  if (connectFactory) {
    return connectFactory(config);
  }
  const mqtt = await import('mqtt');
  const url = `mqtt://${config.mqtt_publish_host}:${config.mqtt_publish_port}`;
  const options = {
    clientId: `gladys-huawei-sun2000-${Math.random().toString(16).slice(2, 10)}`,
    reconnectPeriod: 0,
    connectTimeout: 5000,
    keepalive: 60,
    username: config.mqtt_publish_username || undefined,
    password: config.mqtt_publish_password || undefined,
  };
  if (typeof mqtt.connectAsync === 'function') {
    return mqtt.connectAsync(url, options);
  }
  return new Promise((resolve, reject) => {
    const created = mqtt.connect(url, options);
    created.once('connect', () => resolve(created));
    created.once('error', reject);
  });
}

/**
 * @description Ensure a client matches the current configuration. Called on
 * connection and on every config change; an empty host disables the bridge.
 * @param {object} config
 */
export async function configureMqttPublisher(config) {
  const wanted = config.mqtt_publish_enabled && config.mqtt_publish_host ? keyOf(config) : null;
  if (wanted === clientKey) {
    return;
  }
  stopMqttPublisher();
  if (wanted === null) {
    return;
  }
  clientKey = wanted;
  try {
    const created = await createClient(config);
    if (created && typeof created.on === 'function') {
      created.on('error', (error) => logger.debug(`MQTT publish error: ${error.message}`));
    }
    client = created;
    logger.info(`Publishing production to ${config.mqtt_publish_topic}`);
  } catch (error) {
    client = null;
    clientKey = null;
    logger.debug(`MQTT publisher unavailable: ${error.message}`);
  }
}

/** Close the client (shutdown, config change, tests). */
export function stopMqttPublisher() {
  if (client && typeof client.end === 'function') {
    try {
      client.end(true);
    } catch (error) {
      logger.debug(`MQTT close error: ${error.message}`);
    }
  }
  client = null;
  clientKey = null;
}

/**
 * @description Publish one snapshot of the production. No-op unless the
 * bridge is enabled and a client is ready.
 * @param {object} config
 * @param {object|null} snapshot - `getLiveSnapshot()` of the inverter.
 */
export async function publishSolarSnapshot(config, snapshot) {
  if (!config.mqtt_publish_enabled || !config.mqtt_publish_host || !snapshot) {
    return false;
  }
  if (!client && clientKey === keyOf(config)) {
    await configureMqttPublisher(config);
  }
  if (!client || typeof client.publish !== 'function') {
    return false;
  }
  const payload = {
    source: 'huawei-sun2000',
    power: Number.isFinite(snapshot.acPower) ? snapshot.acPower : null,
    total: Number.isFinite(snapshot.totalKwh) ? snapshot.totalKwh : null,
    daily: Number.isFinite(snapshot.dailyKwh) ? snapshot.dailyKwh : null,
    ts: new Date().toISOString(),
  };
  await new Promise((resolve) => {
    try {
      client.publish(config.mqtt_publish_topic, JSON.stringify(payload), { qos: 0, retain: true }, (error) => {
        if (error) {
          logger.debug(`MQTT publish failed: ${error.message}`);
        }
        resolve();
      });
      // Some fake clients never call the callback: don't block the poll.
      setTimeout(resolve, 2000).unref?.();
    } catch (error) {
      logger.debug(`MQTT publish failed: ${error.message}`);
      resolve();
    }
  });
  return true;
}
