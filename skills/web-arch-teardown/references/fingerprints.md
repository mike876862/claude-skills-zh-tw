# 指紋對照表 + 可貼 snippet

## Snippet A — 框架指紋（貼進 javascript_tool）

```javascript
const out = {};
out.finalURL = location.href;
out.title = document.title;
out.generator = document.querySelector('meta[name="generator"]')?.content || null;
out.next = !!window.__NEXT_DATA__;
out.nuxt = !!window.__NUXT__;
out.react = !!(window.React || document.querySelector('#__next,[data-reactroot]'));
out.vue = !!(window.Vue || document.querySelector('#__nuxt,[data-v-app]'));
out.svelte = !!document.querySelector('[class*="svelte-"]');
out.gatsby = !!document.querySelector('#___gatsby');
out.astro = !!document.querySelector('astro-island');
out.scripts = [...document.scripts].map(s=>s.src).filter(Boolean).slice(0,40);
out.styles = [...document.styleSheets].map(s=>s.href).filter(Boolean).slice(0,20);
if (window.__NEXT_DATA__) { out.nextBuildId = window.__NEXT_DATA__.buildId; out.nextPage = window.__NEXT_DATA__.page; }
JSON.stringify(out, null, 2);
```

## Snippet B — 水合 + 資源 + 站點結構

```javascript
const out = {};
const islands = [...document.querySelectorAll('astro-island')].map(el => ({
  renderer: el.getAttribute('renderer-url'),
  component: el.getAttribute('component-url'),
  export: el.getAttribute('component-export'),
  client: el.getAttribute('client'),
}));
out.islandCount = islands.length;
out.renderers = [...new Set(islands.map(i=>i.renderer).filter(Boolean))];
out.components = [...new Set(islands.map(i=>i.component).filter(Boolean))].slice(0,20);
out.clientDirectives = [...new Set(islands.map(i=>i.client).filter(Boolean))];
out.perfResources = performance.getEntriesByType('resource').map(r=>r.name)
  .filter(n=>/_astro\/|\.js|\.wasm/.test(n)).filter(n=>n.includes(location.host)).slice(0,50);
out.navLinks = [...new Set([...document.querySelectorAll('a[href^="/"]')].map(a=>a.getAttribute('href')))].slice(0,40);
JSON.stringify(out, null, 2);
```

## 回應標頭 → 託管商 / CDN

| 標頭出現 | 判定 |
|---|---|
| `x-vercel-id`, `server: Vercel` | Vercel |
| `x-nf-request-id`, `server: Netlify` | Netlify |
| `x-zeabur-request-id`, `x-zeabur-ip-country` | Zeabur（台灣平台） |
| `cf-ray`, `server: cloudflare` | Cloudflare（CDN；可能前面還有真源站） |
| `x-served-by: cache-*`, `via: varnish`, `x-fastly` | Fastly |
| `x-amz-cf-id`, `via: ...cloudfront` | AWS CloudFront |
| `x-render-origin-server`, `server: Render` | Render |
| `fly-request-id`, `server: Fly/...` | Fly.io |
| `x-github-request-id` | GitHub Pages |
| `x-goog-*`, `server: Google Frontend` | Google Cloud / Firebase |
| `server: cloudflare` + 無源站標頭 | Cloudflare Pages |

> 技巧：**靜態資產（.js/.css）的標頭常比 HTML 誠實**，HTML 可能被 SSR 層蓋掉。兩個都 `curl -sI`。
> Cloudflare/Fastly 只代表過了 CDN，源站託管可能是別家——看 `x-*-origin` 或資產標頭。

## DOM / 資源 → 框架

| 訊號 | 框架/工具 |
|---|---|
| `astro-island` 標籤、`_astro/` 雜湊資產、`ClientRouter` | Astro（`ClientRouter`=View Transitions，看似 SPA） |
| `__NEXT_DATA__`、`/_next/` | Next.js（有 `__NEXT_DATA__.props` 可看 SSR/SSG） |
| `__NUXT__`、`/_nuxt/` | Nuxt |
| `#___gatsby`、`/page-data/` | Gatsby |
| `[data-v-app]`、`data-v-` 雜湊屬性 | Vue（無 Nuxt） |
| `class="svelte-xxxx"`、`/_app/immutable/` | SvelteKit |
| `jsx-runtime.*.js` + `client.*.js`（Astro 島內） | 島用 React |
| `_astro/*vue*`, `*preact*`, `*solid*` | 島用 Vue/Preact/Solid |

## 打包 JS 檔名 → 函式庫（grep perfResources 或 curl 抓檔看）

| 檔名含 | 函式庫 |
|---|---|
| `three.module` / `three` | Three.js（WebGL 3D） |
| `ScrollTrigger` / `gsap` | GSAP（＋捲動動畫） |
| `framer-motion` / `motion` | Framer Motion / Motion |
| `createLucideIcon` | Lucide icons |
| `swiper` | Swiper 輪播 |
| `lottie` | Lottie 動畫 |
| `chart` / `d3` / `recharts` | 圖表 |
| `@stripe` / `stripe` | Stripe 金流 |

## 網域 → 第三方服務（read_network_requests 清單裡認）

| 網域 | 服務 |
|---|---|
| `connect.facebook.net` | Meta Pixel（config URL 裡有 pixel id） |
| `googletagmanager.com/gtag/js?id=G-xxx` | Google Analytics 4（id 在 query） |
| `google-analytics.com/collect` | GA 事件回傳 |
| `js.stripe.com` / `checkout.stripe.com` | Stripe |
| `www.paypal.com/sdk` | PayPal |
| `js.tappaysdk.com` / `newebpay.com` / `ecpay.com.tw` | TapPay / 藍新 / 綠界（台灣金流） |
| `fonts.googleapis.com` | Google Fonts（css2 URL 裡列出所有字體家族） |
| `hotjar` / `clarity.ms` / `posthog` | 行為錄影/分析 |
```
