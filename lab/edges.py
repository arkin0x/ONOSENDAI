
import json,subprocess,os,re
p='src/store/useCyberspace.ts';s=open(p).read()
a="  const fresh = generateSecretKey()\n";assert s.count(a)==1
s=s.replace(a,"  const fresh = process.env.LAB_SPAWN ? sha256(new TextEncoder().encode(`onosendai test spawn ${process.env.LAB_SPAWN}`)) : generateSecretKey()\n")
s="import { sha256 } from '@noble/hashes/sha2.js'\n"+s if not re.search(r"import .*sha256",s) else s
open(p,'w').write(s)
l=open('lab/spawn.txt').read().split()
W={1314:'middle',196:'z low edge',273:'y low edge',560:'x high edge',597:'y high edge',676:'x low edge',932:'z high edge'}
out=[]
for n,w in W.items():
    r=f'lab-out/spawn{n}.json'
    subprocess.run(['npx','vitest','run','--reporter=./lab/rep.mjs',*l],env={**os.environ,'LAB_SPAWN':str(n),'REP_OUT':r},capture_output=True)
    for f in json.load(open(r)):
        bad=[t[0] for t in f['tests'] if t[1]=='failed']
        if bad or f['state'] not in('passed','skipped'): out.append(f"{w} | {f['file']} | {len(bad)} | {bad[:3]}")
print('\n'.join(out)); open('lab-out/edges.txt','w').write('\n'.join(out))
