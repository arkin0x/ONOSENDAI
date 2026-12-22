import json,sys,collections
p=json.load(open(sys.argv[1])); N=int(sys.argv[2]) if len(sys.argv)>2 else 30
nodes={n['id']:n for n in p['nodes']}
dt=p['timeDeltas']; self=collections.Counter()
for s,d in zip(p['samples'],dt): self[s]+=d
parent={}
for n in p['nodes']:
    for c in n.get('children',[]): parent[c]=n['id']
def name(n):
    c=n['callFrame']; u=c['url'].split('/node_modules/')[-1].replace('/data/repos/onosendai-v2-wt-testsfast/',''); return f"{c['functionName'] or '(anon)'} {u}:{c['lineNumber']+1}"
fs=collections.Counter(); incl=collections.Counter(); byurl=collections.Counter()
for i,t in self.items():
    fs[name(nodes[i])]+=t; byurl[nodes[i]['callFrame']['url'].split('/node_modules/')[-1]]+=t
    seen=set(); j=i
    while j is not None:
        k=name(nodes[j])
        if k not in seen: seen.add(k); incl[k]+=t
        j=parent.get(j)
print('total s',sum(dt)/1e6)
print('--self'); [print(f"{v/1e6:7.2f} {k}") for k,v in fs.most_common(N)]
print('--incl'); [print(f"{v/1e6:7.2f} {k}") for k,v in incl.most_common(int(N*2.2))]
