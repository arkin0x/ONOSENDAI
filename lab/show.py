import json,sys
a=json.load(open(sys.argv[1])); n=int(sys.argv[2]) if len(sys.argv)>2 else 0
a.sort(key=lambda r:-(r['duration']+r['collectDuration']))
for r in a:
    print(f"{r['duration']/1000:7.1f} run {r['collectDuration']/1000:6.1f} imp {r['setupDuration']/1000:5.1f} setup  {len(r['tests']):4d} {r['state']} {r['file']}")
    for t in sorted(r['tests'],key=lambda t:-t[2])[:n]: print('          ',t[2],t[1],t[0][:140])
print('TOTAL run',sum(r['duration'] for r in a)/1000,'imp',sum(r['collectDuration'] for r in a)/1000)
