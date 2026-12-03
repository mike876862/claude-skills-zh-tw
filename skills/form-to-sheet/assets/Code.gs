/**
 * 網站表單 → Google 試算表｜收單程式（form-to-sheet）
 *
 * 用法（細節看 SKILL.md）：
 *   1. 在要收資料的 Google 試算表開「擴充功能 → Apps Script」，把這整份貼上去，蓋掉原本內容。
 *   2. 只改下面 CONFIG 這一段。
 *   3. 上方函式選 setup，按「執行」一次（會跳授權）。
 *   4. 部署成「網頁應用程式」：執行身分＝我、誰可以存取＝所有人。
 *
 * 這份程式沒有任何密碼或金鑰。/exec 網址本來就是公開的收件口，可以放在網頁裡。
 */
var CONFIG = {
  // 資料要寫進哪一個分頁（沒有會自動建立）
  SHEET_NAME: '表單回覆',

  // 要收的欄位。key 必須和表單每一格的 name 一模一樣；label 會變成試算表的欄位標題。
  // type: 'email' 會檢查 Email 格式；max 是字數上限。
  // 五個欄位都是必填。漏填時由誰來擋，見下面 REJECT_INCOMPLETE 的說明。
  FIELDS: [
    { key: 'name',    label: '姓名',     required: true, max: 50 },
    { key: 'phone',   label: '電話',     required: true, max: 30 },
    { key: 'company', label: '公司名稱', required: true, max: 100 },
    { key: 'title',   label: '職稱',     required: true, max: 50 },
    { key: 'email',   label: 'Email',    required: true, max: 254, type: 'email' }
  ],

  // 想擋重複就填一個 key（例如 'email'）：同一個值只留第一筆。不擋就留空字串。
  UNIQUE_KEY: '',

  // 只有備案（embed-nojs.html）會用到：送出後「繼續下一步」按鈕要去的網址，必須 https:// 開頭。
  NEXT_URL: '',

  // 一天最多收幾筆，超過就暫停收件，避免被灌爆。
  DAILY_LIMIT: 1000,

  // 資料從哪裡送進來：
  //   'custom-html' ＝ OptimizePress 的 Custom HTML 整合（貼 assets/optimizepress-custom-html.html）
  //   'webhook'     ＝ 表單工具用 Webhook 直接送進來
  //   'embed'       ＝ 用這包附的表單（assets/embed.html 或 embed-nojs.html）
  // 'embed' 以外的來源，表單畫面不歸這包管，訪客看不到這裡的錯誤訊息，所以採「盡量收下」：
  // 字數超過就截斷、Email 格式奇怪也照收。
  FORM_SOURCE: 'custom-html',

  // 必填欄位漏填時，收件口要不要退件。（FORM_SOURCE 是 'embed' 時一律退件，不看這個設定。）
  //   false ＝漏填的那幾格留空、整筆照樣收下；只有 Email 是空的才不收。必填由表單那一邊去擋。
  //   true  ＝退件，訪客會看到「資料沒有送出，某某欄位還沒填」的頁面。
  // 只有在確認過「訪客送出後看得到收件口回的頁面」時才改成 true；
  // 否則訪客那邊照樣跳頁，資料卻沒存，等於無聲消失。判斷方法見 references/OptimizePress.md。
  REJECT_INCOMPLETE: false,

  // 接別的表單工具時用來看「對方實際送了什麼」：設成 true 並重新部署後，
  // 每一次進來的原始內容都會記在「收件紀錄（偵錯）」分頁。查完務必改回 false 再重新部署。
  DEBUG_LOG: false,

  TIMEZONE: 'Asia/Taipei'
};

var SYSTEM_HEADERS = ['送出時間', '來源頁面'];
var MAX_BODY_CHARS = 20000;
var BOOK_ID_KEY = 'FORM_TO_SHEET_BOOK_ID';
var HONEYPOT_KEY = 'hp_check';
var RESCUE_SUFFIX = '（待整理）';
var DEBUG_SHEET = '收件紀錄（偵錯）';
var DEBUG_BODY_CHARS = 2000;
var CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
var CONTROL_CHARS_ALL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;
var EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/* ---------- 第一次設定：在編輯器裡手動執行 ---------- */

/** 建立分頁與表頭，並記住這份試算表。改過 FIELDS 之後要再執行一次。 */
function setup() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book) {
    throw new Error('請從試算表的「擴充功能 → Apps Script」打開這份程式，再執行 setup。');
  }
  var headers = headers_();
  var sheet = book.getSheetByName(CONFIG.SHEET_NAME) || book.insertSheet(CONFIG.SHEET_NAME);
  var current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  var hasData = sheet.getLastRow() > 1;

  if (hasData && !isPrefix_(current, headers)) {
    throw new Error(
      '「' + CONFIG.SHEET_NAME + '」分頁已經有資料，而且表頭和現在的欄位對不上。' +
      '為了不讓舊資料錯位，請把 CONFIG.SHEET_NAME 換一個新名字再執行 setup（舊分頁會原封不動留著）。'
    );
  }
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#f1f3f4');
  sheet.setFrozenRows(1);
  PropertiesService.getScriptProperties().setProperty(BOOK_ID_KEY, book.getId());
  console.log('設定完成，資料會寫進：' + book.getUrl() + '（分頁：' + CONFIG.SHEET_NAME + '）');
  return book.getUrl();
}

/** 不經過網頁，直接寫一筆測試資料。用來分辨「是 Google 這邊壞了，還是網頁那邊壞了」。 */
function selfTest() {
  var sample = {};
  CONFIG.FIELDS.forEach(function (field) {
    sample[field.key] = field.type === 'email' ? 'selftest-' + Date.now() + '@example.com' : '【測試】' + field.label;
  });
  sample._page = 'selfTest';
  var output = doPost({ postData: { type: 'text/plain', contents: JSON.stringify(sample) } });
  console.log('selfTest 結果：' + output.getContent() + '（ok 為 true 的話，請到試算表把那一列測試資料刪掉）');
}

/* ---------- 網頁會打進來的兩個入口 ---------- */

/** 用瀏覽器直接打開 /exec 網址時的回應，用來確認收件口活著。 */
function doGet(e) {
  // 這個入口不收資料。有人用 GET 帶資料進來時只留偵錯紀錄，方便發現對方設錯了。
  if (e && e.queryString) debugLog_('GET', e, '沒有儲存：這個收件口只收 POST');
  return json_({ ok: true, service: 'form-to-sheet', ready: isReady_() });
}

/** setup 跑過、分頁還在、第一列標題和現在的欄位一致，才算準備好。 */
function isReady_() {
  try {
    var id = PropertiesService.getScriptProperties().getProperty(BOOK_ID_KEY);
    if (!id) return false;
    var main = SpreadsheetApp.openById(id).getSheetByName(CONFIG.SHEET_NAME);
    return !!main && headersMatch_(main, headers_());
  } catch (error) {
    console.error(error);
    return false;
  }
}

/** 表單送出時的入口。 */
function doPost(e) {
  var type = e && e.postData ? String(e.postData.type || '') : '';
  // 瀏覽器的一般表單送出（備案、或別的表單工具）回一個網頁；其餘回 JSON。
  var isFormPost = type.indexOf('application/x-www-form-urlencoded') === 0 ||
    type.indexOf('multipart/form-data') === 0;
  var lock = LockService.getScriptLock();
  var locked = false;
  var outcome = '';
  try {
    if (!e || !e.postData || typeof e.postData.contents !== 'string' ||
        e.postData.contents.length > MAX_BODY_CHARS) {
      throw fail_('INVALID_INPUT');
    }
    var data = validate_(unwrap_(parseBody_(e, isFormPost)));
    // 幾十個人同時送出時，沒有鎖會互相蓋掉。
    locked = lock.tryLock(20000);
    if (!locked) throw fail_('BUSY');
    save_(data);
    outcome = '已儲存';
    // 回應刻意不透露「這筆是不是重複」，否則外人可以拿 Email 來試探誰在名單裡。
    return isFormPost ? donePage_() : json_({ ok: true, saved: true });
  } catch (error) {
    var expected = !!(error && error.expected);
    if (!expected) console.error(error);
    var code = expected ? error.code : 'UNAVAILABLE';
    var field = expected ? error.field : '';
    outcome = '沒有儲存：' + code + (field ? '（欄位 ' + field + '）' : '');
    return isFormPost ? errorPage_(code, field) : json_({ ok: false, code: code, field: field });
  } finally {
    if (locked) lock.releaseLock();
    debugLog_('POST', e, outcome);
  }
}

/** 把送進來的內容讀成一個物件：JSON 優先，不是 JSON 就當成一般表單欄位。 */
function parseBody_(e, isFormPost) {
  if (!isFormPost) {
    try { return JSON.parse(e.postData.contents); } catch (parseError) { /* 不是 JSON，往下當表單欄位試 */ }
  }
  if (e.parameters && Object.keys(e.parameters).length > 0) return formParams_(e);
  throw fail_('INVALID_INPUT');
}

/** 有些表單工具會把欄位包在某一層裡（例如 { data: { email: … } }），這裡往下找一層。 */
function unwrap_(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  var keys = CONFIG.FIELDS.map(function (field) { return field.key; });
  var hasAny = function (candidate) {
    return keys.some(function (key) { return Object.prototype.hasOwnProperty.call(candidate, key); });
  };
  if (hasAny(raw)) return raw;
  var names = Object.keys(raw);
  for (var i = 0; i < names.length; i++) {
    var inner = raw[names[i]];
    if (inner && typeof inner === 'object' && !Array.isArray(inner) && hasAny(inner)) return inner;
  }
  return raw;
}

/* ---------- 檢查與寫入 ---------- */

function headers_() {
  return SYSTEM_HEADERS.concat(CONFIG.FIELDS.map(function (field) { return field.label; }));
}

function isPrefix_(current, headers) {
  for (var i = 0; i < current.length; i++) {
    var cell = String(current[i] == null ? '' : current[i]);
    if (cell && cell !== headers[i]) return false;
  }
  return true;
}

function fail_(code, field) {
  var error = new Error(code);
  error.code = code;
  error.field = field || '';
  error.expected = true;
  return error;
}

function clean_(value) {
  var text = String(value).replace(/\r\n?/g, '\n').trim();
  return typeof text.normalize === 'function' ? text.normalize('NFC') : text;
}

/** 以 = + - @ 開頭的內容前面補一個單引號，避免被試算表當成公式執行。 */
function textCell_(value) {
  var text = String(value == null ? '' : value);
  return /^[=+\-@\t\r\n]/.test(text) ? "'" + text : text;
}

function rawCell_(value) {
  return String(value == null ? '' : value).replace(/^'(?=[=+\-@\t\r\n])/, '');
}

function validate_(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw fail_('INVALID_INPUT');
  // 隱藏欄位是給機器人踩的，真人看不到、不會填。
  if (raw[HONEYPOT_KEY]) throw fail_('INVALID_INPUT');

  // 表單不是這包附的那一份時，訪客看不到這裡的錯誤訊息；退件等於資料無聲消失，所以盡量收下。
  var lenient = CONFIG.FORM_SOURCE !== 'embed';
  var rejectIncomplete = !lenient || CONFIG.REJECT_INCOMPLETE === true;
  var data = {};
  CONFIG.FIELDS.forEach(function (field) {
    var max = field.max || 500;
    var value = raw[field.key];
    if (value === undefined || value === null) value = '';
    // 別的表單工具可能把勾選、數字送成 true／123，而不是文字。
    if (typeof value === 'number' || typeof value === 'boolean') value = String(value);
    if (lenient && Array.isArray(value)) value = value.join('、');
    if (typeof value !== 'string') {
      if (!lenient) throw fail_('INVALID_INPUT', field.key);
      value = '';
    }
    value = clean_(value);
    if (CONTROL_CHARS.test(value)) {
      if (!lenient) throw fail_('INVALID_INPUT', field.key);
      value = value.replace(CONTROL_CHARS_ALL, '').trim();
    }
    if (!value) {
      // Email 是聯絡得上這個人的最低條件，任何情況下缺了都不收。
      if (field.required && (rejectIncomplete || field.type === 'email')) throw fail_('MISSING', field.key);
      data[field.key] = '';
      return;
    }
    if (value.length > max) {
      if (!lenient) throw fail_('TOO_LONG', field.key);
      value = value.slice(0, max);
    }
    if (field.type === 'email') {
      value = value.toLowerCase();
      if (!lenient && !EMAIL_PATTERN.test(value)) throw fail_('BAD_EMAIL', field.key);
    }
    data[field.key] = value;
  });

  // 每一格都是空的就不存，避免試算表出現整列空白。
  var hasContent = CONFIG.FIELDS.some(function (field) { return data[field.key] !== ''; });
  if (!hasContent) throw fail_('MISSING', CONFIG.FIELDS.length ? CONFIG.FIELDS[0].key : '');

  var page = typeof raw._page === 'string' ? clean_(raw._page).slice(0, 500) : '';
  data._page = CONTROL_CHARS.test(page) ? '' : page;
  return data;
}

function headersMatch_(sheet, headers) {
  var current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  for (var i = 0; i < headers.length; i++) {
    if (String(current[i] == null ? '' : current[i]) !== headers[i]) return false;
  }
  return true;
}

/**
 * 決定這一筆要寫進哪個分頁。
 * 正常寫進 SHEET_NAME。如果那個分頁被刪掉、第一列標題被改過，或改了 FIELDS 卻沒重跑 setup，
 * 就改寫進「SHEET_NAME（待整理）」：寧可換地方放，也不要把訪客的資料丟掉或寫錯欄。
 */
function targetSheet_(headers) {
  var id = PropertiesService.getScriptProperties().getProperty(BOOK_ID_KEY);
  if (!id) throw fail_('NOT_SET_UP');
  var book = SpreadsheetApp.openById(id);
  var main = book.getSheetByName(CONFIG.SHEET_NAME);
  if (main && headersMatch_(main, headers)) return main;

  var rescueName = CONFIG.SHEET_NAME + RESCUE_SUFFIX;
  var rescue = book.getSheetByName(rescueName);
  if (!rescue) {
    rescue = book.insertSheet(rescueName);
    rescue.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#fce8e6');
    rescue.setFrozenRows(1);
    return rescue;
  }
  if (!headersMatch_(rescue, headers)) throw fail_('NOT_SET_UP');
  return rescue;
}

function dayOf_(cell) {
  // 「送出時間」欄如果被改成日期格式，讀出來會是日期物件而不是文字。
  if (cell && typeof cell.getTime === 'function') return Utilities.formatDate(cell, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  return String(cell == null ? '' : cell).slice(0, 10);
}

/** 呼叫前必須已經拿到鎖。 */
function save_(data) {
  var headers = headers_();
  var width = headers.length;
  var sheet = targetSheet_(headers);
  var last = sheet.getLastRow();
  var rows = last > 1 ? sheet.getRange(2, 1, last - 1, width).getValues() : [];

  if (CONFIG.UNIQUE_KEY) {
    var keys = CONFIG.FIELDS.map(function (field) { return field.key; });
    var index = keys.indexOf(CONFIG.UNIQUE_KEY);
    var wanted = index >= 0 ? String(data[CONFIG.UNIQUE_KEY] || '').toLowerCase() : '';
    if (wanted) {
      var column = SYSTEM_HEADERS.length + index;
      var exists = rows.some(function (row) { return rawCell_(row[column]).toLowerCase() === wanted; });
      if (exists) return { duplicate: true };
    }
  }

  var now = new Date();
  var today = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  var todayCount = rows.filter(function (row) { return dayOf_(row[0]) === today; }).length;
  if (todayCount >= CONFIG.DAILY_LIMIT) throw fail_('RATE_LIMITED');

  var stamp = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
  var row = [stamp, textCell_(data._page)].concat(
    CONFIG.FIELDS.map(function (field) { return textCell_(data[field.key]); })
  );
  var next = last + 1;
  if (next > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 200);
  // 先設成純文字再寫入，電話開頭的 0 才不會被吃掉。
  sheet.getRange(next, 1, 1, width).setNumberFormat('@').setValues([row]);
  SpreadsheetApp.flush();
  return { duplicate: false };
}

/* ---------- 偵錯紀錄（CONFIG.DEBUG_LOG 為 true 才會動） ---------- */

function debugLog_(method, e, outcome) {
  if (!CONFIG.DEBUG_LOG) return;
  try {
    var id = PropertiesService.getScriptProperties().getProperty(BOOK_ID_KEY);
    if (!id) return;
    var book = SpreadsheetApp.openById(id);
    var sheet = book.getSheetByName(DEBUG_SHEET) || book.insertSheet(DEBUG_SHEET);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(['時間', '方式', '內容類型', '收到的原始內容（前 ' + DEBUG_BODY_CHARS + ' 字）', '處理結果']);
    }
    var hasBody = !!(e && e.postData);
    var type = hasBody ? String(e.postData.type || '') : '';
    var body = hasBody ? String(e.postData.contents || '') : String((e && e.queryString) || '');
    var stamp = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
    sheet.appendRow([stamp, method, textCell_(type), textCell_(body.slice(0, DEBUG_BODY_CHARS)), outcome]);
  } catch (error) {
    // 偵錯紀錄寫不進去，不能影響正常收件。
    console.error(error);
  }
}

/* ---------- 回應 ---------- */

function json_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 以下是「一般表單直接送到這裡」時用的（備案 embed-nojs.html、別的表單工具） ---------- */

function formParams_(e) {
  var raw = {};
  var all = e.parameters || {};
  Object.keys(all).forEach(function (key) {
    var value = all[key];
    raw[key] = Array.isArray(value) ? value.join('、') : String(value);
  });
  return raw;
}

function htmlEscape_(value) {
  return String(value).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function page_(title, message, linkUrl, linkText) {
  var link = linkUrl
    ? '<p><a target="_top" href="' + htmlEscape_(linkUrl) + '" style="display:inline-block;padding:12px 24px;' +
      'background:#1a73e8;color:#fff;border-radius:8px;text-decoration:none">' + htmlEscape_(linkText) + '</a></p>'
    : '';
  var html = '<div style="font-family:sans-serif;max-width:480px;margin:48px auto;padding:0 20px;' +
    'text-align:center;line-height:1.7"><h2>' + htmlEscape_(title) + '</h2><p>' + htmlEscape_(message) +
    '</p>' + link + '</div>';
  return HtmlService.createHtmlOutput(html).setTitle(title)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function donePage_() {
  var next = /^https:\/\//.test(CONFIG.NEXT_URL) ? CONFIG.NEXT_URL : '';
  var message = next ? '你的資料已經送出。' : '你的資料已經送出，可以關掉這個頁面了。';
  return page_('已收到', message, next, '繼續下一步');
}

function errorPage_(code, fieldKey) {
  var label = '';
  CONFIG.FIELDS.forEach(function (field) { if (field.key === fieldKey) label = field.label; });
  var messages = {
    MISSING: label ? '「' + label + '」還沒有填。' : '還有必填的欄位沒有填。',
    TOO_LONG: '有一格的字數太多了。',
    BAD_EMAIL: 'Email 格式看起來不對。',
    BUSY: '現在同時送出的人比較多。',
    RATE_LIMITED: '今天的收件量已滿。',
    NOT_SET_UP: '表單後台還沒設定好。'
  };
  var reason = messages[code] || '系統暫時有狀況。';
  return page_('資料沒有送出', reason + '請按瀏覽器的「上一頁」回去再送一次。', '', '');
}
