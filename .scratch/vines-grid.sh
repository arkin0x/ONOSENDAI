#!/bin/bash
# The grid pictures: the big wall from 3 blocks and from 8, and the small wall, at 412. $1 = before | after.
cd /data/repos/onosendai-v2-wt-mossvines
OUT=/data/Sync/agents/claude/onosendai/shots/mossweave-vines-study/grid
L=/tmp/claude-1000/vines-grid-$1.log; : > $L
run() { echo "== $*" >> $L; env "$@" /data/bin/browser-slot .scratch/vines-run.sh $OUT >> $L 2>&1; }
run MODE=perf N=500 WIDE=e,off W=412 WIDEZ=4 WLOOK=-8 NAME=$1-big-wall-3-blocks
run MODE=perf N=500 WIDE=e,off W=412 WIDEZ=9 WLOOK=-12 NAME=$1-big-wall-8-blocks
run W=412 SKIP_COLUMN=1 V=e,off WALLZ=-3
for v in e off; do mv $OUT/wall-$v-412x915.png $OUT/$1-small-wall-$v-412x915.png 2>/dev/null; done
echo DONE >> $L
