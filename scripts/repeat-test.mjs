/**
 * repeat-test.mjs: one test repeated, to tell a test that fails by chance from one that fails for a reason. It runs
 * the same case many times, several at once (as the suite's shards do), and counts.
 *
 *   node scripts/repeat-test.mjs <address, not used> <out dir>
 *   FILE=src/store/__tests__/shipFlight.test.ts NAME="an unbroken cruise" ROUNDS=10 AT_ONCE=4
 * Exits 0 whatever the count: the count is the answer. results.json holds every run.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'

const OUT = process.argv[3] ?? '/tmp/repeat-test'
mkdirSync(OUT, { recursive: true })
const FILE = process.env.FILE ?? 'src/store/__tests__/shipFlight.test.ts'
const NAME = process.env.NAME ?? 'an unbroken cruise anchors'
const ROUNDS = Number(process.env.ROUNDS ?? 10), AT_ONCE = Number(process.env.AT_ONCE ?? 4)
const started = Date.now()
const STOP_MS = Number(process.env.STOP_S ?? 1320) * 1000

function once(n) {
  return new Promise((resolve) => {
    const json = `${OUT}/run-${n}.json`
    const t0 = Date.now()
    const p = spawn('npx', ['--no-install', 'vitest', 'run', FILE, '-t', NAME, '--maxWorkers=1', '--reporter=json', `--outputFile=${json}`], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', (d) => { out += d }); p.stderr.on('data', (d) => { out += d })
    p.on('close', (code) => {
      let ran = 0, failed = 0, why = ''
      try {
        const r = JSON.parse(readFileSync(json, 'utf8'))
        for (const f of r.testResults ?? []) for (const a of f.assertionResults ?? []) {
          if (a.status === 'passed') ran++
          if (a.status === 'failed') { ran++; failed++; why = (a.failureMessages ?? []).join(' ').split('\n')[0].slice(0, 300) }
        }
      } catch { why = `no result (exit ${code}): ${out.slice(-300)}` }
      resolve({ n, code, ran, failed, why, s: Math.round((Date.now() - t0) / 1000) })
    })
  })
}

const runs = []
console.log(`${FILE} "${NAME}": ${ROUNDS} rounds of ${AT_ONCE} at once, on ${cpus().length} processors`)
for (let round = 0; round < ROUNDS; round++) {
  if (Date.now() - started > STOP_MS) { console.log(`out of time after ${round} rounds`); break }
  const got = await Promise.all(Array.from({ length: AT_ONCE }, (_, i) => once(round * AT_ONCE + i)))
  for (const g of got) { runs.push(g); console.log(`run ${g.n}: ${g.ran === 0 ? 'DID NOT RUN' : g.failed ? 'FAILED' : 'passed'} in ${g.s} s${g.why ? ` ${g.why}` : ''}`) }
}
const ran = runs.filter((r) => r.ran > 0), failed = ran.filter((r) => r.failed > 0)
const line = `${failed.length} of ${ran.length} runs failed (${runs.length - ran.length} did not run)`
console.log(line)
writeFileSync(`${OUT}/results.json`, JSON.stringify({ file: FILE, name: NAME, atOnce: AT_ONCE, processors: cpus().length, line, runs }, null, 1))
process.exit(0)
