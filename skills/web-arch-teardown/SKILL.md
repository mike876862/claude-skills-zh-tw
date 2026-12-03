---
name: web-arch-teardown
description: 用唯讀瀏覽器工具拆解任意網站的前端架構——框架、島嶼/水合、託管商/CDN、後端 API、金流、分析追蹤、字體/動畫庫、站點結構。使用時機：使用者說「拆這個網站」「拆解網頁架構」「這站用什麼做的」「他前端怎麼組的」「這頁什麼框架」「分析這個網頁」「這網站怎麼做的」，或直接丟一個網址過來要看架構。⛔ 只被動讀公開 HTML/JS/CSS 與回應標頭；不打對方後端 API、不掃描、不探測漏洞。
---

# web-arch-teardown

丟一個網址，回傳一份可讀的架構拆解報告。**全程被動觀察**：只讀公開的 HTML、打包後 JS/CSS、回應標頭。用 in-app 瀏覽器工具（`mcp__Claude_Browser__*`）＋ `curl -sI`。

## 授權邊界（動手前先讀，硬規則）

被動 vs 主動的分界，違反就停手問使用者：

- ✅ **可以**：navigate 到公開頁、`get_page_text`、`javascript_tool` 讀 DOM/window、`read_network_requests`、`curl -sI`（讀標頭）、`curl -s` 抓「頁面本來就會載入的」公開 static 資產（`_astro/*.js`、`bundle.js`、`.css`）再 grep。這些跟一般瀏覽器開這頁沒兩樣。
- ⛔ **不可以**：呼叫對方後端 API（`/api/create-order`、`/api/*` 任何會產生副作用或回私有資料的端點）、送表單、下單、登入、埠掃描、目錄爆破、漏洞探測、`nmap`/`sqlmap`/`ffuf`/`nuclei` 之類主動工具。看到副作用型端點（create/order/submit/login/upload/delete）只**記下路徑**，不打它。
- 例外：目標是**使用者自己的**網站、或明確授權的滲透 → 仍先跟使用者確認一句再放寬。

## 工作流（5 步，照順序）

### 1. 載入 + 這頁是什麼
```
mcp__Claude_Browser__navigate → 目標網址
mcp__Claude_Browser__get_page_text (max_chars ~6000)
```
記下：最終網址（有無跳轉）、標題、這頁在賣/做什麼。

### 2. 框架指紋（貼 `references/fingerprints.md` 的 snippet A 進 javascript_tool）
一次判定 Astro / Next / Nuxt / Gatsby / Vue / Svelte / React，並抓 `__NEXT_DATA__`、`meta[generator]`、所有 `<script src>` 與 stylesheet href。

### 3. 深挖水合 + 資源（snippet B）
- Astro：讀 `astro-island` 的 `renderer-url`/`component-url`/`client` → 判斷島用哪個框架（React 看 `jsx-runtime`、Vue 看 `client.*vue*`、Preact/Solid 同理）、幾個島、水合指令（`load`/`visible`/`idle`）。
- `performance.getEntriesByType('resource')` 撈本站 JS → 從檔名認出函式庫（`three.module`=Three.js、`ScrollTrigger`=GSAP、`createLucideIcon`=Lucide、`gsap`/`framer-motion`/`swiper`/`lottie` 等）。
- 撈導覽列 `a[href^="/"]` → 站點結構（有哪些頁）。

### 4. 網路請求（找後端與 CDN 型態）
```
mcp__Claude_Browser__read_network_requests (limit 60)
```
看有沒有 `/api/*`、GraphQL（`/graphql`）、第三方 SDK 網域（`connect.facebook.net`=Meta Pixel、`googletagmanager`=GA、`stripe`/`paypal`/`tappay`/`newebpay.com`/`ecpay`=金流）。**只觀察清單，不主動打 API 端點。**

### 5. 託管商 / CDN + 金流（`curl -sI` 讀標頭；見 fingerprints.md 對照表）
```bash
curl -sI <url> | grep -iE 'server|via|cf-ray|x-vercel|x-nf-request-id|x-zeabur|x-served-by|fly-|x-amz|x-render|report-to'
curl -sI <url>/<某個 _astro 或 bundle 靜態檔>   # 靜態資產標頭常更誠實
```
金流：只 `curl -s` 抓「結帳島的公開 JS」grep 金流字樣與 API 路徑，不執行結帳：
```bash
curl -s <checkout-island.js> | grep -oiE 'stripe|paypal|tappay|newebpay|ecpay|linepay|paddle|lemonsqueezy|/api/[a-z0-9/_-]+' | sort | uniq -c | sort -rn
```

## 輸出模板（照這個結構回報）

> **核心技術棧**：框架（+ 判定證據一句）／島嶼框架＋水合方式／託管商＋CDN／有無後端 API（列出路徑但註明「沒打」）
> **前端函式庫**：動畫、3D、icon、UI、輪播…（＋字體來源）
> **追蹤與金流**：Pixel/GA/自寫分析 id；金流是自建還是第三方 SDK
> **站點結構**：導覽列頁面清單
> **渲染模型一句話**：SSG / SSR / ISR / SPA / islands，快取策略（HTML vs 資產的 cache-control）
> **⚠️ 授權註記**：哪些是被動讀來的、哪些端點我沒碰

## 要更重的逆向時
前端加密參數、簽名鏈、風控欄位、SourceMap 重建、AST 去混淆 → 這 skill 不做，轉 `~/.claude/reverse-skill/skills/js-reverse/`（需先接 `js-reverse-mcp`/`jshookmcp` MCP）。本 skill 只做「架構層」的地圖，不做「加密邏輯層」的逆向。
