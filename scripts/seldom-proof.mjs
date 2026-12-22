// The reflection's ship tests with the fix and with it taken out again. A throwaway branch's script (onosendai-shots), never merged.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
if (!process.env.CI) process.exit(2)
mkdirSync('shots', { recursive: true })
const run = (label, files) => { const r = spawnSync('node_modules/.bin/vitest', ['run', ...files], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', GITHUB_ACTIONS: '' } }); const t = `${r.stdout}${r.stderr}`; writeFileSync(`shots/${label}.txt`, t); console.log(`== ${label}: exit ${r.status}\n${t.split('\n').filter((l) => /✓|×|Error|Tests /.test(l)).join('\n')}`); return r.status }
const S = 'src/lib/ships/__tests__/seldomDrawn.test.ts'
const fixed = run('fixed', [S, 'src/scene/__tests__/shipInMirror.test.tsx', 'src/lib/ships/skiff', 'src/scene/__tests__/dotsInMirror.test.tsx'])
const tsc = spawnSync('node_modules/.bin/tsc', ['--noEmit', '-p', '.'], { encoding: 'utf8' }); console.log(`tsc exit ${tsc.status}\n${tsc.stdout.slice(0, 1500)}`)
for (const F of ['src/lib/ships/skiff/skiffOutside.ts', 'src/lib/ships/sailfin/sailfinOutside.ts']) {
  const was = readFileSync(F, 'utf8'), cut = was.replace("(opts.seldom ? skiffQuality() === 'simple' : skiffStruggles(dt, 'full'))", "skiffStruggles(dt, 'full')")
  if (cut === was) throw new Error('nothing taken out')
  writeFileSync(F, cut)
}
const without = run('without', [S])
process.exit(fixed === 0 && tsc.status === 0 && without !== 0 ? 0 : 1)
