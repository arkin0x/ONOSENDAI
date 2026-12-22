"""The layout tests on kept pages against the same tests on fresh ones: every number read, and what fails when the look breaks."""
import json,subprocess,os,re,glob,hashlib
F=open('lab/layout.txt').read().split()
B='src/test/layoutBrowser.ts';s=open(B).read()
a="  return m && !/<script";assert s.count(a)==1
s=s.replace(a,"  if (process.env.LAB_FRESH) return null\n"+a)
a="    const page = new Proxy({} as Page, {\n      get(_, name: string) {\n";assert s.count(a)==1
s=s.replace(a,a+"""        if (process.env.LAB_READS && name === 'evaluate' && real) return async (...x: unknown[]) => {
          const v = await (real as unknown as { evaluate: (...y: unknown[]) => Promise<unknown> }).evaluate(...x)
          appendFileSync(process.env.LAB_READS + '/' + (globalThis as { __vitest_worker__?: { filepath: string } }).__vitest_worker__!.filepath.split('/').pop() + '.jsonl', JSON.stringify([expect.getState().currentTestName, String(x[0]).length, x[1] ?? null, v ?? null]) + '\\n')
          return v
        }
""")
s="import { appendFileSync } from 'node:fs'\nimport { expect } from 'vitest'\n"+s
open(B,'w').write(s)
out=[]
def say(x): print(x,flush=True);out.append(x)
def run(tag,fresh,reads=False):
    e={**os.environ,'REP_OUT':f'lab-out/{tag}.json'}
    if fresh: e['LAB_FRESH']='1'
    if reads: os.makedirs(f'lab-out/{tag}',exist_ok=True); e['LAB_READS']=os.path.abspath(f'lab-out/{tag}')
    subprocess.run(['npx','vitest','run','--maxWorkers=2','--reporter=./lab/rep.mjs',*F],env=e,capture_output=True)
    r=json.load(open(f'lab-out/{tag}.json'))
    return {(f['file'].split('/')[-1],t[0]) for f in r for t in f['tests'] if t[1]=='failed'}|{(f['file'],'(file)') for f in r if not f['tests']},{f['file'].split('/')[-1]:f['duration'] for f in r}
bk,tk=run('kept',False); bf,tf=run('fresh',True)
say(f'unbroken: kept {len(bk)} failed in {sum(tk.values())/1e3:.0f} s, fresh {len(bf)} failed in {sum(tf.values())/1e3:.0f} s'); [say('   kept only '+str(x)) for x in sorted(bk-bf)[:20]]; [say('   fresh only '+str(x)) for x in sorted(bf-bk)[:20]]
for f in sorted(tf,key=lambda f:-tf[f]): say(f'   {f}: {tf[f]/1e3:.1f} -> {tk[f]/1e3:.1f}')
run('reads-kept',False,True); run('reads-fresh',True,True)
n=d=0
for p in sorted(glob.glob('lab-out/reads-fresh/*')):
    x=open(p).read().split('\n'); q=p.replace('reads-fresh','reads-kept'); y=open(q).read().split('\n') if os.path.exists(q) else []
    n+=len(x)-1; bad=[(i,l,y[i] if i<len(y) else None) for i,l in enumerate(x) if i>=len(y) or y[i]!=l]
    if bad or len(x)!=len(y): d+=len(bad); say(f'READS DIFFER {os.path.basename(p)}: {len(bad)} of {len(x)-1} ({len(y)-1} kept)'); [say('     fresh '+b[1][:260]+'\n     kept  '+str(b[2])[:260]) for b in bad[:3]]
say(f'reads compared {n}, different {d}')
C='src/styles.css';css=open(C).read()
for name,add in [] if os.environ.get('QUICK') else [('every button 14px fatter','button{padding:14px !important}'),('text a third larger','body *{font-size:21px !important}'),('nothing clips or scrolls','body *{overflow:visible !important}'),('panels run past the right edge','.app>*{margin-left:60px !important}')]:
    open(C,'w').write(css+'\n'+add+'\n')
    a,_=run('m',False);b,_=run('m',True)
    say(f'{"SAME" if a==b else "DIFFERENT"} | {name} | fresh {len(b)} failed in {len({x[0] for x in b})} files, kept {len(a)}'); [say('     only kept '+str(x)) for x in sorted(a-b)[:5]]; [say('     only fresh '+str(x)) for x in sorted(b-a)[:5]]
open(C,'w').write(css)
import shutil; [shutil.rmtree(f'lab-out/{t}',ignore_errors=True) for t in ('reads-kept','reads-fresh')]
open('lab-out/layout.txt','w').write('\n'.join(out))
