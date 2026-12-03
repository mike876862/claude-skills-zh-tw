// 執行方式：在 form-to-sheet 資料夾裡跑  node --test tests/code.test.mjs
// 這些測試只在自己電腦上跑，不會連到 Google。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { assetsDir, createHarness } from './harness.mjs';

const TEST_FIELDS = [
  { key: 'name', label: '姓名', required: true, max: 50 },
  { key: 'email', label: 'Email', required: true, max: 254, type: 'email' },
  { key: 'phone', label: '電話', required: false, max: 30 },
  { key: 'note', label: '想說的話', required: false, max: 1000 }
];
const valid = { name: '王小明', email: 'Ming@Example.com', phone: '0912345678', note: '想了解課程', _page: 'https://example.com/form' };

// 邏輯測試固定用上面這組欄位，所以之後把 Code.gs 的欄位改成別的，這些測試照樣能跑。
function ready(options) {
  const api = createHarness(options);
  api.setConfig({ SHEET_NAME: '表單回覆', FIELDS: TEST_FIELDS, UNIQUE_KEY: '', NEXT_URL: '', DAILY_LIMIT: 1000, DEBUG_LOG: false, FORM_SOURCE: 'embed' });
  api.setup();
  return api;
}

test('setup 建立分頁與表頭，收件口回報 ready', () => {
  const api = createHarness();
  api.setConfig({ SHEET_NAME: '表單回覆', FIELDS: TEST_FIELDS, DEBUG_LOG: false, FORM_SOURCE: 'embed' });
  assert.equal(api.get().ready, false);
  api.setup();
  assert.deepEqual(api.rows()[0], ['送出時間', '來源頁面', '姓名', 'Email', '電話', '想說的話']);
  assert.deepEqual(api.get(), { ok: true, service: 'form-to-sheet', ready: true });
});

test('有效的資料會寫成一列，欄位順序正確，鎖有放開', () => {
  const api = ready();
  assert.deepEqual(api.post(valid), { ok: true, saved: true });
  const rows = api.rows();
  assert.equal(rows.length, 2);
  assert.match(rows[1][0], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.deepEqual(rows[1].slice(1), ['https://example.com/form', '王小明', 'ming@example.com', '0912345678', '想了解課程']);
  assert.deepEqual(api.calls, ['lock', 'flush', 'unlock']);
});

test('寫入前先設成純文字，電話開頭的 0 保持是字串', () => {
  const api = ready();
  api.post(valid);
  assert.deepEqual(api.formats(), [{ row: 2, format: '@' }]);
  assert.equal(typeof api.rows()[1][4], 'string');
  assert.equal(api.rows()[1][4], '0912345678');
});

test('像公式的內容前面會補單引號，不會被試算表執行', () => {
  const api = ready();
  api.post({ ...valid, name: '=HYPERLINK("http://bad","x")', phone: '+886912345678', note: '@everyone' });
  const row = api.rows()[1];
  assert.equal(row[2], '\'=HYPERLINK("http://bad","x")');
  assert.equal(row[4], "'+886912345678");
  assert.equal(row[5], "'@everyone");
});

test('必填沒填、Email 格式錯、字數太多：都不寫入，並指出是哪一格', () => {
  const api = ready();
  assert.deepEqual(api.post({ ...valid, name: '   ' }), { ok: false, code: 'MISSING', field: 'name' });
  assert.deepEqual(api.post({ ...valid, email: 'not-an-email' }), { ok: false, code: 'BAD_EMAIL', field: 'email' });
  assert.deepEqual(api.post({ ...valid, note: 'x'.repeat(1001) }), { ok: false, code: 'TOO_LONG', field: 'note' });
  assert.deepEqual(api.post({ ...valid, phone: ['0912', '345678'] }), { ok: false, code: 'INVALID_INPUT', field: 'phone' });
  assert.equal(api.rows().length, 1);
  assert.ok(!api.calls.includes('lock'));
});

test('選填欄位可以不帶；多餘的欄位會被忽略', () => {
  const api = ready();
  assert.equal(api.post({ name: '小美', email: 'mei@example.com', extra: '不該出現' }).ok, true);
  assert.deepEqual(api.rows()[1].slice(1), ['', '小美', 'mei@example.com', '', '']);
});

test('壞掉的內容、太大的內容、踩到隱藏欄位：一律拒收', () => {
  const api = ready();
  assert.equal(api.post('{不是 JSON').code, 'INVALID_INPUT');
  assert.equal(api.post('[1,2,3]').code, 'INVALID_INPUT');
  assert.equal(api.post({ ...valid, note: 'x'.repeat(25000) }).code, 'INVALID_INPUT');
  assert.equal(api.post({ ...valid, hp_check: 'bot' }).code, 'INVALID_INPUT');
  assert.equal(JSON.parse(api.postEvent(undefined).getContent()).code, 'INVALID_INPUT');
  assert.equal(api.rows().length, 1);
});

test('還沒跑 setup 就送出：回報 NOT_SET_UP，鎖有放開', () => {
  const api = createHarness();
  api.setConfig({ SHEET_NAME: '表單回覆', FIELDS: TEST_FIELDS, DEBUG_LOG: false, FORM_SOURCE: 'embed' });
  assert.deepEqual(api.post(valid), { ok: false, code: 'NOT_SET_UP', field: '' });
  assert.deepEqual(api.calls, ['lock', 'unlock']);
});

test('改了欄位卻沒重跑 setup：資料改存進「待整理」分頁，不會寫錯欄也不會掉', () => {
  const api = ready();
  api.setConfig({ FIELDS: [TEST_FIELDS[1], TEST_FIELDS[0]] });
  assert.equal(api.get().ready, false);
  assert.deepEqual(api.post(valid), { ok: true, saved: true });
  assert.equal(api.rows('表單回覆').length, 1);
  const rescue = api.rows('表單回覆（待整理）');
  assert.deepEqual(rescue[0], ['送出時間', '來源頁面', 'Email', '姓名']);
  assert.deepEqual(rescue[1].slice(1), ['https://example.com/form', 'ming@example.com', '王小明']);
  assert.equal(api.post({ ...valid, email: 'second@example.com' }).ok, true);
  assert.equal(api.rows('表單回覆（待整理）').length, 3);
});

test('第一列標題被改掉、或分頁被刪掉：照樣收，改存進「待整理」分頁', () => {
  const renamed = ready();
  renamed.post(valid);
  renamed.rows()[0][2] = '名字';
  assert.equal(renamed.get().ready, false);
  assert.equal(renamed.post({ ...valid, email: 'b@example.com' }).ok, true);
  assert.equal(renamed.rows('表單回覆').length, 2);
  assert.equal(renamed.rows('表單回覆（待整理）')[1][3], 'b@example.com');

  const deleted = ready();
  deleted.dropSheet('表單回覆');
  assert.equal(deleted.get().ready, false);
  assert.equal(deleted.post(valid).ok, true);
  assert.equal(deleted.rows('表單回覆（待整理）').length, 2);
  deleted.setup();
  assert.equal(deleted.get().ready, true);
  assert.equal(deleted.post({ ...valid, email: 'c@example.com' }).ok, true);
  assert.equal(deleted.rows('表單回覆').length, 2);
});

test('連「待整理」分頁的標題也對不上時才拒收', () => {
  const api = ready();
  api.rows()[0][2] = '名字';
  api.post(valid);
  api.rows('表單回覆（待整理）')[0][2] = '亂改';
  assert.deepEqual(api.post(valid), { ok: false, code: 'NOT_SET_UP', field: '' });
  assert.equal(api.calls.at(-1), 'unlock');
});

test('setup 可以重複執行；在最後面加欄位可以，打亂已有資料的欄位會被擋下', () => {
  const api = ready();
  api.post(valid);
  api.setup();
  assert.equal(api.rows().length, 2);

  const extra = { key: 'city', label: '居住地', required: false, max: 20 };
  api.setConfig({ FIELDS: [...TEST_FIELDS, extra] });
  api.setup();
  assert.equal(api.rows()[0][6], '居住地');
  assert.equal(api.post({ ...valid, city: '台北' }).ok, true);
  assert.equal(api.rows()[2][6], '台北');

  api.setConfig({ FIELDS: [TEST_FIELDS[1], TEST_FIELDS[0]] });
  assert.throws(() => api.setup(), /表頭和現在的欄位對不上/);
  assert.equal(api.rows()[0][2], '姓名');
});

test('不是從試算表打開的程式，setup 會講清楚怎麼做', () => {
  const api = createHarness({ bound: false });
  assert.throws(() => api.setup(), /擴充功能/);
});

test('設定 UNIQUE_KEY 後，同一個 Email 只留第一筆，訪客仍然算成功', () => {
  const api = ready();
  api.setConfig({ UNIQUE_KEY: 'email' });
  assert.equal(api.post(valid).ok, true);
  // 回應和第一次一模一樣：不能讓外人從回應看出這個 Email 在不在名單裡。
  assert.deepEqual(api.post({ ...valid, name: '另一個名字', email: 'MING@example.com' }), { ok: true, saved: true });
  assert.equal(api.rows().length, 2);
  assert.equal(api.post({ ...valid, email: 'other@example.com' }).ok, true);
  assert.equal(api.rows().length, 3);
});

test('搶不到鎖回報 BUSY；超過每日上限回報 RATE_LIMITED', () => {
  const busy = ready({ lockAvailable: false });
  assert.equal(busy.post(valid).code, 'BUSY');
  assert.equal(busy.rows().length, 1);
  assert.ok(!busy.calls.includes('unlock'));

  const limited = ready({ clock: () => new Date('2026-11-11T04:00:00Z') });
  limited.setConfig({ DAILY_LIMIT: 2 });
  assert.equal(limited.post(valid).ok, true);
  assert.equal(limited.post(valid).ok, true);
  assert.equal(limited.post(valid).code, 'RATE_LIMITED');
  assert.equal(limited.rows().length, 3);
  assert.equal(limited.rows()[1][0], '2026-11-11 12:00:00');

  // 「送出時間」欄被改成日期格式時，讀出來是日期物件，上限照樣要算得到。
  const dated = ready({ clock: () => new Date('2026-11-11T04:00:00Z') });
  dated.setConfig({ DAILY_LIMIT: 1 });
  dated.post(valid);
  dated.rows()[1][0] = new Date('2026-11-11T04:00:00Z');
  assert.equal(dated.post(valid).code, 'RATE_LIMITED');
});

test('selfTest 會真的寫進一筆測試資料', () => {
  const api = ready();
  api.selfTest();
  assert.equal(api.rows().length, 2);
  assert.equal(api.rows()[1][2], '【測試】姓名');
});

test('備案（表單直接送到 Google）：寫入後回一個有「繼續下一步」的頁面', () => {
  const api = ready();
  api.setConfig({ NEXT_URL: 'https://example.com/thanks?a=1&b=2' });
  const done = api.postForm({ name: '王小明', email: 'ming@example.com', phone: '0912345678', note: '', hp_check: '' });
  assert.equal(done.kind, 'html');
  assert.match(done.getContent(), /已收到/);
  assert.match(done.getContent(), /target="_top" href="https:\/\/example\.com\/thanks\?a=1&amp;b=2"/);
  assert.deepEqual(api.rows()[1].slice(1), ['', '王小明', 'ming@example.com', '0912345678', '']);

  const failed = api.postForm({ name: '', email: 'ming@example.com' });
  assert.match(failed.getContent(), /資料沒有送出/);
  assert.equal(api.rows().length, 2);

  api.setConfig({ NEXT_URL: 'javascript:alert(1)' });
  const noLink = api.postForm({ name: '小美', email: 'mei@example.com' }).getContent();
  assert.doesNotMatch(noLink, /href=/);
  assert.match(noLink, /可以關掉這個頁面了/);
});

/* ---------- 別的表單工具直接送進來（例如 OptimizePress 的 Webhook） ---------- */

const WEBHOOK_FIELDS = [
  { key: 'email', label: 'Email', required: true, max: 254, type: 'email' },
  { key: 'first_name', label: '名字', required: false, max: 50 },
  { key: 'last_name', label: '姓氏', required: false, max: 50 },
  { key: 'gdpr_confirmed', label: '同意聯繫', required: false, max: 10 }
];

function webhookReady(extra = {}) {
  const api = createHarness();
  api.setConfig({ SHEET_NAME: '表單回覆', FIELDS: WEBHOOK_FIELDS, UNIQUE_KEY: '', DAILY_LIMIT: 1000, FORM_SOURCE: 'webhook', DEBUG_LOG: false, REJECT_INCOMPLETE: false, ...extra });
  api.setup();
  return api;
}

test('Webhook 送 JSON：沒有隱藏欄位、沒有來源頁面也照收；true 這類值會轉成文字', () => {
  const api = webhookReady();
  const event = { postData: { type: 'application/json; charset=utf-8', contents: JSON.stringify({ email: 'Lead@Example.com', first_name: '小明', last_name: '王', gdpr_confirmed: true, something_else: 'x' }) } };
  assert.deepEqual(JSON.parse(api.postEvent(event).getContent()), { ok: true, saved: true });
  assert.deepEqual(api.rows()[1].slice(1), ['', 'lead@example.com', '小明', '王', 'true']);
});

test('Webhook 送一般表單格式、或把欄位包在一層裡：一樣收得到', () => {
  const api = webhookReady();
  assert.match(api.postForm({ email: 'a@example.com', first_name: '小美', gdpr_confirmed: 'yes' }).getContent(), /已收到/);
  assert.deepEqual(api.rows()[1].slice(1), ['', 'a@example.com', '小美', '', 'yes']);

  assert.equal(api.post({ event: 'optin', data: { email: 'b@example.com', first_name: '阿華' } }).ok, true);
  assert.deepEqual(api.rows()[2].slice(1), ['', 'b@example.com', '阿華', '', '']);

  // 內容類型沒標成表單、內容也不是 JSON，但欄位有被解析出來時，照樣收。
  const odd = { postData: { type: 'text/plain', contents: 'email=c%40example.com' }, parameters: { email: ['c@example.com'] } };
  assert.equal(JSON.parse(api.postEvent(odd).getContent()).ok, true);
  assert.equal(api.rows()[3][2], 'c@example.com');
});

test('欄位名稱對不上時回報缺哪一格，不會寫入', () => {
  const api = webhookReady();
  assert.deepEqual(api.post({ Email: 'x@example.com', firstName: '小明' }), { ok: false, code: 'MISSING', field: 'email' });
  assert.equal(api.rows().length, 1);
});

test('別的表單工具送來的資料盡量收下：太長就截斷、Email 格式怪也收、怪字元拿掉；只有必填是空的才不收', () => {
  const api = webhookReady();
  assert.equal(api.post({ email: 'not-an-email', first_name: 'x'.repeat(80), last_name: '王\u0007小明' }).ok, true);
  assert.deepEqual(api.rows()[1].slice(2), ['not-an-email', 'x'.repeat(50), '王小明', '']);
  assert.equal(api.post({ email: 'a@example.com', first_name: ['小', '明'], last_name: { nested: true } }).ok, true);
  assert.deepEqual(api.rows()[2].slice(2), ['a@example.com', '小、明', '', '']);
  assert.deepEqual(api.post({ email: '   ', first_name: '沒有信箱' }), { ok: false, code: 'MISSING', field: 'email' });
  assert.equal(api.rows().length, 3);
});

// 下面幾項固定用這組「五欄都必填、OptimizePress Custom HTML」的設定，之後把 Code.gs 改成別的也照樣能跑。
const LAYNA_FIELDS = [
  { key: 'name', label: '姓名', required: true, max: 50 },
  { key: 'phone', label: '電話', required: true, max: 30 },
  { key: 'company', label: '公司名稱', required: true, max: 100 },
  { key: 'title', label: '職稱', required: true, max: 50 },
  { key: 'email', label: 'Email', required: true, max: 254, type: 'email' }
];

function laynaReady(extra = {}) {
  const api = createHarness();
  api.setConfig({ SHEET_NAME: '表單回覆', FIELDS: LAYNA_FIELDS, UNIQUE_KEY: '', NEXT_URL: '', DAILY_LIMIT: 1000, DEBUG_LOG: false, FORM_SOURCE: 'custom-html', REJECT_INCOMPLETE: false, ...extra });
  api.setup();
  return api;
}

test('五欄必填的設定：五個欄位用一般表單格式送進來，依序寫成一列', () => {
  const api = laynaReady({ NEXT_URL: 'https://example.com/next' });
  const done = api.postForm({ name: '王小明', phone: '0912345678', company: '測試股份有限公司', title: '經理', email: 'Ming@Example.com' });
  assert.match(done.getContent(), /已收到/);
  assert.match(done.getContent(), /href="https:\/\/example\.com\/next"/);
  assert.deepEqual(api.rows()[0], ['送出時間', '來源頁面', '姓名', '電話', '公司名稱', '職稱', 'Email']);
  assert.deepEqual(api.rows()[1].slice(1), ['', '王小明', '0912345678', '測試股份有限公司', '經理', 'ming@example.com']);
});

test('五欄必填的設定，漏填必填欄位：預設照樣收下（漏的留空），只有缺 Email 不收', () => {
  const api = laynaReady();
  assert.match(api.postForm({ name: '只留姓名和信箱', email: 'only@example.com' }).getContent(), /已收到/);
  assert.deepEqual(api.rows()[1].slice(2), ['只留姓名和信箱', '', '', '', 'only@example.com']);
  const noEmail = api.postForm({ name: '沒有信箱', phone: '0912345678', company: '某公司', title: '經理' }).getContent();
  assert.match(noEmail, /資料沒有送出/);
  assert.match(noEmail, /「Email」還沒有填/);
  assert.match(api.postForm({ name: '', phone: '', company: '', title: '', email: '' }).getContent(), /資料沒有送出/);
  assert.equal(api.rows().length, 2);
});

test('五欄必填的設定，REJECT_INCOMPLETE 改成 true：漏填就退件，頁面寫出是哪一格', () => {
  const api = laynaReady({ REJECT_INCOMPLETE: true });
  const page = api.postForm({ name: '王小明', email: 'ming@example.com', company: '某公司', title: '經理' }).getContent();
  assert.match(page, /資料沒有送出/);
  assert.match(page, /「電話」還沒有填/);
  assert.match(page, /上一頁/);
  assert.equal(api.rows().length, 1);
  assert.match(api.postForm({ name: '王小明', phone: '0912345678', company: '某公司', title: '經理', email: 'ming@example.com' }).getContent(), /已收到/);
  assert.equal(api.rows().length, 2);
});

test('五欄必填的設定搬到 embed.html 之後（FORM_SOURCE 是 embed）：漏填一律退件並指出欄位', () => {
  const api = laynaReady({ FORM_SOURCE: 'embed' });
  assert.deepEqual(api.post({ name: '王小明', phone: '0912345678', company: '某公司', email: 'ming@example.com' }), { ok: false, code: 'MISSING', field: 'title' });
  assert.equal(api.rows().length, 1);
});

test('DEBUG_LOG 關著不留紀錄；打開後成功、失敗、用 GET 送來的都記下原始內容', () => {
  const off = webhookReady();
  off.post({ email: 'a@example.com' });
  off.get({ queryString: 'email=a%40example.com', parameter: { email: 'a@example.com' } });
  assert.deepEqual(off.sheetNames(), ['表單回覆']);

  const api = webhookReady({ DEBUG_LOG: true });
  api.post({ email: 'a@example.com', first_name: '小明' });
  api.post({ Email: 'wrong-key@example.com' });
  api.get({ queryString: 'email=a%40example.com', parameter: { email: 'a@example.com' } });
  const log = api.rows('收件紀錄（偵錯）');
  assert.equal(log.length, 4);
  assert.deepEqual(log[0].slice(0, 3), ['時間', '方式', '內容類型']);
  assert.deepEqual([log[1][1], log[1][2], log[1][4]], ['POST', 'text/plain', '已儲存']);
  assert.match(log[1][3], /"first_name":"小明"/);
  assert.equal(log[2][4], '沒有儲存：MISSING（欄位 email）');
  assert.match(log[2][3], /wrong-key@example\.com/);
  assert.deepEqual([log[3][1], log[3][3]], ['GET', 'email=a%40example.com']);
  assert.equal(api.rows().length, 2);
  assert.equal(api.calls.filter(call => call === 'lock').length, api.calls.filter(call => call === 'unlock').length);
});

test('偵錯紀錄寫入失敗不影響正常收件', () => {
  const api = webhookReady({ DEBUG_LOG: true });
  api.run("debugLog_ = (function (original) { return function (method, e, outcome) { var keep = SpreadsheetApp.openById; SpreadsheetApp.openById = function () { throw new Error('boom'); }; try { original(method, e, outcome); } finally { SpreadsheetApp.openById = keep; } }; })(debugLog_);");
  assert.deepEqual(api.post({ email: 'a@example.com' }), { ok: true, saved: true });
  assert.equal(api.rows().length, 2);
});

/* ---------- 下面檢查「你現在的」Code.gs 和表單有沒有對上 ---------- */

function formNames(file) {
  const html = fs.readFileSync(path.join(assetsDir, file), 'utf8');
  const names = [...html.matchAll(/<(?:input|textarea|select)\b[^>]*\bname="([^"]+)"/g)].map(match => match[1]);
  return { html, names: [...new Set(names)].filter(name => name !== 'hp_check') };
}

// 只檢查「現在真的在用」的那一份表單：看 Code.gs 的 FORM_SOURCE。
const formSource = createHarness().config().FORM_SOURCE;
const usesEmbed = formSource === 'embed';

test('optimizepress-custom-html.html 的欄位和 Code.gs 的 FIELDS 完全對上，而且只用 input', { skip: formSource !== 'custom-html' && `FORM_SOURCE 是 ${formSource}，略過` }, () => {
  const keys = createHarness().config().FIELDS.map(field => field.key);
  const { html, names } = formNames('optimizepress-custom-html.html');
  assert.deepEqual([...names].sort(), [...keys].sort(), '貼給 OptimizePress 的表單，name 要和 CONFIG.FIELDS 的 key 一樣');
  assert.doesNotMatch(html, /hp_check/, '不要放 hp_check：OptimizePress 會把它當成一般欄位顯示給訪客');
  assert.doesNotMatch(html, /<(textarea|select|script|style)\b/i, '只用 <input>：官方文件寫的是掃 input 欄位，也不會執行 script');
  assert.match(html, /<input[^>]*type="email"[^>]*name="email"|<input[^>]*name="email"[^>]*type="email"/, 'OptimizePress 規定一定要有 Email 欄位');
  const action = (html.match(/<form[^>]*action="([^"]*)"/) || [])[1];
  assert.notEqual(action, undefined, '<form> 要有 action');
  if (/^https?:/.test(action)) assert.match(action, /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/, 'action 要是 https://script.google.com/macros/s/…/exec');
});

for (const file of ['embed.html', 'embed-nojs.html']) {
  test(`${file} 的欄位 name 和 Code.gs 的 FIELDS 完全對上`, { skip: !usesEmbed && `FORM_SOURCE 是 ${formSource}，略過` }, () => {
    const keys = createHarness().config().FIELDS.map(field => field.key);
    const { html, names } = formNames(file);
    assert.deepEqual([...names].sort(), [...keys].sort(), '表單的 name 和 CONFIG.FIELDS 的 key 必須一樣');
    assert.match(html, /name="hp_check"/, '防機器人的隱藏欄位不能拿掉');
  });
}

test('embed.html 沒有空行、沒有用 no-cors、按鈕預設鎖住', () => {
  const { html } = formNames('embed.html');
  assert.doesNotMatch(html.trimEnd(), /\r?\n[ \t]*\r?\n/, '貼進 WordPress 的這段不能有空行，否則可能被自動加上段落標籤而壞掉');
  assert.doesNotMatch(html, /mode\s*:\s*['"]no-cors/);
  assert.match(html, /<button class="fts-submit" type="submit" disabled>/);
  assert.match(html, /'Content-Type':'text\/plain;charset=UTF-8'/);
});

test('embed.html 填上去的收件網址與下一頁網址格式正確（還沒填的話略過）', () => {
  const { html } = formNames('embed.html');
  const endpoint = (html.match(/data-endpoint="([^"]*)"/) || [])[1];
  const next = (html.match(/data-next="([^"]*)"/) || [])[1];
  assert.notEqual(endpoint, undefined, '<form> 上的 data-endpoint 不能拿掉');
  assert.notEqual(next, undefined, '<form> 上的 data-next 不能拿掉');
  if (endpoint) assert.match(endpoint, /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/, '收件網址要是 https://script.google.com/macros/s/…/exec');
  if (next) assert.match(next, /^https:\/\/\S+$/, '下一頁要填 https:// 開頭的完整網址');
});

test('目前 Code.gs 的設定本身沒有明顯錯誤', () => {
  const config = createHarness().config();
  const keys = config.FIELDS.map(field => field.key);
  assert.ok(keys.length > 0, '至少要有一個欄位');
  assert.equal(new Set(keys).size, keys.length, 'key 不能重複');
  assert.equal(new Set(config.FIELDS.map(field => field.label)).size, keys.length, 'label 不能重複');
  keys.forEach(key => assert.match(key, /^[a-z][a-z0-9_]*$/, `key「${key}」請用小寫英文、數字、底線`));
  assert.ok(!keys.includes('hp_check') && !keys.includes('_page'), 'hp_check 和 _page 是保留名稱');
  if (config.UNIQUE_KEY) assert.ok(keys.includes(config.UNIQUE_KEY), 'UNIQUE_KEY 必須是 FIELDS 裡的某個 key');
  if (config.NEXT_URL) assert.match(config.NEXT_URL, /^https:\/\//, 'NEXT_URL 必須 https:// 開頭');
  assert.ok(['custom-html', 'webhook', 'embed'].includes(config.FORM_SOURCE), "FORM_SOURCE 只能是 'custom-html'、'webhook' 或 'embed'");
  assert.equal(typeof config.REJECT_INCOMPLETE, 'boolean', 'REJECT_INCOMPLETE 只能是 true 或 false');
  if (config.FORM_SOURCE !== 'embed') {
    assert.ok(config.FIELDS.some(field => field.required), '至少要有一個必填欄位（通常是 Email），否則空白的送出也會被存成一列');
  }
  assert.equal(config.DEBUG_LOG, false, 'DEBUG_LOG 查完要改回 false 再部署，否則每一筆原始內容都會多記一份');
});
