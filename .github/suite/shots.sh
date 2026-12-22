#!/bin/bash
# Runs one script from the app's scripts/ against its dev server, pictures into ./shots, for .github/workflows/shots.yml.
# Meant to run with no network but this machine's own loopback: it checks that first, and stops if it can get out.
# SCRIPT, ARGS and SETTINGS come from whoever starts the run: they are checked and never evaluated as shell.
set -uo pipefail
mkdir -p shots
# How it went, for /data/bin/onosendai-shots (result.txt) and for the run's page: the run itself is green either way.
result() { # started exit why
  printf 'started=%s\nexit=%s\nwhy=%s\n' "$1" "$2" "$3" >shots/result.txt
  { [ "$1 $2" = 'yes 0' ] && echo "## PASSED: $SCRIPT" || echo "## FAILED: $SCRIPT"; echo; echo "$3"; } >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
}
fail() { echo "::error::$1"; result "${started:-no}" 1 "$1"; exit 1; }
[[ "$SCRIPT" =~ ^[A-Za-z0-9._/-]+\.mjs$ && "$SCRIPT" != *..* && -f "scripts/$SCRIPT" ]] || fail "no scripts/$SCRIPT on this branch (give the file name, for example held-light-shots.mjs)"
read -ra args <<<"${ARGS:-}"
read -ra settings <<<"${SETTINGS:-}"
for s in "${settings[@]}"; do [[ "$s" =~ ^[A-Z][A-Z0-9_]*= ]] || fail "settings look like ONLY=group SIZE=phone, not $s"; done

# /proc/net is this namespace's own; /sys still shows the machine's.
links=$(tail -n +3 /proc/net/dev | cut -d: -f1 | xargs)
if [ "$links" != lo ] || (exec 3<>/dev/tcp/1.1.1.1/443) 2>/dev/null; then fail "the network is open ($links): not running, so nothing can reach a relay"; fi
echo 'Network: loopback only. No relay or any other host can be reached.'

CHROME=$(node -p "require('playwright').chromium.executablePath()")
export CHROME OUT=shots
npx --no-install vite --port 5400 --strictPort >vite.log 2>&1 &
vite=$!
trap 'kill $vite 2>/dev/null' EXIT
for _ in $(seq 60); do curl -sf -o /dev/null http://localhost:5400/ && break; sleep 1; done
curl -sf -o /dev/null http://localhost:5400/ || { cat vite.log; fail 'the dev server did not start'; }
started=yes
env "${settings[@]}" timeout -k 10 1500 node "scripts/$SCRIPT" http://localhost:5400/ shots "${args[@]}" 2>&1 | tee shots/log.txt
code=${PIPESTATUS[0]}
n=$(find shots -type f ! -name log.txt ! -name result.txt | wc -l)
echo "scripts/$SCRIPT exited $code and left $n files" | tee -a shots/log.txt
[ "$n" -gt 0 ] || fail 'no pictures in shots/. The script may take its folder another way: try the setting SHOTS=shots'
result yes "$code" "scripts/$SCRIPT exited $code and left $n files"
exit "$code"
