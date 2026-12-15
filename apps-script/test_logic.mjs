import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load LeanBulk.gs and Withings.gs into an isolated VM sandbox (exact Apps Script code)
const sandbox = { console, Math, Date, Object, Array, Number, String, Boolean, isFinite };
vm.createContext(sandbox);

const leanBulkSrc = fs.readFileSync(path.join(__dirname, 'LeanBulk.gs'), 'utf8');
const withingsSrc = fs.readFileSync(path.join(__dirname, 'Withings.gs'), 'utf8');
vm.runInContext(leanBulkSrc, sandbox, { filename: 'LeanBulk.gs' });
vm.runInContext(withingsSrc, sandbox, { filename: 'Withings.gs' });

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.message}`);
  }
}

console.log('Running IronLedger Apps Script logic tests...\n');

// 1. ISO week start calculations
test('getIsoWeekStart returns Monday for mid-week date', () => {
  assert.equal(sandbox.getIsoWeekStart('2026-12-16'), '2026-12-14'); // Wed -> Mon
});

test('getIsoWeekStart returns Monday for Sunday', () => {
  assert.equal(sandbox.getIsoWeekStart('2026-12-20'), '2026-12-14'); // Sun -> Mon
});

test('getIsoWeekStart returns same day for Monday', () => {
  assert.equal(sandbox.getIsoWeekStart('2026-12-14'), '2026-12-14');
});

// 2. Rolling 7-day average
test('computeRolling7dAvg computes trailing 7-day window and sorts ascending', () => {
  const res = sandbox.computeRolling7dAvg([
    { date: '2026-12-03', weight_kg: 76.0 },
    { date: '2026-12-01', weight_kg: 75.0 },
    { date: '2026-12-02', weight_kg: 75.5 },
    { date: '2026-12-09', weight_kg: 77.0 } // 8 days after Dec 1 -> only Dec 3 & Dec 9 in window (Dec 3..9 = 7 days)
  ]);
  assert.equal(res[0].date, '2026-12-01');
  assert.equal(res[0].rolling_7d_avg, 75.0);
  assert.equal(res[1].rolling_7d_avg, 75.25);
  assert.equal(res[2].rolling_7d_avg, 75.5);
  assert.equal(res[3].rolling_7d_avg, 76.5);
});

// 3. Weekly summaries & lean bulk algorithm
const defaultCfg = {
  target_weekly_gain_kg: 0.15,
  target_gain_min_kg: 0.10,
  target_gain_max_kg: 0.20,
  daily_calories_target: 2600,
  max_weekly_kcal_step: 150,
  min_weighins_per_week: 4,
  min_food_days_per_week: 5
};

function makeWeekNutrition(mondayStr, days, kcal, protein = 155) {
  const out = [];
  const start = new Date(`${mondayStr}T00:00:00Z`);
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
    out.push({ date: d, calories: kcal, protein_g: protein });
  }
  return out;
}

function makeWeekWeights(mondayStr, weights) {
  const start = new Date(`${mondayStr}T00:00:00Z`);
  return weights.map((w, i) => ({
    date: new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10),
    weight_kg: w
  }));
}

test('first week has insufficient_data because there is no prior week delta', () => {
  const weights = makeWeekWeights('2026-11-30', [75.0, 75.1, 75.0, 75.1, 75.0]);
  const food = makeWeekNutrition('2026-11-30', 6, 2600);
  const res = sandbox.computeWeeklySummaries(weights, food, defaultCfg);
  assert.equal(res.length, 1);
  assert.equal(res[0].status, 'insufficient_data');
  assert.equal(res[0].recommended_calories, 2600);
});

test('on_track when weekly gain is inside [+0.10, +0.20] kg/week', () => {
  const weights = [
    ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
    ...makeWeekWeights('2026-12-07', [75.15, 75.15, 75.15, 75.15])
  ];
  const food = [
    ...makeWeekNutrition('2026-11-30', 5, 2600),
    ...makeWeekNutrition('2026-12-07', 5, 2600)
  ];
  const res = sandbox.computeWeeklySummaries(weights, food, defaultCfg);
  assert.equal(res[1].weight_delta_kg, 0.15);
  assert.equal(res[1].status, 'on_track');
  assert.equal(res[1].recommended_calories, 2600);
});

test('increase_kcal when gaining too slowly (0.00 kg/wk -> +150 kcal clamped)', () => {
  const weights = [
    ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
    ...makeWeekWeights('2026-12-07', [75.0, 75.0, 75.0, 75.0])
  ];
  const food = [
    ...makeWeekNutrition('2026-11-30', 6, 2600),
    ...makeWeekNutrition('2026-12-07', 6, 2600)
  ];
  const res = sandbox.computeWeeklySummaries(weights, food, defaultCfg);
  // (0.15 - 0.00) * 1100 = 165 -> clamped to 150 -> rounded to 150 -> 2750
  assert.equal(res[1].status, 'increase_kcal');
  assert.equal(res[1].recommended_calories, 2750);
});

test('increase_kcal rounds to nearest 25 kcal when under clamp', () => {
  const weights = [
    ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
    ...makeWeekWeights('2026-12-07', [75.08, 75.08, 75.08, 75.08])
  ];
  const food = makeWeekNutrition('2026-12-07', 5, 2600);
  const res = sandbox.computeWeeklySummaries(weights, food, defaultCfg);
  // (0.15 - 0.08) * 1100 = 77 -> nearest 25 = 75 -> 2675
  assert.equal(res[1].status, 'increase_kcal');
  assert.equal(res[1].recommended_calories, 2675);
});

test('decrease_kcal when gaining too fast (+0.35 kg/wk -> -150 kcal clamped)', () => {
  const weights = [
    ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
    ...makeWeekWeights('2026-12-07', [75.35, 75.35, 75.35, 75.35])
  ];
  const food = makeWeekNutrition('2026-12-07', 6, 2650);
  const res = sandbox.computeWeeklySummaries(weights, food, defaultCfg);
  // (0.15 - 0.35) * 1100 = -220 -> clamped to -150 -> 2450
  assert.equal(res[1].status, 'decrease_kcal');
  assert.equal(res[1].recommended_calories, 2450);
});

test('insufficient_data gate blocks adjustment when weigh-ins < 4', () => {
  const weights = [
    ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
    ...makeWeekWeights('2026-12-07', [75.5, 75.5, 75.5]) // only 3 weigh-ins
  ];
  const food = makeWeekNutrition('2026-12-07', 6, 2600);
  const res = sandbox.computeWeeklySummaries(weights, food, defaultCfg);
  assert.equal(res[1].weigh_ins, 3);
  assert.equal(res[1].status, 'insufficient_data');
  assert.equal(res[1].recommended_calories, 2600);
});

test('insufficient_data gate blocks adjustment when food days < 5', () => {
  const weights = [
    ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
    ...makeWeekWeights('2026-12-07', [75.5, 75.5, 75.5, 75.5])
  ];
  const food = makeWeekNutrition('2026-12-07', 4, 2600); // only 4 food days
  const res = sandbox.computeWeeklySummaries(weights, food, defaultCfg);
  assert.equal(res[1].food_days, 4);
  assert.equal(res[1].status, 'insufficient_data');
  assert.equal(res[1].recommended_calories, 2600);
});

test('non-consecutive week gap does not produce false delta', () => {
  const weights = [
    ...makeWeekWeights('2026-11-16', [75.0, 75.0, 75.0, 75.0]),
    ...makeWeekWeights('2026-12-07', [76.0, 76.0, 76.0, 76.0])
  ];
  const food = makeWeekNutrition('2026-12-07', 6, 2600);
  const res = sandbox.computeWeeklySummaries(weights, food, defaultCfg);
  assert.equal(res[1].weight_delta_kg, null);
  assert.equal(res[1].status, 'insufficient_data');
});

// 4. Withings measure decoding & deduplication
test('decodeWithingsValue decodes negative exponents accurately', () => {
  assert.equal(sandbox.decodeWithingsValue(76450, -3), 76.45);
  assert.equal(sandbox.decodeWithingsValue(148, -1), 14.8);
});

test('parseWithingsMeasureGroups extracts weight & fat_pct and picks earliest morning weigh-in per day', () => {
  const utcFmt = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);
  const morningTs = Math.floor(Date.parse('2026-12-14T07:15:00Z') / 1000);
  const eveningTs = Math.floor(Date.parse('2026-12-14T20:00:00Z') / 1000);

  const parsed = sandbox.parseWithingsMeasureGroups([
    {
      grpid: 202,
      category: 1,
      date: eveningTs,
      measures: [
        { type: 1, value: 77100, unit: -3 },
        { type: 6, value: 152, unit: -1 }
      ]
    },
    {
      grpid: 201,
      category: 1,
      date: morningTs,
      measures: [
        { type: 1, value: 76250, unit: -3 }
      ]
    },
    {
      grpid: 999,
      category: 2, // objective -> must be ignored
      date: morningTs,
      measures: [{ type: 1, value: 80000, unit: -3 }]
    }
  ], utcFmt);

  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].date, '2026-12-14');
  assert.equal(parsed[0].weight_kg, 76.25);
  assert.equal(parsed[0].fat_pct, 15.2); // merged from evening measurement since morning had none
  assert.equal(parsed[0].source, 'withings');
  assert.equal(parsed[0].external_id, 'withings_201');
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
