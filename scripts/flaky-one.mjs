// Scratch branch only: flaky-one.mjs <address> <out> <times> <lanes> <file> <name>: one test, alone, `times` runs, `lanes` at once, no retries; every failure in full.
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
const [, , , OUT, times, lanes, file, ...words] = process.argv
const name = words.join(' ')
const text = [], t0 = Date.now(); let left = +times, runs = 0, bad = 0
const one = (i) => new Promise((done) => {
  const out = `/tmp/one-${i}.json`
  spawn('npx', ['--no-install', 'vitest', 'run', file, '-t', name, '--retry=0', '--maxWorkers=1', '--reporter=json', `--outputFile=${out}`], { stdio: ['ignore', 'ignore', 'inherit'] }).on('close', () => {
    let r = null; try { r = JSON.parse(readFileSync(out, 'utf8')) } catch { /* said below */ }
    const tests = (r?.testResults ?? []).flatMap((x) => x.assertionResults).filter((t) => t.status !== 'skipped' && t.status !== 'pending')
    runs++
    const failed = tests.filter((t) => t.status === 'failed')
    if (failed.length || tests.length === 0) bad++
    text.push(`run ${i} ${tests.map((t) => `${t.status} ${Math.round(t.duration ?? 0)}ms`).join(', ') || 'no result'}`)
    for (const t of failed) text.push(`run ${i} FAILED ${t.fullName}\n${t.failureMessages.join('\n').slice(0, 3000)}`)
    done()
  })
})
let n = 0
const lane = async () => { while (left > 0 && Date.now() - t0 < 25 * 60_000) { left--; await one(n++) } }
await Promise.all(Array.from({ length: +lanes }, lane))
text.push(`SUMMARY runs=${runs} bad=${bad} name="${name}"`)
console.log(text.join('\n')); writeFileSync(`${OUT}/files.txt`, text.join('\n'))
