// Scratch branch only: the whole of chainRowsStore.test.ts again and again; every commit made by a tab of an earlier test, and every failure.
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const [, , , OUT = 'shots', par = '4', from = '22000', to = '34000'] = process.argv
mkdirSync('/tmp/p', { recursive: true })
const t0 = Date.now(), END = 19 * 60_000
const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return null } }
let n = 0
const rows = []
const lane = async () => {
  while (Date.now() - t0 < END) await new Promise((done) => {
    const i = n++, out = `/tmp/p/${i}`, retry = i % 3 === 0 ? 30_000 : Math.round(+from + Math.random() * (to - from)), s = Date.now()
    spawn('npx', ['--no-install', 'vitest', 'run', 'src/store/__tests__/chainRowsStore.test.ts', '--maxWorkers=1', '--reporter=json', `--outputFile=${out}.json`], { env: { ...process.env, PROBE_OUT: out, PROBE_RETRY: String(retry) }, stdio: 'ignore' }).on('close', () => {
      const tests = read(`${out}.json`)?.testResults[0].assertionResults ?? []
      const r = { retry, s: Math.round((Date.now() - s) / 1000), ran: tests.length, fails: tests.filter((t) => t.status === 'failed').map((t) => [t.title, (t.failureMessages[0] ?? '').split('\n')[0].slice(0, 160)]), foreign: (read(`${out}.c`) ?? []).filter((c) => c[1] === 'FOREIGN'), held: read(out) }
      if (!r.fails.length) delete r.held
      rows.push(r); console.log(JSON.stringify({ ...r, held: undefined })); done()
    })
  })
}
await Promise.all(Array.from({ length: Number(par) }, lane))
console.log('SUMMARY', JSON.stringify({ runs: rows.length, failed: rows.filter((r) => r.fails.length).length, foreign: rows.filter((r) => r.foreign.length).length }))
writeFileSync(`${OUT}/rows.json`, JSON.stringify(rows))
