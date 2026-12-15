import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load Code.gs and Withings.gs into an isolated VM sandbox (exact Apps Script code)
const sandbox = {
  console,
  Math,
  Date,
  Object,
  Array,
  Number,
  String,
  Boolean,
  JSON,
  Error,
  isFinite,
  encodeURIComponent,
  SpreadsheetApp: {
    flush() {}
  },
  Utilities: {
    formatDate(date) {
      return new Date(date).toISOString().slice(0, 10);
    }
  }
};
vm.createContext(sandbox);

const codeSrc = fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8');
const withingsSrc = fs.readFileSync(path.join(__dirname, 'Withings.gs'), 'utf8');
vm.runInContext(codeSrc, sandbox, { filename: 'Code.gs' });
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

console.log('Running IronLedger Apps Script thin-bridge & Withings tests...\n');

// 1. Code.gs VM parse & thin-bridge surface verification
test('Code.gs & Withings.gs parse cleanly in VM and expose HTTP, sheet, and standalone Withings handlers', () => {
  const requiredFns = [
    'onOpen',
    'getSpreadsheet_',
    'doGet',
    'doPost',
    'buildBootstrapPayload_',
    'readWeightLog_',
    'readWeeklySummary_',
    'writeWeeklySummaryRows_',
    'handleWriteWeeklySummary_',
    'upsertWeightRows_',
    'handleLogWeight_',
    'handleUpdateConfig_',
    'handleApplyWeeklyAdjustment_',
    'handleSaveRoutines_',
    'handleDeleteNutrition_',
    'handleLogWorkoutSets_',
    'handleLogNutrition_',
    'buildWithingsAuthUrl_',
    'handleWithingsAuthWeb_',
    'installWithingsDailyTriggerCore_'
  ];
  for (const fn of requiredFns) {
    assert.equal(typeof sandbox[fn], 'function', `Expected ${fn} to be a function`);
  }
});

test('appsscript.json grants full spreadsheets scope for standalone openById()', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'appsscript.json'), 'utf8'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/spreadsheets'));
  assert.equal(manifest.oauthScopes.includes('https://www.googleapis.com/auth/spreadsheets.currentonly'), false);
});

test('Zero bare SpreadsheetApp.getActiveSpreadsheet() calls outside getSpreadsheet_()', () => {
  const codeMatches = codeSrc.match(/SpreadsheetApp\.getActiveSpreadsheet\s*\(/g) || [];
  const withingsMatches = withingsSrc.match(/SpreadsheetApp\.getActiveSpreadsheet\s*\(/g) || [];
  assert.equal(codeMatches.length, 1, 'Code.gs should call getActiveSpreadsheet() only once inside getSpreadsheet_()');
  assert.equal(withingsMatches.length, 0, 'Withings.gs must use getSpreadsheet_() instead of getActiveSpreadsheet()');
});

test('Apps Script has zero lean-bulk math (LeanBulk.gs removed, no server-side recompute)', () => {
  assert.equal(fs.existsSync(path.join(__dirname, 'LeanBulk.gs')), false, 'LeanBulk.gs must be deleted');
  assert.equal(codeSrc.includes('computeWeeklySummaries'), false);
  assert.equal(codeSrc.includes('computeRolling7dAvg'), false);
  assert.equal(codeSrc.includes('recomputeWeeklySummarySheet'), false);
  assert.equal(withingsSrc.includes('recomputeWeeklySummarySheet'), false);
});

// 2. Withings measure decoding & deduplication
test('decodeWithingsValue decodes negative exponents accurately', () => {
  assert.equal(sandbox.decodeWithingsValue(76450, -3), 76.45);
  assert.equal(sandbox.decodeWithingsValue(148, -1), 14.8);
  assert.equal(sandbox.decodeWithingsValue(80, 0), 80);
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

test('parseWithingsMeasureGroups sorts multi-day records ascending and preserves morning fat_pct', () => {
  const utcFmt = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);
  const day2Morning = Math.floor(Date.parse('2026-12-15T06:30:00Z') / 1000);
  const day2Evening = Math.floor(Date.parse('2026-12-15T21:00:00Z') / 1000);
  const day1Morning = Math.floor(Date.parse('2026-12-13T07:00:00Z') / 1000);

  const parsed = sandbox.parseWithingsMeasureGroups([
    {
      grpid: 302,
      category: 1,
      date: day2Evening,
      measures: [
        { type: 1, value: 77000, unit: -3 },
        { type: 6, value: 160, unit: -1 }
      ]
    },
    {
      grpid: 301,
      category: 1,
      date: day2Morning,
      measures: [
        { type: 1, value: 76400, unit: -3 },
        { type: 6, value: 149, unit: -1 }
      ]
    },
    {
      grpid: 300,
      category: 1,
      date: day1Morning,
      measures: [{ type: 1, value: 76100, unit: -3 }]
    },
    {
      grpid: 303,
      category: 1,
      date: day1Morning,
      measures: [{ type: 6, value: 150, unit: -1 }] // fat only, no weight -> ignored
    }
  ], utcFmt);

  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].date, '2026-12-13');
  assert.equal(parsed[0].weight_kg, 76.1);
  assert.equal(parsed[0].fat_pct, null);
  assert.equal(parsed[1].date, '2026-12-15');
  assert.equal(parsed[1].weight_kg, 76.4);
  assert.equal(parsed[1].fat_pct, 14.9);
});

// 3. Critical Code.gs safety invariants
test('handleUpdateConfig_ never overwrites protected daily_protein_target (Config!B8)', () => {
  const writtenCells = [];
  const configRows = [
    ['key', 'value', 'notes'],
    ['daily_calories_target', 2600, ''],
    ['daily_protein_target', 152, 'formula in B8']
  ];
  const mockSs = {
    getSheetByName() {
      return {
        getDataRange: () => ({ getValues: () => configRows }),
        getRange: (row, col) => ({
          setValue(val) {
            writtenCells.push({ row, col, val });
            configRows[row - 1][col - 1] = val;
          }
        })
      };
    }
  };

  const res = sandbox.handleUpdateConfig_(mockSs, {
    daily_calories_target: 2700,
    daily_protein_target: 999
  });

  assert.deepEqual(Array.from(res.updatedKeys), ['daily_calories_target']);
  assert.equal(writtenCells.length, 1);
  assert.equal(writtenCells[0].row, 2);
  assert.equal(configRows[2][1], 152);
});

test('upsertWeightRows_ touches ONLY columns A:E (never col F) and sorts ascending by date', () => {
  const ops = [];
  const existingData = [
    ['2026-12-14', 76.4, 15.0, 'withings', 'withings_1']
  ];
  const mockSheet = {
    getLastRow: () => 2,
    getRange(row, col, numRows, numCols) {
      ops.push({ row, col, numRows, numCols });
      assert.equal(col, 1, 'Weight_Log range must start at col A');
      assert.equal(numCols, 5, 'Weight_Log range must span ONLY 5 columns (A:E), never F');
      return {
        getValues: () => existingData,
        clearContent() {},
        setValues(rows) {
          mockSheet._written = rows;
        }
      };
    }
  };
  const mockSs = { getSheetByName: () => mockSheet };

  const res = sandbox.upsertWeightRows_(mockSs, [
    { date: '2026-12-12', weight_kg: 76.1, fat_pct: 14.9, source: 'manual', external_id: '' }
  ]);

  assert.equal(res.inserted, 1);
  assert.equal(res.total, 2);
  assert.equal(mockSheet._written[0][0], '2026-12-12');
  assert.equal(mockSheet._written[1][0], '2026-12-14');
});

test('handleSaveRoutines_ formats column F as plain text (@) before writing values', () => {
  const callOrder = [];
  const mockSheet = {
    getLastRow: () => 1,
    getRange(row, col, numRows, numCols) {
      return {
        clearContent() { callOrder.push('clear'); },
        setNumberFormat(fmt) {
          assert.equal(col, 6);
          assert.equal(numCols, 1);
          assert.equal(fmt, '@');
          callOrder.push('format_col_F');
        },
        setValues(vals) {
          assert.equal(col, 1);
          assert.equal(numCols, 8);
          assert.equal(vals[0][5], '6-8');
          callOrder.push('setValues');
        }
      };
    }
  };
  const mockSs = { getSheetByName: () => mockSheet };

  sandbox.handleSaveRoutines_(mockSs, {
    routines: [{ routine_id: 'upper_a', routine_name: 'Upper A', exercise_name: 'Bench', target_reps: '6-8' }]
  });

  assert.deepEqual(callOrder, ['format_col_F', 'setValues']);
});

test('handleDeleteNutrition_ never deletes header row 1', () => {
  const deletedRows = [];
  const mockSheet = {
    getLastRow: () => 3,
    getRange: (row, col, numRows, numCols) => {
      assert.equal(row, 2);
      assert.equal(col, 1);
      assert.equal(numRows, 2);
      assert.equal(numCols, 1);
      return { getValues: () => [['meal_1'], ['meal_2']] };
    },
    deleteRow(rowIndex) {
      assert.ok(rowIndex >= 2, 'Must never delete row 1');
      deletedRows.push(rowIndex);
    }
  };
  const mockSs = { getSheetByName: () => mockSheet };

  const missing = sandbox.handleDeleteNutrition_(mockSs, { id: 'id' });
  assert.equal(missing.deleted, false);
  assert.deepEqual(deletedRows, []);

  const hit = sandbox.handleDeleteNutrition_(mockSs, { id: 'meal_1' });
  assert.equal(hit.deleted, true);
  assert.deepEqual(deletedRows, [2]);
});

test('writeWeeklySummaryRows_ replaces Weekly_Summary!A2:J and handleApplyWeeklyAdjustment_ persists both calories and summaries', () => {
  let summaryWritten = null;
  const configRows = [
    ['key', 'value', 'notes'],
    ['daily_calories_target', 2600, '']
  ];
  const mockSheets = {
    Config: {
      getDataRange: () => ({ getValues: () => configRows }),
      getRange: (row, col) => ({
        setValue(val) { configRows[row - 1][col - 1] = val; }
      })
    },
    Weekly_Summary: {
      getLastRow: () => 2,
      getRange(row, col, numRows, numCols) {
        assert.equal(row, 2);
        assert.equal(col, 1);
        assert.equal(numCols, 10);
        return {
          clearContent() {},
          setValues(rows) { summaryWritten = rows; }
        };
      }
    }
  };
  const mockSs = { getSheetByName: (name) => mockSheets[name] };

  const res = sandbox.handleApplyWeeklyAdjustment_(mockSs, {
    calories: 2725,
    weeklySummary: [{
      week_start: '2026-12-07',
      weigh_ins: 5,
      avg_weight_kg: 76.2,
      weight_delta_kg: 0.05,
      food_days: 6,
      avg_calories: 2590,
      avg_protein_g: 158.4,
      target_calories: 2725,
      recommended_calories: 2725,
      status: 'on_track'
    }]
  });

  assert.equal(res.daily_calories_target, 2725);
  assert.equal(res.weeklySummaryWritten, 1);
  assert.equal(configRows[1][1], 2725);
  assert.equal(summaryWritten.length, 1);
  assert.equal(summaryWritten[0][0], '2026-12-07');
  assert.equal(summaryWritten[0][9], 'on_track');
});

test('handleLogWeight_ writes Weight_Log!A:E and persists optional payload.weeklySummary', () => {
  let summaryWritten = null;
  const weightRows = [['date', 'weight_kg', 'fat_pct', 'source', 'external_id', 'rolling_7d_avg']];
  const configRows = [['key', 'value', 'notes'], ['daily_calories_target', 2600, '']];
  const mockSheets = {
    Config: {
      getDataRange: () => ({ getValues: () => configRows })
    },
    Weight_Log: {
      getLastRow: () => 1,
      getDataRange: () => ({ getValues: () => weightRows }),
      getRange(row, col, numRows, numCols) {
        assert.equal(col, 1);
        assert.equal(numCols, 5);
        return {
          getValues: () => [],
          clearContent() {},
          setValues(rows) {
            rows.forEach((r) => weightRows.push([...r, 76.5]));
          }
        };
      }
    },
    Weekly_Summary: {
      getLastRow: () => 1,
      getRange(row, col, numRows, numCols) {
        assert.equal(row, 2);
        assert.equal(col, 1);
        assert.equal(numCols, 10);
        return {
          clearContent() {},
          setValues(rows) { summaryWritten = rows; }
        };
      }
    }
  };
  const mockSs = { getSheetByName: (name) => mockSheets[name] };

  const res = sandbox.handleLogWeight_(mockSs, {
    date: '2026-12-15',
    weight_kg: 76.5,
    fat_pct: 14.8,
    weeklySummary: [{
      week_start: '2026-12-14',
      weigh_ins: 1,
      avg_weight_kg: 76.5,
      weight_delta_kg: null,
      food_days: 1,
      avg_calories: 2600,
      avg_protein_g: 155,
      target_calories: 2600,
      recommended_calories: 2600,
      status: 'insufficient_data'
    }]
  });

  assert.equal(res.upsert.inserted, 1);
  assert.equal(res.weeklySummaryWritten, 1);
  assert.equal(res.weightLog.length, 1);
  assert.equal(res.weightLog[0].rolling_7d_avg, 76.5);
  assert.equal(summaryWritten.length, 1);
  assert.equal(summaryWritten[0][3], '');
});

// 4. Standalone Apps Script & Web App Withings setup tests
test('getSpreadsheet_() uses active sheet when bound, falls back to trimmed SPREADSHEET_ID, and throws when missing', () => {
  const activeMock = { kind: 'active' };
  const openedIds = [];
  let propStore = {};

  sandbox.PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => (Object.prototype.hasOwnProperty.call(propStore, k) ? propStore[k] : null),
      setProperty: (k, v) => { propStore[k] = v; }
    })
  };

  // Case 1: container-bound
  sandbox.SpreadsheetApp = {
    flush() {},
    getActiveSpreadsheet: () => activeMock,
    openById: (id) => { openedIds.push(id); return { kind: 'opened', id }; }
  };
  assert.equal(sandbox.getSpreadsheet_(), activeMock);
  assert.equal(openedIds.length, 0);

  // Case 2: standalone with SPREADSHEET_ID (padded with whitespace)
  sandbox.SpreadsheetApp.getActiveSpreadsheet = () => null;
  propStore = { SPREADSHEET_ID: '  sheet_id_example_123  ' };
  const opened = sandbox.getSpreadsheet_();
  assert.equal(opened.kind, 'opened');
  assert.equal(opened.id, 'sheet_id_example_123');
  assert.deepEqual(openedIds, ['sheet_id_example_123']);

  // Case 3: standalone without SPREADSHEET_ID
  propStore = {};
  assert.throws(
    () => sandbox.getSpreadsheet_(),
    /Spreadsheet not linked\. Set SPREADSHEET_ID in Script Properties \(or bind this script to your Sheet\)\./
  );
});

test('buildWithingsAuthUrl_() persists CSRF state and builds Withings OAuth2 URL', () => {
  const propStore = {
    WITHINGS_CLIENT_ID: 'client_demo_id',
    WITHINGS_CLIENT_SECRET: 'client_demo_secret',
    WEB_APP_URL: 'https://script.google.com/macros/s/demo/exec'
  };
  sandbox.PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => (Object.prototype.hasOwnProperty.call(propStore, k) ? propStore[k] : null),
      setProperty: (k, v) => { propStore[k] = v; }
    })
  };
  sandbox.Utilities.getUuid = () => 'uuid-csrf-1234';

  const info = sandbox.buildWithingsAuthUrl_();
  assert.equal(propStore.WITHINGS_OAUTH_STATE, 'uuid-csrf-1234');
  assert.equal(info.redirectUri, 'https://script.google.com/macros/s/demo/exec?action=withings_callback');
  assert.ok(info.authUrl.startsWith('https://account.withings.com/oauth2_user/authorize2?'));
  assert.ok(info.authUrl.includes('client_id=client_demo_id'));
  assert.ok(info.authUrl.includes('state=uuid-csrf-1234'));
  assert.ok(info.authUrl.includes('scope=user.metrics'));
  assert.ok(info.authUrl.includes(encodeURIComponent(info.redirectUri)));
});

test('doGet(action=withings_auth) is token-gated and handleWithingsAuthWeb_() renders dark HTML without SpreadsheetApp.getUi()', () => {
  const propStore = {
    API_SECRET: 'il_test_secret',
    WITHINGS_CLIENT_ID: 'client_demo_id',
    WITHINGS_CLIENT_SECRET: 'client_demo_secret',
    WEB_APP_URL: 'https://script.google.com/macros/s/demo/exec'
  };
  sandbox.PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => (Object.prototype.hasOwnProperty.call(propStore, k) ? propStore[k] : null),
      setProperty: (k, v) => { propStore[k] = v; }
    })
  };
  sandbox.Utilities.getUuid = () => 'uuid-web-5678';
  sandbox.ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput: (text) => ({
      _text: text,
      setMimeType() { return this; }
    })
  };
  sandbox.HtmlService = {
    createHtmlOutput: (html) => ({
      _html: html,
      _title: '',
      setTitle(t) { this._title = t; return this; }
    })
  };

  // Unauthorized request must fail
  const unauthRes = sandbox.doGet({ parameter: { action: 'withings_auth', token: 'wrong' } });
  const unauthJson = JSON.parse(unauthRes._text);
  assert.equal(unauthJson.ok, false);
  assert.match(unauthJson.error, /Unauthorized/);

  // Authorized request renders HTML page with Authorize Withings button and redirectUri
  const authHtml = sandbox.doGet({ parameter: { action: 'withings_auth', token: 'il_test_secret' } });
  assert.ok(authHtml._html.includes('Authorize Withings'));
  assert.ok(authHtml._html.includes('https://script.google.com/macros/s/demo/exec?action=withings_callback'));
  assert.ok(authHtml._html.includes('#0b0f17'));

  // Missing credentials renders clear setup message instead of crashing
  delete propStore.WITHINGS_CLIENT_ID;
  const missingHtml = sandbox.handleWithingsAuthWeb_();
  assert.ok(missingHtml._html.includes('WITHINGS_CLIENT_ID'));
  assert.ok(missingHtml._html.includes('WITHINGS_CLIENT_SECRET'));
  assert.ok(missingHtml._html.includes('WEB_APP_URL'));
});

test('installWithingsDailyTriggerCore_() and doPost(install_withings_trigger) replace trigger without SpreadsheetApp.getUi()', () => {
  const deleted = [];
  const created = [];
  const existingTriggers = [
    { id: 't1', getHandlerFunction: () => 'scheduledDailyWithingsSync' },
    { id: 't2', getHandlerFunction: () => 'someOtherTrigger' }
  ];

  sandbox.ScriptApp = {
    getProjectTriggers: () => existingTriggers,
    deleteTrigger: (t) => deleted.push(t.id),
    newTrigger: (fnName) => {
      const cfg = { fnName };
      const builder = {
        timeBased() { cfg.timeBased = true; return builder; },
        everyDays(n) { cfg.everyDays = n; return builder; },
        atHour(h) { cfg.atHour = h; return builder; },
        inTimezone(tz) { cfg.inTimezone = tz; return builder; },
        create() { created.push(cfg); return cfg; }
      };
      return builder;
    }
  };
  sandbox.PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => (k === 'API_SECRET' ? 'il_test_secret' : k === 'SPREADSHEET_ID' ? 'sheet_abc' : null)
    })
  };
  sandbox.SpreadsheetApp = {
    flush() {},
    getActiveSpreadsheet: () => null,
    openById: (id) => ({ id })
  };
  sandbox.LockService = {
    getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
  };
  sandbox.ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput: (text) => ({
      _text: text,
      setMimeType() { return this; }
    })
  };

  const postRes = sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'install_withings_trigger',
        payload: {},
        token: 'il_test_secret'
      })
    }
  });
  const parsed = JSON.parse(postRes._text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.action, 'install_withings_trigger');
  assert.deepEqual(parsed.result, { installed: true, hour: 10, timezone: 'Europe/Berlin' });
  assert.deepEqual(deleted, ['t1']);
  assert.equal(created.length, 1);
  assert.deepEqual(created[0], {
    fnName: 'scheduledDailyWithingsSync',
    timeBased: true,
    everyDays: 1,
    atHour: 10,
    inTimezone: 'Europe/Berlin'
  });
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
