#!/bin/bash
mkdir -p lab-out
npx tsc --noEmit | tee lab-out/tsc.txt
run() { n=$1; shift; REP_OUT=lab-out/$n.json npx vitest run --reporter=default --reporter=./lab/rep.mjs --silent=passed-only "$@" > lab-out/$n.log 2>&1; tail -6 lab-out/$n.log; }
for i in 1 2 3; do run quiet$i --maxWorkers=2 src/test/__tests__/quietClock.test.ts src/store/__tests__/chainRowsStore.test.ts src/store/__tests__/cloudResumeHydration.test.ts src/store/__tests__/doorFailures.test.ts src/store/__tests__/hiddenStorage.test.ts src/store/__tests__/importMultiKit.test.tsx src/lib/__tests__/ownCatchUp.test.ts src/tutorial/__tests__/terrainRoute.test.ts src/store/__tests__/walkWell.test.ts src/store/__tests__/tutorial.test.ts src/terrain/__tests__/savedGlyphs.test.tsx src/lib/__tests__/relayRateLimit.test.ts src/store/__tests__/walkFluid.test.ts src/store/__tests__/chainDiet.test.ts; done
python3 lab/mutants.py lab/mutants1.json
