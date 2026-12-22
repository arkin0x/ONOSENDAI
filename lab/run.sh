#!/bin/bash
mkdir -p lab-out
npx tsc --noEmit | tee lab-out/tsc.txt
Q=$(git grep -l "import '.*test/quietClock'" -- 'src/**/*.test.ts*')
for i in 1 2 3; do REP_OUT=lab-out/quiet$i.json npx vitest run --reporter=default --reporter=./lab/rep.mjs --silent=passed-only --maxWorkers=3 $Q > lab-out/quiet$i.log 2>&1; tail -6 lab-out/quiet$i.log; done
python3 lab/mutants.py lab/mutants2.json
