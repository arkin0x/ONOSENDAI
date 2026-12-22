"""What an import costs: the slowest modules to load, for a few typical files; then the store alone, over and over in one process."""
import subprocess,re,os
out=open('lab-out/imports.txt','w')
def say(x): print(x,flush=True); print(x,file=out,flush=True)
open('src/test/__tests__/zz.test.ts','w').write("import { it } from 'vitest'\nimport '../../store/useCyberspace'\nit('x', () => {})\n")
for f in ['src/test/__tests__/zz.test.ts','src/hud/__tests__/viewPanel.test.ts','src/store/__tests__/walkHold.test.ts']:
    r=subprocess.run(['npx','vitest','run','--maxWorkers=1','--experimental.importDurations.print','--experimental.importDurations.limit=45',f],capture_output=True,text=True)
    say('== '+f+'\n'+re.sub(r'\x1b\[[0-9;]*m','',r.stdout)[-6500:])
r=subprocess.run(['npx','vitest','run','--maxWorkers=1','--execArgv=--cpu-prof','--execArgv=--cpu-prof-dir=/tmp/prof','src/test/__tests__/zz.test.ts'],capture_output=True,text=True)
import glob
for p in sorted(glob.glob('/tmp/prof/*'),key=os.path.getsize)[-1:]:
    say(subprocess.run(['python3','lab/prof.py',p,'45'],capture_output=True,text=True).stdout)
os.remove('src/test/__tests__/zz.test.ts')
