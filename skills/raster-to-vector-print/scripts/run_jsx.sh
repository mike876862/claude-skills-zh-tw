#!/bin/zsh
# Run an ExtendScript (.jsx) in Adobe Illustrator through osascript, with an
# AppleEvent timeout and a try/catch wrapper that returns "ERR <msg> line <n>".
#
# usage: run_jsx.sh <script.jsx> [config.json] [timeout_seconds=300]
# env:   R2V_AI_APP  application name (default "Adobe Illustrator")
#
# The config path is passed to the script as the global R2V_CONFIG.
# On timeout (-1712) Illustrator may still be working: check the script's log file,
# do NOT force-quit (unsaved user documents may be open). A locked screen or an
# open modal dialog makes Illustrator stop answering AppleEvents.
set -u

jsx="${1:-}"
cfg="${2:-}"
secs="${3:-300}"
app="${R2V_AI_APP:-Adobe Illustrator}"

if [[ -z "$jsx" || ! -f "$jsx" ]]; then
  print -u2 "usage: run_jsx.sh <script.jsx> [config.json] [timeout_seconds]"; exit 2
fi
if [[ -n "$cfg" && ! -f "$cfg" ]]; then
  print -u2 "config not found: $cfg"; exit 2
fi
if [[ ! "$secs" =~ '^[0-9]+$' ]]; then
  print -u2 "timeout must be an integer (seconds)"; exit 2
fi
jsx="${jsx:A}"
[[ -n "$cfg" ]] && cfg="${cfg:A}"
for p in "$jsx" "$cfg"; do
  if [[ "$p" == *[\'\"\\]* ]]; then
    print -u2 "path must not contain quotes or backslashes: $p"; exit 2
  fi
done

js="var R2V_CONFIG = '${cfg}'; if (R2V_CONFIG === '') { R2V_CONFIG = undefined; } try { \$.evalFile(new File('${jsx}')); } catch (e) { 'ERR ' + e + ' line ' + e.line; }"

out=$(osascript \
  -e "with timeout of ${secs} seconds" \
  -e "tell application \"${app}\" to do javascript \"${js}\"" \
  -e "end timeout" 2>&1)
rc=$?
print -- "$out"
if [[ $rc -ne 0 ]]; then
  if [[ "$out" == *"-1712"* ]]; then
    print -u2 "TIMEOUT after ${secs}s: ${app} did not answer (screen locked, modal dialog, or long job). Check the log; do not force-quit."
    exit 124
  fi
  exit $rc
fi
[[ "$out" == ERR* ]] && exit 1
exit 0
