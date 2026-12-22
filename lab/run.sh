#!/bin/bash
mkdir -p lab-out
npx --no-install playwright install --with-deps chromium > /dev/null 2>&1
mkdir -p ~/.config/fontconfig && cp .github/suite/fonts.conf ~/.config/fontconfig/fonts.conf && fc-cache
npx tsc --noEmit | tee lab-out/tsc.txt
npx vitest run --reporter=default src/test/__tests__/layoutBrowser.test.ts 2>&1 | tail -40 | tee lab-out/self.txt
python3 lab/layout.py
