/**
 * far-terrain-times.mjs: farTerrain.test.ts over and over in two versions of the app, by turns on one machine.
 *
 * The versions are whole copies in one/ and two/ (names: ONE, TWO). First the file as it is, RUNS times each, and how long the
 * case of a layer landing takes. Then that case alone with a look at the drawing on every turn of the event loop, so that
 * one always falls right after a timer: in both, and in a third copy of one/ whose redraw timer never comes early.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { resolve } from 'node:path'

const OUT = process.argv[3] ?? 'shots'
const RUNS = Number(process.env.RUNS ?? 30), FORCED = Number(process.env.FORCED ?? 10)
mkdirSync(OUT, { recursive: true })
console.log(`${cpus().length} cores, ${cpus()[0].model}, node ${process.version}`)
const FILE = 'src/store/__tests__/farTerrain.test.ts', CLOSE = 'src/store/__tests__/farTerrainClose.test.ts'
const CASE = 'a layer landing in a chunk drawn'

const change = (file, from, to) => {
  const was = readFileSync(file, 'utf8')
  if (was.split(from).length !== 2) throw new Error(`not once in ${file}: ${from}`)
  writeFileSync(file, was.replace(from, () => to))
}
cpSync('one', 'three', { recursive: true })
change('three/src/store/useTvTerrain.ts',
  '  const tm = setTimeout(() => { editTimers.delete(tm); editVersion++ }, Math.max(0, at - performance.now()))\n',
  '  const tm = setTimeout(() => { editTimers.delete(tm); if (performance.now() < at) redrawAt(at); else editVersion++ }, Math.max(0, at - performance.now()))\n')
const versions = [{ name: process.env.ONE ?? 'one', dir: 'one' }, { name: process.env.TWO ?? 'two', dir: 'two' }, { name: `${process.env.ONE ?? 'one'}, timer never early`, dir: 'three' }]
for (const v of versions) {
  mkdirSync(resolve(v.dir, 'node_modules'), { recursive: true })
  const to = resolve(v.dir, 'node_modules/cyberspace-core')
  if (!existsSync(to)) symlinkSync(resolve('node_modules/cyberspace-core'), to)
  cpSync(`${v.dir}/${FILE}`, `${v.dir}/${CLOSE}`)
  change(`${v.dir}/${CLOSE}`, '    await settle()\n  }\n}', '    await new Promise((r) => setImmediate(r))\n  }\n}')
  change(`${v.dir}/${CLOSE}`, 'ms = 15_000', 'ms = 5_000')
}
function run(v, file, only) {
  const report = resolve(OUT, 'report.json')
  writeFileSync(report, '')
  const p = spawnSync(resolve('node_modules/.bin/vitest'), ['run', '--config=.github/suite/vitest.config.mts', '--root=.', '--maxWorkers=1', '--reporter=json', `--outputFile=${report}`, ...(only ? ['-t', only] : []), file], { cwd: v.dir, encoding: 'utf8' })
  let r = null
  try { r = JSON.parse(readFileSync(report, 'utf8')) } catch { /* said below */ }
  const all = r?.testResults?.flatMap((f) => f.assertionResults) ?? []
  const it = all.find((t) => t.title.startsWith(CASE))
  if (!it) throw new Error(`no result: ${(p.stdout + p.stderr).slice(-1500)}`)
  return { ok: it.status === 'passed', ms: Math.round(it.duration ?? 0), others: all.filter((t) => t !== it && t.status === 'failed').map((t) => t.title), why: it.failureMessages?.[0]?.split('\n').filter((l) => /timed out|farTerrain/.test(l)).slice(0, 4).map((l) => l.trim()) }
}
const spread = (list) => { const s = [...list].sort((a, b) => a - b), at = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))]; return { least: s[0], middle: at(0.5), nine: at(0.9), most: s.at(-1) } }
const out = {}
const note = (what, v, r) => { (out[what] ??= {})[v.name] ??= []; out[what][v.name].push(r); if (!r.ok || r.others.length) console.log(what, v.name, JSON.stringify(r)) }
const say = (what) => { for (const [name, list] of Object.entries(out[what] ?? {})) console.log(`${what} | ${name}: ${list.length} runs, ${list.filter((r) => !r.ok).length} stuck, ms of those that passed ${JSON.stringify(spread(list.filter((r) => r.ok).map((r) => r.ms)))}`) }
for (let i = 0; i < RUNS; i++) for (const v of i % 2 ? [versions[1], versions[0]] : [versions[0], versions[1]]) note('as it is', v, run(v, FILE))
say('as it is')
for (let i = 0; i < FORCED; i++) for (const v of versions) note('a look after every timer', v, run(v, CLOSE, CASE))
say('a look after every timer')
writeFileSync(`${OUT}/far-terrain.json`, JSON.stringify(out, null, 1))
