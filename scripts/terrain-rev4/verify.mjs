// Ground revision 4, verified at scale (release 2, the write flip). Four checks, each re-runnable:
//
//   V1  The app's generator (src/lib/terrain/generate.ts) against an independent one written from the spec text
//       (spec-checker.mjs), at revision 4, on N1 chunks spread over the space: uniform, clustered inside 2^11 cells
//       (whose shared digests decide most of a chunk's K), and enriched at both tails of K. Per chunk: the whole
//       ground's SHA-256, the most extreme cube and its hardness |K - 8|, and per rare row the gate (eligible or not)
//       and the cell placed. Every one must agree.
//   V4  Revisions 3 (all N1 chunks) and 2 (the first N4_R2) before and after this branch: the generator at a git ref
//       (BEFORE, default origin/v2) against the working tree's, byte for byte.
//   V2  The rare band's per-chunk rates over N2 uniform chunks with the app's generator, against the doubling curve's
//       targets (1 in 26, 60, 128, 264, 536, 1,080, 2,168); Glowcore's (revision 3's roll, about an hour); the cube K
//       distribution against binomial(16, 1/2); eligibility at hardness h against revision 3's at K 8 + h.
//   V3  The measured rates turned back into hours (17 surveys an hour, a 30-minute hunt), and SIM_PLAYERS players
//       simulated by drawing chunks from the V2 sample until each block is in the bag.
//
// Usage (from the repo root): node scripts/terrain-rev4/verify.mjs [v1v4|v2|v3|all]
//   env: N1 (100500), N2 (1000000), N4_R2 (10000), WORKERS (8), BEFORE (origin/v2), OUT (/tmp/terrain-rev4-verify),
//        SEED (20261211), SIM_PLAYERS (10000)
// Results: $OUT/v1v4.json, $OUT/v2.json (+ v2-bits.bin), $OUT/v3.json, and a summary on stdout.

import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const env = (k, d) => (process.env[k] !== undefined ? process.env[k] : d)
const N1 = Number(env('N1', 100500)), N2 = Number(env('N2', 1000000)), N4_R2 = Number(env('N4_R2', 10000))
const WORKERS = Number(env('WORKERS', 8)), OUT = env('OUT', '/tmp/terrain-rev4-verify'), SEED = env('SEED', '20261211')
const BEFORE = env('BEFORE', 'origin/v2'), SIM_PLAYERS = Number(env('SIM_PLAYERS', 10000))

// The curve (owner, 2026-12-06) and the pace it assumes (RARE-BAND-CURVE-2026-12-06.md, DECK-0009 §3.9).
const ROWS = [[193, 'Voidpearl', 2, 3], [194, 'Auroric', 4, 3], [195, 'Chronite', 8, 4], [43, 'Gibsonite', 16, 4], [196, 'Singularity core', 32, 5], [192, 'Relic shard', 64, 5], [197, 'Genesis shard', 128, 6]]
const SURVEYS_PER_HOUR = 17, HUNT_HOURS = 0.5
const GLOWCORE = 42

// -- coordinates: a counter-based stream, so any worker makes chunk i alone -----------------------------------------
const MASK = (1n << 85n) - 1n
const h256 = (...parts) => createHash('sha256').update(parts.join('|')).digest()
const axisOf = (d, o) => { let v = 0n; for (let i = 0; i < 11; i++) v = (v << 8n) | BigInt(d[o + i]); return v & MASK }
function uniform(tag, i, j = 0) {
  const d = h256(SEED, tag, i, j)
  return { x: (axisOf(d, 0) >> 5n) << 5n, y: (axisOf(d, 11) >> 5n) << 5n, z: (axisOf(d, 21) >> 5n) << 5n, plane: d[31] & 1 }
}
function clustered(i) {
  // 1 in 100 cells of 2^11, 100 chunks in each: chunks that share their 2^7, 2^9 and 2^11 digests in part or whole.
  const cell = Math.floor(i / 100)
  const c = h256(SEED, 'cell', cell), d = h256(SEED, 'in', i)
  const a = (o) => (axisOf(c, o) >> 11n) << 11n
  return { x: a(0) + BigInt(32 * (d[0] & 63)), y: a(11) + BigInt(32 * (d[1] & 63)), z: a(21) + BigInt(32 * (d[2] & 63)), plane: c[31] & 1 }
}
const FIXED = () => {
  const V = JSON.parse(readFileSync(join(ROOT, 'src/lib/__tests__/fixtures/deck0009-blocks-vectors.json'), 'utf8'))
  const all = [...V.chunks, ...V.revision_3.chunks, ...V.revision_4.chunks].map((c) => ({ x: BigInt(c.X), y: BigInt(c.Y), z: BigInt(c.Z), plane: c.plane }))
  const top = (MASK >> 5n) << 5n
  all.push({ x: 0n, y: 0n, z: 0n, plane: 1 }, { x: top, y: top, z: top, plane: 0 }, { x: top, y: 0n, z: top, plane: 1 })
  return all
}

// -- the worker ----------------------------------------------------------------------------------------------------
if (!isMainThread) {
  const { job, appUrl, beforeUrl, checkerUrl } = workerData
  const G = await import(appUrl)
  const GB = beforeUrl ? await import(beforeUrl) : null
  const S = checkerUrl ? await import(checkerUrl) : null
  const sha = (b) => createHash('sha256').update(b).digest('hex')
  const RARE_SET = new Set(ROWS.map((r) => r[0]))
  const ser = (c) => ({ x: String(c.x), y: String(c.y), z: String(c.z), plane: c.plane })
  // The V1 set: fixed chunks, then 60% uniform, 20% clustered, 20% tails (half with the most extreme cube at the cheap
  // end of K, half at the costly end, all of hardness 5 or more, so that Singularity, Relic and Genesis rows are
  // eligible). Tails are picked by the cube K alone, from the spec checker's own digests.
  let fixed = null
  const cubeKs = (c) => { const g = S.cubesOf(c.x, c.y, c.z, c.plane); return g }
  const v1Chunk = (i) => {
    fixed ??= FIXED()
    if (i < fixed.length) return { c: fixed[i], kind: 'fixed' }
    const n = N1 - fixed.length, j = i - fixed.length
    if (j < 0.6 * n) return { c: uniform('v1u', j), kind: 'uniform' }
    if (j < 0.8 * n) return { c: clustered(j), kind: 'clustered' }
    const low = j % 2 === 0
    for (let t = 0; ; t++) {
      const c = uniform('v1t', j, t)
      const ks = cubeKs(c)
      const minK = Math.min(...ks), maxK = Math.max(...ks)
      if (low ? 8 - minK >= 5 : maxK - 8 >= 5) return { c, kind: low ? 'tail-low' : 'tail-high' }
    }
  }
  for (;;) {
    const task = await new Promise((r) => { parentPort.once('message', r); parentPort.postMessage({ ready: true }) })
    if (task.done) break
    const [from, to] = task.range
    if (job === 'v1v4') {
      const res = { n: 0, kinds: {}, shaSame: 0, hSame: 0, extSame: 0, rowsCompared: 0, rowsSame: 0, gateSame: 0, mismatches: [], hHist: new Array(9).fill(0), tail: { low: 0, high: 0 }, eligible: {}, fired: {}, placed: {}, r3Same: 0, r3: 0, r2Same: 0, r2: 0, r4Diff: [] }
      for (let i = from; i < to; i++) {
        const { c, kind } = v1Chunk(i)
        res.n++; res.kinds[kind] = (res.kinds[kind] ?? 0) + 1
        const s = S.generateChunk(c.x, c.y, c.z, c.plane, 4)
        const a = G.generate(c, null, 4)
        const sameSha = sha(s.blocks) === sha(a.blocks)
        if (sameSha) res.shaSame++
        if (s.maxH === a.maxHardness) res.hSame++
        res.hHist[s.maxH]++
        if (s.maxH >= 3) res.tail[s.extK < 8 ? 'low' : 'high']++
        // The app's most extreme cube, read from its corner K (kInt) with the spec's order: an independent read of a.kInt.
        let ext = 0, eh = -1, ek = -1
        for (let cy = 0; cy < 4; cy++) for (let cz = 0; cz < 4; cz++) for (let cx = 0; cx < 4; cx++) {
          const k = a.kInt[cx + 5 * (cz + 5 * cy)], h = Math.abs(k - 8)
          if (h > eh || (h === eh && k > ek)) { eh = h; ek = k; ext = cx + 4 * (cz + 4 * cy) }
        }
        if (ext === s.extCube) res.extSame++
        const appCells = new Map()
        for (let o = 0; o < a.blocks.length; o++) if (RARE_SET.has(a.blocks[o])) appCells.set(a.blocks[o], o)
        let rowsOk = true
        for (let r = 0; r < s.rare.length; r++) {
          const d = s.rare[r], least = ROWS[r][3]
          const appEligible = a.maxHardness >= least
          const appCell = appCells.get(d.id) ?? -1
          res.rowsCompared++
          if (appEligible === d.eligible) res.gateSame++
          if (appEligible === d.eligible && appCell === d.cell) res.rowsSame++
          else rowsOk = false
          if (d.eligible) res.eligible[d.id] = (res.eligible[d.id] ?? 0) + 1
          if (d.fired) res.fired[d.id] = (res.fired[d.id] ?? 0) + 1
          if (d.cell >= 0) res.placed[d.id] = (res.placed[d.id] ?? 0) + 1
        }
        if ((!sameSha || !rowsOk || s.maxH !== a.maxHardness || ext !== s.extCube) && res.mismatches.length < 50) {
          res.mismatches.push({ i, kind, chunk: ser(c), spec: { sha: sha(s.blocks), maxH: s.maxH, extCube: s.extCube, rare: s.rare }, app: { sha: sha(a.blocks), maxH: a.maxHardness, extCube: ext, rare: [...appCells] } })
        }
        // V4: revision 3 before and after this branch, and revision 2 on the first N4_R2.
        const r3a = G.generate(c, null, 3), r3b = GB.generate(c, null, 3)
        res.r3++
        if (sha(r3a.blocks) === sha(r3b.blocks)) res.r3Same++
        else if (res.r4Diff.length < 20) res.r4Diff.push({ i, revision: 3, chunk: ser(c) })
        if (i < N4_R2) {
          res.r2++
          if (sha(G.generate(c, null, 2).blocks) === sha(GB.generate(c, null, 2).blocks)) res.r2Same++
          else if (res.r4Diff.length < 20) res.r4Diff.push({ i, revision: 2, chunk: ser(c) })
        }
      }
      parentPort.postMessage({ result: res })
    } else if (job === 'v2') {
      const bits = new Uint8Array(to - from)
      const res = { n: 0, count: {}, cubeK: new Array(17).fill(0), cube0K: new Array(17).fill(0), maxK: new Array(17).fill(0), maxH: new Array(9).fill(0), lowEnd: new Array(9).fill(0), eligiblePlaced: {} }
      for (let i = from; i < to; i++) {
        const c = uniform('v2', i)
        const a = G.generate(c, null, 4)
        res.n++
        let b = 0
        const seen = new Set()
        for (let o = 0; o < a.blocks.length; o++) {
          const id = a.blocks[o]
          if (id === GLOWCORE) b |= 128
          else if (id >= 43 && !seen.has(id)) { const r = ROWS.findIndex((x) => x[0] === id); if (r >= 0) { seen.add(id); b |= 1 << r } }
        }
        bits[i - from] = b
        for (const id of seen) res.count[id] = (res.count[id] ?? 0) + 1
        if (b & 128) res.count[GLOWCORE] = (res.count[GLOWCORE] ?? 0) + 1
        let lo = 16
        for (let cy = 0; cy < 4; cy++) for (let cz = 0; cz < 4; cz++) for (let cx = 0; cx < 4; cx++) {
          const k = a.kInt[cx + 5 * (cz + 5 * cy)]
          res.cubeK[k]++
          lo = Math.min(lo, k)
        }
        res.cube0K[a.kInt[0]]++
        res.maxK[a.maxK]++
        res.maxH[a.maxHardness]++
        if (8 - lo === a.maxHardness && lo < 8) res.lowEnd[a.maxHardness]++
      }
      parentPort.postMessage({ result: res, bits, from })
    }
  }
  process.exit(0)
}

// -- the main thread -----------------------------------------------------------------------------------------------
mkdirSync(OUT, { recursive: true })
const what = process.argv[2] ?? 'all'

async function bundle(name, entry) {
  const file = join(OUT, `${name}.mjs`)
  await build({ ...entry, bundle: true, format: 'esm', platform: 'node', outfile: file, logLevel: 'error' })
  return pathToFileURL(file).href
}
async function bundles(withBefore) {
  const appUrl = await bundle('gen-now', { entryPoints: [join(ROOT, 'src/lib/terrain/generate.ts')] })
  let beforeUrl = null
  if (withBefore) {
    const src = execFileSync('git', ['-C', ROOT, 'show', `${BEFORE}:src/lib/terrain/generate.ts`], { encoding: 'utf8', maxBuffer: 1 << 26 })
    beforeUrl = await bundle('gen-before', { stdin: { contents: src, resolveDir: join(ROOT, 'src/lib/terrain'), loader: 'ts', sourcefile: 'generate.before.ts' } })
  }
  return { appUrl, beforeUrl, checkerUrl: pathToFileURL(join(HERE, 'spec-checker.mjs')).href }
}

async function runPool(job, total, chunkSize, urls, onResult) {
  let next = 0, done = 0
  const t0 = Date.now()
  await Promise.all(Array.from({ length: WORKERS }, () => new Promise((res, rej) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { job, ...urls } })
    w.on('message', (m) => {
      if (m.result) {
        onResult(m)
        done += m.result.n
        if (Math.floor(done / (total / 20)) !== Math.floor((done - m.result.n) / (total / 20))) console.error(`${job}: ${done} / ${total} (${Math.round((Date.now() - t0) / 1000)} s)`)
      }
      if (m.ready || m.result) {
        if (next >= total) { w.postMessage({ done: true }); return }
        const from = next
        next = Math.min(total, next + chunkSize)
        w.postMessage({ range: [from, next] })
      }
    })
    w.on('error', rej)
    w.on('exit', (c) => (c === 0 ? res() : rej(new Error(`worker exit ${c}`))))
  })))
}

const add = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = (a[k] ?? 0) + v; return a }
const addArr = (a, b) => a.map((v, i) => v + b[i])

async function v1v4() {
  const urls = await bundles(true)
  const S = await import(urls.checkerUrl)
  if (!S.cubesOf) throw new Error('checker has no cubesOf')
  const tot = { n: 0, kinds: {}, shaSame: 0, hSame: 0, extSame: 0, rowsCompared: 0, rowsSame: 0, gateSame: 0, mismatches: [], hHist: new Array(9).fill(0), tail: { low: 0, high: 0 }, eligible: {}, fired: {}, placed: {}, r3Same: 0, r3: 0, r2Same: 0, r2: 0, r4Diff: [] }
  await runPool('v1v4', N1, 250, urls, ({ result: r }) => {
    for (const k of ['n', 'shaSame', 'hSame', 'extSame', 'rowsCompared', 'rowsSame', 'gateSame', 'r3Same', 'r3', 'r2Same', 'r2']) tot[k] += r[k]
    add(tot.kinds, r.kinds); add(tot.eligible, r.eligible); add(tot.fired, r.fired); add(tot.placed, r.placed); add(tot.tail, r.tail)
    tot.hHist = addArr(tot.hHist, r.hHist)
    tot.mismatches.push(...r.mismatches); tot.r4Diff.push(...r.r4Diff)
  })
  tot.before = BEFORE
  tot.beforeCommit = execFileSync('git', ['-C', ROOT, 'rev-parse', BEFORE], { encoding: 'utf8' }).trim()
  writeFileSync(join(OUT, 'v1v4.json'), JSON.stringify(tot, null, 1))
  return tot
}

async function v2() {
  const urls = await bundles(false)
  const bits = new Uint8Array(N2)
  const tot = { n: 0, count: {}, cubeK: new Array(17).fill(0), cube0K: new Array(17).fill(0), maxK: new Array(17).fill(0), maxH: new Array(9).fill(0), lowEnd: new Array(9).fill(0) }
  await runPool('v2', N2, 1000, { appUrl: urls.appUrl }, ({ result: r, bits: b, from }) => {
    tot.n += r.n; add(tot.count, r.count)
    for (const k of ['cubeK', 'cube0K', 'maxK', 'maxH', 'lowEnd']) tot[k] = addArr(tot[k], r[k])
    bits.set(b, from)
  })
  writeFileSync(join(OUT, 'v2.json'), JSON.stringify(tot, null, 1))
  writeFileSync(join(OUT, 'v2-bits.bin'), bits)
  return tot
}

// -- statistics ----------------------------------------------------------------------------------------------------
// Wilson score interval, 95%.
function wilson(k, n, z = 1.959964) {
  const p = k / n, d = 1 + (z * z) / n, c = (p + (z * z) / (2 * n)) / d, w = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
  return [c - w, c + w]
}
const binom = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return r }
// Chi-square survival by the regularized upper incomplete gamma (series / continued fraction).
function lgamma(x) { const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (const v of c) s += v / ++y; return -t + Math.log((2.5066282746310005 * s) / x) }
function gammaQ(a, x) {
  if (x < a + 1) { let s = 1 / a, d = s, ap = a; for (let n = 0; n < 500; n++) { ap++; d *= x / ap; s += d; if (Math.abs(d) < Math.abs(s) * 1e-15) break } return 1 - s * Math.exp(-x + a * Math.log(x) - lgamma(a)) }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d
  for (let i = 1; i < 500; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300; c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-15) break }
  return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h
}
// The exact share of chunks whose most extreme cube reaches hardness h, and whose costliest cube reaches K (DECK §3.9).
function shareH(h) { let t = 0; for (let s = 0; s <= 12; s++) { let below = 0; for (let n = 0; n <= 4; n++) if (Math.abs(s + n - 8) < h) below += binom(4, n); t += (binom(12, s) / 4096) * (1 - (below / 16) ** 64) } return t }
function shareK(k) { let t = 0; for (let s = 0; s <= 12; s++) { let below = 0; for (let n = 0; n <= 4; n++) if (s + n < k) below += binom(4, n); t += (binom(12, s) / 4096) * (1 - (below / 16) ** 64) } return t }

function v3(V2) {
  const bits = readFileSync(join(OUT, 'v2-bits.bin'))
  const n = bits.length
  let a = 0x9e3779b9 ^ Number(SEED)
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const rows = [[GLOWCORE, 'Glowcore', 1, 128], ...ROWS.map(([id, name, hours], r) => [id, name, hours, 1 << r])]
  const out = []
  for (const [id, name, hours, mask] of rows) {
    const p = (V2.count[id] ?? 0) / V2.n
    if (p === 0) { out.push({ id, name, targetHours: hours, rate: 0, note: 'none in the sample: too few chunks to simulate' }); continue }
    const hoursFromRate = 1 / (p * SURVEYS_PER_HOUR) + HUNT_HOURS
    // Players survey chunks drawn from the V2 sample (with replacement) until one holds the block, then hunt.
    const times = new Float64Array(SIM_PLAYERS)
    for (let pl = 0; pl < SIM_PLAYERS; pl++) {
      let surveyed = 0
      for (;;) { surveyed++; if (bits[Math.floor(rnd() * n)] & mask) break }
      times[pl] = surveyed / SURVEYS_PER_HOUR + HUNT_HOURS
    }
    times.sort()
    const mean = times.reduce((s, v) => s + v, 0) / SIM_PLAYERS
    const median = times[Math.floor(SIM_PLAYERS / 2)]
    const byTarget = times.filter((v) => v <= hours).length / SIM_PLAYERS
    const p90 = times[Math.floor(SIM_PLAYERS * 0.9)]
    // The same with the rate's 95% interval, for the hours' interval.
    const [lo, hi] = wilson(V2.count[id] ?? 0, V2.n)
    out.push({ id, name, targetHours: hours, rate: p, hoursFromRate, hoursCI: [1 / (hi * SURVEYS_PER_HOUR) + HUNT_HOURS, 1 / (lo * SURVEYS_PER_HOUR) + HUNT_HOURS], sim: { mean, median, byTarget, p90 } })
  }
  writeFileSync(join(OUT, 'v3.json'), JSON.stringify(out, null, 1))
  return out
}

const pct = (x, d = 2) => `${(100 * x).toFixed(d)}%`
function summarize() {
  const lines = []
  if (existsSync(join(OUT, 'v1v4.json'))) {
    const t = JSON.parse(readFileSync(join(OUT, 'v1v4.json'), 'utf8'))
    lines.push(`V1 spec checker vs app, revision 4: ${t.n} chunks (${Object.entries(t.kinds).map(([k, v]) => `${k} ${v}`).join(', ')})`)
    lines.push(`  ground SHA-256 same ${t.shaSame}/${t.n}; hardness same ${t.hSame}/${t.n}; most extreme cube same ${t.extSame}/${t.n}; rare rows (gate and cell) same ${t.rowsSame}/${t.rowsCompared}; gates same ${t.gateSame}/${t.rowsCompared}; mismatches ${t.mismatches.length}`)
    lines.push(`  maxH histogram ${JSON.stringify(t.hHist)}; eligible chunks with the extreme cube at the cheap end ${t.tail.low}, costly end ${t.tail.high}`)
    lines.push(`  per row eligible / fired / placed: ${ROWS.map(([id, nm]) => `${nm} ${t.eligible[id] ?? 0}/${t.fired[id] ?? 0}/${t.placed[id] ?? 0}`).join('; ')}`)
    lines.push(`V4 before (${t.before} ${t.beforeCommit.slice(0, 8)}) vs now: revision 3 same ${t.r3Same}/${t.r3}; revision 2 same ${t.r2Same}/${t.r2}; differing ${t.r4Diff.length}`)
  }
  if (existsSync(join(OUT, 'v2.json'))) {
    const V = JSON.parse(readFileSync(join(OUT, 'v2.json'), 'utf8'))
    lines.push(`V2 rates over ${V.n} uniform chunks (app generator, revision 4)`)
    lines.push('| Block | Target per chunk | Measured | 95% CI | Pass |')
    lines.push('|---|---|---|---|---|')
    for (const [id, name, hours] of ROWS) {
      const N = Math.ceil(SURVEYS_PER_HOUR * (hours - HUNT_HOURS)), target = 1 / N, k = V.count[id] ?? 0, [lo, hi] = wilson(k, V.n)
      lines.push(`| ${name} | 1 in ${N} (${pct(target, 4)}) | ${k} = 1 in ${(V.n / k).toFixed(1)} (${pct(k / V.n, 4)}) | ${pct(lo, 4)} to ${pct(hi, 4)} | ${target >= lo && target <= hi ? 'pass' : 'FAIL'} |`)
    }
    const g = V.count[GLOWCORE] ?? 0, [glo, ghi] = wilson(g, V.n)
    lines.push(`Glowcore (revision 3's roll, kept): ${g} = 1 in ${(V.n / g).toFixed(2)} (${pct(g / V.n)}, CI ${pct(glo)} to ${pct(ghi)})`)
    // K: the marginal of one cube per chunk (cube 0) against binomial(16, 1/2), chi-square; all 64 cubes for reference.
    const exp = Array.from({ length: 17 }, (_, k) => (binom(16, k) / 65536) * V.n)
    let chi = 0, dfBins = 0, oE = 0, oO = 0
    for (let k = 0; k <= 16; k++) { if (exp[k] < 5) { oE += exp[k]; oO += V.cube0K[k]; continue } chi += (V.cube0K[k] - exp[k]) ** 2 / exp[k]; dfBins++ }
    if (oE > 0) { chi += (oO - oE) ** 2 / oE; dfBins++ }
    const df = dfBins - 1, pv = gammaQ(df / 2, chi / 2)
    const tot64 = V.cubeK.reduce((s, v) => s + v, 0), mean64 = V.cubeK.reduce((s, v, k) => s + v * k, 0) / tot64, var64 = V.cubeK.reduce((s, v, k) => s + v * (k - mean64) ** 2, 0) / tot64
    lines.push(`Cube K (cube 0 of each chunk) vs binomial(16, 1/2): chi-square ${chi.toFixed(2)} on ${df} df, p = ${pv.toFixed(3)} (${pv > 0.01 ? 'consistent' : 'NOT consistent'}); all 64 cubes: mean ${mean64.toFixed(4)} (8), variance ${var64.toFixed(4)} (4)`)
    lines.push('| Hardness h | Share maxH >= h, measured | exact | Revision 3: share maxK >= 8 + h, measured | exact | Ratio | Cheap end share of maxH = h |')
    lines.push('|---|---|---|---|---|---|---|')
    for (let h = 3; h <= 6; h++) {
      const mh = V.maxH.slice(h).reduce((s, v) => s + v, 0) / V.n, mk = V.maxK.slice(8 + h).reduce((s, v) => s + v, 0) / V.n
      lines.push(`| ${h} | ${mh.toFixed(5)} | ${shareH(h).toFixed(5)} | ${mk.toFixed(5)} | ${shareK(8 + h).toFixed(5)} | ${(mh / mk).toFixed(3)} | ${V.maxH[h] ? (V.lowEnd[h] / V.maxH[h]).toFixed(3) : '-'} |`)
    }
  }
  if (existsSync(join(OUT, 'v3.json'))) {
    const R = JSON.parse(readFileSync(join(OUT, 'v3.json'), 'utf8'))
    lines.push(`V3 hours (17 surveys an hour, 30-minute hunt), ${SIM_PLAYERS} simulated players each`)
    lines.push('| Block | Target hours | From measured rate (95% CI) | Sim mean | Sim median | Held by target | 90th percentile |')
    lines.push('|---|---|---|---|---|---|---|')
    for (const r of R.filter((x) => x.sim)) lines.push(`| ${r.name} | ${r.targetHours} | ${r.hoursFromRate.toFixed(2)} (${r.hoursCI[0].toFixed(2)} to ${r.hoursCI[1].toFixed(2)}) | ${r.sim.mean.toFixed(2)} | ${r.sim.median.toFixed(2)} | ${pct(r.sim.byTarget, 1)} | ${r.sim.p90.toFixed(1)} |`)
  }
  console.log(lines.join('\n'))
}

if (what === 'v1v4' || what === 'all') await v1v4()
if (what === 'v2' || what === 'all') await v2()
if (what === 'v3' || what === 'v2' || what === 'all') v3(JSON.parse(readFileSync(join(OUT, 'v2.json'), 'utf8')))
summarize()
