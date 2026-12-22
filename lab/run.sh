#!/bin/bash
mkdir -p lab-out
export LAB_MODE=$1
[ "$1" = idle ] && npx --no-install playwright install --with-deps chromium > /dev/null 2>&1
REP_OUT=lab-out/$1-${2%/*}.json npx vitest run --config lab/vitest.config.mts --shard=$2 --reporter=./lab/rep.mjs --reporter=default --silent=passed-only > lab-out/$1-${2%/*}.log 2>&1
mv lab-out/idle.jsonl lab-out/$1-${2%/*}.jsonl
tail -12 lab-out/$1-${2%/*}.log; true
