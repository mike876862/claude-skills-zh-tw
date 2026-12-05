# 繁中 Claude 技能包

給台灣小品牌、講師、接案者用的 Claude Code 技能。每一支都是在真實工作裡跑過、踩過坑才整理出來的。

## 技能一覽

| 技能 | 一句話 | 需要什麼 |
|---|---|---|
| [`ig-fb-api-setup`](skills/ig-fb-api-setup) | 從零拿到 IG／FB 長效 API token，直接發單張或輪播 | Meta 帳號、Node.js 20+ |
| [`form-to-sheet`](skills/form-to-sheet) | 網站報名表接 Google 試算表，存好才跳下一頁 | Google 帳號（不用伺服器、不用金鑰） |
| [`raster-to-vector-print`](skills/raster-to-vector-print) | JPG／PNG 描成印刷廠可用的向量檔，檢查 0.2 mm 印不印得出來 | Python 3、OpenCV；出 .ai 要 Illustrator |
| [`web-arch-teardown`](skills/web-arch-teardown) | 丟網址，只讀公開資料，拆出框架、託管、金流、追蹤碼 | 能用瀏覽器工具的 Claude |
| [`account-teardown`](skills/account-teardown) | 拆 Threads／IG 帳號的開場句型與爆文結構（學框架、不抄內容） | 沒登入的瀏覽器 |
| [`course-sales-page`](skills/course-sales-page) | 寫或重寫課程銷售頁：先卡三個問題，再照節拍寫 | 無 |

## 安裝

```bash
git clone https://github.com/mike876862/claude-skills-zh-tw.git
mkdir -p ~/.claude/skills
cp -R claude-skills-zh-tw/skills/<技能名> ~/.claude/skills/
```

重開 Claude Code，用技能描述裡的說法叫它，例如「我想讓程式自動發 IG」。

## 原則

- 不存任何金鑰、token；需要時由你自己貼進環境變數。
- 會對外送出的動作（發文、寄信）一定先停下來讓你確認。
- 拆別人的帳號或網站只讀公開資料，不打對方後端、不掃描。

## 一起改

歡迎開 Issue 或送 PR：踩到新的坑、平台改版、或你在別的情境用出新做法，都可以補進來。
新技能請附一段「實際跑過的結果」，沒跑過的步驟要標「未實測」。

## 授權

MIT
