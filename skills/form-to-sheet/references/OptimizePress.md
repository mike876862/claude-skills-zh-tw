# 表單是 OptimizePress 3 的 Optin Form（含彈窗）時

OptimizePress 的 Optin Form 有自己的表單畫面和送出流程，**不要貼 `embed.html`**：官方文件寫明 Custom HTML 整合不會執行 JavaScript。Google 那邊（`Code.gs`、試算表、收件網址）和主流程完全一樣，差別只在網站這一邊怎麼接。

## 先知道哪些是查過的、哪些沒有

- 下面關於 OptimizePress 的說法，取自官方說明文件（2026-11-11 查閱）：
  - Custom HTML：<https://docs.optimizepress.com/en/articles/292-custom-html-integration>
  - Webhook：<https://docs.optimizepress.com/en/articles/418-webhook-integration-for-opt-in-forms>
- **這兩條路都沒有在真的 OptimizePress 上跑過。** 官方文件沒寫 Custom HTML 送出後畫面怎麼走，也沒寫 Webhook 用什麼格式送。資料沒進來時，以偵錯紀錄裡實際送來的內容為準。
- 表單整合精靈的分頁順序：INTEGRATION → ACTION → FORM FIELDS → EXTRA FIELDS → GDPR → POST ACTION → REDIRECT → COMPLETE。分頁裡的選項名稱以使用者畫面為準，請她念給你聽或截圖。

## 這一包已經設好的內容

| 項目 | 設定 |
|---|---|
| 欄位（`key`） | 姓名 `name`、電話 `phone`、公司名稱 `company`、職稱 `title`、Email `email` |
| `Code.gs` 的 `FORM_SOURCE` | `'custom-html'` |
| 必填 | 五個欄位都必填。貼碼五格都標了 `required`；OptimizePress 的表單設定裡也要五格都設必填 |
| 漏填時收件口怎麼做 | `REJECT_INCOMPLETE: false`：漏的那幾格留空、整筆照樣收下；只有缺 Email 不收 |
| 要貼給 OptimizePress 的表單碼 | `assets/optimizepress-custom-html.html`（五個 `<input>`） |

還沒填的只有兩樣：**收件網址**（步驟 3 才會拿到）和**下一頁網址**（問使用者）。

必填由誰來擋：表單畫面是 OptimizePress 的，所以**由 OptimizePress 的表單當場擋**，訪客才看得到提示。收件口預設不因為漏填而退件，因為訪客不一定看得到收件口的錯誤訊息；退件了訪客那邊卻照樣跳頁，那筆資料就無聲消失了。OptimizePress 擋不住時怎麼辦，見「完成的條件」第 4 項。

## 路線 A：Custom HTML 整合（這次用這條）

用這條的原因：Webhook 整合官方只送 Email、名字、姓氏，收不到電話、公司名稱、職稱。

官方文件寫的限制：不會執行 JavaScript；Email 必填；Extra fields 和 GDPR fields 不支援。

### 步驟

1. 問使用者兩件事：送出後要去的下一頁完整網址（`https://` 開頭）；同一個 Email 重複填要不要只留第一筆。
   - 把下一頁網址填進 `assets/Code.gs` 的 `CONFIG.NEXT_URL`。
   - 要擋重複，就把 `UNIQUE_KEY` 設成 `'email'`。
2. 跑 `node --test tests/code.test.mjs`，要全部通過。有 2 項顯示略過是正常的（那兩項檢查的是這次沒用到的 `embed.html`）。
3. 照 SKILL.md 步驟二做 Google 那邊：貼程式、執行 `setup`、部署、確認收件網址回 `"ready":true`。回試算表確認「表單回覆」分頁第一列是：送出時間、來源頁面、姓名、電話、公司名稱、職稱、Email。
4. 把 `assets/optimizepress-custom-html.html` 的 `action="…"` 換成收件網址。再跑一次測試，它會檢查網址格式。
5. 請使用者在 OptimizePress 編輯那一頁，點彈窗裡的 Optin Form，開整合精靈：
   - INTEGRATION：選 **Custom HTML**。
   - 把步驟 4 的表單碼整段貼進去。
   - FORM FIELDS：它會列出掃到的欄位。五個都選，**五個都設成必填**。畫面上找不到必填的選項，先記下來，驗收第 4 項會處理。
   - EXTRA FIELDS、GDPR：這個整合不支援，跳過。
   - POST ACTION／REDIRECT：選「送出後導向某個網址」那一類的選項，填**同一個**下一頁網址。
   - 走到 COMPLETE，儲存表單，再更新頁面。
6. 驗收，見下一節。

下一頁網址之所以兩邊都填（OptimizePress 的 REDIRECT 和 `CONFIG.NEXT_URL`）：官方文件沒寫送出後是照 REDIRECT 走，還是停在收件口回的頁面。兩邊都填，不管是哪一種，訪客都到得了下一頁，差別只在要不要多按一下。

表單上每一格顯示的文字、樣式、按鈕字樣，都在 OptimizePress 的編輯器裡調。只要不動欄位的 `name`，就不影響資料。

### 完成的條件

用**手機**、**無痕視窗**開那一頁，叫出彈窗，填一筆五格都有填的測試資料送出。四件事都成立才算完成：

1. 試算表「表單回覆」多了一列，五個欄位的內容都在對的那一欄，電話開頭的 0 還在。
2. 訪客有到下一頁。可能是直接跳過去，也可能先出現一個 Google 的「已收到」頁面，按「繼續下一步」才到。兩種都算，請告訴使用者實際是哪一種。
3. 測試那一列已經刪掉。
4. 必填有生效：再送一筆**只填 Email** 的。
   - 表單當場出現提示、送不出去 → 必填有生效，完成。
   - 送出去了，試算表多了一列只有 Email 的 → OptimizePress 沒有擋住。先回精靈的 FORM FIELDS 再找一次必填設定；真的沒有，就看第 2 項實際是哪一種跳法：
     - **先到 Google 的「已收到」頁**：訪客看得到收件口回的頁面。把 `Code.gs` 的 `REJECT_INCOMPLETE` 改成 `true`，貼回並重新部署新版本，再送一筆只填 Email 的，應該看到「資料沒有送出，『姓名』還沒有填」。
     - **直接跳到下一頁**：收件口退件訪客也看不到，資料還會消失，所以 `REJECT_INCOMPLETE` 維持 `false`。如實告訴使用者：目前必填擋不住，漏填的資料會照樣收下、那幾格是空的；請她帶這個狀況回頭找給她這包的人。

如果是「先到已收到頁、再按一下」，而使用者不想讓訪客多按一下：這是 Custom HTML 整合本身的行為，這包改不了；可以改走路線 B（但只收得到 Email 和姓名），或等網站搬家後改用 `embed.html`。

### 沒有多一列時：開偵錯紀錄

1. `Code.gs` 的 `DEBUG_LOG` 改成 `true` → 貼回 Apps Script → 部署 → 管理部署作業 → 編輯 → 版本選「新版本」→ 部署。
2. 再送一筆測試資料。
3. 看試算表的「收件紀錄（偵錯）」分頁：

| 看到什麼 | 意思 | 怎麼處理 |
|---|---|---|
| 多一列，處理結果是「已儲存」 | 通了 | 資料在「表單回覆」或「表單回覆（待整理）」分頁 |
| 多一列，處理結果是「沒有儲存：MISSING（欄位 email）」 | 資料有到，但 Email 那一格的名稱不是 `email` | 看「收到的原始內容」裡實際的名稱，把 `FIELDS` 裡的 `key` 改成一模一樣 → 貼回 → 重新部署新版本 |
| 「已儲存」，但試算表某幾欄是空的 | 那幾格的名稱和 `key` 不一樣，或 OptimizePress 沒把那幾格送出來 | 同上，照原始內容改 `key`；原始內容裡根本沒有那幾格，就回精靈的 FORM FIELDS 確認有選取 |
| 多一列，處理結果是「沒有儲存：INVALID_INPUT」 | 送來的格式這份程式讀不懂 | 拿「內容類型」和「收到的原始內容」對照 `Code.gs` 的 `parseBody_`、`unwrap_`，調整讀法 |
| 多一列，方式是 GET | OptimizePress 用 GET 送，這個收件口只收 POST | 確認貼的表單碼第一行有 `method="post"` |
| 完全沒有新的一列 | 資料沒有送到 Google | 確認貼的表單碼裡 `action` 是 `/exec` 結尾的收件網址、表單和頁面都有儲存 |

4. 修好之後，四件事都要做：`DEBUG_LOG` 改回 `false` 並重新部署新版本；刪掉「收件紀錄（偵錯）」分頁和測試那幾列；測試全部通過；重新做一次「完成的條件」。

## 路線 B：Webhook 整合（只收 Email 和姓名時）

OptimizePress 把資料直接送到收件網址，跳頁由它自己的 REDIRECT 設定處理。官方文件寫的限制：只會送 `email`、`first_name`、`last_name`；有開 GDPR 時另外有 `gdpr_confirmed`、`gdpr_declined`、`gdpr_confirmed_2`、`gdpr_declined_2`、`gdpr_note`。自訂欄位和隱藏欄位不支援。

1. 改 `assets/Code.gs` 的 `CONFIG`：

```js
  FIELDS: [
    { key: 'email',      label: 'Email', required: true,  max: 254, type: 'email' },
    { key: 'first_name', label: '名字',  required: false, max: 50 },
    { key: 'last_name',  label: '姓氏',  required: false, max: 50 }
  ],
  FORM_SOURCE: 'webhook',
```

   「表單回覆」分頁如果已經有別種欄位的資料，把 `SHEET_NAME` 換一個新名字。
2. 跑測試、做 Google 那邊（SKILL.md 步驟二；已經部署過就執行 `setup` 再重新部署新版本）。
3. OptimizePress 整合精靈：INTEGRATION 選 **Webhook** → 貼收件網址 → FORM FIELDS 選要送的欄位 → POST ACTION／REDIRECT 填下一頁網址 → COMPLETE → 儲存。
4. 一樣照「完成的條件」驗收；沒有多一列就開偵錯紀錄。官方沒寫 Webhook 用什麼格式送，這裡最需要看偵錯紀錄。

## 兩條都不通時

把實際看到的狀況（偵錯分頁那幾格、畫面上的訊息）整理給使用者，請她帶著這些找給她這包的人。

還有一個沒查證過的做法：不用 OptimizePress 的 Optin Form，改在頁面上放 SKILL.md 主流程的 `embed.html`。這需要頁面上能放「含 `<script>` 的 HTML」的元素；OptimizePress 編輯器裡有沒有這種元素、彈窗裡能不能放，都沒有查過。

## 其他有 Webhook 或自訂表單碼功能的工具

做法相同：`FORM_SOURCE` 設成 `'webhook'` 或 `'custom-html'`，送一筆測試資料，沒進來就開偵錯紀錄，照實際的欄位名稱設定 `FIELDS`。跳頁用那個工具自己的設定。
