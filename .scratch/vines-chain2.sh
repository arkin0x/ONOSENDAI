#!/bin/bash
cd /data/repos/onosendai-v2-wt-mossvines
OUT=/data/Sync/agents/claude/onosendai/shots/mossweave-vines-study
L=/tmp/claude-1000/vines-chain2.log; : > $L
run() { echo "== $*" >> $L; env "$@" /data/bin/browser-slot .scratch/vines-run.sh $OUT >> $L 2>&1; }
run MODE=perf N=500 W=1440 RATE=1
run MODE=perf N=50 W=1440 RATE=1
run MODE=perf N=500 W=412 RATE=4
run MODE=perf N=50 W=412 RATE=4
run W=412 SKIP_COLUMN=1 V=d,e
run MODE=perf N=500 WIDE=e W=412
echo DONE >> $L
