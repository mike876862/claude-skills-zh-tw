# 選配：每來一筆就寄信通知自己

預設沒有這個功能，因為加了之後 Google 授權畫面會多要一項「以你的身分寄信」的權限。使用者明確說要通知時才加。

這段**沒有在真的 Google 上實跑過**，加完要實際送一筆確認信有收到。

## 改三個地方（都在 `Code.gs`）

1. `CONFIG` 裡加一行：

```js
  NOTIFY_EMAIL: '要收通知的信箱',
```

2. 檔案最下面加這個函式：

```js
function notify_(data) {
  if (!CONFIG.NOTIFY_EMAIL) return;
  try {
    var lines = CONFIG.FIELDS.map(function (field) {
      return field.label + '：' + (data[field.key] || '（沒填）');
    });
    MailApp.sendEmail(CONFIG.NOTIFY_EMAIL, '有新的表單資料', lines.join('\n'));
  } catch (mailError) {
    // 寄信失敗不能影響存檔：資料已經在試算表裡了。
    console.error(mailError);
  }
}
```

3. 在 `save_` 函式裡，`SpreadsheetApp.flush();` 的下一行加：

```js
  notify_(data);
```

## 讓它生效

1. 貼回 Apps Script，再執行一次 `setup`（會再跳一次授權，這次多了寄信權限）。
2. 部署 → 管理部署作業 → 編輯 → 版本選「新版本」→ 部署。
3. 從網頁送一筆測試資料，確認信有收到（也看一下垃圾信匣）。

## 限制

一般 Gmail 帳號用 Apps Script 寄信，每天大約 100 位收件者；實際數字以 Google 官方的配額說明為準。超過之後信寄不出去，但資料照樣會存進試算表。
