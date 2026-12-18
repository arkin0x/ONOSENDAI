// TERRAIN generator, revision 2, 3, 4 or 5 (REVISION=3, 4 or 5): measure what the tables make, against the owner's targets (2026-11-24,
// and for the rare band of revisions 4 and 5 the doubling curve of 2026-12-06).
// 1. MAXK_AT_LEAST: the share of chunks whose costliest cube reaches each K, over N_K random chunks (K only, cheap); and
//    HARDNESS_AT_LEAST, the share whose most extreme cube reaches each hardness |K - 8| (revisions 4 and 5), against its exact values.
// 2. Every block's rates over N_GEN random chunks with the full generator: share of solid cells per family,
//    chance a chunk has any, amount when present. The rare band is measured analytically (eligible share x chance)
//    and checked by a run with its chances raised.
// 3. Revisions 4 and 5: how open the most extreme cube is at each end of K (low K is more open by design, §3.8), and with RAISE=1
//    whether a rare block placed there touches open space (a face on an empty cell in the chunk).
// Usage: [SEED=n] [RAISE=1] [REVISION=2|3|4|5] node scripts/terrain-calibrate.mjs [N_K] [N_GEN]
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const N_K = Number(process.argv[2] ?? 200000), N_GEN = Number(process.argv[3] ?? 3000)
const dir = mkdtempSync(join(process.env.TERRAIN_TMP ?? tmpdir(), 'terrain-cal-'))
const out = join(dir, 'gen.mjs')
await build({ entryPoints: ['src/lib/terrain/generate.ts'], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' })
const G = await import(pathToFileURL(out).href)
let a = Number(process.env.SEED ?? 12345) >>> 0
const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const axis = () => { let v = 0n; for (let i = 0; i < 3; i++) v = (v << 32n) | BigInt((rnd() * 4294967296) >>> 0); v &= (1n << 85n) - 1n; return (v >> 5n) << 5n }
const chunk = (i) => ({ x: axis(), y: axis(), z: axis(), plane: i & 1 })

const revision = Number(process.env.REVISION ?? 2)
const hist = new Array(17).fill(0)
const histH = new Array(9).fill(0)
for (let i = 0; i < N_K; i++) {
  const b = chunk(i)
  hist[G.chunkMaxK(b)]++
  if (revision >= 4) histH[G.chunkMaxHardness(b)]++
}
const atLeast = hist.map((_, k) => hist.slice(k).reduce((x, y) => x + y, 0) / N_K)
console.log('MAXK_AT_LEAST', JSON.stringify(atLeast.map((v) => +v.toFixed(6))))
const atLeastH = histH.map((_, h) => histH.slice(h).reduce((x, y) => x + y, 0) / N_K)
if (revision >= 4) console.log('HARDNESS_AT_LEAST measured', JSON.stringify(atLeastH.map((v) => +v.toFixed(6))), 'exact', JSON.stringify(G.HARDNESS_AT_LEAST.map((v) => +v.toFixed(6))))

const name = { 1: 'Gridstone', 2: 'Umberslate', 3: 'Driftsilt', 4: 'Mossveil', 5: 'Rustband', 6: 'Frostshale', 7: 'Cinderrock', 8: 'Prismite', 9: 'Basaltine', 10: 'Rimeglass', 11: 'Tidewater', 12: 'Magmaflow', 13: 'Lumenwood', 14: 'Canopy glass', 40: 'Ferrovein', 41: 'Cobaltine', 42: 'Glowcore', 43: 'Gibsonite', 192: 'Relic shard', 193: 'Voidpearl', 194: 'Auroric', 195: 'Chronite', 196: 'Singularity core', 197: 'Genesis shard' }
const fam = {}
const conds = {}
const has = {}, amount = {}
let chunks = 0
const odds = process.env.RAISE ? { features: G.featuresOf(revision), rare: G.rareOddsOf(revision).map(([id, k]) => [id, k, 2 ** 32]) } : undefined
const rareIds = new Set(G.RARE_ODDS.map(([id]) => id))
// Revisions 4 and 5: the most extreme cube's open share and its rare cells' exposure, by end of K (low: K under 8, high: over 8).
const ends = { low: { n: 0, open: 0, cells: 0, rare: 0, touching: 0 }, high: { n: 0, open: 0, cells: 0, rare: 0, touching: 0 } }
const extremeOf = (kInt) => {
  let best = -1, bestK = -1, cube = 0
  for (let c = 0; c < 64; c++) {
    const k = kInt[(c & 3) + 5 * (((c >> 2) & 3) + 5 * (c >> 4))]
    const h = G.hardness(k)
    if (h > best || (h === best && k > bestK)) { best = h; bestK = k; cube = c }
  }
  return { cube, h: best, k: bestK }
}
const at = (x, y, z) => x + 32 * z + 1024 * y
const t0 = Date.now()
for (let i = 0; i < N_GEN; i++) {
  const b = chunk(i)
  const g = G.generate(b, odds, revision)
  if (i < 200 && g.maxK !== G.chunkMaxK(b)) throw new Error(`chunkMaxK ${G.chunkMaxK(b)} differs from the generator's ${g.maxK}`)
  chunks++
  const c = {}
  let solid = 0
  for (const id of g.blocks) if (id) { c[id] = (c[id] ?? 0) + 1; solid++ }
  const f = fam[g.family] ??= { n: 0, share: {} }
  f.n++
  const any = (id) => (c[id] ?? 0) > 0
  const cond = (name, eligible, hit) => { const r = conds[name] ??= { n: 0, hit: 0, amt: [] }; if (eligible) { r.n++; if (hit) r.hit++ } }
  const tk = g.family === 'temperate' || g.family === 'karst'
  cond('Lumenwood trees: temperate or karst with a tree site', tk && g.treeSites > 0, any(13))
  cond('Magmaflow: volcanic, K 11+', g.family === 'volcanic' && g.maxK >= 11, any(12))
  cond('Tidewater: every chunk', true, any(11))
  cond('Tidewater: mean K under 7', g.meanK < 7, any(11))
  cond('Tidewater: mean K 9 and up', g.meanK >= 9, any(11))
  cond('Ferrovein: every chunk', true, any(40))
  cond('Cobaltine: K 6+', g.maxK >= 6, any(41))
  cond('Prismite veins: K 9+, outside crystal ground', g.maxK >= 9 && g.family !== 'crystal', any(8))
  cond('Glowcore: K 10+', g.maxK >= 10, any(42))
  cond('Mossveil: temperate or karst', tk, any(4))
  if (process.env.RAISE && revision < 4) for (const [id, k] of G.RARE) cond(`${name[id]} placed when eligible (K ${k}+, chance raised to 1)`, g.maxK >= k, any(id))
  if (process.env.RAISE && revision >= 4) for (const [id, h] of G.RARE_ODDS_R4) cond(`${name[id]} placed when eligible (hardness ${h}+, chance raised to 1)`, g.maxHardness >= h, any(id))
  if (revision >= 4) {
    const e = extremeOf(g.kInt)
    if (e.h >= 3) {
      const r = ends[e.k < 8 ? 'low' : 'high']
      r.n++
      const bx = 8 * (e.cube & 3), bz = 8 * ((e.cube >> 2) & 3), by = 8 * (e.cube >> 4)
      for (let y = by; y < by + 8; y++) for (let z = bz; z < bz + 8; z++) for (let x = bx; x < bx + 8; x++) { r.cells++; if (g.blocks[at(x, y, z)] === 0) r.open++ }
      for (let o = 0; o < g.blocks.length; o++) {
        if (!rareIds.has(g.blocks[o])) continue
        r.rare++
        const x = o & 31, z = (o >> 5) & 31, y = o >> 10
        const nb = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
        if (nb.some(([dx, dy, dz]) => { const u = x + dx, v = y + dy, w = z + dz; return u >= 0 && v >= 0 && w >= 0 && u < 32 && v < 32 && w < 32 && g.blocks[at(u, v, w)] === 0 })) r.touching++
      }
    }
  }
  for (const [id, n] of Object.entries(c)) {
    f.share[id] = (f.share[id] ?? 0) + n / solid
    has[id] = (has[id] ?? 0) + 1
    ;(amount[id] ??= []).push(n)
  }
}
console.log('ms per chunk', ((Date.now() - t0) / N_GEN).toFixed(1))
console.log('family chunks', JSON.stringify(Object.fromEntries(Object.entries(fam).map(([k, v]) => [k, v.n]))))
for (const [k, v] of Object.entries(fam)) console.log(k, Object.entries(v.share).sort((x, y) => y[1] - x[1]).map(([id, s]) => `${name[id] ?? id} ${(100 * s / v.n).toFixed(1)}%`).join(', '))
const med = (xs) => { const s = [...xs].sort((p, q) => p - q); return s[s.length >> 1] }
for (const id of Object.keys(name)) {
  const n = has[id] ?? 0
  console.log(`${name[id]}: in ${(100 * n / chunks).toFixed(2)}% of chunks, median ${n ? med(amount[id]) : 0} blocks when present`)
}
for (const [k, v] of Object.entries(conds)) console.log(`${k}: ${v.hit} of ${v.n} = ${(100 * v.hit / Math.max(1, v.n)).toFixed(1)}%`)
// Per surveyed chunk: this sample's share of eligible chunks times the generator's chance given eligibility (placement never fails when eligible: RAISE=1 checks it).
if (revision < 4) console.log('RARE per chunk:', G.RARE_ODDS.map(([id, k, p]) => `${name[id]} 1 in ${Math.round(4294967296 / (atLeast[k] * p))} (target 1 in ${Math.round(1 / G.RARE_TARGET[id])}, eligible ${(100 * atLeast[k]).toFixed(2)}% of chunks)`).join('; '))
if (revision >= 4) {
  console.log(`RARE per chunk (revision ${revision}, revision 4's table):`, G.RARE_ODDS_R4.map(([id, h, p]) => `${name[id]} 1 in ${Math.round(4294967296 / (atLeastH[h] * p))} (target 1 in ${G.rareOneInR4(id)}, eligible ${(100 * atLeastH[h]).toFixed(2)}% of chunks, hardness ${h}+)`).join('; '))
  for (const [end, r] of Object.entries(ends)) console.log(`Most extreme cube at the ${end} end (hardness 3+): ${r.n} chunks, ${(100 * r.open / Math.max(1, r.cells)).toFixed(1)}% of its cells open` + (process.env.RAISE ? `, ${r.touching} of ${r.rare} rare blocks touch open space (${(100 * r.touching / Math.max(1, r.rare)).toFixed(1)}%)` : ''))
}
