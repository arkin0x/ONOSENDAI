#!/bin/bash
mkdir -p lab-out
npx --no-install playwright install --with-deps chromium > /dev/null 2>&1
mkdir -p ~/.config/fontconfig && cp .github/suite/fonts.conf ~/.config/fontconfig/fonts.conf && fc-cache
npx tsc --noEmit | tee lab-out/tsc.txt
timeout 52m python3 lab/csspins.py
