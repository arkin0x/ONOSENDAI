/**
 * memory-spread.mjs - how far the tests that count memory swing, run after run, in numbers: the standing-on-a-core test of
 * walkWell.test.ts (KB for ten thousand substeps, limit 64) and sightLineDense.test.ts (bytes a call, limit 256).
 *
 *   node scripts/memory-spread.mjs <address, not used> <out dir>       RUNS=30  LOAD=0 (busy neighbours, as in the full suite)
 *
 * Each run is a new process that measures five times, so its first number is what the test sees today. It writes over the
 * two test files where it runs: for a throwaway checkout (onosendai-shots), which is why it asks for CI.
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'

if (!process.env.CI) { console.error('only on a throwaway checkout (CI)'); process.exit(2) }
const OUT = process.argv[3] ?? 'shots', RUNS = Number(process.env.RUNS ?? 30), LOAD = Number(process.env.LOAD ?? 0)
mkdirSync(OUT, { recursive: true })
const WELL = 'src/store/__tests__/walkWell.test.ts', SIGHT = 'src/store/__tests__/sightLineDense.test.ts'
function swap(file, pairs) {
  let s = readFileSync(file, 'utf8')
  for (const [a, b] of pairs) { if (!s.includes(a)) throw new Error(`${file}: not found: ${a}`); s = s.replace(a, () => b) }
  writeFileSync(file, s)
}
swap(WELL, [
  ['expect(await substepsKb()).toBeLessThan(64)', "{ const kb = []; for (let k = 0; k < 5; k++) { who.clear(); kb.push(+(await substepsKb()).toFixed(1)); if (k === 0) first = [...who].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, b]) => `${n} ${(b / 1024).toFixed(1)}`) } console.log('SPREAD well ' + JSON.stringify({ all: kb, first })) }"],
  ['  let marker: number[] = []', '  const who = new Map<string, number>(); let first: string[] = []\n  let marker: number[] = []'],
  ['        return (here ? n.selfSize : 0)', "        if (here && n.selfSize) who.set(n.callFrame.functionName || '(none)', (who.get(n.callFrame.functionName || '(none)') ?? 0) + n.selfSize)\n        return (here ? n.selfSize : 0)"],
])
swap(SIGHT, [
  ['    gcNow()\n    const before', '    const all: number[] = []\n    for (let k = 0; k < 5; k++) {\n    gcNow()\n    const before'],
  ['    expect(made / 2_000).toBeLessThan(256)', "    all.push(Math.round(made / 2_000))\n    }\n    console.log('SPREAD sight ' + JSON.stringify({ all }))"],
])
const busy = Array.from({ length: LOAD }, () => spawn(process.execPath, ['-e', 'let a = []; for (;;) { a = Array.from({ length: 1e5 }, (_, i) => ({ i })) }'], { stdio: 'ignore' }))
const got = { well: [], sight: [] }
console.log(`${cpus().length} cores, ${LOAD} busy neighbours, node ${process.version}`)
for (let n = 0; n < RUNS; n++) {
  const r = spawnSync('node_modules/.bin/vitest', ['run', WELL, SIGHT, '-t', 'ten thousand substeps allocate next to nothing|nothing made per call'], { encoding: 'utf8' })
  const text = `${r.stdout}${r.stderr}`, found = [...text.matchAll(/SPREAD (well|sight) (\{.*\})/g)]
  if (found.length !== 2) { console.log(`run ${n}: ${found.length} numbers of 2\n${text.slice(-1500)}`); if (n === 0) break; continue }
  for (const [, what, json] of found) { const v = JSON.parse(json); got[what].push(v.all); console.log(`run ${n} ${what} ${v.all.join(' ')}${v.first ? `   first: ${v.first.join(', ')}` : ''}`) }
}
for (const b of busy) b.kill()
const say = (v) => { const s = [...v].sort((a, b) => a - b); return `lowest ${s[0]}, middle ${s[s.length >> 1]}, highest ${s.at(-1)}` }
let ok = true
for (const [what, limit] of [['well', 64], ['sight', 256]]) {
  const g = got[what]
  if (g.length < RUNS * 0.9) ok = false
  if (!g.length) continue
  console.log(`RESULT ${what} (limit ${limit}), ${g.length} runs: the first measurement ${say(g.map((x) => x[0]))}, over the limit ${g.filter((x) => x[0] >= limit).length}; the lowest of five ${say(g.map((x) => Math.min(...x)))}, over the limit ${g.filter((x) => Math.min(...x) >= limit).length}`)
}
writeFileSync(`${OUT}/spread.json`, JSON.stringify(got))
process.exit(ok ? 0 : 1)
