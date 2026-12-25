#!/bin/bash
cd /data/repos/onosendai-v2-wt-mossvines
OUT=/data/Sync/agents/claude/onosendai/shots/mossweave-vines-study
L=/tmp/claude-1000/vines-chain.log; : > $L
run() { echo "== $*" >> $L; env "$@" /data/bin/browser-slot .scratch/vines-run.sh $OUT >> $L 2>&1; }
echo "== icon" >> $L
/data/bin/browser-slot node scripts/material-pictures.mjs --out $OUT/icon-after --write >> $L 2>&1
/data/bin/browser-slot node scripts/material-pictures.mjs --out $OUT/icon-after-large --side 512 --unit 384 >> $L 2>&1
run MODE=piece W=412
run MODE=piece W=1440
run MODE=perf N=50 W=1440 RATE=1
run MODE=perf N=500 W=1440 RATE=1
run MODE=perf N=50 W=412 RATE=4
run MODE=perf N=500 W=412 RATE=4
run W=412 DOWN=-8 STRIP=e
run W=1440 DOWN=-3 STRIP=e V=a,b,c,d,e,off
run W=1440 SKIP_COLUMN=1
run MODE=perf N=500 WIDE=d,e,b W=412
run MODE=perf N=500 WIDE=d,e,b W=1440
echo DONE >> $L
