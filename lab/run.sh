#!/bin/bash
mkdir -p lab-out
bash .github/suite/browser.sh > lab-out/browser.txt 2>&1
timeout 11m python3 lab/mutants.py lab/mutants7.json
timeout 42m python3 lab/csspins.py
