#!/usr/bin/env bash
#
# verify-token.sh — 驗證 Instagram／Facebook token 是否真的可用
#
# 用法：  ./verify-token.sh ig      驗證 Instagram Login token
#         ./verify-token.sh fb      驗證 Facebook 使用者 token
#
# Token 從剪貼簿讀（先按複製再跑），或設環境變數 META_TOKEN。
# 本腳本永不輸出 token 內容，也不寫入任何檔案。
# token 不進 argv（ps 看得到）、不進暫存檔，只經由 stdin 交給 curl。

set -uo pipefail

API_VERSION="v23.0"
PLATFORM="${1:-}"

die() { printf '\n❌ %s\n' "$1" >&2; exit 1; }
ok()  { printf '✅ %s\n' "$1"; }

case "$PLATFORM" in
  ig|fb) ;;
  *) die "用法：$(basename "$0") ig    或    $(basename "$0") fb" ;;
esac

# ---------- 取得 token ----------
TOKEN=${META_TOKEN:-}

if [ -z "$TOKEN" ]; then
  if command -v pbpaste >/dev/null 2>&1; then
    printf '請先在 Meta 後台按「複製」把 token 複製起來，然後按 Enter 繼續…'
    if [ -t 0 ]; then read -r _; else printf '\n(非互動模式，直接讀剪貼簿)\n'; fi
    TOKEN="$(pbpaste)"
  else
    die "找不到剪貼簿工具。請改用：META_TOKEN='<你的token>' $(basename "$0") $PLATFORM"
  fi
fi

# ---------- 防呆 ----------
[ -n "$TOKEN" ] || die "剪貼簿是空的。請先複製 token 再跑一次。"

case "$TOKEN" in
  *[[:space:]]*) die "token 含有空白或換行，八成複製到多餘的東西。請重新複製。" ;;
  *'"'*|*'\'*)   die "token 含有引號或反斜線，不是正常的 token。請重新複製。" ;;
esac

case "$TOKEN" in
  *TOKEN*|*token*|*'<'*|*你的*|*範例*)
    die "這看起來是範例文字不是真的 token。請複製後台實際產生的那一串。" ;;
esac

if [ "${#TOKEN}" -lt 50 ]; then
  die "token 只有 ${#TOKEN} 個字元，太短了（正常是 100 字元以上）。可能只複製到一部分。"
fi

FP="$(printf '%s' "$TOKEN" | shasum -a 256 | cut -c1-12)"
printf '\n🔑 token 長度 %s、指紋 %s…（內容不會被顯示）\n\n' "${#TOKEN}" "$FP"

# ---------- 呼叫 API（token 只走 stdin，不進 argv）----------
call() {
  # $1 = 完整 URL；token 以 Authorization header 送出
  printf 'header = "Authorization: Bearer %s"\nurl = "%s"\nsilent\nshow-error\nmax-time = 20\n' \
    "$TOKEN" "$1" | curl -K - 2>&1
}

call_query() {
  # $1 = URL（token 已在 query 內），同樣只經由 stdin
  printf 'url = "%s"\nsilent\nshow-error\nmax-time = 20\n' "$1" | curl -K - 2>&1
}

show() {
  # 用 python3 只挑出安全欄位，絕不整包輸出（回應內可能含其他 token）
  printf '%s' "$1" | /usr/bin/python3 -c '
import json, sys
raw = sys.stdin.read()
try:
    d = json.loads(raw)
except Exception:
    print("  無法解析回應（不是合法 JSON）"); sys.exit(2)
if isinstance(d, dict) and "error" in d:
    e = d["error"]
    print("  Meta 回報錯誤：", e.get("message", "(無訊息)"))
    print("  type =", e.get("type"), " code =", e.get("code"))
    sys.exit(3)
for k in sys.argv[1:]:
    if k in d:
        print(f"  {k} = {d[k]}")
sys.exit(0)
' "${@:2}"
}

if [ "$PLATFORM" = "ig" ]; then
  printf '── Instagram ──\n'
  RESP="$(call "https://graph.instagram.com/${API_VERSION}/me?fields=id,username,account_type,media_count")"
  if show "$RESP" username account_type media_count id; then
    printf '\n'
    ACCT="$(printf '%s' "$RESP" | /usr/bin/python3 -c \
      "import json,sys; print(json.load(sys.stdin).get('account_type',''))" 2>/dev/null)"
    case "$ACCT" in
      BUSINESS|MEDIA_CREATOR|CREATOR) ok "這是專業帳號，可以走 API 發文。" ;;
      *) printf '⚠️  account_type 是 %s，不是專業帳號，自動發文會被擋。\n    請到 IG App 把帳號切換成專業帳號。\n' "${ACCT:-未知}" ;;
    esac
    printf '\n'
    ok "token 可用。"
    printf '\n提醒：長效 token 是 60 天，現在就去排一個 50 天後的提醒。\n'
  else
    printf '\n查 references/troubleshooting.md 的錯誤對照表。\n'; exit 1
  fi
else
  printf '── Facebook 使用者 ──\n'
  RESP="$(call "https://graph.facebook.com/${API_VERSION}/me?fields=id,name")"
  show "$RESP" name id || { printf '\n查 references/troubleshooting.md。\n'; exit 1; }

  printf '\n── token 權限與到期 ──\n'
  DBG="$(call_query "https://graph.facebook.com/${API_VERSION}/debug_token?input_token=${TOKEN}&access_token=${TOKEN}")"
  printf '%s' "$DBG" | /usr/bin/python3 -c '
import json, sys, datetime
try:
    d = json.loads(sys.stdin.read()).get("data", {})
except Exception:
    print("  無法解析"); sys.exit(0)
print("  scopes =", ", ".join(d.get("scopes", [])) or "(無)")
e = d.get("expires_at")
if e == 0:
    print("  到期 = 不會過期")
elif e:
    print("  到期 =", datetime.datetime.fromtimestamp(e).strftime("%Y-%m-%d %H:%M"))
print("  valid =", d.get("is_valid"))
'

  printf '\n── 他管理的粉專 ──\n'
  PAGES="$(call "https://graph.facebook.com/${API_VERSION}/me/accounts?fields=id,name")"
  printf '%s' "$PAGES" | /usr/bin/python3 -c '
import json, sys
try:
    d = json.loads(sys.stdin.read())
except Exception:
    print("  無法解析"); sys.exit(0)
if "error" in d:
    print("  錯誤：", d["error"].get("message")); sys.exit(0)
rows = d.get("data", [])
if not rows:
    print("  （空的）→ 多半是缺 pages_show_list 權限，或他不是粉專管理員")
for p in rows:
    print(f"  {p.get('name')}  (id={p.get('id')})")
print("\n  註：發文要用各粉專自己的 access_token，不是這支使用者 token。")
'
  printf '\n'; ok "查詢完成。"
fi
