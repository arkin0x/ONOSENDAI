// The first landing's test with the fix and with it taken out again. A throwaway branch's script (onosendai-shots), never merged.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
if (!process.env.CI) process.exit(2)
mkdirSync('shots', { recursive: true })
const run = (label, files) => { const r = spawnSync('node_modules/.bin/vitest', ['run', ...files], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }); const t = `${r.stdout}${r.stderr}`; writeFileSync(`shots/${label}.txt`, t); console.log(`== ${label}: exit ${r.status}\n${t.split('\n').filter((l) => /✓|×|AssertionError|Tests /.test(l)).join('\n')}`); return r.status }
const T = 'src/scene/__tests__/walkFirstLanding.test.tsx', F = 'src/scene/Scene.tsx', was = readFileSync(F, 'utf8')
const fixed = [run('fixed-1', [T, 'src/scene/__tests__/blackSunCentred.test.tsx']), run('fixed-2', [T]), run('fixed-3', [T])]
const cut = was.replace("{ trace('walk-in-place'); return }", '{ /* taken out */ }')
if (cut === was) throw new Error('nothing taken out')
writeFileSync(F, cut)
const without = run('without', [T])
process.exit(fixed.every((c) => c === 0) && without !== 0 ? 0 : 1)
