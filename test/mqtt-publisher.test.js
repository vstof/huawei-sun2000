// -----------------------------------------------------------------------------
// Optional MQTT bridge: production published for the P1 meter plugin.
// The broker is faked (no network).
// -----------------------------------------------------------------------------

import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configureMqttPublisher,
  publishSolarSnapshot,
  stopMqttPublisher,
  setMqttFactoryForTests,
  resetMqttPublisherForTests,
} from '../src/mqtt-publisher.js';
import { normalizeConfig } from '../src/config.js';

const published = () => {
  const messages = [];
  const client = {
    on: () => client,
    publish: (topic, payload, options, cb) => {
      messages.push({ topic, payload: JSON.parse(payload), options });
      cb(null);
    },
    end: () => {},
  };
  return { client, messages };
};

beforeEach(() => resetMqttPublisherForTests());
after(() => {
  setMqttFactoryForTests(null);
  stopMqttPublisher();
});

const config = (overrides = {}) =>
  normalizeConfig({
    host: '192.168.1.60',
    mqtt_publish_enabled: true,
    mqtt_publish_host: '192.168.1.10',
    ...overrides,
  });

test('the publisher is disabled by default', async () => {
  const created = published();
  setMqttFactoryForTests(() => created.client);
  await configureMqttPublisher(normalizeConfig({ host: '192.168.1.60' }));
  const sent = await publishSolarSnapshot(normalizeConfig({ host: '192.168.1.60' }), { acPower: 1000 });
  assert.equal(sent, false);
  assert.equal(created.messages.length, 0);
});

test('a poll publishes power, lifetime and daily production as retained JSON', async () => {
  const created = published();
  setMqttFactoryForTests(() => created.client);
  const cfg = config();
  await configureMqttPublisher(cfg);
  const sent = await publishSolarSnapshot(cfg, { acPower: 1234.5, totalKwh: 5678.9, dailyKwh: 4.2 });
  assert.equal(sent, true);
  assert.equal(created.messages.length, 1);
  assert.equal(created.messages[0].topic, 'gladys/solar/huawei');
  assert.equal(created.messages[0].payload.power, 1234.5);
  assert.equal(created.messages[0].payload.total, 5678.9);
  assert.equal(created.messages[0].payload.daily, 4.2);
  assert.equal(created.messages[0].payload.source, 'huawei-sun2000');
  assert.equal(created.messages[0].options.retain, true);
});

test('a broker outage never throws out of the publish path', async () => {
  setMqttFactoryForTests(() => {
    throw new Error('ECONNREFUSED');
  });
  const cfg = config();
  await configureMqttPublisher(cfg);
  assert.doesNotReject(() => publishSolarSnapshot(cfg, { acPower: 1000 }));
});
