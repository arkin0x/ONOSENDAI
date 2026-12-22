// The reflected ship's tests, the typecheck, and what a build costs. A throwaway branch's script (onosendai-shots), never merged.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
if (!process.env.CI) process.exit(2)
mkdirSync('shots', { recursive: true })
const run = (label, files) => { const r = spawnSync('node_modules/.bin/vitest', ['run', ...files], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', GITHUB_ACTIONS: '' } }); const t = `${r.stdout}${r.stderr}`; writeFileSync(`shots/${label}.txt`, t); console.log(`== ${label}: exit ${r.status}\n${t.split('\n').filter((l) => /✓|×|Error|Tests |COST/.test(l)).join('\n')}`); return r.status }
writeFileSync('src/lib/ships/__tests__/zcost.test.ts', `import { it } from 'vitest'
import { shipOutside } from '../outside'
import { SKIFF, SAILFIN } from '../shipDef'
it('cost', () => { for (const lite of [true, false]) for (const d of [SKIFF, SAILFIN]) { const ms: string[] = []; for (let i = 0; i < 4; i++) { const t = process.cpuUsage(); const m = shipOutside(d.id)!.build(lite); ms.push((process.cpuUsage(t).user / 1000).toFixed(1)); m.dispose() } console.log('COST ' + d.id + (lite ? ' light ' : ' whole ') + ms.join(' ') + ' ms') } })
`)
const cost = run('cost', ['src/lib/ships/__tests__/zcost.test.ts'])
const fixed = run('fixed', ['src/lib/ships/__tests__/reflectedShip.test.ts', 'src/scene/__tests__/shipInMirror.test.tsx', 'src/lib/ships/skiff', 'src/scene/__tests__/dotsInMirror.test.tsx'])
const tsc = spawnSync('node_modules/.bin/tsc', ['--noEmit', '-p', '.'], { encoding: 'utf8' }); console.log(`tsc exit ${tsc.status}\n${tsc.stdout.slice(0, 1500)}`)
process.exit(fixed === 0 && cost === 0 && tsc.status === 0 ? 0 : 1)
