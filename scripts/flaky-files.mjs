// Scratch branch only: flaky-files.mjs <address> <out> <times> <file> [file...]: these test files, each run that many times, four at once, and every failure in full.
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
const [, , , OUT, times, ...files] = process.argv
const jobs = []; for (let i = 0; i < +times; i++) for (const f of files) jobs.push([f, i])
const text = [], ends = {}, t0 = Date.now()
const one = ([f, i]) => new Promise((done) => {
  const out = `/tmp/r${files.indexOf(f)}-${i}.json`
  spawn('npx', ['--no-install', 'vitest', 'run', f, '--maxWorkers=1', '--retry=0', '--reporter=json', `--outputFile=${out}`], { stdio: ['ignore', 'ignore', 'inherit'] }).on('close', (code) => {
    let r = null; try { r = JSON.parse(readFileSync(out, 'utf8')) } catch { /* said */ }
    const e = ends[f] ??= { runs: 0, bad: 0 }; e.runs++; if (code !== 0) e.bad++
    const tests = r?.testResults.flatMap((x) => x.assertionResults) ?? []
    text.push(`run ${i} ms ${tests.map((t) => Math.round(t.duration ?? 0))}`); if (i === 0) text.push(`== ${f}: ${tests.filter((t) => t.status === 'passed').length} passed of ${tests.length} ${r?.testResults[0]?.message ?? ''}`)
    for (const t of tests) if (t.status === 'failed') text.push(`run ${i} FAILED ${t.fullName}\n${t.failureMessages.join('\n').slice(0, 14000)}`)
    done()
  })
})
const lane = async () => { while (jobs.length && Date.now() - t0 < 19 * 60_000) await one(jobs.shift()) }
await Promise.all([lane(), lane(), lane(), lane()])
text.push('SUMMARY ' + JSON.stringify(ends))
console.log(text.join('\n')); writeFileSync(`${OUT}/files.txt`, text.join('\n'))
