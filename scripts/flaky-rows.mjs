// Scratch branch only: one test of chainRowsStore.test.ts again and again on a busy machine, with the publisher's trace of each failure.
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const [, , , OUT = 'shots', par = '8', name = 'held moves are free once'] = process.argv
mkdirSync('/tmp/p', { recursive: true })
const t0 = Date.now(), END = 20 * 60_000
let n = 0, failed = 0, kept = 0
const waits = [], bad = []
const lane = async () => {
  while (Date.now() - t0 < END && bad.length < 12) await new Promise((done) => {
    const out = `/tmp/p/${n++}.json`
    let text = ''
    const c = spawn('npx', ['--no-install', 'vitest', 'run', 'src/store/__tests__/chainRowsStore.test.ts', '--maxWorkers=1', ...(name === 'whole' ? [] : ['-t', name.replaceAll('_', ' ')])], { env: { ...process.env, PROBE_OUT: out }, stdio: ['ignore', 'pipe', 'pipe'] })
    c.stdout.on('data', (d) => { text += d }); c.stderr.on('data', (d) => { text += d })
    c.on('close', (code) => {
      let r = null
      try { r = JSON.parse(readFileSync(out, 'utf8')) } catch { /* failed before the wait */ }
      if (r) waits.push(r.waited)
      if (code !== 0) { failed++; bad.push(r); console.log('FAIL', r ? JSON.stringify(r) : text.slice(-1500)) }
      else if (r && r.waited > 1000 && kept++ < 6) console.log('SLOW', JSON.stringify(r))
      done()
    })
  })
}
await Promise.all(Array.from({ length: Number(par) }, lane))
waits.sort((a, b) => a - b)
console.log('SUMMARY', JSON.stringify({ runs: n, failed, waits: { median: waits[waits.length >> 1], over1s: waits.filter((w) => w > 1000).length, most: waits.slice(-12) } }))
writeFileSync(`${OUT}/rows.json`, JSON.stringify({ n, failed, waits, bad }, null, 1))
