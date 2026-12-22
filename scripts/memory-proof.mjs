// The memory tests ten times over with busy neighbours, then with something made on every step, which they must still catch. A throwaway branch's script, never merged.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
if (!process.env.CI) process.exit(2)
mkdirSync('shots', { recursive: true })
const B = 'src/lib/blueprint/__tests__/compileLabel.test.ts', files = [B, 'src/lib/gravityWell/__tests__/wellPhysics.test.ts', ...['compassChunk.test.tsx', 'farCullAlloc.test.ts', 'frameAlloc.test.ts', 'quarryDrops.test.ts', 'terrainNebula.test.ts'].map((f) => `src/scene/__tests__/${f}`), ...['quarryHoming', 'sightLineDense', 'walkWell'].map((f) => `src/store/__tests__/${f}.test.ts`)]
const run = (label, args, show) => { const r = spawnSync('node_modules/.bin/vitest', ['run', ...args], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', GITHUB_ACTIONS: '' } }); const t = `${r.stdout}${r.stderr}`; writeFileSync(`shots/${label}.txt`, t); console.log(`== ${label}: exit ${r.status}  ${t.split('\n').filter((l) => /Tests |×|AssertionError/.test(l) || (show && /✓/.test(l))).map((l) => l.trim()).join('\n   ')}`); return r.status }
const busy = Array.from({ length: 4 }, () => spawn(process.execPath, ['-e', 'let a = []; for (;;) { a = Array.from({ length: 1e5 }, (_, i) => ({ i })) }'], { stdio: 'ignore' }))
let failed = 0
for (let n = 0; n < 10; n++) if (run(`busy-${n}`, files) !== 0) failed++
for (const b of busy) b.kill()
console.log(`RESULT ${failed} of 10 failed with busy neighbours`)
const first = {}
const cut = (F, a, b) => { first[F] ??= readFileSync(F, 'utf8'); const was = first[F]; if (!was.includes(a)) throw new Error(`${F}: ${a}`); writeFileSync(F, was.replace(a, () => b)) }
cut('src/store/walkFluid.ts', '    subIo[SUB_NOW] += dtMs\n    wellSubstep(length, plane)', '    subIo[SUB_NOW] += dtMs\n    ;(globalThis as { made?: unknown }).made = { i }\n    wellSubstep(length, plane)')
cut('src/store/walkWalls.ts', '  const len = Math.hypot(dx, dy, dz)\n  if (!(len > 0)) return null\n  const lenN', '  const len = Math.hypot(dx, dy, dz)\n  ;(globalThis as { made?: unknown }).made = [dx, dy, dz, len, dx, dy, dz, len]\n  if (!(len > 0)) return null\n  const lenN')
const caught = run('made-every-step', ['src/store/__tests__/sightLineDense.test.ts', 'src/store/__tests__/walkWell.test.ts', '-t', 'ten thousand substeps allocate next to nothing|allocating next to nothing|nothing made per call'], true)
// A list that only grows, one push a step: nothing is made between two doublings.
cut('src/store/walkFluid.ts', '    subIo[SUB_NOW] += dtMs\n    wellSubstep(length, plane)', '    subIo[SUB_NOW] += dtMs\n    ;((globalThis as { grows?: number[] }).grows ??= []).push(i)\n    wellSubstep(length, plane)')
cut('src/store/walkWalls.ts', '  const len = Math.hypot(dx, dy, dz)\n  if (!(len > 0)) return null\n  const lenN', '  const len = Math.hypot(dx, dy, dz)\n  ;((globalThis as { grows?: Map<number, number> }).grows ??= new Map()).set((globalThis as { grows?: Map<number, number> }).grows!.size, len)\n  if (!(len > 0)) return null\n  const lenN')
const tests = { 'standing on a core': ['src/store/__tests__/walkWell.test.ts', '-t', 'ten thousand substeps allocate next to nothing'], 'pressed onto a face': ['src/store/__tests__/walkWell.test.ts', '-t', 'allocating next to nothing'], 'sight line': ['src/store/__tests__/sightLineDense.test.ts', '-t', 'nothing made per call'] }
for (const [name, args] of Object.entries(tests)) { let n = 0; for (let k = 0; k < 6; k++) if (run(`grows-${name.replaceAll(' ', '-')}-${k}`, args) !== 0) n++; console.log(`GROWS ${name}: caught ${n} of 6`) }
process.exit(failed === 0 && caught !== 0 ? 0 : 1)
