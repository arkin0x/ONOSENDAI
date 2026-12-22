/** Throwaway: one test, REPEAT times, every other time on a busy machine. Prints how often it failed and at what. REPEAT, FILE, NAME (words joined by _). */
import { spawn, spawnSync } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { mkdirSync, writeFileSync } from 'node:fs'
const n = Number(process.env.REPEAT ?? 40), file = process.env.FILE, name = (process.env.NAME ?? '').replaceAll('_', ' ')
let failed = 0, ran = 0
const said = []
for (let i = 0; i < n; i++) {
  const busy = i % 2 ? Array.from({ length: availableParallelism() * 2 }, () => spawn(process.execPath, ['-e', 'for(;;);'])) : []
  const r = spawnSync('npx', ['vitest', 'run', '--maxWorkers=1', file, '-t', name], { encoding: 'utf8' })
  for (const b of busy) b.kill('SIGKILL')
  const out = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, '')
  const count = out.match(/Tests\s+(.*)/)?.[1] ?? 'no count'
  if (/\d+ passed|\d+ failed/.test(count)) ran++
  if (r.status !== 0) { failed++; said.push(`${i}${busy.length ? ' busy' : ''}: ${out.match(/AssertionError.*|Error: .*/)?.[0]} ${out.match(/❯ src\S+:\d+:\d+/)?.[0]}`) }
  for (const l of out.match(/WHY.*/g) ?? []) said.push(`${i} ${l}`)
  console.log(`${i + 1}/${n}${busy.length ? ' busy' : ''} ${r.status === 0 ? 'passed' : 'FAILED'} ${count}`)
}
const last = `REPEATED ${file} "${name}": ${ran} ran, ${failed} failed of ${n}`
console.log(said.join('\n')); console.log(last)
mkdirSync('shots', { recursive: true }); writeFileSync('shots/repeat.txt', `${last}\n${said.join('\n')}\n`)
process.exit(ran === n && failed === 0 ? 0 : 1)
