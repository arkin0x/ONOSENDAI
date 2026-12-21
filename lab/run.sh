#!/bin/bash
mkdir -p lab-out
npx --no-install playwright install --with-deps chromium > /dev/null 2>&1
nproc; free -g | head -2; grep -m1 'model name' /proc/cpuinfo
for i in 1 2; do node lab/browser.mjs; done 2>&1 | tee lab-out/browser.txt
REP_OUT=lab-out/all.json timeout 1500 npx vitest run --config lab/vitest.config.mts --reporter=./lab/rep.mjs --reporter=default --silent=passed-only > lab-out/all.log 2>&1
tail -12 lab-out/all.log
