"""One real shard (3 of 4), the same files each way: workers, pool, module cache. Twice each, the order turned round the second time."""
import subprocess,os,json,time,shutil
C='.github/suite/vitest.config.mts'
W={'3 forks (now)':['--maxWorkers=3'],'4 forks':['--maxWorkers=4'],'5 forks':['--maxWorkers=5'],'4 threads':['--maxWorkers=4','--pool=threads'],'3 forks, file cache':['--maxWorkers=3','--experimental.fsModuleCache'],'4 forks, file cache':['--maxWorkers=4','--experimental.fsModuleCache']}
out=open('lab-out/speed.txt','w')
def say(x): print(x,flush=True); print(x,file=out,flush=True)
order=list(W)
for turn in (order,order[::-1]):
    for k in turn:
        rep='lab-out/sp.json'
        if os.path.exists(rep): os.remove(rep)
        t=time.time();r=subprocess.run(['npx','vitest','run',f'--config={C}','--root=.','--shard=3/4','--reporter=./.github/suite/reporter.mjs','--silent=passed-only',*W[k]],env={**os.environ,'SUITE_REPORT':rep},capture_output=True,text=True)
        d=time.time()-t
        if not os.path.exists(rep): say(f'{k}: no report, exit {r.returncode} {(r.stdout+r.stderr)[-400:]}'); continue
        j=json.load(open(rep));F=j['files'];bad=[f['file'].split('/')[-1] for f in F if f['state'] not in('passed','skipped') or f['failed']]
        say(f"{k}: {d:.0f} s for {len(F)} files, tests {sum(f['ms'] for f in F)/1e3:.0f} s, imports {sum(f['importMs'] for f in F)/1e3:.0f} s, failed {bad} errors {len(j['errors'])}")
