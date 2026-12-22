import json,subprocess,os,re
out=[]
def run(fs,seed=None):
    e={**os.environ,'REP_OUT':'/tmp/b.json'}
    if seed: e['LAB_SEED']=str(seed)
    subprocess.run(['npx','vitest','run','--maxWorkers=1','--reporter=./lab/rep.mjs',*fs],env=e,capture_output=True)
    return json.load(open('/tmp/b.json'))
p='src/test/steadySpawn.ts';s=open(p).read()
s2=s.replace("const SEED = 'onosendai test spawn 1314'","const SEED = `onosendai test spawn ${process.env.LAB_SEED ?? '1314'}`");assert s2!=s
open(p,'w').write(s2)
fs=[f'src/store/__tests__/{n}.test.ts' for n in ('walkDrainSigner','walkBunker')]
W={1314:'middle',196:'z low',273:'y low',560:'x high',597:'y high',676:'x low',932:'z high'}
for n,w in W.items():
    for f in run(fs,n):
        bad=[t[0] for t in f['tests'] if t[1]=='failed']
        line=f"{w} | {f['file'].split('/')[-1]} | {len(bad)} failed of {len(f['tests'])}"; out.append(line)
        for b in bad: out.append('      '+b[:170])
open(p,'w').write(s)
print('\n'.join(out)); open('lab-out/bunker.txt','w').write('\n'.join(out))
