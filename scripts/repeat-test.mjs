/** Throwaway: one set of tests again and again, no retries. TIMES, FILES (comma list), NAMES (a pattern). */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
let text = '', ok = 0
const n = Number(process.env.TIMES)
mkdirSync('shots', { recursive: true })
for (let i = 1; i <= n; i++) {
  const r = spawnSync('npx', ['vitest', 'run', '--retry=0', '--maxWorkers=1', ...process.env.FILES.split(','), '-t', process.env.NAMES], { encoding: 'utf8', maxBuffer: 1e9 })
  const out = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, '')
  if (r.status === 0) ok++
  text += `${i}: exit ${r.status} ${/Tests .*/.exec(out)?.[0] ?? ''}\n` + (r.status ? out.split('\n').filter((l) => /×|Error|expected|test\.ts:\d/.test(l)).slice(0, 12).join('\n') + '\n' : '')
  writeFileSync('shots/repeats.txt', `${ok} of ${i} rounds passed\n${text}`)
}
console.log(text)
process.exit(ok === n ? 0 : 1)
