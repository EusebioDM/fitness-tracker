/**
 * IronLedger — Direct Withings OAuth2 v2 Integration (Google Apps Script)
 * Supports OAuth2 authorization, automatic token refresh, full historical backfill,
 * and scheduled daily sync at 10:00 Europe/Berlin.
 */

var WITHINGS_AUTH_URL = 'https://account.withings.com/oauth2_user/authorize2';
var WITHINGS_TOKEN_URL = 'https://wbsapi.withings.net/v2/oauth2';
var WITHINGS_MEASURE_URL = 'https://wbsapi.withings.net/measure';

/**
 * Decode a Withings measure value: actual = value * 10^unit.
 */
function decodeWithingsValue(value, unit) {
  return Math.round(Number(value) * Math.pow(10, Number(unit)) * 100) / 100;
}

/**
 * Parse Withings measuregrps payload into normalized daily weigh-in records.
 * Keeps the latest weigh-in per calendar day (in timezone Europe/Berlin or UTC offset helper).
 */
function parseWithingsMeasureGroups(measuregrps, formatDateFn) {
  var dateFormatter = formatDateFn || function (epochSec) {
    return Utilities.formatDate(new Date(epochSec * 1000), 'Europe/Berlin', 'yyyy-MM-dd');
  };

  var byDate = {};

  (measuregrps || []).forEach(function (grp) {
    if (!grp || !Array.isArray(grp.measures)) return;
    // category 1 = real measurement (ignore category 2 = user objective)
    if (grp.category && Number(grp.category) !== 1) return;

    var weightKg = null;
    var fatPct = null;

    grp.measures.forEach(function (m) {
      if (Number(m.type) === 1) {
        weightKg = decodeWithingsValue(m.value, m.unit);
      } else if (Number(m.type) === 6) {
        fatPct = decodeWithingsValue(m.value, m.unit);
      }
    });

    if (weightKg === null || !isFinite(weightKg) || weightKg <= 0) return;

    var ts = Number(grp.date);
    var dateStr = dateFormatter(ts);
    var existing = byDate[dateStr];

    // If multiple weigh-ins occur on the same day, keep the earliest morning weigh-in
    // (or merge fat_pct if one measurement had fat_pct and the other didn't).
    if (!existing) {
      byDate[dateStr] = {
        date: dateStr,
        weight_kg: weightKg,
        fat_pct: fatPct,
        source: 'withings',
        external_id: 'withings_' + String(grp.grpid),
        _ts: ts
      };
    } else if (ts < existing._ts) {
      byDate[dateStr] = {
        date: dateStr,
        weight_kg: weightKg,
        fat_pct: fatPct !== null ? fatPct : existing.fat_pct,
        source: 'withings',
        external_id: 'withings_' + String(grp.grpid),
        _ts: ts
      };
    } else if (existing.fat_pct === null && fatPct !== null) {
      existing.fat_pct = fatPct;
    }
  });

  return Object.keys(byDate)
    .sort()
    .map(function (d) {
      var rec = byDate[d];
      return {
        date: rec.date,
        weight_kg: rec.weight_kg,
        fat_pct: rec.fat_pct,
        source: rec.source,
        external_id: rec.external_id
      };
    });
}

/**
 * Get the deployed Web App redirect URI for Withings OAuth callback.
 */
function getWithingsRedirectUri_() {
  var props = PropertiesService.getScriptProperties();
  var customUrl = props.getProperty('WEB_APP_URL');
  var baseUrl = customUrl || ScriptApp.getService().getUrl();
  if (!baseUrl) {
    throw new Error('Deploy the Apps Script Web App first and save WEB_APP_URL in Script Properties.');
  }
  return baseUrl + '?action=withings_callback';
}

/**
 * Open a modal dialog in Google Sheets with the Withings OAuth2 authorization link.
 */
function startWithingsAuth() {
  var props = PropertiesService.getScriptProperties();
  var clientId = props.getProperty('WITHINGS_CLIENT_ID');
  var clientSecret = props.getProperty('WITHINGS_CLIENT_SECRET');
  if (!clientId || !clientSecret) {
    SpreadsheetApp.getUi().alert(
      'Missing Withings Credentials',
      'Set WITHINGS_CLIENT_ID, WITHINGS_CLIENT_SECRET, and WEB_APP_URL in Project Settings -> Script Properties first.',
      SpreadsheetApp.getUi().ButtonSet.OK
    );
    return;
  }

  var state = Utilities.getUuid();
  props.setProperty('WITHINGS_OAUTH_STATE', state);

  var redirectUri = getWithingsRedirectUri_();
  var authUrl = WITHINGS_AUTH_URL
    + '?response_type=code'
    + '&client_id=' + encodeURIComponent(clientId)
    + '&state=' + encodeURIComponent(state)
    + '&scope=' + encodeURIComponent('user.metrics')
    + '&redirect_uri=' + encodeURIComponent(redirectUri);

  var html = HtmlService.createHtmlOutput(
    '<div style="font-family:sans-serif;padding:12px;line-height:1.5;">'
    + '<p>Click below to authorize <b>IronLedger</b> to read weight & body fat from your Withings account:</p>'
    + '<p><a href="' + authUrl + '" target="_blank" style="display:inline-block;padding:10px 16px;background:#10b981;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">Authorize Withings</a></p>'
    + '<p style="font-size:12px;color:#666;">Callback URL configured:<br><code>' + redirectUri + '</code></p>'
    + '</div>'
  ).setWidth(460).setHeight(220);

  SpreadsheetApp.getUi().showModalDialog(html, 'Connect Withings Scale');
}

/**
 * Handle Withings OAuth2 redirect (?action=withings_callback&code=...&state=...).
 */
function handleWithingsCallback_(e) {
  var code = e.parameter.code;
  var state = e.parameter.state;
  var props = PropertiesService.getScriptProperties();
  var expectedState = props.getProperty('WITHINGS_OAUTH_STATE');

  if (!code || !state || state !== expectedState) {
    return HtmlService.createHtmlOutput(
      '<h3>Withings authorization failed</h3><p>Invalid or expired OAuth state parameter. Please start again from the Google Sheet menu.</p>'
    );
  }

  var clientId = props.getProperty('WITHINGS_CLIENT_ID');
  var clientSecret = props.getProperty('WITHINGS_CLIENT_SECRET');
  var redirectUri = getWithingsRedirectUri_();

  var resp = UrlFetchApp.fetch(WITHINGS_TOKEN_URL, {
    method: 'post',
    payload: {
      action: 'requesttoken',
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      code: code,
      redirect_uri: redirectUri
    },
    muteHttpExceptions: true
  });

  var json = JSON.parse(resp.getContentText());
  if (json.status !== 0 || !json.body || !json.body.access_token) {
    return HtmlService.createHtmlOutput(
      '<h3>Withings token exchange failed</h3><pre>' + resp.getContentText() + '</pre>'
    );
  }

  var body = json.body;
  var expiresAt = Date.now() + Number(body.expires_in || 10800) * 1000;
  props.setProperties({
    WITHINGS_ACCESS_TOKEN: body.access_token,
    WITHINGS_REFRESH_TOKEN: body.refresh_token,
    WITHINGS_EXPIRES_AT: String(expiresAt),
    WITHINGS_USER_ID: String(body.userid || '')
  });
  props.deleteProperty('WITHINGS_OAUTH_STATE');

  return HtmlService.createHtmlOutput(
    '<div style="font-family:sans-serif;padding:24px;max-width:480px;margin:0 auto;">'
    + '<h2 style="color:#10b981;">Withings Connected</h2>'
    + '<p>Tokens saved securely in Script Properties. You can close this tab and run <b>Backfill All Withings History</b> from your Google Sheet menu.</p>'
    + '</div>'
  );
}

/**
 * Retrieve a valid Withings access token, refreshing automatically when near expiry.
 */
function getValidWithingsAccessToken_() {
  var props = PropertiesService.getScriptProperties();
  var accessToken = props.getProperty('WITHINGS_ACCESS_TOKEN');
  var refreshToken = props.getProperty('WITHINGS_REFRESH_TOKEN');
  var expiresAt = Number(props.getProperty('WITHINGS_EXPIRES_AT') || 0);

  if (!refreshToken) {
    throw new Error('Withings is not connected yet. Run "Connect Withings" from the Google Sheet menu.');
  }

  // Refresh if within 5 minutes of expiry
  if (accessToken && Date.now() < expiresAt - 300000) {
    return accessToken;
  }

  var clientId = props.getProperty('WITHINGS_CLIENT_ID');
  var clientSecret = props.getProperty('WITHINGS_CLIENT_SECRET');
  var resp = UrlFetchApp.fetch(WITHINGS_TOKEN_URL, {
    method: 'post',
    payload: {
      action: 'requesttoken',
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken
    },
    muteHttpExceptions: true
  });

  var json = JSON.parse(resp.getContentText());
  if (json.status !== 0 || !json.body || !json.body.access_token) {
    throw new Error('Withings token refresh failed: ' + resp.getContentText());
  }

  var body = json.body;
  var newExpiresAt = Date.now() + Number(body.expires_in || 10800) * 1000;
  props.setProperties({
    WITHINGS_ACCESS_TOKEN: body.access_token,
    WITHINGS_REFRESH_TOKEN: body.refresh_token,
    WITHINGS_EXPIRES_AT: String(newExpiresAt)
  });

  return body.access_token;
}

/**
 * Sync measurements from Withings into Weight_Log!A:E (NEVER writes column F!).
 * @param {Object} opts - { backfill?: boolean }
 */
function syncWithingsMeasurements(opts) {
  var backfill = Boolean(opts && opts.backfill);
  var accessToken = getValidWithingsAccessToken_();
  var allGroups = [];
  var offset = 0;
  var hasMore = true;
  var pageGuard = 0;

  var startDateEpoch = backfill
    ? 0
    : Math.floor((Date.now() - 14 * 86400000) / 1000);

  while (hasMore && pageGuard < 30) {
    pageGuard++;
    var payload = {
      action: 'getmeas',
      meastypes: '1,6',
      category: '1'
    };
    if (startDateEpoch > 0) {
      payload.startdate = String(startDateEpoch);
    }
    if (offset > 0) {
      payload.offset = String(offset);
    }

    var resp = UrlFetchApp.fetch(WITHINGS_MEASURE_URL, {
      method: 'post',
      headers: { Authorization: 'Bearer ' + accessToken },
      payload: payload,
      muteHttpExceptions: true
    });

    var json = JSON.parse(resp.getContentText());
    if (json.status !== 0 || !json.body) {
      throw new Error('Withings getmeas error: ' + resp.getContentText());
    }

    if (Array.isArray(json.body.measuregrps)) {
      allGroups = allGroups.concat(json.body.measuregrps);
    }

    if (json.body.more && json.body.offset) {
      offset = Number(json.body.offset);
      hasMore = true;
    } else {
      hasMore = false;
    }
  }

  var parsed = parseWithingsMeasureGroups(allGroups);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var result = upsertWeightRows_(ss, parsed);
  recomputeWeeklySummarySheet();

  return {
    fetched_groups: allGroups.length,
    days_processed: parsed.length,
    inserted: result.inserted,
    updated: result.updated
  };
}

/**
 * Menu actions & scheduled daily trigger.
 */
function menuSyncWithingsRecent() {
  var res = syncWithingsMeasurements({ backfill: false });
  SpreadsheetApp.getUi().alert(
    'Withings Sync Complete',
    'Processed ' + res.days_processed + ' day(s): ' + res.inserted + ' new, ' + res.updated + ' updated.',
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}

function menuBackfillWithingsHistory() {
  var res = syncWithingsMeasurements({ backfill: true });
  SpreadsheetApp.getUi().alert(
    'Withings Backfill Complete',
    'Processed ' + res.days_processed + ' historical day(s): ' + res.inserted + ' new, ' + res.updated + ' updated.',
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}

function scheduledDailyWithingsSync() {
  syncWithingsMeasurements({ backfill: false });
}

function installWithingsDailyTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === 'scheduledDailyWithingsSync') {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger('scheduledDailyWithingsSync')
    .timeBased()
    .everyDays(1)
    .atHour(10)
    .inTimezone('Europe/Berlin')
    .create();

  SpreadsheetApp.getUi().alert(
    'Daily Trigger Installed',
    'Withings weight sync will now run automatically every day around 10:00 Europe/Berlin.',
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}
