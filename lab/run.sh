#!/bin/bash
mkdir -p lab-out
npx tsc --noEmit | tee lab-out/tsc.txt
python3 lab/mutants.py lab/mutants5.json
python3 lab/hunt.py
git checkout -- src
python3 lab/speed.py
