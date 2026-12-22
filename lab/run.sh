#!/bin/bash
mkdir -p lab-out
npx tsc --noEmit | tee lab-out/tsc.txt
Q=$(git grep -l "test/steadySpawn'" -- 'src/**/*.test.ts*')
for i in 1 2 3; do REP_OUT=lab-out/quiet$i.json npx vitest run --reporter=default --reporter=./lab/rep.mjs --silent=passed-only --maxWorkers=6 $Q src/store/__tests__/terrainShare.test.ts src/lib/__tests__/relayRateLimit.test.ts src/hud/__tests__/flareChipList.test.tsx > lab-out/quiet$i.log 2>&1; tail -6 lab-out/quiet$i.log; done
python3 lab/bunkeredge.py
python3 lab/mutants.py lab/mutants3.json --new
