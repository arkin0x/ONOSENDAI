"""Break the code a test covers, run the test as it was on v2 and as it is now, and compare what fails."""
import json, os, re, subprocess, sys
M = json.load(open(sys.argv[1])); only_new = '--new' in sys.argv
def sh(*a, **k): return subprocess.run(a, capture_output=True, text=True, **k)
def failed(f):
    out = '/tmp/mut.json'
    if os.path.exists(out): os.remove(out)
    try: sh('npx', 'vitest', 'run', '--maxWorkers=1', '--reporter=./lab/rep.mjs', f, env={**os.environ, 'REP_OUT': out}, timeout=400)
    except subprocess.TimeoutExpired: return {'(timed out)'}, 0
    if not os.path.exists(out): return {'(no report)'}, 0
    r = json.load(open(out))[0]
    bad = {t[0] for t in r['tests'] if t[1] == 'failed'}
    if not r['tests']: bad = {'(file did not load)'}
    return bad, r['duration'] / 1000
lines = []
def say(s): print(s, flush=True); lines.append(s)
tests = sorted({t for m in M for t in m['tests']})
old = {}
for t in tests:
    o = re.sub(r'\.test\.', '.was.test.', t); open(o, 'w').write(sh('git', 'show', 'origin/v2:' + t).stdout); old[t] = o
    a, ta = (set(), 0) if only_new else failed(o); b, tb = failed(t)
    say(f'UNBROKEN {t}: was {len(a)} failed in {ta:.1f} s, now {len(b)} failed in {tb:.1f} s {sorted(a|b) if a or b else ""}')
for m in M:
    s = open(m['file']).read(); n = s.count(m['from'])
    if n != 1: say(f'BAD MUTANT {m["name"]}: {n} matches'); continue
    open(m['file'], 'w').write(s.replace(m['from'], m['to']))
    try:
        for t in m['tests']:
            a, ta = failed(old[t]); b, tb = failed(t)
            say(f'{"SAME" if a == b else "DIFFERENT"} {"caught" if b else "MISSED"} | {m["name"]} | {os.path.basename(t)} | was {len(a)} ({ta:.0f} s), now {len(b)} ({tb:.0f} s)')
            for x in sorted(b & a)[:4]: say('      both: ' + x[:170])
            for x in sorted(a - b)[:6]: say('      only as it was: ' + x[:170])
            for x in sorted(b - a)[:6]: say('      only now: ' + x[:170])
    finally: open(m['file'], 'w').write(s)
open('lab-out/mutants.txt', 'w').write('\n'.join(lines))
