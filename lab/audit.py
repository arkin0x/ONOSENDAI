"""Break the code; the deleted test as it stood on v2 (old) and the test that covers it now (new), both run on the break."""
import json, os, subprocess, sys
M = json.load(open('lab/audit.json')); out = open('lab-out/audit.txt', 'w')
def say(x): print(x, flush=True); print(x, file=out, flush=True)
def sh(*a, **k): return subprocess.run(a, capture_output=True, text=True, **k)
def run(files):
    r = '/tmp/a.json'
    if os.path.exists(r): os.remove(r)
    try: sh('npx', 'vitest', 'run', '--maxWorkers=3', '--reporter=./lab/rep.mjs', *files, env={**os.environ, 'REP_OUT': r}, timeout=400)
    except subprocess.TimeoutExpired: return {f: ['(timed out)'] for f in files}
    d = {x['file']: x for x in json.load(open(r))} if os.path.exists(r) else {}
    return {f: (['(did not load)'] if f not in d or not d[f]['tests'] else [t[0] for t in d[f]['tests'] if t[1] == 'failed']) for f in files}
def was(t):
    o = t.replace('.test.', '.was.test.')
    if not os.path.exists(o): open(o, 'w').write(sh('git', 'show', 'origin/v2:' + t).stdout)
    return o
allf = sorted({was(m['old']) for m in M if m.get('old')} | {t for m in M for t in m['new']})
for f, bad in run(allf).items(): say(f'UNBROKEN {f}: {bad or "passes"}')
for m in M:
    keep = {}
    try:
        ok = True
        for f, a, b in m['edits']:
            s = open(f).read(); keep.setdefault(f, s)
            if s.count(a) != 1: say(f'BAD BREAK {m["name"]}: {s.count(a)} matches in {f}'); ok = False; break
            open(f, 'w').write(s.replace(a, b))
        if not ok: continue
        if m.get('append'):
            f, t = m['append']; keep.setdefault(f, open(f).read()); open(f, 'a').write(t)
        fs = ([was(m['old'])] if m.get('old') else []) + m['new']; r = run(fs)
        say(f'## {m["name"]}: {"CAUGHT" if any(r[f] for f in m["new"]) else "MISSED"} now')
        for f in fs: say(f'   {os.path.basename(f)}: {len(r[f])} ' + ' | '.join(x[-120:] for x in r[f][:4]))
    finally:
        for f, s in keep.items(): open(f, 'w').write(s)
