// -----------------------------------------------------------------------------
// Dashboard widgets tests: content shape within the Gladys budget, live tiles
// bound to the features, the production widget (day / month / year views
// switched by widget actions), the PV-rows widget and localization. The live
// snapshot is seeded through a real onPoll (stubbed Modbus client) and the
// statistics through recorded daily yields in a temp directory.
// -----------------------------------------------------------------------------

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import {
  resetConnectionCache,
  resetLiveSnapshotForTests,
  setClientFactoryForTests,
  inverter,
} from '../src/devices/inverter.js';
import {
  addDays,
  addMonths,
  recordDaily,
  recordStrings,
  resetStats,
  setStatsDir,
  snapshot,
  hourlyFor,
} from '../src/stats.js';
import {
  WIDGET_KEYS,
  overviewWidget,
  productionWidget,
  stringsWidget,
  registerWidgets,
  resetNavStateForTests,
} from '../src/widgets/index.js';
import { normalizeConfig } from '../src/config.js';
import { t } from '../src/i18n.js';

const config = normalizeConfig({ host: '192.168.1.60' });
const ids = (gladys) => gladys.externalIds('inverter', 'huawei-sun2000');

// --- Minimal register blocks (same encodings as devices.test.js) ---------------

function powerBlock({ acPower = 1950, temperature = 415, efficiency = 9780, gridVoltage = 2300, status = 0x0200, fault = 0 } = {}) {
  const regs = new Uint16Array(27);
  const setI32 = (index, value) => {
    const unsigned = value >>> 0;
    regs[index] = Math.floor(unsigned / 65536);
    regs[index + 1] = unsigned % 65536;
  };
  setI32(0, 2300); // 32064 DC input, W
  regs[2] = gridVoltage; // 32066, 0.1 V
  setI32(16, acPower); // 32080 active power, W
  regs[22] = efficiency; // 32086, 0.01 %
  regs[23] = temperature; // 32087, 0.1 °C
  regs[25] = status; // 32089
  regs[26] = fault; // 32090
  return regs;
}

function energyBlock({ total = 1234567, daily = 420 } = {}) {
  const regs = new Uint16Array(10);
  regs[0] = Math.floor(total / 65536); // 32106, 0.01 kWh
  regs[1] = total % 65536;
  regs[8] = Math.floor(daily / 65536); // 32114, 0.01 kWh
  regs[9] = daily % 65536;
  return regs;
}

function meterBlock({ active = -1500 } = {}) {
  const regs = new Uint16Array(26);
  regs[0] = 1; // 37100: meter present and normal
  const setI32 = (index, value) => {
    const unsigned = value >>> 0;
    regs[index] = Math.floor(unsigned / 65536);
    regs[index + 1] = unsigned % 65536;
  };
  setI32(13, active); // 37113, W (positive = feed-in)
  return regs;
}

function identityBlock({ rated = 5000 } = {}) {
  const regs = new Uint16Array(75);
  regs[73] = Math.floor(rated / 65536); // 30073 rated power (W), high word
  regs[74] = rated % 65536; // low word
  return regs;
}

function stringsBlock({ pv1 = [3600, 2500], pv2 = [3800, 2000], pv3 = [0, 0], pv4 = [0, 0] } = {}) {
  const regs = new Uint16Array(8);
  [pv1, pv2, pv3, pv4].forEach(([voltage, current], index) => {
    regs[2 * index] = voltage; // /10 V
    regs[2 * index + 1] = current; // /100 A
  });
  return regs;
}

function stubClient(overrides = {}) {
  const blocks = {
    identity: identityBlock(),
    power: powerBlock(),
    energy: energyBlock(),
    meter: meterBlock(),
    strings: stringsBlock(),
    ...overrides,
  };
  return {
    readRegisters: async (start, count) => {
      const found = Object.entries({ identity: 75, power: 27, energy: 10, meter: 26, strings: 8 }).find(
        ([, c]) => c === count,
      );
      const block = found ? blocks[found[0]] : null;
      if (block === null) {
        throw new Error(`unexpected read ${start}+${count}`);
      }
      return block;
    },
  };
}

// Close the past days into the statistics FIRST (oldest to newest), then run
// one real poll: it reads today's daily register and closes yesterday.
async function seedLive(gladys, { statsDays = 3 } = {}) {
  for (let offset = statsDays; offset >= 1; offset -= 1) {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    await recordDaily(date.toISOString().slice(0, 10), 3 + offset);
  }
  setClientFactoryForTests(() => stubClient());
  // The "Test the connection" action reads the identity block: it is what
  // teaches the widgets the rated power (the poll no longer reads it).
  await inverter.actions.test_connection(gladys, { fields: {}, config });
  await inverter.onPoll(gladys, config);
}

const tempStats = async () => setStatsDir(await mkdtemp(path.join(tmpdir(), 'huawei-widgets-')));

const today = () => new Date().toISOString().slice(0, 10);

const productionAction = (gladys) => gladys.handlers[`widgetAction:${WIDGET_KEYS.production}`];

beforeEach(() => {
  resetConnectionCache();
  resetLiveSnapshotForTests();
  resetStats();
  resetNavStateForTests();
  setClientFactoryForTests(null);
});

// --- Overview widget -------------------------------------------------------------

test('the overview widget fits the Gladys content budget', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  await seedLive(gladys);
  await recordStrings(today(), { 1: 9000, 2: 7600 }, 3600000, 12);

  const content = await overviewWidget(gladys, { language: 'fr' });

  assert.ok(content.components.length <= 8, 'at most 8 components');
  const focal = content.components.filter((c) => ['chart', 'card-list', 'image'].includes(c.type));
  assert.equal(focal.length, 1, 'one focal component (the 7-day chart)');
  const tiles = content.components.filter((c) => ['value', 'gauge'].includes(c.type));
  assert.ok(tiles.length <= 6, 'at most 6 tiles');
  assert.equal(content.components.filter((c) => c.type === 'status').length, 1, 'one status');
  assert.ok(content.components.filter((c) => c.type === 'button').length <= 4, 'at most 4 buttons');
});

test('the overview widget shows both daily line totals in the tile replacing the gauge', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  await seedLive(gladys);
  await recordStrings(today(), { 1: 9000, 2: 7600 }, 3600000, 12); // 9 + 7.6 kWh

  const content = await overviewWidget(gladys, { language: 'en' });

  const live = content.components.find((c) => c.type === 'value' && c.device_feature);
  assert.equal(live.device_feature, ids(gladys).feature('power_ac'), 'the live tile follows the poll');
  assert.ok(!content.components.some((c) => c.type === 'gauge'), 'the rated-power gauge is gone');
  const lines = content.components.filter((c) => c.type === 'value' && c.unit === 'kWh' && !c.device_feature);
  assert.equal(lines.length, 1, 'one tile for both lines');
  assert.equal(lines[0].label.en, 'Line 1 / 2 today');
  assert.equal(lines[0].value, '9 / 7.6', 'line 1 then line 2');
});

test('the overview widget does not invent a value for an unobserved line', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  await seedLive(gladys);
  await recordStrings(today(), { 1: 9000 }, 3600000, 12);

  const content = await overviewWidget(gladys, { language: 'en' });
  const lines = content.components.filter((c) => c.type === 'value' && c.unit === 'kWh' && !c.device_feature);
  assert.equal(lines[0].value, '9 / \u2014', 'line 2 has no reading');
});

test('the overview widget shows the energy counters, efficiency and grid voltage', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  await seedLive(gladys);

  const content = await overviewWidget(gladys, { language: 'fr' });

  const tiles = content.components.filter((c) => c.type === 'value');
  const daily = tiles.find((c) => c.label.en === 'Today');
  assert.equal(daily.device_feature, ids(gladys).feature('daily_yield'), 'the daily yield, live');
  const total = tiles.find((c) => c.label.en === 'Total yield');
  assert.equal(total.device_feature, ids(gladys).feature('total_yield'), 'the lifetime index, live');
  const efficiency = tiles.find((c) => c.unit === '%');
  assert.equal(efficiency.value, 97.8, 'register 32086 / 100');
  const grid = tiles.find((c) => c.unit === 'V');
  assert.equal(grid.value, 230, 'register 32066 / 10');
  assert.ok(!content.components.some((c) => c.type === 'gauge'), 'no rated-power gauge');
  assert.ok(
    !content.components.some((c) => c.type === 'button'),
    'no on/off buttons: they cannot show the inverter state',
  );
});

test('the overview widget keeps the 7-day series and no period counter tiles', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  await seedLive(gladys, { statsDays: 8 });
  const stats = await snapshot();

  const content = await overviewWidget(gladys, { language: 'en' });

  const chart = content.components.find((c) => c.type === 'chart');
  assert.equal(chart.chart_type, 'bar');
  assert.equal(chart.series[0].points.length, 7, 'the last 7 days');
  assert.equal(
    chart.series[0].points[6].v,
    Math.round(stats.days.at(-1).kwh * 100) / 100,
    'yesterday is the last bar',
  );
  const tiles = content.components.filter((c) => c.type === 'value' && !c.device_feature);
  assert.ok(
    !tiles.some((tile) => tile.unit === 'kWh'),
    'the day/month/year counters are not in the overview anymore',
  );
});

test('the overview widget reports the grid exchange and the inverter state', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  await seedLive(gladys);

  const content = await overviewWidget(gladys, { language: 'fr' });
  const status = content.components.find((c) => c.type === 'status');

  assert.equal(status.items[0].value, 'Connecté au réseau', 'the state in the requested language');
  assert.equal(status.items[0].color, 'success');
  assert.match(status.items[1].value, /Soutirage 1\.5 kW/, 'importing 1500 W (meter sign flipped)');
  assert.equal(status.items[1].color, 'info');
});

test('the overview widget populates from the poll alone (no test connection needed)', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  // A real poll, WITHOUT the identity read: the model stays unknown, the
  // widgets must still show the live tiles.
  setClientFactoryForTests(() => {
    const base = stubClient({ identity: null });
    return {
      readRegisters: async (start, count) => {
        if (count === 75) {
          throw new Error('identity block refused');
        }
        return base.readRegisters(start, count);
      },
    };
  });
  await inverter.onPoll(gladys, config);
  await recordStrings(today(), { 1: 9000, 2: 7600 }, 3600000, 12);

  const content = await overviewWidget(gladys, { language: 'en' });

  const live = content.components.find((c) => c.type === 'value' && c.device_feature);
  assert.equal(live.device_feature, ids(gladys).feature('power_ac'), 'the live tile follows the poll');
  assert.ok(!content.components.some((c) => c.type === 'gauge'), 'no gauge needs the identity read anymore');
  assert.equal(
    content.components.filter((c) => c.type === 'value' && c.unit === 'kWh' && !c.device_feature).length,
    1,
    'the tile with both line totals',
  );
  const tiles = content.components.filter((c) => c.type === 'value');
  assert.ok(
    tiles.some((c) => c.device_feature === ids(gladys).feature('daily_yield')),
    'the daily yield tile',
  );
});

test('the poll books only true hourly deltas (no cumulative lump)', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  // A mutable energy block, shared across polls.
  const energy = energyBlock({ daily: 420 }); // 4.2 kWh already produced
  setClientFactoryForTests(() => ({
    readRegisters: async (start, count) => {
      if (count === 27) return powerBlock();
      if (count === 10) return energy;
      if (count === 26) return meterBlock();
      if (count === 8) return stringsBlock();
      throw new Error(`unexpected read ${start}+${count}`);
    },
  }));

  await inverter.onPoll(gladys, config); // first poll: the morning total cannot be split per hour
  assert.equal(await hourlyFor(today()), null, 'nothing booked on the first poll of the day');

  energy[9] = 450; // 4.5 kWh: 0.3 kWh produced since the previous poll
  await inverter.onPoll(gladys, config);
  const hourly = await hourlyFor(today());
  assert.ok(Math.abs(hourly[new Date().getHours()] - 0.3) < 1e-9, 'the delta of the last minute(s)');
  assert.equal(hourly.filter((h) => h > 0).length, 1, 'one observed hour, no fabricated history');
});

// --- Production widget (day / month / year views) ---------------------------------

const headingOf = (content) => content.components.find((c) => c.type === 'text' && c.variant === 'heading');
const buttonsOf = (content) => content.components.filter((c) => c.type === 'button');

test('the production widget opens on the day view: hourly chart + period heading', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  const day = today();
  await recordDaily(day, 1.2, 1.2, 12);
  await recordDaily(day, 2.0, 0.8, 13);
  await recordDaily(day, 2.5, 0.5, 14);

  const content = await productionWidget(gladys, { language: 'en' });

  assert.ok(content.components.length <= 8);
  assert.ok(buttonsOf(content).length <= 4, 'at most 4 buttons');
  // One big heading carries both the period and its total.
  assert.match(headingOf(content).text.en, /2\.5 kWh/, 'the day total is in the big heading');
  assert.match(headingOf(content).text.en, new RegExp(String(new Date().getFullYear())), 'the period is in it too');
  assert.ok(!content.components.some((c) => c.type === 'value'), 'no redundant value tile');
  const chart = content.components.find((c) => c.type === 'chart');
  assert.equal(chart.chart_type, 'bar');
  assert.equal(chart.title, undefined, 'the chart has no title: the heading already names the period');
  assert.equal(chart.series[0].points.length, 24, 'one bar per hour');
  assert.equal(chart.series[0].points[12].v, 1.2);
  assert.equal(chart.series[0].points[13].v, 0.8);
  assert.equal(chart.series[0].points[14].v, 0.5);
  assert.equal(chart.series[0].points.filter((point) => point.v > 0).length, 3, 'the observed hours');

  // One view cycle button, then Previous immediately followed by Next.
  const buttons = buttonsOf(content);
  assert.deepEqual(buttons.map((button) => button.label.en), ['View: Day', 'Previous', 'Next']);
  assert.equal(buttons[0].style, 'primary', 'the view button stands out');
  assert.equal(buttons[0].action.key, 'view_next', 'one tap cycles the view, no form');
  assert.equal(buttons[0].action.fields, undefined, 'no form means no Send button');
  assert.deepEqual(buttons.slice(1).map((button) => button.action.key), ['nav', 'nav_next']);
});

test('the View button cycles Day → Month → Year → Day in one tap each', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  registerWidgets(gladys);
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  await recordDaily(`${month}-01`, 2.0);
  await recordDaily(today(), 1.0);

  const action = productionAction(gladys);
  for (const label of ['View: Month', 'View: Year', 'View: Day']) {
    const toast = await action('view_next', undefined, { settings: {} });
    assert.match(toast.en, /view/);
    const content = await productionWidget(gladys, { language: 'en' });
    assert.equal(buttonsOf(content)[0].label.en, label);
  }
});

test('the production widget switches to the month view (one bar per day)', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  registerWidgets(gladys);
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  await recordDaily(`${month}-01`, 3.0);
  await recordDaily(`${month}-02`, 4.5);
  await recordDaily(today(), 2.0);

  await productionAction(gladys)('view_month', undefined, { settings: {} });
  const content = await productionWidget(gladys, { language: 'fr' });

  const chart = content.components.find((c) => c.type === 'chart');
  assert.equal(chart.series.length, 1, 'one series of daily bars');
  assert.ok(chart.series[0].points.length >= 2, 'one bar per observed day of the month');
  assert.ok(
    chart.series[0].points.every((point) => point.t.startsWith(month)),
    'each bar carries a day of the selected month',
  );
  assert.equal(chart.series[0].name.en, 'Daily production');
  assert.equal(chart.title, undefined, 'no chart title, the period is in the heading');
  assert.match(headingOf(content).text.fr, /\d+ kWh/, 'the month total is in the heading');
  const sum = chart.series[0].points.reduce((total, point) => total + point.v, 0);
  const shown = Number(headingOf(content).text.fr.match(/([\d,.]+) kWh/)[1].replace(',', '.'));
  assert.ok(Math.abs(shown - sum) < 0.06, 'the heading total is the sum of the daily bars');
});

test('the production widget switches to the year view (one bar per month)', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  registerWidgets(gladys);
  const year = String(new Date().getFullYear());
  await recordDaily(`${year}-01-02`, 5.0);
  await recordDaily(`${year}-02-02`, 3.5);
  await recordDaily(today(), 1.0);

  await productionAction(gladys)('view_year', undefined, { settings: {} });
  const content = await productionWidget(gladys, { language: 'en' });

  const chart = content.components.find((c) => c.type === 'chart');
  assert.equal(chart.series.length, 1, 'one series of monthly bars');
  assert.ok(chart.series[0].points.length >= 2, 'one bar per observed month of the year');
  assert.ok(
    chart.series[0].points.every((point) => /^\d{4}-\d{2}$/.test(point.t)),
    'each bar carries a month key',
  );
  assert.equal(chart.series[0].name.en, 'Monthly production');
  assert.match(headingOf(content).text.en, new RegExp(`${year} · `), 'the year is the heading period');
});

test('the production widget steps back with Previous and forward with Next', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  registerWidgets(gladys);
  const yesterday = addDays(today(), -1);
  await recordDaily(yesterday, 4.2);
  await recordDaily(today(), 2.0);

  await productionWidget(gladys, { language: 'fr' });

  const toast = await productionAction(gladys)('nav', undefined, { settings: {} });
  assert.match(toast.fr, /Jour précédent/);

  const previous = await productionWidget(gladys, { language: 'fr' });
  assert.match(headingOf(previous).text.fr, /4,2 kWh/, 'yesterday total');
  assert.ok(
    previous.components.some((c) => c.type === 'text' && c.variant === 'caption' && /Pas de détail horaire/.test(c.text.fr)),
    'no hourly detail for a day recorded before this version',
  );
  // The three buttons stay put in the past: Next is right of Previous.
  assert.deepEqual(buttonsOf(previous).map((b) => b.label.en), ['View: Day', 'Previous', 'Next']);

  const nextToast = await productionAction(gladys)('nav_next', undefined, { settings: {} });
  assert.match(nextToast.fr, /Jour suivant/);
  const back = await productionWidget(gladys, { language: 'fr' });
  assert.match(headingOf(back).text.fr, /2 kWh/, 'today again');
  assert.deepEqual(buttonsOf(back).map((b) => b.label.en), ['View: Day', 'Previous', 'Next']);

  const blocked = await productionAction(gladys)('nav_next', undefined, { settings: {} });
  assert.match(blocked.fr, /Période courante/, 'cannot go past the current period');

  // The View button switches view and returns to the current period.
  await productionAction(gladys)('nav', undefined, { settings: {} });
  await productionAction(gladys)('view_next', undefined, { settings: {} });
  const monthView = await productionWidget(gladys, { language: 'fr' });
  assert.deepEqual(buttonsOf(monthView).map((b) => b.label.en), ['View: Month', 'Previous', 'Next']);
});

test('the month view clamps navigation to the recorded months', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  registerWidgets(gladys);
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const previousMonth = addMonths(month, -1);
  await recordDaily(`${previousMonth}-05`, 3.0);
  await recordDaily(today(), 1.0);

  await productionAction(gladys)('view_month', undefined, { settings: {} });
  const back = await productionAction(gladys)('nav', undefined, { settings: {} });
  assert.match(back.en, /previous month/);

  const previous = await productionWidget(gladys, { language: 'en' });
  assert.match(headingOf(previous).text.en, /3 kWh/, 'the previous month total');
  assert.deepEqual(buttonsOf(previous).map((b) => b.label.en), ['View: Month', 'Previous', 'Next']);

  const blocked = await productionAction(gladys)('nav', undefined, { settings: {} });
  assert.match(blocked.en, /No recorded data before/, 'no older month was recorded');

  const forward = await productionAction(gladys)('nav_next', undefined, { settings: {} });
  assert.match(forward.en, /next month/);
  const current = await productionWidget(gladys, { language: 'en' });
  assert.match(headingOf(current).text.en, /1 kWh/, 'back to the current month');
});

test('the production widget cannot navigate before the first recorded day', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  registerWidgets(gladys);
  await recordDaily(today(), 2.0);

  const action = productionAction(gladys);
  await action('nav', undefined, { settings: {} });
  await action('nav', undefined, { settings: {} });
  const toast = await action('nav', undefined, { settings: {} });
  assert.match(toast.en, /No recorded data before/, 'clamped, with an explicit toast');

  const content = await productionWidget(gladys, { language: 'en' });
  assert.match(headingOf(content).text.en, /2 kWh/, 'still today');
});

// --- Strings (PV rows) widget ------------------------------------------------------

const stringsAction = (gladys) => gladys.handlers[`widgetAction:${WIDGET_KEYS.lines}`];
const chartOf = (content) => content.components.find((c) => c.type === 'chart');

test('the strings widget shows one live tile per reported row', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  await seedLive(gladys); // pv1 and pv2 wired, pv3/pv4 absent

  const content = await stringsWidget(gladys, { language: 'fr' });

  assert.ok(content.components.length <= 8);
  const tiles = content.components.filter((c) => c.type === 'value' && c.device_feature);
  assert.equal(tiles.length, 2, 'only the rows the inverter reports');
  assert.equal(tiles[0].device_feature, ids(gladys).feature('pv1_power'));
  assert.equal(tiles[1].device_feature, ids(gladys).feature('pv2_power'));
  assert.equal(tiles[0].label.fr, 'Ligne 1');
  assert.equal(tiles[1].label.fr, 'Ligne 2');
});

test('the strings widget shows the hourly detail per row by default', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  await seedLive(gladys);
  await recordStrings(today(), { 1: 9000, 2: 7600 }, 3600000, 12); // 9 + 7.6 kWh at 12:00
  await recordStrings(today(), { 1: 9000, 2: 7600 }, 1800000, 13); // half an hour at 13:00

  const content = await stringsWidget(gladys, { language: 'en' });

  const chart = content.components.find((c) => c.type === 'chart');
  assert.ok(chart, 'the hourly chart');
  assert.equal(chart.series.length, 2, 'one series per row');
  assert.equal(chart.series[0].points.length, 24, 'one bar per hour');
  assert.ok(Math.abs(chart.series[0].points[12].v - 9) < 1e-9, 'the 12:00 bucket');
  assert.ok(Math.abs(chart.series[0].points[13].v - 4.5) < 1e-9, 'the 13:00 bucket');
  assert.equal(chart.series[0].points.filter((p) => p.v > 0).length, 2, 'the observed hours');

  const buttons = content.components.filter((c) => c.type === 'button');
  assert.deepEqual(
    buttons.map((button) => button.label.en),
    ['Hour by hour', '7 days', 'Previous', 'Next'],
  );
  assert.equal(buttons[0].style, 'primary', 'the active view tab');
  assert.deepEqual(
    buttons.slice(2).map((button) => button.action.key),
    ['nav', 'nav_next'],
  );
});

test('the strings widget switches to the 7-day view', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  registerWidgets(gladys);
  await seedLive(gladys);
  // Estimated energies for the last days (as the poll would book them).
  for (let offset = -3; offset <= -1; offset += 1) {
    const date = addDays(today(), offset);
    await recordStrings(date, { 1: 9000, 2: 7600 }, 3600000, 12); // 9 kWh + 7.6 kWh over an hour
  }

  await stringsAction(gladys)('view_week', undefined, { settings: {} });
  const content = await stringsWidget(gladys, { language: 'en' });

  const chart = content.components.find((c) => c.type === 'chart');
  assert.ok(chart, 'the per-row chart');
  assert.equal(chart.series.length, 2, 'one series per row');
  assert.equal(chart.series[0].name.en, 'Line 1');
  assert.equal(chart.series[0].points.length, 7, 'the last 7 days');
  const observed = chart.series[0].points.filter((point) => point.v > 0);
  assert.equal(observed.length, 3, 'only the observed days');
  assert.ok(Math.abs(observed[0].v - 9) < 1e-9, 'W x ms / 3.6e9 = kWh');
  const caption = content.components.find((c) => c.type === 'text');
  assert.match(caption.text.en, /Estimated/, 'the estimate is spelled out');
});

test('the strings widget steps back with Previous and forward with Next', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  registerWidgets(gladys);
  await seedLive(gladys);
  const yesterday = addDays(today(), -1);
  await recordStrings(yesterday, { 1: 9000, 2: 7600 }, 3600000, 12);
  await recordStrings(today(), { 1: 9000, 2: 7600 }, 3600000, 12);

  const back = await stringsAction(gladys)('nav', undefined, { settings: {} });
  assert.match(back.en, /previous period/);
  const previous = await stringsWidget(gladys, { language: 'en' });
  assert.ok(chartOf(previous).series[0].points[0].t.startsWith(yesterday), 'the previous day');
  assert.deepEqual(buttonsOf(previous).map((b) => b.label.en), ['Hour by hour', '7 days', 'Previous', 'Next']);

  const forward = await stringsAction(gladys)('nav_next', undefined, { settings: {} });
  assert.match(forward.en, /next period/);
  const current = await stringsWidget(gladys, { language: 'en' });
  assert.ok(chartOf(current).series[0].points[0].t.startsWith(today()), 'back to today');

  const blocked = await stringsAction(gladys)('nav_next', undefined, { settings: {} });
  assert.match(blocked.en, /current period/, 'cannot go past the current day');
});

test('the strings widget steps a week at a time in the 7-day view', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  registerWidgets(gladys);
  await seedLive(gladys, { statsDays: 8 }); // navigation clamps on recorded days
  const lastWeek = addDays(today(), -7);
  await recordStrings(lastWeek, { 1: 9000 }, 3600000, 12);
  await recordStrings(today(), { 1: 9000 }, 3600000, 12);

  await stringsAction(gladys)('view_week', undefined, { settings: {} });
  await stringsAction(gladys)('nav', undefined, { settings: {} });
  const previous = await stringsWidget(gladys, { language: 'en' });
  assert.equal(chartOf(previous).series[0].points.at(-1).t, lastWeek, 'one week back');

  const forward = await stringsAction(gladys)('nav_next', undefined, { settings: {} });
  assert.match(forward.en, /next period/);
  const current = await stringsWidget(gladys, { language: 'en' });
  assert.equal(chartOf(current).series[0].points.at(-1).t, today(), 'one week forward');
});

test('the strings widget keeps the history visible after a restart (no live power)', async () => {
  const gladys = createFakeGladys();
  const dir = await mkdtemp(path.join(tmpdir(), 'huawei-widgets-'));
  setStatsDir(dir);
  const yesterday = addDays(today(), -1);
  await recordStrings(yesterday, { 1: 9000, 2: 7600 }, 3600000, 12);
  await recordStrings(today(), { 1: 9000, 2: 7600 }, 3600000, 12);

  // A fresh process: the stats are reloaded from disk, the live snapshot is
  // empty until the first poll.
  setStatsDir(dir);
  resetLiveSnapshotForTests();
  registerWidgets(gladys);

  const hourly = await stringsWidget(gladys, { language: 'en' });
  assert.equal(hourly.components.filter((c) => c.type === 'value' && c.device_feature).length, 0, 'no live tile without a poll');
  const chart = chartOf(hourly);
  assert.ok(chart, 'the hourly history is still drawn');
  assert.equal(chart.series.length, 2, 'lines 1 and 2');
  assert.ok(Math.abs(chart.series[0].points[12].v - 9) < 1e-9);
  assert.ok(Math.abs(chart.series[1].points[12].v - 7.6) < 1e-9);

  await stringsAction(gladys)('view_week', undefined, { settings: {} });
  const week = await stringsWidget(gladys, { language: 'en' });
  assert.equal(chartOf(week).series.length, 2, 'the 7-day history is still drawn');
  assert.ok(chartOf(week).series[0].points.some((point) => point.v > 0));
});

test('the strings widget keeps the history at night when no string is producing', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  await recordStrings(today(), { 1: 9000, 2: 7600 }, 3600000, 12);
  // A poll happened (AC power is live) but the strings read 0 V.
  setClientFactoryForTests(() => stubClient({ strings: new Uint16Array(8) }));
  await inverter.onPoll(gladys, config);

  const content = await stringsWidget(gladys, { language: 'en' });
  assert.equal(content.components.filter((c) => c.type === 'value' && c.device_feature).length, 0, 'no instantaneous power at night');
  assert.equal(chartOf(content).series.length, 2, 'the per-row history is still shown');
});

test('the strings widget degrades gracefully without string data', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  await recordDaily(today(), 1.0); // a poll happened, but no string data at all

  const content = await stringsWidget(gladys, { language: 'en' });

  assert.ok(!content.components.some((c) => c.device_feature), 'no live tile without rows');
  const caption = content.components.find((c) => c.type === 'text');
  assert.match(caption.text.en, /No per-line data yet/);
});

// --- Common -----------------------------------------------------------------------

test('every text of the widgets is a multi-language object or a plain string', async () => {
  const gladys = createFakeGladys();
  await tempStats();
  await seedLive(gladys);

  for (const widget of [overviewWidget, productionWidget, stringsWidget]) {
    const content = await widget(gladys, { language: 'en' });
    for (const component of content.components) {
      for (const field of ['label', 'title', 'unit', 'text', 'name']) {
        const value = component[field];
        if (value === undefined) continue;
        assert.ok(
          typeof value === 'string' || (value.en !== undefined && value.fr !== undefined),
          `component ${component.type}.${field} is localizable`,
        );
      }
    }
  }
});

test('every widget content renders exactly as sent (core validator)', async () => {
  // The killer regression test: the core drops what it cannot render —
  // notably buttons sharing an action key (what made the tab row vanish).
  const gladys = createFakeGladys();
  await tempStats();
  registerWidgets(gladys);
  await seedLive(gladys, { statsDays: 5 });
  await recordStrings(today(), { 1: 9000, 2: 7600 }, 3600000, 12);
  for (let offset = -3; offset <= -1; offset += 1) {
    await recordStrings(addDays(today(), offset), { 1: 9000, 2: 7600 }, 3600000, 12);
  }

  const contents = [
    await overviewWidget(gladys, { language: 'fr' }),
    await productionWidget(gladys, { language: 'fr' }), // day view
    await stringsWidget(gladys, { language: 'fr' }), // hourly view
  ];
  await productionAction(gladys)('view_month', undefined, { settings: {} });
  contents.push(await productionWidget(gladys, { language: 'fr' }));
  await productionAction(gladys)('view_year', undefined, { settings: {} });
  contents.push(await productionWidget(gladys, { language: 'fr' }));
  await stringsAction(gladys)('view_week', undefined, { settings: {} });
  contents.push(await stringsWidget(gladys, { language: 'fr' }));

  for (const [index, content] of contents.entries()) {
    assert.deepEqual(validateWidgetContent(content), [], `content #${index} renders as sent`);
  }
});

test('registerWidgets hooks the widget and action keys on the SDK', () => {
  const gladys = createFakeGladys();
  registerWidgets(gladys);
  for (const key of Object.values(WIDGET_KEYS)) {
    assert.ok(typeof gladys.handlers[`widget:${key}`] === 'function');
  }
  assert.ok(typeof gladys.handlers[`widgetAction:${WIDGET_KEYS.production}`] === 'function');
  assert.ok(typeof gladys.handlers[`widgetAction:${WIDGET_KEYS.lines}`] === 'function');
});

test('feature names are stored in the language of the integration (en by default)', () => {
  assert.equal(t('power_ac'), 'AC power');
  assert.equal(t('device_name'), 'Huawei SUN2000 inverter');
  assert.equal(t('pv1_power'), 'Line 1 power');
});
