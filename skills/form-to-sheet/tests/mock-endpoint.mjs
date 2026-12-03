// 本機試跑：不碰 Google，在自己電腦上把「填表 → 存進（假）試算表 → 跳下一頁」整條走一遍。
// 執行：node tests/mock-endpoint.mjs   然後用瀏覽器開 http://127.0.0.1:8787/
// 這裡跑的是真正的 Code.gs 和 embed.html，所以改完欄位可以先在這裡試。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { assetsDir, createHarness } from './harness.mjs';

const HOST = '127.0.0.1';
const SITE_PORT = Number(process.env.SITE_PORT || 8787);
const API_PORT = Number(process.env.API_PORT || 8788);
const MAX_BODY_BYTES = 100000;
const CORS = { 'Access-Control-Allow-Origin': '*' };

const api = createHarness();
api.setConfig({ NEXT_URL: api.config().NEXT_URL || 'https://example.com/next' });
api.setup();

const pending = new Map();
let sequence = 0;

function read(name) {
  return fs.readFileSync(path.join(assetsDir, name), 'utf8');
}

function page(embed) {
  return read('page-shell.html').replace(/<!-- FORM_TO_SHEET_EMBED[^>]*-->/, embed);
}

function send(res, status, type, body, extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
}

// 模仿 Google：POST /exec 先回 302，瀏覽器再去另一個網址拿結果。
const apiServer = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}:${API_PORT}`);
  if (req.method === 'GET' && url.pathname === '/exec') {
    const query = url.search.slice(1);
    const event = query ? { queryString: query, parameter: Object.fromEntries(url.searchParams) } : undefined;
    return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(api.get(event)), CORS);
  }
  if (req.method === 'GET' && url.pathname === '/rows') {
    // 加上 ?sheet=分頁名稱 可以看別的分頁，例如「收件紀錄（偵錯）」。
    const rows = api.rows(url.searchParams.get('sheet') || undefined);
    return send(res, 200, 'application/json; charset=utf-8', JSON.stringify(rows, null, 2), CORS);
  }
  if (req.method === 'GET' && url.pathname === '/echo') {
    const output = pending.get(url.searchParams.get('id'));
    if (!output) return send(res, 404, 'text/plain; charset=utf-8', 'not found', CORS);
    pending.delete(url.searchParams.get('id'));
    const type = output.kind === 'html' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8';
    return send(res, 200, type, output.getContent(), CORS);
  }
  if (req.method === 'POST' && url.pathname === '/exec') {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      const contents = Buffer.concat(chunks).toString('utf8');
      const type = String(req.headers['content-type'] || '');
      const event = { postData: { type, contents } };
      if (type.startsWith('application/x-www-form-urlencoded')) {
        event.parameters = {};
        new URLSearchParams(contents).forEach((value, key) => {
          (event.parameters[key] ||= []).push(value);
        });
      }
      const id = String(++sequence);
      pending.set(id, api.postEvent(event));
      res.writeHead(302, { Location: `http://${HOST}:${API_PORT}/echo?id=${id}`, ...CORS });
      res.end();
    });
    return undefined;
  }
  return send(res, 404, 'text/plain; charset=utf-8', 'not found', CORS);
});

const siteServer = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}:${SITE_PORT}`);
  const endpoint = `http://${HOST}:${API_PORT}/exec`;
  if (url.pathname === '/') {
    const embed = read('embed.html')
      .replace('data-endpoint=""', `data-endpoint="${endpoint}"`)
      .replace('data-next=""', 'data-next="/thanks.html"');
    return send(res, 200, 'text/html; charset=utf-8', page(embed));
  }
  if (url.pathname === '/unconnected') {
    return send(res, 200, 'text/html; charset=utf-8', page(read('embed.html')));
  }
  if (url.pathname === '/optimizepress') {
    // 模擬「瀏覽器把 OptimizePress Custom HTML 的表單直接送到收件口」這一種可能。
    const form = read('optimizepress-custom-html.html').replace(/action="[^"]*"/, `action="${endpoint}"`);
    return send(res, 200, 'text/html; charset=utf-8', page(form));
  }
  if (url.pathname === '/nojs') {
    const embed = read('embed-nojs.html').replace(/action="[^"]*"/, `action="${endpoint}"`);
    return send(res, 200, 'text/html; charset=utf-8', page(embed));
  }
  if (url.pathname === '/thanks.html') {
    return send(res, 200, 'text/html; charset=utf-8', read('thanks.html'));
  }
  return send(res, 404, 'text/plain; charset=utf-8', 'not found');
});

apiServer.listen(API_PORT, HOST, () => {
  siteServer.listen(SITE_PORT, HOST, () => {
    console.log(`表單頁（正式做法）：http://${HOST}:${SITE_PORT}/`);
    console.log(`表單頁（備案）　　：http://${HOST}:${SITE_PORT}/nojs`);
    console.log(`OptimizePress 貼碼：http://${HOST}:${SITE_PORT}/optimizepress`);
    console.log(`看目前存了什麼　　：http://${HOST}:${API_PORT}/rows`);
    console.log('按 Ctrl+C 結束。這裡的資料只在記憶體裡，關掉就沒了。');
  });
});
