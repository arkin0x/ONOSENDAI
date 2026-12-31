/**
 * Rides in a real browser engine, with the app's own modules and workers: the reference vectors, a HOSAKA proof
 * checked and a tampered one refused, tall blocks, times, and the memory of the browser's processes.
 *
 *   node scripts/wide-rides-probe.mjs <address of a dev server> <folder for result.json> [webkit|firefox|chromium]
 *
 * EXECUTABLE names the browser's program. Every host but the dev server is refused, and nothing of the app itself
 * runs: the page is blank. Memory is read from /proc, so on Linux only.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import * as playwright from 'playwright'

const [base, out, engine = 'webkit'] = process.argv.slice(2)
const origin = new URL(base).origin
const sha = (...b) => { const h = createHash('sha256'); for (const x of b) h.update(x); return h.digest() }
const be = (n, bytes) => { const b = Buffer.alloc(bytes); let v = BigInt(n); for (let i = bytes - 1; i >= 0; i--) { b[i] = Number(v & 255n); v >>= 8n } return b }
const kOf = (hash) => { const d = sha('CYBERSPACE_HYPERSPACE_TERRAIN_V1', hash); let n = 0; for (let w = (d[0] << 8) | d[1]; w; w >>= 1) n += w & 1; return n }
/** decks/hyperjump-reference.py synthetic_block_hash. */
const synthetic = (b) => { for (let j = 0; ; j++) { const h = sha('CYBERSPACE_TEST_BLOCK', be(b, 8), be(j, 4)); if (kOf(h) <= 4) return h.toString('hex') } }
const ofK = (k) => { for (let i = 0; ; i++) { const h = sha(`k-${k}-${i}`); if (kOf(h) === k) return h.toString('hex') } }

/** Memory now of every process below this one, in MB, by name. */
function memory() {
  const parent = new Map(), name = new Map(), rss = new Map()
  for (const pid of readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
    try {
      const s = readFileSync(`/proc/${pid}/status`, 'utf8')
      parent.set(pid, s.match(/^PPid:\s+(\d+)/m)[1]); name.set(pid, s.match(/^Name:\s+(.*)/m)[1]); rss.set(pid, Number(s.match(/^VmRSS:\s+(\d+)/m)?.[1] ?? 0) / 1024)
    } catch { /* gone */ }
  }
  let most = 0
  for (const pid of parent.keys()) for (let p = parent.get(pid); p; p = parent.get(p)) if (p === String(process.pid)) { if (/web|content|chrom|firefox/i.test(name.get(pid))) most = Math.max(most, rss.get(pid)); break }
  return most
}
async function watched(fn) {
  const before = memory()
  let peak = before
  const timer = setInterval(() => { peak = Math.max(peak, memory()) }, 100)
  const t = performance.now()
  const value = await fn()
  const ms = Math.round(performance.now() - t)
  clearInterval(timer)
  await new Promise((r) => setTimeout(r, 1500))
  return { value, ms, beforeMB: Math.round(before), peakMB: Math.round(peak), afterMB: Math.round(memory()) }
}

const browser = await playwright[engine].launch({ headless: true, ...(process.env.EXECUTABLE ? { executablePath: process.env.EXECUTABLE } : {}) })
const result = { engine, version: browser.version() }
const failed = []
const check = (name, ok, detail) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`); if (!ok) failed.push(name) }
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('page error:', e.message))
  await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.fallback() : route.abort())
  await page.route(`${origin}/probe-blank`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>probe</title>' }))
  await page.goto(`${origin}/probe-blank`)
  await page.evaluate(async () => {
    const [cap, wide, cloud, pool] = await Promise.all([import('/src/lib/proofCapability.ts'), import('/src/lib/hyperspace/wideRide.ts'), import('/src/lib/cloudRide.ts'), import('/src/lib/hyperspace/ridePool.ts')])
    window.probe = { cap, wide, cloud, pool }
  })
  result.is = await page.evaluate(() => ({ bits: window.probe.cap.bigintBitLimit(), wide: window.probe.wide.rideNeedsWide(), issue: window.probe.cap.rideCapabilityIssue(), cores: navigator.hardwareConcurrency }))
  console.log(JSON.stringify(result.is))
  check('this browser may ride', result.is.issue === null)

  result.readiness = await watched(() => page.evaluate(() => window.probe.cloud.rideReadiness()))
  check('ready before paying', result.readiness.value === null, result.readiness)
  result.calibrate = await watched(() => page.evaluate(() => window.probe.pool.calibrate()))
  check('calibrated', result.calibrate.value.msPerBlock > 0, result.calibrate)

  const ride = (prev, blocks) => page.evaluate(([p, b]) => window.probe.pool.computeRideProof({ previousEventIdHex: p, blocks: b }, () => {}), [prev, blocks])
  const zero = '00'.repeat(32)
  const blocks = Array.from({ length: 40 }, (_, i) => ({ height: 900001 + i, blockHash: synthetic(900001 + i) }))
  result.vector = await watched(() => ride(zero, blocks))
  const proof = result.vector.value
  // Any nonce that meets the price is valid and the pool searches in parallel, so only the root is the reference's.
  check('RIDE HERE: the reference ride', proof.rootHex === '83187e3a539d79fa9d218843f37d25912b9fb7fbe3d198948d74063e0193a8f3', { ms: result.vector.ms, peakMB: result.vector.peakMB })
  result.vector.value = undefined

  const hosaka = (over) => page.evaluate(([p, hashes, o]) => window.probe.cloud.checkCloudRide(
    { id: 'probe', status: 'completed', cost_msats: 0, error: null, result: { root: p.rootHex, mp: p.mp, mn: p.mnHex, previous_event_id: '00'.repeat(32), from_height: 900000, to_height: 900040, blocks: 40, openings_version: 2, proof_type: 'ride', ...o } },
    { previousId: '00'.repeat(32), fromHeight: 900000, toHeight: 900040 }, (h) => hashes[h],
  ), [proof, Object.fromEntries(blocks.map((b) => [b.height, b.blockHash])), over])
  const flip = (hex) => (hex[0] === '0' ? '1' : '0') + hex.slice(1)
  result.hosaka = await watched(() => hosaka({}))
  check('RIDE VIA HOSAKA: a true proof passes', result.hosaka.value.failed.length === 0, result.hosaka)
  for (const [what, over] of [['opening', { mp: flip(proof.mp) }], ['root', { root: flip(proof.rootHex) }], ['nonce', { mn: 'nope' }]]) {
    const r = await hosaka(over)
    check(`RIDE VIA HOSAKA: a tampered ${what} is refused`, r.failed.length > 0, r.failed)
  }

  // Average and tall blocks, one block a ride: the root is the leaf. The leaf is checked with Node's own copy of the kernel.
  const src = readFileSync(new URL('../src/lib/hyperspace/rideKernelWasm.ts', import.meta.url), 'utf8')
  const kernel = () => new WebAssembly.Instance(new WebAssembly.Module(Buffer.from([...src.matchAll(/^ {2}'(.*)',$/gm)].map((m) => m[1]).join(''), 'base64')), {}).exports
  result.blocks = {}
  for (const k of (process.env.KS ?? '8,10,12,14,16').split(',').map(Number)) {
    const blockHash = ofK(k), height = 700000 + k, h = k + 6
    const r = await watched(() => ride(zero, [{ height, blockHash }]))
    const base = (BigInt('0x' + sha('CYBERSPACE_HYPERSPACE_SEED_V1', Buffer.alloc(32), be(height, 8)).toString('hex')) % (1n << 85n)) >> BigInt(h) << BigInt(h)
    const e = kernel(), prefix = Buffer.concat([Buffer.from('CYBERSPACE_HYPERSPACE_LEAF_V1'), be(height, 8)])
    new Uint8Array(e.memory.buffer).set(prefix, e.prefixPtr())
    const code = e.digest(prefix.length, BigInt.asIntN(64, base), base >> 64n, h)
    const leaf = Buffer.from(e.memory.buffer, e.digestPtr(), 32).toString('hex')
    check(`RIDE HERE: a K=${k} block`, code === 0 && r.value.rootHex === leaf, { ms: r.ms, beforeMB: r.beforeMB, peakMB: r.peakMB, afterMB: r.afterMB })
    result.blocks[k] = { ...r, value: undefined }
  }
} finally {
  await browser.close()
}
mkdirSync(out, { recursive: true })
writeFileSync(`${out}/result.json`, JSON.stringify({ ...result, failed }, null, 1))
console.log(failed.length ? `FAILED: ${failed.join('; ')}` : 'PASSED')
process.exit(failed.length ? 1 : 0)
