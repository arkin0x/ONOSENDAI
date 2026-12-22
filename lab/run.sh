#!/bin/bash
mkdir -p lab-out
run() { n=$1; shift; REP_OUT=lab-out/$n.json npx vitest run --maxWorkers=1 --reporter=default --reporter=./lab/rep.mjs "$@" > lab-out/$n.log 2>&1; tail -6 lab-out/$n.log; }
node lab/ext.mjs | tee lab-out/ext.txt
for t in imp.test.ts imp2.test.tsx; do n=${t%%.*}
  run $n --dir lab --experimental.importDurations.print --experimental.importDurations.limit=70 lab/$t
  for i in 1 2; do run $n-plain$i --dir lab lab/$t; done
  D=lab-out/prof-$n; npx vitest run --dir lab --maxWorkers=1 --execArgv=--cpu-prof --execArgv=--cpu-prof-dir=$PWD/$D lab/$t > /dev/null 2>&1
  for f in $(ls -S $D/*.cpuprofile | head -3); do python3 lab/prof.py $f 45 > $f.txt; done; rm -f $D/*.cpuprofile
done
run stage src/store/__tests__/{deployObjectCap.test.tsx,deploySplit.test.ts,bagAutoReference.test.ts}
