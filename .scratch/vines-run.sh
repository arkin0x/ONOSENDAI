#!/bin/bash
# One browser-slot job: the dev server and the script, both ended before it exits.
cd /data/repos/onosendai-v2-wt-mossvines
PORT=${PORT:-5377}
node node_modules/vite/bin/vite.js --config vite.study.config.ts --port $PORT --strictPort > .scratch/vite-$PORT.log 2>&1 &
VP=$!
for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:$PORT/ && break; sleep 1; done
timeout ${LIMIT:-270} node scripts/mossweave-vines-study.mjs http://localhost:$PORT "$1"
RC=$?
kill $VP 2>/dev/null; wait $VP 2>/dev/null
exit $RC
