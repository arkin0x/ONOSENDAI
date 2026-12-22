#!/bin/bash
mkdir -p lab-out
bash .github/suite/browser.sh > lab-out/browser.txt 2>&1
python3 lab/audit.py
for i in 1 2 3; do npx vitest run --maxWorkers=3 src/workshop/__tests__/workshopTouchScroll.test.tsx src/terrain/__tests__/bagDragBrowser.test.tsx src/hud/__tests__/wordsFitLayout.test.ts 2>&1 | tail -30 >> lab-out/touch.txt; done
timeout 12m python3 lab/mutants.py lab/mutants6.json
timeout 40m python3 lab/csspins.py
