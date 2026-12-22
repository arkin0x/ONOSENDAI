// Scratch branch only: walkWellGround.test.ts from chosen starting places, four at a time or more, many times.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { getPublicKey } from 'nostr-tools'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
const [, , , OUT = 'shots', par = '4'] = process.argv
mkdirSync('/tmp/p', { recursive: true })
const t0 = Date.now(), END = 21 * 60_000
const place = (sk) => { const c = coordToXyz(hexToCoord(getPublicKey(sk))); return { low: [c.x, c.y, c.z].map((v) => Number(v & 4095n)), plane: Number(c.plane) } }
const off = (v) => Math.min(v, 4096 - v)
const want = { x: 14, y: 14, z: 14, mid: 400 }, keys = { x: [], y: [], z: [], mid: [] }
for (let i = 0; keys.x.length < want.x || keys.y.length < want.y || keys.z.length < want.z || keys.mid.length < want.mid; i++) {
  const sk = createHash('sha256').update('probe ' + i).digest(), p = place(sk), o = p.low.map(off)
  const near = ['x', 'y', 'z'].filter((_, k) => o[k] < 40)
  const g = near.length === 1 ? near[0] : near.length === 0 && o.every((v) => v > 80) ? 'mid' : null
  if (g && keys[g].length < want[g]) keys[g].push({ g, sk, ...p })
}
const steady = { g: 'steady', sk: createHash('sha256').update('onosendai test spawn 1314').digest() }
const jobs = []
for (let i = 0; i < 400; i++) { for (const g of ['x', 'y', 'z']) if (keys[g][i]) jobs.push(keys[g][i]); jobs.push(keys.mid[i]); if (i % 4 === 0) jobs.push(steady) }
const rows = []
let n = 0
const one = (j) => new Promise((done) => {
  const out = `/tmp/p/${n++}`, s = Date.now()
  const c = spawn('npx', ['--no-install', 'vitest', 'run', 'src/store/__tests__/walkWellGround.test.ts', '--maxWorkers=1', '--reporter=json', `--outputFile=${out}.json`], { env: { ...process.env, PROBE_KEY: Buffer.from(j.sk).toString('hex'), PROBE_OUT: out }, stdio: 'ignore' })
  c.on('close', (code) => {
    let fails = ['no report']
    try { fails = JSON.parse(readFileSync(`${out}.json`, 'utf8')).testResults[0].assertionResults.filter((a) => a.status === 'failed').map((a) => a.title.slice(0, 80) + ' :: ' + (a.failureMessages[0] ?? '').split('\n')[0].slice(0, 90)) } catch { /* said */ }
    const r = { g: j.g, start: existsSync(`${out}.start`) ? readFileSync(`${out}.start`, 'utf8') : null, code, s: Math.round((Date.now() - s) / 1000), fails }
    rows.push(r); if (j.g !== 'mid' || fails.length) console.log(JSON.stringify(r)); done()
  })
})
const lane = async () => { while (jobs.length && Date.now() - t0 < END) await one(jobs.shift()) }
await Promise.all(Array.from({ length: Number(par) }, lane))
const sum = {}
for (const r of rows) { const k = sum[r.g] ??= { runs: 0, failed: 0 }; k.runs++; if (r.fails.length) k.failed++ }
console.log('SUMMARY', JSON.stringify(sum))
writeFileSync(`${OUT}/wells.json`, JSON.stringify({ sum, rows }, null, 1))
