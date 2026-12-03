// 在自己電腦上假裝成 Google：用記憶體裡的假試算表跑真正的 Code.gs。
// 不會連到 Google，也不會動到任何真的試算表。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const assetsDir = path.join(here, '..', 'assets');

function formatDate(date, timeZone, pattern) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]));
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  return pattern === 'yyyy-MM-dd' ? day : `${day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

export function createHarness({ lockAvailable = true, bound = true, clock = null } = {}) {
  const source = fs.readFileSync(path.join(assetsDir, 'Code.gs'), 'utf8');
  const sheets = new Map();
  const properties = new Map();
  const calls = [];

  function makeSheet(name) {
    const state = { rows: [], formats: [], frozen: 0, maxRows: 1000 };
    const sheet = {
      getName: () => name,
      getLastRow: () => state.rows.length,
      getMaxRows: () => state.maxRows,
      insertRowsAfter: (_after, count) => { state.maxRows += count; },
      setFrozenRows: count => { state.frozen = count; },
      appendRow: row => { state.rows.push([...row]); },
      getRange(r, c, h = 1, w = 1) {
        const range = {
          getValues: () => Array.from({ length: h }, (_row, ri) =>
            Array.from({ length: w }, (_cell, ci) => {
              const row = state.rows[r - 1 + ri];
              const value = row ? row[c - 1 + ci] : undefined;
              return value === undefined ? '' : value;
            })),
          setValues(values) {
            values.forEach((row, ri) => {
              state.rows[r - 1 + ri] ||= [];
              row.forEach((value, ci) => { state.rows[r - 1 + ri][c - 1 + ci] = value; });
            });
            return range;
          },
          setNumberFormat(format) { state.formats.push({ row: r, format }); return range; },
          setFontWeight() { return range; },
          setBackground() { return range; }
        };
        return range;
      }
    };
    sheets.set(name, { sheet, state });
    return sheet;
  }

  const book = {
    getId: () => 'book-1',
    getUrl: () => 'https://docs.google.com/spreadsheets/d/book-1/edit',
    getSheetByName: name => (sheets.has(name) ? sheets.get(name).sheet : null),
    insertSheet: name => makeSheet(name)
  };

  const context = vm.createContext({
    console: { log() {}, error() {} },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => (bound ? book : null),
      openById: id => { if (id !== 'book-1') throw new Error('spreadsheet not found'); return book; },
      flush: () => calls.push('flush')
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => (properties.has(key) ? properties.get(key) : null),
        setProperty: (key, value) => { properties.set(key, String(value)); }
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { calls.push('lock'); return lockAvailable; },
        releaseLock: () => calls.push('unlock')
      })
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: text => ({ kind: 'json', getContent: () => text, setMimeType() { return this; } })
    },
    HtmlService: {
      createHtmlOutput: html => ({
        kind: 'html', getContent: () => html, setTitle() { return this; }, addMetaTag() { return this; }
      })
    },
    Utilities: { formatDate: (date, zone, pattern) => formatDate(clock ? clock() : date, zone, pattern) }
  });
  vm.runInContext(source, context, { filename: 'Code.gs' });

  const run = code => vm.runInContext(code, context);
  const jsonEvent = data => ({
    postData: { type: 'text/plain', contents: typeof data === 'string' ? data : JSON.stringify(data) }
  });
  const formEvent = fields => {
    const parameters = {};
    const search = new URLSearchParams();
    Object.entries(fields).forEach(([key, value]) => {
      const list = Array.isArray(value) ? value : [value];
      parameters[key] = list.map(String);
      list.forEach(item => search.append(key, String(item)));
    });
    return { postData: { type: 'application/x-www-form-urlencoded', contents: search.toString() }, parameters };
  };

  return {
    run,
    calls,
    properties,
    config: () => JSON.parse(run('JSON.stringify(CONFIG)')),
    setConfig: patch => run(`Object.assign(CONFIG, ${JSON.stringify(patch)})`),
    setup: () => run('setup()'),
    selfTest: () => run('selfTest()'),
    get: event => JSON.parse(context.doGet(event).getContent()),
    post: data => JSON.parse(context.doPost(jsonEvent(data)).getContent()),
    postForm: fields => context.doPost(formEvent(fields)),
    postEvent: event => context.doPost(event),
    rows: (name = run('CONFIG.SHEET_NAME')) => (sheets.has(name) ? sheets.get(name).state.rows : []),
    formats: (name = run('CONFIG.SHEET_NAME')) => (sheets.has(name) ? sheets.get(name).state.formats : []),
    dropSheet: name => sheets.delete(name),
    sheetNames: () => [...sheets.keys()]
  };
}
