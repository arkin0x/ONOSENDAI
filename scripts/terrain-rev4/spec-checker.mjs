// An independent generator of DECK-0009's ground, revisions 2, 3 and 4, written from the spec text alone
// (arkin0x/cyberspace decks/DECK-0009-blocks.md §3.2 to §3.11, master 97959fc, the revision 4 text of #139, 3ce047e).
// It ports the DECK's own Python listing (§3.11) line by line and the prose beside it. It imports nothing from this
// app: no src/ module, no cyberspace-core, no @noble. SHA-256 and ChaCha20 come from Node's own crypto (OpenSSL).
//
// Its one purpose is to check the app's generator (src/lib/terrain/generate.ts) against the spec: see
// scripts/terrain-rev4/verify.mjs. It is slower than the app's and never runs in the app.
//
// generateChunk(X, Y, Z, P, revision) returns the 32,768 cell ids and, for the rare band, every decision it took:
// the costliest and most extreme cubes, maxK and maxH, and per row of the rare table whether the chunk was eligible,
// whether its chance fired (null when not drawn) and the cell it placed (or -1).

import { createCipheriv, createHash } from 'node:crypto'

export const AXIS_MASK = (1n << 85n) - 1n
const TERRAIN_DOMAIN_V2 = Buffer.from('CYBERSPACE_TERRAIN_K_V2', 'ascii')
const SURVEY_DOMAIN = Buffer.from('CYBERSPACE_BLOCKS_SURVEY_V1', 'ascii')

// §3.8
const EMPTY_THR = [1337, 1323, 1308, 1294, 1280, 1266, 1253, 1239, 1225, 1211, 1196, 1182, 1168, 1153, 1138, 1123, 1108]
// §3.6
const W8 = [0, 22, 80, 162, 256, 350, 432, 490, 512]
const FEATURE_BYTES = 8192
const MOSSVEIL = 4, BASALTINE = 9, TIDEWATER = 11, MAGMAFLOW = 12, LUMENWOOD = 13, CANOPY = 14
const FERROVEIN = 40, COBALTINE = 41, PRISMITE = 8, GLOWCORE = 42, CINDERROCK = 7
// §3.9 Families: [name, strata [id, weight], top, speckle]
const FAMILIES = [
  ['temperate', [[1, 25], [2, 18], [5, 9]], 4, 2],
  ['dune', [[1, 47], [2, 34], [5, 17], [3, 3]], 3, 5],
  ['frozen', [[1, 40], [2, 29], [5, 15], [6, 8], [10, 8]], 6, 2],
  ['volcanic', [[1, 37], [2, 27], [5, 13], [7, 13], [9, 9]], 7, 5],
  ['crystal', [[1, 43], [2, 31], [5, 16], [6, 10]], 6, 8],
  ['karst', [[1, 25], [2, 18], [5, 9], [3, 11]], 4, 3],
]
const T_MAGMA = 536870912, T_TREES = 1460288880, T_FERROVEIN = 3865470566, T_COBALTINE = 2233382993, T_PRISMITE = 1395864371
const T_GLOWCORE = { 2: [429496729, 10, 7], 3: [515396076, 8, 3], 4: [515396076, 8, 3] }
const T_CINDER = 1803886264
// §3.9 The rare band. Revisions 2 and 3: [id, least K of the costliest cube, threshold].
export const RARE = [[193, 11, 22375156], [194, 11, 11187578], [195, 12, 11179861], [43, 12, 7453240], [196, 13, 11799360], [192, 13, 7866240], [197, 14, 22053747]]
// Revision 4: [id, least hardness of the most extreme cube, threshold] (the table of §3.9's revision 4 paragraph).
export const RARE_R4 = [[193, 3, 215037240], [194, 3, 93182804], [195, 4, 87424612], [43, 4, 42387690], [196, 5, 55541974], [192, 5, 27565276], [197, 6, 52056572]]
const RARE_IDS = new Set(RARE.map((r) => r[0]))

const sha256 = (...parts) => { const h = createHash('sha256'); for (const p of parts) h.update(p); return h.digest() }

// CYBERSPACE_V2.md §2.3: bit 0 is the plane, then z, y, x interleaved from bit 1; 32 bytes big-endian.
function xyzToCoordBytes(x, y, z, plane) {
  const out = Buffer.alloc(32)
  const set = (b) => { out[31 - (b >> 3)] |= 1 << (b & 7) }
  if (plane & 1) set(0)
  const put = (v, o) => { let i = 0; while (v > 0n) { if (v & 1n) set(o + 3 * i); v >>= 1n; i++ } }
  put(z, 1); put(y, 2); put(x, 3)
  return out
}

function intToBytesBeMin(n) {
  if (n === 0n) return Buffer.from([0])
  let h = n.toString(16)
  if (h.length & 1) h = '0' + h
  return Buffer.from(h, 'hex')
}

const cantorPair = (a, b) => { const s = a + b; return (s * (s + 1n)) / 2n + b }

function subtreeCantor(base, h) {
  let v = []
  for (let i = 0n; i < 1n << BigInt(h); i++) v.push(base + i)
  for (let k = 0; k < h; k++) { const n = []; for (let i = 0; i < v.length; i += 2) n.push(cantorPair(v[i], v[i + 1])); v = n }
  return v[0]
}

// The terrain digest of the aligned 2^bits cell (CYBERSPACE_V2.md §5.2 step 1), cached by cell.
const digestCache = new Map()
function cellDigest(bits, bx, by, bz, plane) {
  const key = `${bits}:${bx}:${by}:${bz}:${plane}`
  let d = digestCache.get(key)
  if (!d) {
    d = sha256(TERRAIN_DOMAIN_V2, Buffer.from([bits]), xyzToCoordBytes(bx, by, bz, plane))
    if (digestCache.size > 200000) digestCache.clear()
    digestCache.set(key, d)
  }
  return d
}
const B = (bits) => BigInt(bits)
function terrainDigest(bits, x, y, z, plane) {
  const s = B(bits)
  return cellDigest(bits, (x >> s) << s, (y >> s) << s, (z >> s) << s, plane)
}
const pop4 = (n) => (n & 1) + ((n >> 1) & 1) + ((n >> 2) & 1) + ((n >> 3) & 1)
function terrainK(x, y, z, plane) {
  let k = 0
  for (const b of [3, 7, 9, 11]) k += pop4(terrainDigest(b, x, y, z, plane)[0] & 15)
  return k
}

// §3.2
export function surveySeed(X, Y, Z, P) {
  const n = cantorPair(cantorPair(subtreeCantor(X, 5), subtreeCantor(Y, 5)), subtreeCantor(Z, 5))
  return sha256(SURVEY_DOMAIN, Buffer.from([P & 1]), intToBytesBeMin(n))
}

// §3.3: ChaCha20 (RFC 8439), nonce 0, counter from 0. OpenSSL's IV is the 32-bit counter (little-endian) then the nonce.
export function chacha20Keystream(key, length) {
  const c = createCipheriv('chacha20', key, Buffer.alloc(16))
  return c.update(Buffer.alloc(length))
}

const cellIndex = (x, y, z) => x + 32 * z + 1024 * y
// §3.6. Every value here is a non-negative integer, so a floor division is the shift.
const lerp = (a, b, w, sh) => Math.floor((a * (2 ** sh - w) + b * w) / 2 ** sh)
const w128 = (f) => 384 * f * f - 2 * f * f * f
// lat(u, s) of the listing, as its two halves (no array per call: only a speed-up).
const latJ = (u, s) => Math.min(Math.floor(u / s), 32 / s - 1)
const latW = (u, s) => { const f = u - s * latJ(u, s); return s === 8 ? W8[f] : W8[2 * f] }
function tri(arr, s, x, y, z) {
  const m = 32 / s + 1
  const i = latJ(x, s), wx = latW(x, s), j = latJ(y, s), wy = latW(y, s), k = latJ(z, s), wz = latW(z, s)
  const c = (di, dj, dk) => arr[(i + di) + m * ((k + dk) + m * (j + dj))]
  const a0 = lerp(c(0, 0, 0), c(1, 0, 0), wx, 9), a1 = lerp(c(0, 0, 1), c(1, 0, 1), wx, 9)
  const a2 = lerp(c(0, 1, 0), c(1, 1, 0), wx, 9), a3 = lerp(c(0, 1, 1), c(1, 1, 1), wx, 9)
  return lerp(lerp(a0, a1, wz, 9), lerp(a2, a3, wz, 9), wy, 9)
}
function tri128(v, off, x, y, z) {
  const wx = w128(off[0] + x), wy = w128(off[1] + y), wz = w128(off[2] + z)
  const a0 = lerp(v[0], v[1], wx, 21), a1 = lerp(v[4], v[5], wx, 21)
  const a2 = lerp(v[2], v[3], wx, 21), a3 = lerp(v[6], v[7], wx, 21)
  return lerp(lerp(a0, a1, wz, 21), lerp(a2, a3, wz, 21), wy, 21)
}
function pickStratum(strata, h) {
  let r = Math.floor(h / 65536) % strata.reduce((n, [, w]) => n + w, 0)
  for (const [gid, w] of strata) { if (r < w) return gid; r -= w }
  throw new Error('unreachable')
}

/** §3 The ground of chunk (X, Y, Z) in plane P at a revision (2, 3 or 4), with the rare band's decisions. */
export function generateChunk(X, Y, Z, P, revision = 2, opts = {}) {
  if (![2, 3, 4].includes(revision)) throw new Error('revision')
  const rareTable = opts.rare ?? (revision === 4 ? RARE_R4 : RARE)
  const d3 = new Array(125), K = new Array(125)
  for (let j = 0; j < 5; j++) for (let k = 0; k < 5; k++) for (let i = 0; i < 5; i++) {
    const cx = (X + B(8 * i)) & AXIS_MASK, cy = (Y + B(8 * j)) & AXIS_MASK, cz = (Z + B(8 * k)) & AXIS_MASK
    d3[i + 5 * (k + 5 * j)] = terrainDigest(3, cx, cy, cz, P)
    K[i + 5 * (k + 5 * j)] = terrainK(cx, cy, cz, P)
  }
  const K16 = K.map((v) => 16 * v)
  const cave = d3.map((d) => d[1]), tun = d3.map((d) => d[2]), veinT = d3.map((d) => d[4])
  const caveD = new Array(729)
  for (let j = 0; j < 9; j++) for (let k = 0; k < 9; k++) for (let i = 0; i < 9; i++) {
    const sub = (i & 1) | ((j & 1) << 1) | ((k & 1) << 2)
    caveD[i + 9 * (k + 9 * j)] = d3[(i >> 1) + 5 * ((k >> 1) + 5 * (j >> 1))][13 + sub]
  }
  const O = [(X >> 7n) << 7n, (Y >> 7n) << 7n, (Z >> 7n) << 7n]
  const off = [Number(X - O[0]), Number(Y - O[1]), Number(Z - O[2])]
  const big = [], warp = [], gx8 = [], gy8 = [], gz8 = []
  for (let c = 0; c < 8; c++) {
    const d = terrainDigest(7, (O[0] + B(128 * (c & 1))) & AXIS_MASK, (O[1] + B(128 * ((c >> 1) & 1))) & AXIS_MASK, (O[2] + B(128 * ((c >> 2) & 1))) & AXIS_MASK, P)
    big.push(d[1]); warp.push(d[2]); gx8.push(d[3]); gy8.push(d[4]); gz8.push(d[5])
  }
  const stream = chacha20Keystream(surveySeed(X, Y, Z, P), 32768 + FEATURE_BYTES)
  const fine = stream.subarray(0, 32768), feat = stream.subarray(32768)
  const above = chacha20Keystream(surveySeed(X, (Y + 32n) & AXIS_MASK, Z, P), 32768)

  const solidAt = (x, y, z) => {
    const f = y < 32 ? fine[cellIndex(x, y, z)] : above[cellIndex(x, 0, z)]
    const cave4 = tri(caveD, 4, x, y, z)
    const D = 5 * tri(cave, 8, x, y, z) + 2 * cave4 + 2 * tri128(big, off, x, y, z) + f
    const kS = tri(K16, 8, x, y, z)
    const k0 = Math.min(15, kS >> 4)
    const t = kS - 16 * k0
    const thr = (EMPTY_THR[k0] * (16 - t) + EMPTY_THR[k0 + 1] * t) >> 4
    const tunnel = Math.abs(tri(tun, 8, x, y, z) - 128) < 9 && Math.abs(cave4 - 128) < 16
    return D >= thr && !tunnel
  }
  const solid = new Uint8Array(33 * 1024)
  for (let y = 0; y < 33; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) solid[x + 32 * z + 1024 * y] = solidAt(x, y, z) ? 1 : 0
  // The strata digest of the cell (X + vx, Y + vy, Z + vz), each axis modulo 2^85, exactly as terrainDigest(bits, ...) of
  // that point: only a speed-up. A warp is under 2^bits, so the point's aligned cell is one of 27 round the chunk's own;
  // they are named by the chunk's low bits plus the offset, and each is computed once per chunk from the full point.
  const low = [Number(X & 2047n), Number(Y & 2047n), Number(Z & 2047n)]
  const nearCache = new Array(54)
  const near = (bits, vx, vy, vz) => {
    const sz = 2 ** bits
    const ox = Math.floor(((low[0] % sz) + vx) / sz), oy = Math.floor(((low[1] % sz) + vy) / sz), oz = Math.floor(((low[2] % sz) + vz) / sz)
    if (Math.abs(ox) > 1 || Math.abs(oy) > 1 || Math.abs(oz) > 1) throw new Error('a warp past one cell')
    const key = (bits === 9 ? 0 : 27) + 9 * (ox + 1) + 3 * (oy + 1) + (oz + 1)
    let d = nearCache[key]
    if (!d) { d = terrainDigest(bits, (X + B(vx)) & AXIS_MASK, (Y + B(vy)) & AXIS_MASK, (Z + B(vz)) & AXIS_MASK, P); nearCache[key] = d }
    return d
  }
  const yBase = Number(Y & 0xffffffn)
  const out = new Uint8Array(32768)
  for (let y = 0; y < 32; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
    if (!solid[x + 32 * z + 1024 * y]) continue
    const f = fine[cellIndex(x, y, z)]
    const c4 = tri(caveD, 4, x, y, z)
    const sx = tri128(gx8, off, x, y, z) - 128, sy = tri128(gy8, off, x, y, z) - 128, sz = tri128(gz8, off, x, y, z) - 128
    const sc = c4 - 128, sf = f - 128
    const w9 = [(sx * 44 + sc * 8 + sf * 5) >> 8, (sy * 44 - sc * 8 + sf * 5) >> 8, (sz * 44 + sc * 8 - sf * 5) >> 8]
    const w11 = [(sz * 120 + sc * 16 + sf * 5) >> 8, (sx * 120 + sc * 8 + sf * 5) >> 8, (sy * 120 - sc * 16 - sf * 5) >> 8]
    const d9 = near(9, x + w9[0], y + w9[1], z + w9[2])
    const d11 = near(11, x + w11[0], y + w11[1], z + w11[2])
    const [, strata, top, speckle] = FAMILIES[d11[1] % 6]
    const warpOff = ((tri128(warp, off, x, y, z) * 18) >> 8) + ((tri(veinT, 8, x, y, z) * 8) >> 8) + ((c4 * 4) >> 8)
    const band = Math.floor((yBase + y + warpOff) / (3 + (d9[2] % 8)))
    // The exact low 32 bits of the product (§3: never a float product): BigInt, to stay apart from the app's Math.imul.
    const h = Number((BigInt(band ^ (d9[3] << 8)) * 0x9E3779B1n) & 0xffffffffn)
    let g = pickStratum(strata, h)
    if (f < 6) g = speckle
    if (!solid[x + 32 * z + 1024 * (y + 1)]) g = top
    out[cellIndex(x, y, z)] = g
  }

  // Features, from the feature stream, in a fixed order.
  let pos = 0
  const u8 = () => (pos < feat.length ? feat[pos++] : (pos++, 0))
  const u32 = () => u8() * 16777216 + u8() * 65536 + u8() * 256 + u8()
  const chance = (t) => u32() < t
  const family = FAMILIES[terrainDigest(11, X, Y, Z, P)[1] % 6][0]
  const cubes = []
  for (let cy = 0; cy < 4; cy++) for (let cz = 0; cz < 4; cz++) for (let cx = 0; cx < 4; cx++) cubes.push(K[cx + 5 * (cz + 5 * cy)])
  const maxK = Math.max(...cubes), sumK = cubes.reduce((a, b) => a + b, 0)
  const maxCube = cubes.indexOf(maxK)
  // Revision 4: the most extreme cube, the greatest hardness |K - 8|, then the higher K, then the first in order
  // (the listing's max over (|K - 8|, K, -c)).
  let extCube = 0
  const keyOf = (c) => [Math.abs(cubes[c] - 8), cubes[c], -c]
  const greater = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false }
  for (let c = 1; c < 64; c++) if (greater(keyOf(c), keyOf(extCube))) extCube = c
  const maxH = Math.abs(cubes[extCube] - 8)
  const kOf = (x, y, z) => K[(x >> 3) + 5 * ((z >> 3) + 5 * (y >> 3))]
  const isRock = (o) => { const g = out[o]; return g !== 0 && g !== TIDEWATER && g !== MAGMAFLOW && g !== LUMENWOOD && g !== CANOPY && !RARE_IDS.has(g) }
  const rockInCube = (cube) => {
    const cx = 8 * (cube & 3), cz = 8 * ((cube >> 2) & 3), cy = 8 * (cube >> 4)
    const start = ((u8() << 8) | u8()) & 511
    for (let i = 0; i < 512; i++) {
      const c = (start + i) & 511
      const o = cellIndex(cx + (c & 7), cy + (c >> 6), cz + ((c >> 3) & 7))
      if (isRock(o)) return o
    }
    return -1
  }

  // 1. Magmaflow, with Basaltine round it.
  if (family === 'volcanic' && maxK >= 11 && chance(T_MAGMA)) {
    const at = rockInCube(maxCube)
    if (at >= 0) {
      const cx = at & 31, cz = (at >> 5) & 31, cy = at >> 10
      const rx = 1 + (u8() % 3), ry = 1 + (u8() % 2), rz = 1 + (u8() % 3)
      const inside = (dx, dy, dz, ax, ay, az) => dx * dx * ay * ay * az * az + dy * dy * ax * ax * az * az + dz * dz * ax * ax * ay * ay <= ax * ax * ay * ay * az * az
      for (let dy = -ry - 2; dy < ry + 3; dy++) for (let dz = -rz - 2; dz < rz + 3; dz++) for (let dx = -rx - 2; dx < rx + 3; dx++) {
        const x = cx + dx, y = cy + dy, z = cz + dz
        if (!(x >= 0 && x <= 31 && y >= 0 && y <= 31 && z >= 0 && z <= 31) || !isRock(cellIndex(x, y, z))) continue
        if (inside(dx, dy, dz, rx, ry, rz)) out[cellIndex(x, y, z)] = kOf(x, y, z) >= 11 ? MAGMAFLOW : BASALTINE
        else if (inside(dx, dy, dz, rx + 2, ry + 2, rz + 2)) out[cellIndex(x, y, z)] = BASALTINE
      }
    }
  }
  // 2. Tidewater.
  if (chance(Math.min(2576980377, Math.max(214748364, (768 - sumK) * 4194304)))) {
    for (let t = 0; t < 8; t++) {
      const px = u8() & 31, pz = u8() & 31, r = 2 + (u8() % 5)
      let floor = -1
      for (let y = 31; y > 0; y--) if (out[cellIndex(px, y, pz)] === 0 && out[cellIndex(px, y - 1, pz)] !== 0) { floor = y; break }
      if (floor < 0) continue
      const placed = []
      let y = floor
      while (y >= Math.max(1, floor - 2) && placed.length < 200) {
        for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dz * dz > r * r || placed.length >= 200) continue
          const x = px + dx, z = pz + dz
          if (!(x >= 0 && x <= 31 && z >= 0 && z <= 31)) continue
          const o = cellIndex(x, y, z), below = out[cellIndex(x, y - 1, z)]
          if (out[o] === 0 && below !== 0 && below !== LUMENWOOD) { out[o] = TIDEWATER; placed.push(o) }
        }
        y--
      }
      if (placed.length >= 20) break
      for (const o of placed) out[o] = 0
    }
  }
  // 3. Lumenwood trees crowned with Canopy glass.
  const sites = []
  if (family === 'temperate' || family === 'karst') {
    for (let tz = 2; tz < 30; tz++) for (let tx = 2; tx < 30; tx++) for (let y = 23; y >= 0; y--) {
      let clear = out[cellIndex(tx, y, tz)] === MOSSVEIL
      for (let a = 1; clear && a < 9; a++) if (out[cellIndex(tx, y + a, tz)] !== 0) clear = false
      if (clear) { sites.push(cellIndex(tx, y, tz)); break }
    }
  }
  if (sites.length && chance(T_TREES)) {
    const n = 1 + (u8() % 4)
    for (let t = 0; t < n; t++) {
      const site = sites[u32() % sites.length]
      const h = 4 + (u8() % 3)
      const tx = site & 31, tz = (site >> 5) & 31, ground = site >> 10
      if (out[cellIndex(tx, ground + 1, tz)] !== 0) continue
      for (let y = ground + 1; y < ground + h + 1; y++) out[cellIndex(tx, y, tz)] = LUMENWOOD
      for (let dy = h - 1; dy < h + 3; dy++) {
        const rr = dy <= h ? 2 : dy === h + 1 ? 1 : 0
        for (let dz = -rr; dz <= rr; dz++) for (let dx = -rr; dx <= rr; dx++) {
          if (rr === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue
          const o = cellIndex(tx + dx, ground + dy, tz + dz)
          if (out[o] === 0) out[o] = CANOPY
        }
      }
    }
  }
  // 4. Veins.
  const vein = (gid, size, minK, inCube) => {
    for (let t = 0; t < 8; t++) {
      let x, y, z
      if (inCube === null) { x = u8() & 31; y = u8() & 31; z = u8() & 31 }
      else { x = 8 * (inCube & 3) + (u8() & 7); z = 8 * ((inCube >> 2) & 3) + (u8() & 7); y = 8 * (inCube >> 4) + (u8() & 7) }
      if (!isRock(cellIndex(x, y, z)) || kOf(x, y, z) < minK) continue
      for (let s = 0; s < size; s++) {
        const o = cellIndex(x, y, z)
        if (isRock(o) && kOf(x, y, z) >= minK) out[o] = gid
        const d = u8() % 6
        const step = d & 1 ? 1 : -1
        if (d >> 1 === 0) x = Math.min(31, Math.max(0, x + step))
        else if (d >> 1 === 1) y = Math.min(31, Math.max(0, y + step))
        else z = Math.min(31, Math.max(0, z + step))
      }
      return
    }
  }
  if (revision >= 3 && family !== 'volcanic' && chance(T_CINDER)) vein(CINDERROCK, 3 + (u8() % 6), 0, null)
  if (chance(T_FERROVEIN)) { const n = 2 + (u8() % 4); for (let i = 0; i < n; i++) vein(FERROVEIN, 4 + (u8() % 9), 0, null) }
  if (maxK >= 6 && chance(T_COBALTINE)) { const n = 1 + (u8() % 2); for (let i = 0; i < n; i++) vein(COBALTINE, 3 + (u8() % 6), 6, null) }
  if (maxK >= 9 && chance(T_PRISMITE)) vein(PRISMITE, 4 + (u8() % 7), 9, null)
  const [tGlow, kGlow, mGlow] = T_GLOWCORE[revision]
  if (maxK >= kGlow && chance(tGlow)) vein(GLOWCORE, 2 + (u8() % mGlow), kGlow, maxCube)
  // 5. The rare band: one block each, in the costliest cube (revisions 2 and 3) or the most extreme cube (revision 4).
  const rare = []
  for (const [gid, least, t] of rareTable) {
    const eligible = (revision === 4 ? maxH : maxK) >= least
    if (!eligible) { rare.push({ id: gid, eligible, fired: null, cell: -1 }); continue }
    const fired = chance(t)
    if (!fired) { rare.push({ id: gid, eligible, fired, cell: -1 }); continue }
    const o = rockInCube(revision === 4 ? extCube : maxCube)
    if (o >= 0) out[o] = gid
    rare.push({ id: gid, eligible, fired, cell: o })
  }
  return { blocks: out, family, maxK, maxCube, maxH, extCube, extK: cubes[extCube], minK: Math.min(...cubes), cubes, rare, bytesRead: pos }
}

/** The 64 cube K values of a chunk, in the order cx + 4 (cz + 4 cy) (§3.9 "What features read"): digests only, cheap. */
export function cubesOf(X, Y, Z, P) {
  const out = []
  for (let cy = 0; cy < 4; cy++) for (let cz = 0; cz < 4; cz++) for (let cx = 0; cx < 4; cx++) {
    out.push(terrainK((X + B(8 * cx)) & AXIS_MASK, (Y + B(8 * cy)) & AXIS_MASK, (Z + B(8 * cz)) & AXIS_MASK, P))
  }
  return out
}
