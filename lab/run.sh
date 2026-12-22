#!/bin/bash
mkdir -p lab-out
npx --no-install playwright install --with-deps chromium > /dev/null 2>&1
mkdir -p ~/.config/fontconfig && cp .github/suite/fonts.conf ~/.config/fontconfig/fonts.conf && fc-cache
timeout 30m python3 lab/audit.py
cp lab/wordsfit.ts src/hud/__tests__/wordsFitLayout.test.ts
cp lab/touchscroll.tsx src/workshop/__tests__/workshopTouchScroll.test.tsx
for i in 1 2 3; do npx vitest run --maxWorkers=3 src/workshop/__tests__/workshopTouchScroll.test.tsx src/terrain/__tests__/bagDragBrowser.test.tsx src/hud/__tests__/wordsFitLayout.test.ts 2>&1 | tail -30 >> lab-out/touch.txt; done
timeout 15m python3 lab/mutants.py lab/mutants6.json
timeout 8m python3 lab/imports.py
