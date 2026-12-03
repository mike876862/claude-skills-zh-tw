#!/usr/bin/env node
/**
 * publish-ig.mjs — 把一組圖片發布到 Instagram（單張或 2～10 張輪播）
 *
 * Node 18+，零套件依賴（用內建 fetch）。
 *
 * 用法：
 *   node publish-ig.mjs post.json            # 正式發布（會先問你一次）
 *   node publish-ig.mjs post.json --dry-run  # 只做檢查，不碰 Meta
 *   node publish-ig.mjs post.json --yes      # 跳過確認（自動化用）
 *
 * post.json：
 *   { "images": ["https://你的網域/1.png", "..."], "caption": "文案" }
 *
 * Token 從環境變數 META_TOKEN 讀，沒有的話讀剪貼簿。永不輸出 token 內容。
 */

import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";

const API_VERSION = "v23.0";
const GRAPH = `https://graph.instagram.com/${API_VERSION}`;

/* 這些數字不是猜的，是實際跑通的節奏 */
const CHILD_RETRY_MS = [5_000, 15_000, 30_000]; // Meta 抓不到圖時的重試間隔
const STATUS_ATTEMPTS = 30, STATUS_MS = 2_000;  // 等容器 FINISHED，最多 60 秒
const READBACK_ATTEMPTS = 12, READBACK_MS = 5_000;
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_CAPTION = 2_200;
const MAX_IMAGES = 10;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);
const die = (msg) => { console.error(`\n❌ ${msg}`); process.exit(1); };

/* ---------------- 參數 ---------------- */
const argv = process.argv.slice(2);
const DRY_RUN = argv.includes("--dry-run");
const ASSUME_YES = argv.includes("--yes");
const configPath = argv.find((a) => !a.startsWith("--"));
if (!configPath) die("用法：node publish-ig.mjs post.json [--dry-run] [--yes]");

/* ---------------- Token ---------------- */
function loadToken() {
  if (process.env.META_TOKEN) return process.env.META_TOKEN.trim();
  try {
    const clip = execFileSync("pbpaste", { encoding: "utf8" }).trim();
    if (clip) { log("🔑 從剪貼簿讀到 token"); return clip; }
  } catch { /* 沒有 pbpaste 就算了 */ }
  die("找不到 token。請設 META_TOKEN 環境變數，或先把 token 複製到剪貼簿。");
}
const TOKEN = loadToken();
if (/\s/.test(TOKEN)) die("token 含有空白或換行，請重新複製。");
if (TOKEN.length < 50) die(`token 只有 ${TOKEN.length} 個字元，太短了。`);

/* ---------------- Meta API ---------------- */
async function api(url, { method = "GET", form } = {}) {
  const init = {
    method,
    headers: { authorization: `Bearer ${TOKEN}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };
  if (form) {
    init.headers["content-type"] = "application/x-www-form-urlencoded";
    init.body = new URLSearchParams(form);
  }
  const res = await fetch(url, init);
  const raw = await res.text();
  let payload;
  try { payload = JSON.parse(raw); }
  catch { const e = new Error("Meta 回了不是 JSON 的東西"); e.definitive = false; throw e; }
  if (payload?.error) {
    const e = new Error(`Meta：${payload.error.message}（code ${payload.error.code}）`);
    e.definitive = true;   // Meta 明確拒絕 = 這次沒有發出去
    throw e;
  }
  if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.definitive = false; throw e; }
  return payload;
}

/* ---------------- 圖片尺寸（PNG / JPEG）---------------- */
function imageDimensions(buf) {
  if (buf.length > 24 && buf.toString("latin1", 1, 4) === "PNG") {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), kind: "PNG" };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i += 1; continue; }
      const m = buf[i + 1];
      const isSOF = (m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) ||
                    (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf);
      if (isSOF) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7), kind: "JPEG" };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

/* ---------------- 讀設定 ---------------- */
let config;
try { config = JSON.parse(readFileSync(configPath, "utf8")); }
catch (e) { die(`讀不到或解析不了 ${configPath}：${e.message}`); }

const images = config.images;
const caption = typeof config.caption === "string" ? config.caption : "";

if (!Array.isArray(images) || images.length === 0) die("設定檔要有 images 陣列，至少一個網址。");
if (images.length > MAX_IMAGES) die(`Instagram 輪播最多 ${MAX_IMAGES} 張，你給了 ${images.length} 張。`);
for (const u of images) {
  if (typeof u !== "string" || !u.startsWith("https://")) {
    die(`圖片網址必須是 https://開頭的公開網址：${String(u).slice(0, 60)}`);
  }
}
if (caption.length > MAX_CAPTION) {
  die(`文案 ${caption.length} 字，超過 Instagram 上限 ${MAX_CAPTION} 字。`);
}

const isCarousel = images.length > 1;

/* ---------------- 檢查圖片是不是真的公開拿得到 ---------------- */
/* Meta 是「自己去你的網址抓圖」，不是你上傳給它。
   抓不到的話錯誤訊息非常難懂，所以先在這裡擋掉。 */
async function precheckImages() {
  log(`\n── 檢查 ${images.length} 張圖片是不是公開拿得到 ──`);
  let bad = 0;
  for (const [i, url] of images.entries()) {
    const n = `${i + 1}/${images.length}`;
    try {
      const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!res.ok) { log(`  ✗ ${n} HTTP ${res.status} — Meta 也會抓不到`); bad += 1; continue; }
      const ct = (res.headers.get("content-type") ?? "").split(";")[0].trim();
      const buf = Buffer.from(await res.arrayBuffer());
      const dim = imageDimensions(buf);
      if (!ct.startsWith("image/")) { log(`  ✗ ${n} content-type 是 ${ct || "(空)"}，不是圖片`); bad += 1; continue; }
      const size = `${(buf.length / 1024).toFixed(0)}KB`;
      if (!dim) { log(`  ⚠ ${n} ${ct} ${size} — 讀不出尺寸，還是會照送`); continue; }
      const ratio = dim.width / dim.height;
      const ratioOk = ratio >= 0.8 && ratio <= 1.91;   // IG 接受 4:5 ～ 1.91:1
      log(`  ${ratioOk ? "✓" : "⚠"} ${n} ${dim.kind} ${dim.width}×${dim.height} ${size}` +
          (ratioOk ? "" : "  ← 比例超出 IG 範圍（4:5 ～ 1.91:1），可能被裁或被拒"));
    } catch (e) {
      log(`  ✗ ${n} 抓不到：${e.message}`); bad += 1;
    }
  }
  if (bad > 0) {
    die(`有 ${bad} 張圖 Meta 抓不到。圖片必須放在公開的 https 網址上` +
        `（Meta 是自己去抓，不是你上傳）。修好再跑一次。`);
  }
  log("  全部可公開讀取。");
}

/* ---------------- 主流程 ---------------- */
async function main() {
  await precheckImages();

  log("\n── 確認帳號 ──");
  const me = await api(`${GRAPH}/me?fields=id,username,account_type`);
  log(`  帳號 @${me.username}（${me.account_type}）`);
  if (!["BUSINESS", "MEDIA_CREATOR", "CREATOR"].includes(me.account_type)) {
    die(`這是 ${me.account_type} 帳號，不是專業帳號，API 不能發文。`);
  }

  log("\n── 要發布的內容 ──");
  log(`  型態：${isCarousel ? `輪播 ${images.length} 張` : "單張圖片"}`);
  log(`  文案：${caption.length} 字`);
  log(`  ${caption.slice(0, 60).replace(/\n/g, " ")}${caption.length > 60 ? "…" : ""}`);

  if (DRY_RUN) {
    log("\n🔍 --dry-run：檢查全部通過，沒有碰 Meta 的發布端點。");
    log("   拿掉 --dry-run 就會真的發出去。");
    return;
  }

  if (!ASSUME_YES) {
    if (!process.stdin.isTTY) {
      die("不是互動終端機，無法確認。確定要發就加 --yes。");
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ans = (await rl.question(`\n⚠️  這會真的發到 @${me.username}，發出去就是公開的。確定嗎？(yes/no) `)).trim();
    rl.close();
    if (ans !== "yes" && ans !== "y") { log("已取消，什麼都沒發。"); return; }
  }

  /* 1. 建立容器 */
  let containerId;
  if (isCarousel) {
    const childIds = [];
    for (const [i, url] of images.entries()) {
      childIds.push(await createChildWithRetry(me.id, url, i + 1, images.length));
    }
    log("  建立輪播容器…");
    const parent = await api(`${GRAPH}/${encodeURIComponent(me.id)}/media`, {
      method: "POST",
      form: { media_type: "CAROUSEL", children: childIds.join(","), caption },
    });
    containerId = parent.id;
  } else {
    log("\n── 建立容器 ──");
    const single = await api(`${GRAPH}/${encodeURIComponent(me.id)}/media`, {
      method: "POST",
      form: { image_url: images[0], caption },
    });
    containerId = single.id;
  }

  /* 2. 等它處理完 */
  log("  等 Meta 處理完…");
  await waitUntilReady(containerId);

  /* 3. 發布——只送一次，絕不自動重送 */
  log("\n── 發布 ──");
  let publicationId;
  try {
    const published = await api(`${GRAPH}/${encodeURIComponent(me.id)}/media_publish`, {
      method: "POST",
      form: { creation_id: containerId },
    });
    publicationId = published.id;
  } catch (e) {
    if (e.definitive) die(`發布被拒絕，沒有發出去：${e.message}`);
    /* 送出去了但不知道結果——這是唯一一種絕對不能重跑的情況 */
    console.error(`\n⚠️  結果不明：${e.message}`);
    console.error("   請求已經送到 Meta，但沒收到明確回應。");
    console.error("   👉 先去 Instagram 看那則貼文在不在。");
    console.error("   👉 在的話就是成功了，不要再跑一次。再跑一次會變成重複貼文。");
    process.exit(2);
  }

  /* 4. 回讀，把網址給你 */
  log("  發布成功，讀取貼文網址…");
  const media = await readBack(publicationId);
  log(`\n✅ 發布完成`);
  log(`   帳號　${media.username ? "@" + media.username : "(讀取中)"}`);
  log(`   型態　${media.media_type ?? "(讀取中)"}`);
  if (media.children?.data?.length) log(`   張數　${media.children.data.length}`);
  log(`   網址　${media.permalink ?? "(還在產生，過幾秒到 IG 上看)"}`);
}

async function createChildWithRetry(userId, imageUrl, position, total) {
  log(`\n── 建立第 ${position}/${total} 張 ──`);
  for (let attempt = 0; ; attempt += 1) {
    try {
      const child = await api(`${GRAPH}/${encodeURIComponent(userId)}/media`, {
        method: "POST",
        form: { image_url: imageUrl, is_carousel_item: "true" },
      });
      log(`  ✓ 第 ${position} 張好了`);
      return child.id;
    } catch (e) {
      const backoff = CHILD_RETRY_MS[attempt];
      if (backoff === undefined) throw e;
      /* 剛上傳到 CDN 的圖，Meta 有時要等一下才抓得到 */
      log(`  第 ${position} 張 Meta 還抓不到圖，等 ${backoff / 1000} 秒重試` +
          `（${attempt + 1}/${CHILD_RETRY_MS.length}）`);
      await sleep(backoff);
    }
  }
}

async function waitUntilReady(containerId) {
  for (let i = 0; i < STATUS_ATTEMPTS; i += 1) {
    const s = await api(`${GRAPH}/${encodeURIComponent(containerId)}?fields=id,status_code,status`);
    if (s.status_code === "FINISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") {
      die(`容器狀態 ${s.status_code}：${s.status ?? "(無說明)"}`);
    }
    await sleep(STATUS_MS);
  }
  die(`等了 ${(STATUS_ATTEMPTS * STATUS_MS) / 1000} 秒容器還沒好。沒有發出去，可以重跑。`);
}

async function readBack(publicationId) {
  const fields = "id,caption,media_type,permalink,username,timestamp,children{id,media_type}";
  let last = {};
  for (let i = 0; i < READBACK_ATTEMPTS; i += 1) {
    try {
      last = await api(`${GRAPH}/${encodeURIComponent(publicationId)}?fields=${encodeURIComponent(fields)}`);
      if (last.permalink) return last;
    } catch { /* 回讀失敗不影響已發布的事實，繼續等 */ }
    await sleep(READBACK_MS);
  }
  return last;
}

main().catch((e) => die(e.message));
