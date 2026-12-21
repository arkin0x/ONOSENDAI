#!/bin/bash
mkdir -p lab-out
run() { n=$1; shift; REP_OUT=lab-out/$n.json npx vitest run --maxWorkers=1 --reporter=default --reporter=./lab/rep.mjs "$@" > lab-out/$n.log 2>&1; tail -6 lab-out/$n.log; }
for i in 1 2 3; do run qc$i src/test/__tests__/quietClock.test.ts src/store/__tests__/terrainShare.test.ts; done
