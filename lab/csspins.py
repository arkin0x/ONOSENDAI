"""Every declaration a source-only test pins in styles.css, broken one at a time: do the browser layout tests notice?"""
import json,re,subprocess,os,sys
S='src/styles.css';CSS=open(S).read()
only=json.load(open('lab/srctests.json'))
PX=re.compile(r'(\d+)px');N=re.compile(r'\d+')
def px(v): return PX.sub(lambda x:str(int(x[1])+13)+'px',v,count=1)
def num(v): return N.sub(lambda x:str(int(x[0])+1),v,count=1)
def brk(d):
    d=re.sub(r'/\*[\s\S]*?\*/','',d)
    m=re.match(r'\s*([\w-]+)\s*:\s*(.*?);?\s*$',d,re.S)
    if not m: return None
    p,v=m[1],m[2];w=None
    if p.startswith('--'): w=px(v) if PX.search(v) else num(v) if N.search(v) else None
    elif p in('grid-column','grid-row'): w=re.sub(r'^\d+',lambda x:str(int(x[0])+1 if int(x[0])<9 else 1),v)
    elif v=='hidden': w='visible'
    elif v=='none': w={'display':'block','pointer-events':'auto'}.get(p,'initial')
    elif p=='position': w='static'
    elif p=='display': w='block'
    elif 'color' in p or p=='background': w='#ff0000'
    elif p in('animation','transition','border','opacity','font-family'): w='initial'
    elif PX.search(v): w=px(v)
    elif N.search(v): w=num(v)
    elif v.startswith('var('): w='7px'
    return None if w is None or w==v else p+': '+w+';'
muts=[]
for e in only:
    if not e['only']: continue
    L=open(e['f']).read().split('\n')
    if 'styles.css' not in '\n'.join(L): continue
    for l,name,k in e['only']:
        b='\n'.join(L[l-1:l-1+k]);var=dict(re.findall(r"const (\w+) = rule\('((?:[^'\\]|\\.)*)'\)",b));seen=0
        for who,q,lit in re.findall(r"expect\((rule\('(?:[^'\\]|\\.)*'\)|\w+)(?:, [^)]*)?\)\.toContain\((['\"])(.*?)\2\)",b):
            lit=lit.replace("\\'","'").replace('\\n','\n');sel=None
            if who.startswith('rule('): sel=who[6:-2]
            elif who in var: sel=var[who]
            if sel is not None:
                at=max(CSS.rfind(f'\n{sel} {{'),CSS.rfind(f'\n{sel} {{'.replace("\\'","'")))
                if at<0: continue
                end=CSS.index('}',at);j=CSS.find(lit,at,end)
                if j<0: continue
                # The whole declaration it stands in.
                s0=max(CSS.rfind(';',at,j),CSS.rfind('{',at,j),CSS.rfind('*/',at,j)+1)+1;s1=CSS.find(';',j if lit.strip().endswith(';') else j,end)+1 or end
            else:
                j=CSS.find(lit)
                m=re.search(r'\{ *([^{}]*?;)',lit)
                if j<0 or CSS.count(lit)!=1 or not m: continue
                s0=j+m.start(1);s1=j+m.end(1)
            d=CSS[s0:s1];n=brk(d)
            if not n: continue
            muts.append((e['f'],l,name,d.strip()[:110],s0,s1,' '+n)); seen+=1
            if seen==3: break
json.dump(muts,open('/tmp/muts.json','w'))
if len(sys.argv)>1: 
    print(len(muts),len({(m[0],m[1]) for m in muts})); [print(m[0].split('/')[-1],m[1],'|',m[3],'->',m[6]) for m in muts]; sys.exit()
DONE={l.split('|')[0][6:].strip()+'|'+l.split('|')[1].strip() for l in open('lab/cssdone.txt') if l[:4] in('SEEN','UNSE')}
muts=[m for m in muts if m[0].split('/')[-1]+' '+str(m[1])+'|'+m[3].replace('\n',' ')[:60].strip() not in DONE]
print(len(muts),'left',flush=True)
F=open('lab/layout.txt').read().split()
def run():
    env={**os.environ,'REP_OUT':'lab-out/m.json'}
    subprocess.run(['npx','vitest','run','--reporter=./lab/rep.mjs',*F],env=env,capture_output=True)
    return {f['file'].split('/')[-1]+' > '+t[0].split(' > ')[-1][:70] for f in json.load(open('lab-out/m.json')) for t in f['tests'] if t[1]=='failed'}
base=run();o=open('lab-out/csspins.txt','w');print('base',base,file=o,flush=True)
if base: sys.exit('the layout tests fail with nothing broken: no result')
for f,l,n,d,a,b,new in muts:
    open(S,'w').write(CSS[:a]+new+CSS[b:]);r=run()-base
    print(f'{len(r)} seen',l,flush=True);print('SEEN  ' if r else 'UNSEEN',f.split('/')[-1],l,'|',d.replace('\n',' '),'|',len(r),sorted(r)[:2],file=o,flush=True)
open(S,'w').write(CSS)
