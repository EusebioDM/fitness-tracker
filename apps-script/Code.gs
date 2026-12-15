/**
 * IronLedger — Google Sheets JSON API & Custom Menu (Google Apps Script)
 *
 * CORS Strategy:
 * Browser PWAs send POST with Content-Type: text/plain;charset=utf-8 and body
 * JSON.stringify({ action, payload, token }) so no CORS OPTIONS preflight occurs.
 */

var TIMEZONE = 'Europe/Berlin';
var PROTECTED_CONFIG_KEYS = { daily_protein_target: true };

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🏋️ Fitness Tracker')
    .addItem('Generate / Show API Secret', 'menuShowOrGenerateApiSecret')
    .addItem('Recompute Weekly Summary', 'menuRecomputeWeeklySummary')
    .addSeparator()
    .addItem('Connect Withings', 'startWithingsAuth')
    .addItem('Sync Recent Withings (14d)', 'menuSyncWithingsRecent')
    .addItem('Backfill All Withings History', 'menuBackfillWithingsHistory')
    .addItem('Install Daily Sync Trigger (10:00)', 'installWithingsDailyTrigger')
    .addToUi();
}

function menuShowOrGenerateApiSecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('API_SECRET');
  if (!secret) {
    secret = 'il_' + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('API_SECRET', secret);
  }
  SpreadsheetApp.getUi().alert(
    'IronLedger API Secret',
    'Paste this token into your PWA Settings tab:\n\n' + secret,
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}

function menuRecomputeWeeklySummary() {
  var summaries = recomputeWeeklySummarySheet();
  SpreadsheetApp.getUi().alert(
    'Weekly Summary Updated',
    'Computed ' + summaries.length + ' week(s).',
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}

/* ============================================================================
 * HTTP Entry Points (doGet / doPost)
 * ============================================================================ */

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function verifyToken_(token) {
  var expected = PropertiesService.getScriptProperties().getProperty('API_SECRET');
  if (!expected) {
    throw new Error('API_SECRET is not configured yet. Open your Sheet -> 🏋️ Fitness Tracker -> Generate / Show API Secret.');
  }
  if (!token || String(token) !== String(expected)) {
    throw new Error('Unauthorized: invalid API token');
  }
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'ping';

    // Withings OAuth redirect uses OAuth state check instead of API_SECRET
    if (action === 'withings_callback') {
      return handleWithingsCallback_(e);
    }

    verifyToken_(e && e.parameter ? e.parameter.token : '');

    if (action === 'ping') {
      return jsonResponse_({
        ok: true,
        service: 'ironledger',
        serverTime: new Date().toISOString()
      });
    }

    if (action === 'bootstrap') {
      return jsonResponse_(buildBootstrapPayload_());
    }

    return jsonResponse_({ ok: false, error: 'Unknown GET action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('Missing POST body');
    }
    var req = JSON.parse(e.postData.contents);
    verifyToken_(req.token);

    var action = String(req.action || '');
    var payload = req.payload || {};

    lock.waitLock(25000);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var result;

    switch (action) {
      case 'log_workout_sets':
        result = handleLogWorkoutSets_(ss, payload);
        break;
      case 'save_routines':
        result = handleSaveRoutines_(ss, payload);
        break;
      case 'log_nutrition':
        result = handleLogNutrition_(ss, payload);
        break;
      case 'delete_nutrition':
        result = handleDeleteNutrition_(ss, payload);
        break;
      case 'log_weight':
        result = handleLogWeight_(ss, payload);
        break;
      case 'update_config':
        result = handleUpdateConfig_(ss, payload);
        break;
      case 'sync_withings':
        result = syncWithingsMeasurements({ backfill: Boolean(payload.backfill) });
        break;
      case 'apply_weekly_adjustment':
        result = handleApplyWeeklyAdjustment_(ss, payload);
        break;
      default:
        throw new Error('Unknown POST action: ' + action);
    }

    return jsonResponse_({
      ok: true,
      action: action,
      result: result,
      serverTime: new Date().toISOString()
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/* ============================================================================
 * Sheet Readers
 * ============================================================================ */

function normalizeDateCell_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, 'yyyy-MM-dd');
  }
  var s = String(val).trim();
  var m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return m ? m[1] : s;
}

function normalizeTimeCell_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, 'HH:mm');
  }
  return String(val).trim();
}

function toNum_(val, fallback) {
  if (val === '' || val === null || val === undefined) return fallback;
  var cleaned = typeof val === 'string' ? val.replace(/,/g, '').trim() : val;
  var n = Number(cleaned);
  return isFinite(n) ? n : fallback;
}

function readConfigMap_(ss) {
  var sheet = ss.getSheetByName('Config');
  var values = sheet.getDataRange().getValues();
  var cfg = {};
  for (var i = 1; i < values.length; i++) {
    var key = String(values[i][0] || '').trim();
    if (!key) continue;
    var raw = values[i][1];
    if (key === 'goal_mode' || key === 'ag_chat_url') {
      cfg[key] = String(raw || '').trim();
    } else {
      cfg[key] = toNum_(raw, raw);
    }
  }
  return cfg;
}

function readRoutines_(ss) {
  var sheet = ss.getSheetByName('Routines');
  var values = sheet.getDataRange().getValues();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (!r[0] && !r[3]) continue;
    rows.push({
      routine_id: String(r[0] || '').trim(),
      routine_name: String(r[1] || '').trim(),
      exercise_order: toNum_(r[2], i),
      exercise_name: String(r[3] || '').trim(),
      target_sets: toNum_(r[4], 3),
      target_reps: String(r[5] || '8-10').trim(),
      target_rpe: toNum_(r[6], 8.0),
      rest_sec: toNum_(r[7], 120)
    });
  }
  return rows;
}

function readWorkoutLog_(ss) {
  var sheet = ss.getSheetByName('Workout_Log');
  var values = sheet.getDataRange().getValues();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (!r[0] && !r[5]) continue;
    rows.push({
      id: String(r[0] || ''),
      date: normalizeDateCell_(r[1]),
      timestamp: r[2] instanceof Date ? r[2].toISOString() : String(r[2] || ''),
      session_id: String(r[3] || ''),
      routine_name: String(r[4] || ''),
      exercise_name: String(r[5] || ''),
      set_num: toNum_(r[6], 1),
      weight_kg: toNum_(r[7], 0),
      reps: toNum_(r[8], 0),
      rpe: toNum_(r[9], 8.0),
      notes: String(r[10] || '')
    });
  }
  return rows;
}

function readNutritionLog_(ss) {
  var sheet = ss.getSheetByName('Nutrition_Log');
  var values = sheet.getDataRange().getValues();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (!r[0] && !r[3]) continue;
    rows.push({
      id: String(r[0] || ''),
      date: normalizeDateCell_(r[1]),
      time: normalizeTimeCell_(r[2]),
      meal_name: String(r[3] || ''),
      calories: toNum_(r[4], 0),
      protein_g: toNum_(r[5], 0),
      carbs_g: toNum_(r[6], 0),
      fat_g: toNum_(r[7], 0),
      source: String(r[8] || 'manual'),
      confidence: String(r[9] || 'medium'),
      notes: String(r[10] || '')
    });
  }
  return rows;
}

function readWeightLog_(ss) {
  var sheet = ss.getSheetByName('Weight_Log');
  var values = sheet.getDataRange().getValues();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    var dateStr = normalizeDateCell_(r[0]);
    var wt = toNum_(r[1], null);
    if (!dateStr || wt === null) continue;
    rows.push({
      date: dateStr,
      weight_kg: wt,
      fat_pct: toNum_(r[2], null),
      source: String(r[3] || 'manual'),
      external_id: String(r[4] || ''),
      rolling_7d_avg: toNum_(r[5], null)
    });
  }
  return computeRolling7dAvg(rows);
}

function buildLastExerciseSets_(workouts) {
  // Group sets by exercise_name -> latest session_id/date
  var byEx = {};
  workouts.forEach(function (w) {
    if (!w.exercise_name) return;
    if (!byEx[w.exercise_name]) byEx[w.exercise_name] = [];
    byEx[w.exercise_name].push(w);
  });

  var lastMap = {};
  Object.keys(byEx).forEach(function (ex) {
    var list = byEx[ex].sort(function (a, b) {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.timestamp || '').localeCompare(a.timestamp || '');
    });
    var latestSession = list[0].session_id || list[0].date;
    lastMap[ex] = list
      .filter(function (s) { return (s.session_id || s.date) === latestSession; })
      .sort(function (a, b) { return a.set_num - b.set_num; });
  });
  return lastMap;
}

function buildBootstrapPayload_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var todayStr = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
  var cutoffDate = Utilities.formatDate(new Date(Date.now() - 35 * 86400000), TIMEZONE, 'yyyy-MM-dd');

  var config = readConfigMap_(ss);
  var routines = readRoutines_(ss);
  var allWorkouts = readWorkoutLog_(ss);
  var allNutrition = readNutritionLog_(ss);
  var weightLog = readWeightLog_(ss);
  var weeklySummary = computeWeeklySummaries(weightLog, allNutrition, config);

  var recentWorkouts = allWorkouts.slice(-500);
  var lastExerciseSets = buildLastExerciseSets_(allWorkouts);
  var nutritionToday = allNutrition.filter(function (m) { return m.date === todayStr; });
  var nutritionRecent = allNutrition.filter(function (m) { return m.date >= cutoffDate; });

  return {
    ok: true,
    today: todayStr,
    config: config,
    routines: routines,
    recentWorkouts: recentWorkouts,
    lastExerciseSets: lastExerciseSets,
    nutritionToday: nutritionToday,
    nutritionRecent: nutritionRecent,
    weightLog: weightLog,
    weeklySummary: weeklySummary,
    serverTime: new Date().toISOString()
  };
}

/* ============================================================================
 * Sheet Writers (Mutation Handlers)
 * ============================================================================ */

function handleLogWorkoutSets_(ss, payload) {
  var sets = Array.isArray(payload.sets) ? payload.sets : [];
  if (sets.length === 0) return { appended: 0 };

  var sheet = ss.getSheetByName('Workout_Log');
  var existingIds = {};
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    ids.forEach(function (r) { if (r[0]) existingIds[String(r[0])] = true; });
  }

  var toAppend = [];
  sets.forEach(function (s) {
    var id = String(s.id || ('set_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)));
    if (existingIds[id]) return;
    existingIds[id] = true;
    toAppend.push([
      id,
      String(s.date || Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd')),
      String(s.timestamp || new Date().toISOString()),
      String(s.session_id || ''),
      String(s.routine_name || ''),
      String(s.exercise_name || ''),
      Number(s.set_num) || 1,
      Number(s.weight_kg) || 0,
      Number(s.reps) || 0,
      Number(s.rpe) || 8.0,
      String(s.notes || '')
    ]);
  });

  if (toAppend.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, 11).setValues(toAppend);
  }
  return { appended: toAppend.length };
}

function handleSaveRoutines_(ss, payload) {
  var rows = Array.isArray(payload.routines) ? payload.routines : [];
  var sheet = ss.getSheetByName('Routines');
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, 8).clearContent();
  }

  if (rows.length > 0) {
    var values = rows.map(function (r, idx) {
      return [
        String(r.routine_id || '').trim(),
        String(r.routine_name || '').trim(),
        Number(r.exercise_order) || (idx + 1),
        String(r.exercise_name || '').trim(),
        Number(r.target_sets) || 3,
        String(r.target_reps || '8-10').trim(),
        Number(r.target_rpe) || 8.0,
        Number(r.rest_sec) || 120
      ];
    });
    var range = sheet.getRange(2, 1, values.length, 8);
    // Keep target_reps formatted as plain text so "6-8" is never parsed as a date
    sheet.getRange(2, 6, values.length, 1).setNumberFormat('@');
    range.setValues(values);
  }
  return { saved: rows.length };
}

function handleLogNutrition_(ss, payload) {
  var sheet = ss.getSheetByName('Nutrition_Log');
  var id = String(payload.id || ('meal_' + Date.now()));

  // Idempotency check for offline queue retries
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === id) {
        return { appended: 0, duplicate: true, id: id };
      }
    }
  }

  var row = [
    id,
    String(payload.date || Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd')),
    String(payload.time || Utilities.formatDate(new Date(), TIMEZONE, 'HH:mm')),
    String(payload.meal_name || 'Meal'),
    Math.round(Number(payload.calories) || 0),
    Math.round((Number(payload.protein_g) || 0) * 10) / 10,
    Math.round((Number(payload.carbs_g) || 0) * 10) / 10,
    Math.round((Number(payload.fat_g) || 0) * 10) / 10,
    String(payload.source || 'manual'),
    String(payload.confidence || 'high'),
    String(payload.notes || '')
  ];

  sheet.getRange(sheet.getLastRow() + 1, 1, 1, 11).setValues([row]);
  return { appended: 1, id: id };
}

function handleDeleteNutrition_(ss, payload) {
  var targetId = String(payload.id || '');
  if (!targetId) throw new Error('Missing meal id');

  var sheet = ss.getSheetByName('Nutrition_Log');
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return { deleted: false };

  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === targetId) {
      sheet.deleteRow(i + 2); // never deletes row 1
      return { deleted: true, id: targetId };
    }
  }
  return { deleted: false, id: targetId };
}

/**
 * Upsert weight entries into Weight_Log!A:E ONLY (NEVER writes column F!).
 * Keeps rows sorted ascending by date so F1 BYROW and Config!B8 stay accurate.
 */
function upsertWeightRows_(ss, entries) {
  var sheet = ss.getSheetByName('Weight_Log');
  var lastRow = sheet.getLastRow();
  var existingByDate = {};

  if (lastRow > 1) {
    // Read ONLY columns A:E (5 columns)
    var existing = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
    existing.forEach(function (r) {
      var d = normalizeDateCell_(r[0]);
      var wt = toNum_(r[1], null);
      if (!d || wt === null) return;
      existingByDate[d] = [
        d,
        wt,
        r[2] === '' || r[2] === null ? '' : toNum_(r[2], ''),
        String(r[3] || 'manual'),
        String(r[4] || '')
      ];
    });
  }

  var inserted = 0;
  var updated = 0;

  (entries || []).forEach(function (e) {
    var d = normalizeDateCell_(e.date);
    var wt = toNum_(e.weight_kg, null);
    if (!d || wt === null) return;

    var prev = existingByDate[d];
    var fatVal = (e.fat_pct !== undefined && e.fat_pct !== null && e.fat_pct !== '')
      ? toNum_(e.fat_pct, '')
      : (prev ? prev[2] : '');

    if (prev) {
      updated++;
    } else {
      inserted++;
    }

    existingByDate[d] = [
      d,
      wt,
      fatVal,
      String(e.source || (prev ? prev[3] : 'manual')),
      String(e.external_id || (prev ? prev[4] : ''))
    ];
  });

  var sortedDates = Object.keys(existingByDate).sort();
  var outRows = sortedDates.map(function (d) { return existingByDate[d]; });

  // Clear old A2:E only (NEVER touch F:F!)
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, 5).clearContent();
  }
  if (outRows.length > 0) {
    sheet.getRange(2, 1, outRows.length, 5).setValues(outRows);
  }
  SpreadsheetApp.flush();

  return { inserted: inserted, updated: updated, total: outRows.length };
}

function handleLogWeight_(ss, payload) {
  var dateStr = normalizeDateCell_(payload.date) || Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
  var weightKg = toNum_(payload.weight_kg, null);
  if (weightKg === null || weightKg <= 0) throw new Error('Invalid weight_kg');

  var res = upsertWeightRows_(ss, [{
    date: dateStr,
    weight_kg: weightKg,
    fat_pct: payload.fat_pct,
    source: payload.source || 'manual',
    external_id: payload.external_id || ''
  }]);

  var summaries = recomputeWeeklySummarySheet();
  return {
    upsert: res,
    config: readConfigMap_(ss),
    weightLog: readWeightLog_(ss),
    weeklySummary: summaries
  };
}

function handleUpdateConfig_(ss, payload) {
  var updates = payload.updates || payload;
  var sheet = ss.getSheetByName('Config');
  var values = sheet.getDataRange().getValues();
  var updatedKeys = [];

  for (var i = 1; i < values.length; i++) {
    var key = String(values[i][0] || '').trim();
    if (!key || PROTECTED_CONFIG_KEYS[key]) continue; // Never overwrite B8 formula!
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      sheet.getRange(i + 1, 2).setValue(updates[key]);
      updatedKeys.push(key);
    }
  }
  SpreadsheetApp.flush();
  return {
    updatedKeys: updatedKeys,
    config: readConfigMap_(ss)
  };
}

function handleApplyWeeklyAdjustment_(ss, payload) {
  var summaries = recomputeWeeklySummarySheet();
  var latest = summaries.length > 0 ? summaries[summaries.length - 1] : null;
  var newKcal = toNum_(payload.calories, latest ? latest.recommended_calories : null);
  if (!newKcal || newKcal < 1200) throw new Error('Invalid calorie target');

  handleUpdateConfig_(ss, { daily_calories_target: Math.round(newKcal) });
  var updatedSummaries = recomputeWeeklySummarySheet();
  return {
    daily_calories_target: Math.round(newKcal),
    config: readConfigMap_(ss),
    weeklySummary: updatedSummaries
  };
}
