#!/bin/bash
# What the lab measures this time.
mkdir -p lab-out
prof() { n=$1; shift; D=lab-out/prof-$n; mkdir -p $D
  REP_OUT=lab-out/$n.json npx vitest run --maxWorkers=1 --reporter=default --reporter=./lab/rep.mjs --execArgv=--cpu-prof --execArgv=--cpu-prof-dir=$PWD/$D "$@" > $D/log 2>&1
  tail -8 $D/log
  for f in $(ls -S $D/*.cpuprofile | head -4); do python3 lab/prof.py $f 45 > $f.txt; done; rm -f $D/*.cpuprofile; }
for t in src/store/__tests__/{terrainShare,chainRowsStore,deployObjectCap,chainDiet,deploySplit,hiddenStorage,secretsScale,walkContactMatrix,importMultiKit,cloudResumeHydration,workshopIdbStorage,bagAutoReference,doorFailures}.test.ts* src/hooks/__tests__/{bunkerAuthLists,terrainScan}.test.ts* src/lib/__tests__/{ownCatchUp,ownCatchUpLongest,terrainRevision5}.test.ts src/lib/eventDb/__tests__/chainBuilderTags.test.ts src/tutorial/__tests__/terrainRoute.test.ts src/lib/hyperspace/__tests__/{ridePool,landfallSlack}.test.ts; do prof $(basename $t | cut -d. -f1) $t; done
