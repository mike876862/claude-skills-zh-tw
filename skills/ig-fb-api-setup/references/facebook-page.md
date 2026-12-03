# 路線 B：Facebook Login（自動發粉專）

主機是 `graph.facebook.com`，和路線 A 完全分開。

> ⚠️ **可信度分級——先講清楚，不要假裝。**
> 路線 A 的每一條坑都是實跑撞出來的。
> **這一份沒有經過同一台機器的實測**，是依 Meta 官方文件整理的標準流程。
> 帶人走的時候要明講：「這條我按官方文件帶你，遇到跟我描述不一樣的畫面，
> 以你螢幕上的為準，我們一起看。」
> 撞到新的坑就補進 `troubleshooting.md`，這份文件才會慢慢變成實測版。

---

## 和路線 A 的差別

| | A：Instagram Login | B：Facebook Login |
|---|---|---|
| 主機 | `graph.instagram.com` | `graph.facebook.com` |
| 要粉專嗎 | 不用 | **一定要**，而且他要是管理員 |
| 拿到的 token | 使用者 token | **粉專 token**（要多換一手） |
| 兩者能互換嗎 | ❌ 完全不能 | ❌ |

---

## 步驟

### 1. 建立／沿用 Meta App

同路線 A 第 1 步。已經為了 IG 建過的話可以沿用同一個 App，加入
**Facebook 登入** 產品即可。

### 2. 要的權限

- `pages_show_list`（列出他管理的粉專）
- `pages_read_engagement`（讀粉專資料）
- `pages_manage_posts`（**發文必要**）

> 這幾個權限在 App 上線給他人使用前需要通過 Meta 的應用程式審查。
> **但他自己是 App 管理員的話，不必審查就能對自己的粉專操作**——
> 這是絕大多數人的情境，不要一開始就嚇他說要送審。

### 3. 拿使用者 token

最快的方法是 **Graph API 測試工具**
（<https://developers.facebook.com/tools/explorer/>）：
選他的 App → 選權限 → 產生存取權杖 → 授權。

這樣拿到的是**短效**使用者 token（約 1～2 小時），只夠測試用。

### 4. 換成 60 天長效使用者 token

```
GET https://graph.facebook.com/v23.0/oauth/access_token
  ?grant_type=fb_exchange_token
  &client_id=<App ID>
  &client_secret=<App Secret>
  &fb_exchange_token=<短效 token>
```

> 注意這裡的參數叫 `fb_exchange_token`，
> 和路線 A 的 `ig_exchange_token` 不一樣，**兩邊不要互抄**。

### 5. 換成粉專 token ← 這一步很多人漏掉

用長效**使用者** token 去打：

```
GET https://graph.facebook.com/v23.0/me/accounts
```

回應裡每個粉專都各自帶一支 `access_token`——**那個才是發文要用的**。
拿使用者 token 直接去發粉專貼文會被拒絕。

> 由長效使用者 token 換出來的粉專 token 通常**不會過期**。
> 但別把「不會過期」當成永久保證：他改密碼、移除 App 授權、
> 或 Meta 那邊有任何權限變動，都會讓它失效。驗證腳本還是要定期跑。

### 6. 驗證

```bash
~/.claude/skills/ig-fb-api-setup/scripts/verify-token.sh fb
```

會回報：使用者名稱、他管理的粉專清單、token 的權限與到期時間。
**腳本不會印出任何粉專 token 內容。**

### 7. 發一則貼文

```
POST https://graph.facebook.com/v23.0/<page-id>/feed
  message=<內容>
  access_token=<粉專 token>
```

先發一則測試貼文（設不公開或發完馬上刪），確認真的通了再接自動化。

---

## 已知會咬人的地方

- **App ID 一樣有兩組的問題。** 路線 A 那個坑在這裡同樣要小心——
  確認你複製的是 App 主控板上的 App ID，不是某個產品頁內的其他 ID。
- **粉專新版體驗（New Pages Experience）** 的權限模型和舊版不同，
  角色設定的位置也不一樣。他的粉專是新版的話，以畫面為準。
- **`me/accounts` 回空陣列** 幾乎都是權限沒給齊（缺 `pages_show_list`）
  或者他其實不是那個粉專的管理員，不是 token 壞掉。
