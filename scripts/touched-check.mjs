/**
 * touched-check.mjs: the typecheck and a few test files, for a branch whose full suite has not run yet.
 *
 *   node scripts/touched-check.mjs <address, not used> <out dir>
 *   FILES="src/a.test.ts src/b.test.ts" TSC=1
 * Exits 0 whatever the result: check.txt holds it.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const OUT = process.argv[3] ?? '/tmp/touched-check'
mkdirSync(OUT, { recursive: true })
let log = ''
const run = (name, args) => {
  const t0 = Date.now()
  const r = spawnSync('npx', ['--no-install', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/\u001b\[[0-9;]*m/g, '')
  log += `\n===== ${name}: exit ${r.status} in ${Math.round((Date.now() - t0) / 1000)} s\n${text.slice(-60000)}\n`
  console.log(`${name}: exit ${r.status}`)
  writeFileSync(`${OUT}/check.txt`, log)
}
if (process.env.TSC !== '0') run('tsc', ['tsc', '--noEmit'])
const files = (process.env.FILES ?? '').split(/[\s,]+/).filter(Boolean)
for (let i = 0; i < files.length; i += 4) run(`vitest ${files.slice(i, i + 4).join(' ')}`, ['vitest', 'run', ...files.slice(i, i + 4), '--maxWorkers=2'])
process.exit(0)
