# 錯誤對照表

**先查這裡再猜。** 標 ✅ 的是實跑撞過並找到對策的，標 📄 的是依官方文件整理。

| | 症狀 | 真正原因 | 對策 |
|---|---|---|---|
| ✅ | 「開發人員角色不足」 | Instagram 測試員邀請還停在**待確認** | 帳號本人到 IG 網頁版 → 設定 → 應用程式和網站 → **測試員邀請** → 接受，再回後台重新整理 |
| ✅ | 看到「應用程式審查」「商家驗證」以為自己做不到 | 那是給「讓別人登入你的 App」用的 | 發自己的帳號**完全不用送審**。App 停在「調整中」就能發文，見 `instagram-login.md` A-1 開頭 |
| ✅ | 新增用戶對話框裡**找不到** Instagram 測試者角色 | 上方那幾個是 Meta App 的角色，同名不同物 | 捲到對話框**最底部**的「此應用程式的其他角色」，選了之後搜尋框才會出現 |
| ✅ | 長效交換回 `Session key invalid`（452） | 你手上那支**本來就是長效**的，不需要也不能再換 | 直接用原本那串。只有自己走 OAuth 拿到短效的才要交換 |
| ✅ | `long_token_exchange_failed` | 用了 **POST**，但這個端點要 **GET** | 改成 `GET graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=…&access_token=…` |
| ✅ | 「儲存重新導向 URI 時發生錯誤」 | Meta **不接受 `http://localhost`** | 換成可驗證的 HTTPS 網址。不要重試 localhost，重試幾次都一樣 |
| ✅ | `OAuthException` code **190**：`Failed to decrypt` 或 `Cannot parse access token` | token 本身壞了——複製不完整、複製到別的字串，或**用錯主機**（IG token 打了 `graph.facebook.com`，或反過來） | 先確認你打的主機和 token 的來源一致（路線 A→`graph.instagram.com`，路線 B→`graph.facebook.com`），再重新複製一次完整 token |
| ✅ | `OAuthException` code **190**：`Session has expired` | 就是過期了 | 60 天到了要重跑一次授權。這不是設定錯誤，不用回頭查前面的步驟 |
| ✅ | 一切照做，但呼叫 API 時出現看不懂的錯 | 填成**父層 Meta App ID**，不是 Instagram App ID | 兩者是不同的數字。只從「設定含有 Instagram 登入的 API」頁面讀 ID 與 Secret |
| ✅ | 帳號明明對，卻被判定 identity mismatch | `user_id` 是 16+ 位整數，JS `JSON.parse` **精度損失** | parse 前先把 `user_id` 轉字串（正則見 `instagram-login.md`） |
| ✅ | 使用者按了「允許」，但你這邊永遠收不到 callback | HTTPS relay／callback 網址其實是 **404** 或掛了 | 先用假的 `state`／`code` 測 callback 回不回得了 302，通了再請他重按。**不要一直叫他重按** |
| ✅ | 在 Meta 後台用腳本複製欄位，回 `NotAllowedError` 或複製到空的 | Meta 擋頁面發起的剪貼簿存取 | 用網站自己的**複製按鈕**，或選取後送真實 `cmd+c` 鍵盤事件 |
| ✅ | 發文回 `duplicate_caption_found` | 完整文案和既有貼文**一模一樣** | 只換封面或 CTA 不夠，要真的改文案。發布前用完整 caption 比對既有貼文 |
| ✅ | 貼文發出去了但**沒有文案** | 從網頁版 UI 補文案，請求根本沒把 caption 送出去 | 用官方 API 在建立時就帶 caption。發布後從**公開頁**讀回 caption 確認，不要只看編輯欄的字數 |
| ✅ | 輪播只發出封面一張，或比例被壓扁 | 上傳時命中單檔 input，或沒選對裁切比例 | 用官方 API 建 container 時逐張指定。發布後回讀 `media_type=CAROUSEL_ALBUM` 和每張的實際尺寸 |
| 📄 | `me/accounts` 回空陣列 | 缺 `pages_show_list` 權限，或他不是該粉專管理員 | 補權限重新授權；確認他在粉專的角色 |
| 📄 | 粉專發文被拒絕 | 拿**使用者 token** 去發，沒換成**粉專 token** | 先打 `me/accounts` 取出該粉專自己的 `access_token` |

---

## 通則：Meta 的錯誤訊息不可信

實測下來，Meta 後台與 API 有三種很花時間的行為模式：

1. **填錯不當場報錯。** 錯的 App ID、錯的欄位，多半要到很後面才爆，
   而且爆的地方跟真正的原因無關。
   → 所以每一步都要 read-back，不要相信「存檔成功」的提示。

2. **錯誤訊息指向錯的方向。** `Session key invalid` 的真正意思是
   「你根本不需要做這一步」；`long_token_exchange_failed` 不會告訴你是
   HTTP method 錯了。
   → 錯誤訊息只當線索，不當結論。

3. **同一個名詞有兩個東西。** App ID 有兩組、角色清單有兩份。
   → 看到名詞相同時，先確認你在哪個頁面上讀到它。

## 通則：同一招最多試兩次

同樣的錯試兩輪還是不行，**停下來換方法**，不要第三次原地重試。
Meta 這邊特別容易出現「重試一百次都一樣」的狀況——
localhost redirect URI 就是典型：那不是暫時性錯誤，是它就是不支援。

## 通則：結果不明 ≠ 失敗

發布類的請求（`media_publish`、粉專 `feed`）如果送出後回應不明，
**預設當成「可能已經成功」**，先去平台上人工確認，不要重送。
重送的代價是重複貼文，而且對外可見。
