---
name: form-to-sheet
description: 把網站表單接到 Google 試算表——訪客填完送出，資料自動存成試算表的一列，然後被帶到下一個頁面。使用時機：使用者說「表單資料要進 Google Sheet」「填完表單跳到下一頁」「網站報名表要收名單」「WordPress 表單接試算表」，或表單送出後資料沒進來、沒跳頁要排查時。適用 OptimizePress 3 的 Optin Form 彈窗（Custom HTML 或 Webhook 整合）、WordPress 自訂 HTML 區塊，與任何能貼 HTML 的網站。⛔ 不處理收款、限制名額、會員登入。
---

# 網站表單 → Google 試算表 → 下一頁

```
訪客在網頁填表 ──送出──▶ Google Apps Script（收件口）──▶ 試算表多一列
        ▲                              │
        └──── 確認存好了才跳到下一頁 ◀──┘
```

只需要一個 Google 帳號。沒有伺服器、沒有資料庫、沒有金鑰。
表單是一段 HTML，貼在哪個網站都能用，所以**網站搬家時 Google 這邊完全不用動**。

## 檔案

| 檔案 | 用途 |
|---|---|
| `assets/Code.gs` | 收件口程式，貼進試算表的 Apps Script。只改最上面的 `CONFIG`。 |
| `assets/embed.html` | 表單本體，整段貼進網站。只改 `data-endpoint`、`data-next` 和欄位。 |
| `assets/embed-nojs.html` | 備案：網站不准放 `<script>` 時才用。 |
| `references/OptimizePress.md` | 表單是 OptimizePress 3 的 Optin Form（含彈窗）時改照這份做。 |
| `assets/optimizepress-custom-html.html` | 貼給 OptimizePress Custom HTML 整合的表單碼（上面那份的路線 A）。 |
| `assets/page-shell.html`、`assets/thanks.html` | 沒有現成網站時用的空白頁與範例下一頁。 |
| `tests/code.test.mjs` | 檢查程式邏輯，以及表單欄位和 `Code.gs` 有沒有對上。 |
| `tests/mock-endpoint.mjs` | 不碰 Google，在本機把整條流程走一遍。 |
| `references/疑難排解.md` | 卡住時先查這裡。 |
| `references/加上Email通知.md` | 選配：每來一筆就寄信通知。 |

## 你（AI）的工作守則

- **不跟使用者要任何密碼，也不代按 Google 授權。** Google 與網站後台的操作由使用者本人做，你一次給一步：按哪裡、會看到什麼。
- **驗收做完才說完成。** 「程式改好了」不等於「資料進得來」。
- 使用者不是工程師。講「收件網址」「下一頁」，不講 endpoint、redirect。
- 下面的指令都由你在 `form-to-sheet` 資料夾裡執行，不要請使用者執行。
- 要使用者貼到 Google 或網站的內容，完整放在對話裡讓她直接複製。不要請她用記事本另存檔案再貼，可能多出看不見的字元讓程式出錯。

## 開工前先問（一次問完，等回答再動手）

1. 表單要問哪些欄位？哪些必填？（這包的預設：姓名、電話、公司名稱、職稱、Email，五欄都必填）
2. 送出後要帶訪客去哪一頁？要完整網址。還沒有就先請使用者在網站上建一頁（感謝頁、加 LINE 的頁、付款說明頁都可以）。
3. 同一個 Email 重複填，要不要只留第一筆？
4. 表單在網站的哪一頁？是用什麼做的（WordPress 區塊編輯器／Elementor／**OptimizePress 的 Optin Form 或彈窗**／其他表單外掛）？

## 先分流

這包出廠的設定是第一種：`Code.gs` 的 `FORM_SOURCE` 是 `'custom-html'`，欄位是上面那五個。

- **表單是 OptimizePress 的 Optin Form（含 pop overlay 彈窗），或其他自己有送出流程的表單工具** → 讀 `references/OptimizePress.md`，網站那一邊怎麼接、怎麼驗收都以那份為準；Google 那一邊照這份的步驟二。這種表單不能貼 `embed.html`。
- **其他情況**（一般頁面、能放自訂 HTML；或之後網站搬家、不再用 OptimizePress）→ 先把 `Code.gs` 的 `FORM_SOURCE` 改成 `'embed'`，再照下面的步驟一到四。`embed.html` 已經是同樣的五個欄位。

## 步驟一：改欄位（兩個檔案要一起改）

先確認 `Code.gs` 的 `FORM_SOURCE` 是 `'embed'`。這個值決定兩件事：測試要檢查哪一份表單；以及收件口的嚴格程度（`'embed'` 時格式不對會退件並在表單上顯示原因，其他來源則盡量收下）。

每個欄位在兩邊各有一份，**`key` 和 `name` 必須一模一樣**：

`assets/Code.gs` 的 `CONFIG.FIELDS`（`label` 會變成試算表的欄位標題）：

```js
{ key: 'city', label: '居住縣市', required: true, max: 20 },
```

`assets/embed.html`（以及 `embed-nojs.html`）對應的那一格：

```html
<div class="fts-field"><label for="fts-city">居住縣市 <span class="fts-req">*</span></label><input id="fts-city" name="city" type="text" required maxlength="20"></div>
```

其他常用的格子：

```html
<div class="fts-field"><label for="fts-plan">想了解的方案</label><select id="fts-plan" name="plan"><option value="">請選擇</option><option>方案 A</option><option>方案 B</option></select></div>
<div class="fts-field fts-check"><label><input type="checkbox" name="agree" value="同意" required> 我同意將以上資料用於本次聯繫</label></div>
```

規則：

- `key` 用小寫英文、數字、底線。`hp_check` 和 `_page` 是保留名稱。`hp_check` 那個隱藏欄位是擋機器人用的，不要刪。
- `embed.html` **整段不能有空行**（WordPress 可能在空行處自動插入段落標籤，把程式弄壞）。
- 要擋重複就把 `UNIQUE_KEY` 設成那個欄位的 `key`，例如 `'email'`。
- 表單收的是個人資料：在送出按鈕上方放一句用途說明，或用上面那個勾選同意的格子。

改完跑一次（需要 Node.js 18 以上）：

```bash
node --test tests/code.test.mjs
```

全部通過才往下。「欄位 name 和 FIELDS 完全對上」那兩項失敗，就是兩邊沒改齊。

你沒有終端機、或電腦沒有 Node.js 時，改成人工核對，三份都要一致：`Code.gs` 每個 `key`、`embed.html` 每個 `name="…"`、`embed-nojs.html` 每個 `name="…"`（`hp_check` 不算）。把三份清單並排列給使用者看過。

想先看畫面與流程，可以在本機試跑（不會碰到 Google）：

```bash
node tests/mock-endpoint.mjs
```

然後開 `http://127.0.0.1:8787/`，填一筆送出，應該跳到範例下一頁；`http://127.0.0.1:8788/rows` 可以看到剛存的那一列。

## 步驟二：Google 這邊（使用者本人操作，約 5 分鐘，只做一次）

以下選單文字是 2026 年 8 月實際操作時的中文介面，Google 改版後字眼可能不同，照意思找。

1. **開試算表**：到 <https://sheets.new> 開一份新的試算表，取個認得出來的名字。
2. **貼程式**：上方選單「擴充功能 → Apps Script」。把編輯器裡原本的內容全部刪掉，貼上改好的 `assets/Code.gs` 整份，按儲存。
3. **執行 setup**：上方函式下拉選 `setup`，按「執行」。第一次會跳授權：選自己的帳號 →「進階」→「前往『專案名稱』（不安全）」→「允許」。出現「未經 Google 驗證」是正常的，因為這是自己的程式，沒有送 Google 審核。授權畫面會列出「查看、編輯你的 Google 試算表」這類權限，字面上範圍很大；先跟使用者說明：這是 Google 的固定寫法，這份程式實際只會寫進這一份試算表。回試算表，應該多了一個「表單回覆」分頁，第一列是欄位標題。
4. **部署**：右上「部署 → 新增部署作業」→ 齒輪選「網頁應用程式」：

   | 欄位 | 一定要選 |
   |---|---|
   | 執行身分 | **我** |
   | 誰可以存取 | **所有人** |

   按「部署」，複製「網頁應用程式網址」（結尾是 `/exec`）。這就是**收件網址**。
5. **確認收件口活著**：把收件網址貼到瀏覽器開啟，要看到 `{"ok":true,"service":"form-to-sheet","ready":true}`。看到 Google 登入頁，代表「誰可以存取」沒選到「所有人」。

收件網址不是密碼，放在網頁裡沒問題；不要把它和試算表本身的分享設定搞混，**試算表保持私人**。

提醒使用者：「表單回覆」分頁的**第一列標題不要改、欄位不要調換或插在中間**。想自己加備註欄，加在最右邊。標題被動到的話資料不會掉，但新資料會改寫進另一個「表單回覆（待整理）」分頁，直到重新執行 `setup`。

## 步驟三：把表單放上網站

先在 `embed.html` 的 `<form …>` 那一行填好兩個值：

```html
data-endpoint="收件網址（/exec 結尾）" data-next="下一頁的完整網址"
```

`data-next` 要填 `https://` 開頭的完整網址，填完先用瀏覽器開一次確認打得開。再跑一次 `node --test tests/code.test.mjs`，它會檢查這兩個網址的格式。

### WordPress（目前的網站）

1. 先確認「下一頁」已經發布，網址打得開。
2. 編輯要放表單的頁面 → 新增區塊 → 搜尋「**自訂 HTML**」（Custom HTML）→ 把 `embed.html` 整段貼進去 → 更新。
   - Elementor：用「HTML」小工具。Divi：用「程式碼」模組。
   - 不要貼在「段落」區塊，也不要貼在傳統編輯器的「視覺」模式。
3. 存檔後重新打開編輯器，確認那段裡面 `<script>` 還在。不見了就看 `references/疑難排解.md` 的「按鈕一直是灰的」。

### 其他網站、或之後搬家

把同一份 `embed.html` 貼到新網站能放 HTML 的地方，`data-next` 改成新網站的下一頁網址。Google 那邊不用動，收件網址不變，舊資料都還在同一份試算表。完全沒有網站時，把 `embed.html` 貼進 `page-shell.html` 標記的位置，就是一個可以直接上傳的網頁。

搬完一樣要做下面的驗收。

## 步驟四：驗收（必做）

1. 用**無痕視窗**（沒登入網站後台的狀態）開表單頁。按鈕下方「表單載入中」開頭的那行字應該消失，送出按鈕不是灰的。
2. 用**手機**填一筆測試資料，按送出。
3. 確認三件事：畫面跳到了下一頁；試算表多了一列；電話開頭的 0 還在。
4. 把測試那一列刪掉。
5. 故意漏填必填欄位再送一次，確認會被擋下、不會跳頁。

有開擋重複（`UNIQUE_KEY`）時，同一個 Email 第二次送出不會多一列，這是正常的；重測請換一個 Email。

五項都過，才向使用者回報完成，並附上：表單頁網址、試算表名稱、收件網址。

## 之後要改東西

| 要改什麼 | 怎麼做 |
|---|---|
| 下一頁的網址 | 只改網頁上那段的 `data-next`。Google 不用動。 |
| 文字、按鈕、樣式 | 只改網頁上那段。 |
| 換表單工具、或網站搬家 | 試算表和收件網址都不用換。把 `FORM_SOURCE` 改成新的表單種類（搬到能貼 HTML 的網站就是 `'embed'`），照對應的說明把新表單接到同一個收件網址；`Code.gs` 有改就重新部署新版本，`FIELDS` 有變還要先執行 `setup`。 |
| 新增欄位 | 兩邊都加，新欄位放在 `FIELDS` **最後面** → 貼回 Apps Script → 再執行一次 `setup` → 重新部署新版本。 |
| 刪除中間的欄位、或調換順序 | 舊資料會對不上，`setup` 會擋下來。把 `SHEET_NAME` 換一個新名字再跑 `setup`，新資料寫進新分頁，舊分頁原封不動。（只拿掉最後一個欄位不會被擋，舊的那一欄會留在表上。） |

**改過 `Code.gs` 一定要重新部署才會生效**：「部署 → 管理部署作業 → 鉛筆（編輯）→ 版本選『新版本』→ 部署」。這樣收件網址不會變。按成「新增部署作業」會產生另一個網址，網頁上那段還指著舊版。

## 不能做的事

- 不要把 `fetch` 改成 `mode: 'no-cors'`，也不要拿掉 `text/plain`。那樣網頁讀不到 Google 的回應，會變成「沒存進去也照樣跳頁」，資料無聲無息地掉。
- 不要改成「按下送出就直接跳頁」。一定等 Google 回報存好了才跳。
- 不要把訪客填的資料帶在下一頁的網址後面。
- 不要把試算表的分享設成「知道連結的人都能看」。

## 先讓使用者知道的限制

- 收件網址是公開的，知道網址的人可以不經過網頁直接送資料進來。隱藏欄位只擋得住一般機器人。`DAILY_LIMIT` 是保險：一天超過這個數字就暫停收件。請使用者偶爾看一下試算表有沒有奇怪的資料。
- 訪客那邊網路很慢時，可能出現「無法確認有沒有送出成功」而其實已經存進去；他再送一次就會多一列。在意的話開擋重複。

## 這套不夠用的時候

要限制名額、收款、寄確認信給報名者、做管理後台時，需要另一種做法（網站＋資料庫），不要在這套上面硬加。
