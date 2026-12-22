#!/bin/bash
mkdir -p lab-out
npx --no-install playwright install --with-deps chromium > /dev/null 2>&1
mkdir -p ~/.config/fontconfig && cp .github/suite/fonts.conf ~/.config/fontconfig/fonts.conf && fc-cache
npx tsc --noEmit | tee lab-out/tsc.txt
cp -r lab/overlay/src/. src/
npx tsc --noEmit | tee lab-out/tsc-layout.txt
npx vitest run --reporter=default src/test/__tests__/layoutBrowser.test.ts 2>&1 | tail -12 | tee lab-out/self.txt
python3 lab/layout.py
git checkout -- src && git clean -fdq src
python3 lab/mutants.py lab/mutants5.json
python3 lab/hunt.py
