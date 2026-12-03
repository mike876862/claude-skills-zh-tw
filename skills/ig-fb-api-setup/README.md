# ig-fb-api-setup

一個 Claude Code 技能包：帶完全沒碰過 Meta 後台的人，
走到「手上有一支能用的 Instagram／Facebook 長效 API token」，並且能直接發出第一則貼文。

## 安裝

把 `ig-fb-api-setup` 整個資料夾放進你的技能目錄：

```bash
mkdir -p ~/.claude/skills && cp -R ig-fb-api-setup ~/.claude/skills/
```

重開 Claude Code，然後直接說：

> 我想讓程式自動發 IG

或輸入 `/ig-fb-api-setup`。

## 裡面有什麼

| 檔案 | 內容 |
|---|---|
| `SKILL.md` | 主流程：先分流 IG／FB，再逐步帶，每步驗證 |
| `references/instagram-login.md` | IG 完整步驟（**實跑驗證過**），含 7 個踩坑點 |
| `references/facebook-page.md` | FB 粉專步驟（依官方文件整理，未實測） |
| `references/troubleshooting.md` | 錯誤訊息 → 真正原因 → 對策對照表 |
| `references/publishing.md` | 發布說明：圖片規格、結束碼、刻意沒做的事 |
| `scripts/verify-token.sh` | 驗證 token 真的可用，不印出 token 內容 |
| `scripts/publish-ig.mjs` | **發布器**：單張／輪播，零套件依賴 |
| `scripts/post.example.json` | 發布設定檔範例 |

## 為什麼不直接看官方文件

官方文件會告訴你流程，不會告訴你這些：

- Meta 後台有**兩組不同的 App ID**，填錯不會當場報錯，會在很後面才爆。
- 長效 token 交換是 **GET 不是 POST**，大量教學（含舊版官方文件）寫錯。
- Redirect URI **不接受 `http://localhost`**，重試幾次都一樣。
- 「開發人員角色不足」的真正意思是「去 Instagram 網頁接受測試員邀請」。
- 後台權杖產生器發的**本來就是長效**，再去交換會回錯誤碼 452 嚇死你。

這些每一條都是實際撞出來的，出處寫在 `troubleshooting.md`。

## 這個包不會做的事

- 不代你登入、不輸入你的帳密、不替你按「允許」——token 是你的私人金鑰。
- 不涵蓋 Meta 廣告（Marketing API），那是另一套。
- 不負責貼文內容本身。

## 驗證日期

路線 A（Instagram Login）的細節在 **2026-08** 於 macOS 實跑驗證，
API 版本 `v23.0`。Meta 後台改版頻繁，畫面和描述不一致時以你螢幕上的為準。
