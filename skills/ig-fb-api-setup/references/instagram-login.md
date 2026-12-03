# 路線 A：Instagram Login（自動發 IG）

用的是 **Instagram API with Instagram Login**，主機是 `graph.instagram.com`。
這條路**不需要**綁 Facebook 粉專。

> 版本註記：以下細節在 **2026-08** 於 macOS 實跑驗證，API 版本 `v23.0`。
> Meta 後台改版頻繁——按鈕位置以他螢幕上的現況為準，你只負責認得「哪個欄位是對的」。

---

## 先決定走哪一種

| | A-1 權杖產生器 | A-2 完整 OAuth |
|---|---|---|
| 適合 | **只發自己的帳號**（絕大多數人） | 要讓別人也能授權給你的服務 |
| 難度 | 20 分鐘 | 半天起跳，要有 HTTPS 網域 |
| 拿到的 | 直接就是 60 天長效 token | 要自己走 code→短效→長效 |

**預設帶他走 A-1。** 除非他明確說「我要做一個給客戶用的服務」，
否則不要讓他去架 OAuth callback，那是完全不必要的痛苦。

---

## A-1：權杖產生器（推薦）

> ✅ **先安心：走這條完全不用送審。**
> 不用商家驗證、不用技術供應商認證、不用 App Review、不用把 App 發佈上線、
> 不用隱私政策網址、不用付錢。App 停在「調整中」模式就能正常發自己的文。
>
> 唯一要做的是把自己的 IG 加成自己 App 的 Instagram 測試人員（第 3 步）——
> 那是**自助操作、即時生效、沒有人審核你**，跟送審完全是兩回事。
>
> 送審是給「要讓陌生人登入你的 App」的服務用的。他不是在做那個。

### 1. 建立 Meta App

到 <https://developers.facebook.com/apps/> → 建立應用程式。
用途選 **「其他」**，類型選 **「商業」**。

### 2. 加入 Instagram 產品

進 App 後在產品清單加入 **Instagram**，找到
**「設定含有 Instagram 登入的 API」**（API setup with Instagram login）。

> ⚠️ 有些帳號看到的是「使用案例」介面。認的是**功能名稱**不是路徑：
> 你要找的是含 "Instagram login" 字樣那一個。

### 3. 把他的 IG 帳號加成測試者 ← 最多人卡在這

**這一步有兩個坑，兩個都會讓他卡住而且錯誤訊息毫無幫助。**

**坑 1：角色藏在對話框最底部。**
在「新增用戶」對話框裡，上方那幾個角色（管理員、開發人員…）是
**Meta App 的角色，同名不同物**，選了沒用。
要往下捲到最底的 **「此應用程式的其他角色」** 區塊，
裡面才有 Instagram 測試者。選了之後搜尋框才會出現。

**坑 2：邀請要由帳號本人到 Instagram 接受。**
加完之後角色會顯示「待確認」。這時去做下一步會得到
**「開發人員角色不足」**，而訊息完全沒提到要去接受邀請。

請他到 **Instagram 網頁版** → 設定 → 應用程式和網站 → **測試員邀請** → 接受。
回到 Meta 後台重新整理，角色從「待確認」變成已接受，才能往下。

### 4. 產生權杖

回到「設定含有 Instagram 登入的 API」，找到產生存取權杖的按鈕，
選他的 IG 帳號，走完授權。

**確認拿到的權限至少包含：**

- `instagram_business_basic`（讀帳號資料）
- `instagram_business_content_publish`（發文，要自動發就必須有）

### 5. 複製 token ← 這裡也有坑

**用網站自己的複製按鈕**，不要用選取後貼上，也不要用任何頁面內腳本複製。
Meta 後台會擋頁面發起的剪貼簿存取，會靜默失敗或複製到不完整的字串。

### 6. 不要再做長效交換 ← 白費力氣而且會嚇到他

**權杖產生器發出來的本來就是 60 天長效權杖。**
再拿去跑長效交換會回 `Session key invalid`（錯誤碼 452），
新手看到會以為前面全做壞了，其實原本那串就能用。

**直接拿它去驗證。** 只有走 A-2 自己拿到短效 token 的人才需要交換。

### 7. 驗證

```bash
~/.claude/skills/ig-fb-api-setup/scripts/verify-token.sh ig
```

回報 `account_type` 是 `BUSINESS` 或 `MEDIA_CREATOR`、username 是他的帳號，
就成功了。

---

## A-2：完整 OAuth（只有要給別人用才走）

### 1. 用對 App ID ← 這是最貴的坑

Meta 後台有 **兩組不同的 ID**，長得一樣、都叫 App ID：

| 欄位 | 在哪 | 能不能用 |
|---|---|---|
| Meta App ID | 網址列、主控板上方 | ❌ **不能填** |
| **Instagram App ID** | 「設定含有 Instagram 登入的 API」頁面內 | ✅ 要用這個 |

Instagram App Secret 同理，只從 Instagram 登入設定頁讀。

**填錯的症狀最惡劣：不會當場報錯**，而是後面交換 token 時失敗，
或更晚才在別的地方爆炸，讓人完全查不到源頭。

### 2. Redirect URI 不能用 localhost

填 `http://localhost:xxxx/...` 會直接**儲存失敗**（訊息只說「儲存重新導向 URI 時發生錯誤」）。
不要重試，它就是不支援。

必須是**可驗證的 HTTPS 網址**。本機開發的作法：
架一個單一路徑的 HTTPS relay，把一次性的 `code`／`state` 立刻轉回
`127.0.0.1`，**不要把整個本機服務公開出去**。

存好之後一定要 read-back 確認真的存進去了，並且該網址真的回得了 200／302；
relay 掛掉會讓使用者按了「允許」卻永遠沒有 callback，
而後台不會告訴你任何事。

### 3. 授權碼 → 短效 token（POST）

```
POST https://api.instagram.com/oauth/access_token
Content-Type: application/x-www-form-urlencoded

client_id=<Instagram App ID>
client_secret=<Instagram App Secret>
grant_type=authorization_code
redirect_uri=<與後台完全一致>
code=<callback 拿到的 code>
```

### 4. 短效 → 60 天長效（**GET**，不是 POST）← 坑

```
GET https://graph.instagram.com/access_token
  ?grant_type=ig_exchange_token
  &client_secret=<Instagram App Secret>
  &access_token=<短效 token>
```

**這一步必須是 GET。** 網路上大量教學（和舊版官方文件）寫 POST，
照著做會回 `long_token_exchange_failed`，而且錯誤訊息不會告訴你是 method 錯。
Meta 在 2026-03-13 的文件明確要求伺服器端 GET。

⚠️ 這個 URL 同時含 App Secret 和 token。**只能存在記憶體**，
不要寫進 log、不要進錯誤訊息、不要進資料庫。

### 5. 如果你用 JavaScript／TypeScript 接 ← 隱形資料損毀

交換回應裡的 `user_id` 是 **16 位以上的未加引號整數**。
`JSON.parse` 會把它轉成 Number 而**精度損失**，
結果就是「正確的帳號被判定成帳號不符」，而且你完全看不出哪裡錯。

在 parse 之前先把它安全轉成字串：

```js
payload.replace(/("user_id"\s*:\s*)(\d{16,})(?=\s*[,}])/gu, '$1"$2"')
```

其他欄位不要動。

---

## 拿到之後怎麼收

- **不要**寫進 repo 裡任何檔案，不要進 `.env` 然後忘記 gitignore。
- macOS 建議放 **Keychain**；程式啟動時才讀出來。
- 要記錄「有沒有設定成功」的話，只存**指紋**（前後幾碼或雜湊），不要存原文。

## 常用端點速查

主機 `https://graph.instagram.com/v23.0`，都帶 `Authorization: Bearer <token>`：

| 用途 | 端點 |
|---|---|
| 我是誰 | `GET /me?fields=id,username,account_type,media_count` |
| 我的貼文 | `GET /me/media?fields=id,caption,media_type,permalink,timestamp` |
| 建立圖片容器 | `POST /<user-id>/media` |
| 查容器狀態 | `GET /<container-id>?fields=id,status_code,status` |
| 正式發布 | `POST /<user-id>/media_publish` |

> 發布流程是**兩段式**：先建 container，輪詢到 `FINISHED`，再 publish。
> `media_publish` 送出後如果回應不明，**絕對不要重送**——
> 很可能已經發出去了，重送會變成重複貼文。先去 IG 上人工確認。
