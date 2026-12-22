#!/bin/bash
mkdir -p lab-out
npx tsc --noEmit | tee lab-out/tsc.txt
for i in 1 2 3; do REP_OUT=lab-out/quiet$i.json npx vitest run --reporter=default --reporter=./lab/rep.mjs --silent=passed-only src/store/__tests__/terrainShare.test.ts src/lib/__tests__/relayRateLimit.test.ts src/tutorial/__tests__/deckWall.test.ts > lab-out/quiet$i.log 2>&1; tail -6 lab-out/quiet$i.log; done
python3 lab/mutants.py lab/mutants3.json --new
python3 lab/edges.py
