#!/bin/bash
mkdir -p lab-out
npx tsc --noEmit | tee lab-out/tsc.txt
npx --no-install playwright install --with-deps chromium > /dev/null 2>&1
run() { n=$1; shift; REP_OUT=lab-out/$n.json npx vitest run --reporter=default --reporter=./lab/rep.mjs --silent=passed-only "$@" > lab-out/$n.log 2>&1; tail -6 lab-out/$n.log; }
F=$(cat lab/browser.txt)
run layout --maxWorkers=2 src/test $F
git stash -q 2>/dev/null; true
