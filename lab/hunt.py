"""Hunt: the paused-word test under load, with what cleared the word; walkSidestep's time from many random keys."""
import subprocess,os,re,json
from concurrent.futures import ThreadPoolExecutor
P='src/lib/chainStore.ts';s=open(P).read()
a="  if (t.stuckSaid) { t.stuckSaid = false; stuckHandler?.(pubkey, false) }";assert s.count(a)==1
s=s.replace(a,"  if (t.stuckSaid) { console.log('HUNT answered', Date.now() % 1e6, new Error().stack?.split('\\n').slice(2, 7).map((l) => l.trim().slice(0, 110)).join(' < ')); t.stuckSaid = false; stuckHandler?.(pubkey, false) }")
open(P,'w').write(s)
T='src/store/__tests__/chainRowsStore.test.ts';t=open(T).read()
a="    expect(toast.getState().toast).toMatchObject(said)\n  })\n})";assert t.count(a)==1
t=t.replace(a,"    if (!toast.getState().toast) console.log('HUNT gone', Date.now() % 1e6, 'stuck', a.rows.chainStuck(pk), 'me', a.S().identity.pubkey === pk)\n"+a)
t=t.replace("    await a.S().useNsec(nip19.nsecEncode(generateSecretKey()))\n    expect(toast.getState().toast?.meta).not.toBe(said.meta)","    console.log('HUNT said', Date.now() % 1e6)\n    await a.S().useNsec(nip19.nsecEncode(generateSecretKey()))\n    console.log('HUNT away', Date.now() % 1e6, 'stuck', a.rows.chainStuck(pk))\n    expect(toast.getState().toast?.meta).not.toBe(said.meta)")
open(T,'w').write(t)
out=open('lab-out/hunt.txt','w')
def one(i):
    r=subprocess.run(['npx','vitest','run','--silent=false','--reporter=default',T,'-t','the word for a store that stopped'],capture_output=True,text=True)
    x=re.sub(r'\x1b\[[0-9;]*m','',r.stdout+r.stderr);return r.returncode,[l[:700] for l in x.split('\n') if 'HUNT' in l or 'Error:' in l]
for width in (1,8,14):
    with ThreadPoolExecutor(width) as ex: R=list(ex.map(one,range(4 if width==1 else 56)))
    print(f'{width} at once: {sum(1 for c,_ in R if c)} of {len(R)} failed',file=out,flush=True)
    for c,l in ([R[0]]+[r for r in R if r[0]][:4]): print('  ---',c,'\n     '+'\n     '.join(l),file=out,flush=True)
def side(i):
    f=f'lab-out/side{i}.json';subprocess.run(['npx','vitest','run','--testTimeout=60000','--reporter=./lab/rep.mjs','src/store/__tests__/walkSidestep.test.ts'],env={**os.environ,'REP_OUT':f},capture_output=True)
    return json.load(open(f))
with ThreadPoolExecutor(4) as ex: R=list(ex.map(side,range(24)))
tot={}
for r in R:
    for f in r:
        for t in f['tests']: tot.setdefault(t[0][-70:],[]).append((round(t[2] or 0),t[1][0]))
for k,v in tot.items(): print(f'{max(v)[0]:6d} ms most, {sorted(v)[len(v)//2][0]:6d} middle, {sum(1 for x in v if x[1]=="f")} failed | {k}',file=out)
