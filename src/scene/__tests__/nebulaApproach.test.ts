/**
 * nebulaApproach.test.ts - a cloud seen from afar is the cloud you reach
 * (owner, 2026-12-18: "look, giant dark red cloud on the right! let's go
 * there! but when I move my cursor closer, it just gets smaller and smaller
 * ... wtf"; "it happens for blue clouds too"; "the clouds keep changing when
 * I get close ... they should be the same at a distance as they are when
 * close. and i'm talking half a chunk here").
 *
 * - a far cell's mean is the share of the cells inside it that are each
 *   side's stronger cloud, as you find them there (lib/nebulaField.ts);
 * - drawn from three distances (the far levels and the volume round you),
 *   a cloud covers the same ground in the same colour, and no far level
 *   shows a cloud where the near one finds none;
 * - every puff is anchored in the world: moving the volume half a chunk
 *   leaves every puff it still draws where it was, as big, in its colour;
 * - the far levels and the nebula's own window go on loading while the
 *   cursor moves (owner: "the clouds only load when I stop moving").
 */

import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_CELL_BITS, terrainK } from 'cyberspace-core'
import { clearNibbles, farCellShare, FAR_SHARE_STRIDE, FAR_SIDE, fieldShare, terrainNibble } from '../../lib/nebulaField'
import { buildNebulaPuffs, FAR_MIN_SHARE, farOptions, NEBULA_PUFFS, nebulaColour, PUFF_STRIDE, type NebulaPuffs } from '../nebulaPuffs'
import { newFarJob, stepFarJob, farVolumeOf, takeFarCells, FAR_RADIUS, BALL } from '../../hooks/useNebulaFar'
import { VOLUME_RADIUS } from '../../hooks/useTerrainVolume'
import { NEBULA_FOLLOW_MS, watchCursorFollow, watchCursorSettle, CURSOR_SETTLE_MS } from '../../hooks/useViewWindow'
import { useCyberspace } from '../../store/useCyberspace'
import { UNKNOWN } from '../../lib/terrainUnknown'
import type { Position, ViewAxes } from '../../lib/space'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

/** Stronger-cloud tier (2 to 4) of K, 0 below soft. */
const strong = (k: number): number => (Math.abs(k - 8) - 4 >= 2 ? Math.abs(k - 8) - 4 : 0)

describe('a far cell is the mean of the cells it stands for', () => {
  it('reads each nibble of K as terrainK does: their popcounts sum to K', () => {
    for (let i = 0; i < 40; i++) {
      const x = 1000000n + BigInt(i) * 7919n, y = 2000000n + BigInt(i * i) * 104729n, z = 3000000n + BigInt(i) * 1299709n
      for (const plane of [0, 1] as const) {
        const sum = DEFAULT_CELL_BITS.reduce((a, b) => a + terrainNibble(x, y, z, plane, b), 0)
        expect(sum).toBe(terrainK(x, y, z, plane))
      }
    }
  })

  it('a fixed part and v changing nibbles: K = fixed + Binomial(4v, 1/2), each side\'s share of the stronger cloud and its mean tier', () => {
    const out = new Float32Array(4)
    // All fixed: one K, all of a side or none.
    fieldShare(1, 0, out)
    expect([...out]).toEqual([1, 3, 0, 0])
    fieldShare(8, 0, out)
    expect([...out]).toEqual([0, 0, 0, 0])
    // One changing nibble over a fixed 0: K 0 to 4, 11 of 16 soft or stronger (K 0, 1, 2).
    fieldShare(0, 1, out)
    expect(out[0]).toBeCloseTo(11 / 16, 6)
    expect(out[1]).toBeCloseTo((1 * 4 + 4 * 3 + 6 * 2) / 11, 6)
    // Every nibble changing (a zoom of 2^11 and up): K is Binomial(16), about 0.2% each side.
    fieldShare(0, 4, out)
    expect(out[0]).toBeCloseTo((1 + 16 + 120) / 65536, 8)
    expect(out[2]).toBeCloseTo(out[0], 8)
    expect(out[0]).toBeLessThan(FAR_MIN_SHARE)
  })

  it('matches the cells you find inside, at every zoom and far level', () => {
    clearNibbles()
    const out = new Float32Array(FAR_SHARE_STRIDE)
    for (const s of [0, 2, 6, 9, 14, 20]) {
      for (let m = 1; m <= 4; m++) {
        let err = 0, cells = 0
        for (let i = 0; i < 12; i++) {
          // A far cell somewhere (aligned to its grid), its fine cells sampled at most 64 (all of them up to m 2).
          const size = 1n << BigInt(s + m)
          const far: Position = { x: (5000000000n + BigInt(i) * 7777777n) / size * size, y: (6000000000n + BigInt(i) * 3333331n) / size * size, z: (7000000000n + BigInt(i * 13) * 999983n) / size * size }
          expect(farCellShare(far.x, far.y, far.z, 1, s + m, out)).toBe(true)
          const per = 2 ** m, step = 1n << BigInt(s)
          let blue = 0, red = 0, n = 0
          const pick = per <= 4 ? 1 : per / 4
          for (let a = 0; a < per; a += pick) for (let b = 0; b < per; b += pick) for (let c = 0; c < per; c += pick) {
            const k = terrainK(far.x + BigInt(a) * step, far.y + BigInt(b) * step, far.z + BigInt(c) * step, 1)
            if (strong(k)) { if (k < 8) blue++; else red++ }
            n++
          }
          err += Math.abs(out[0] - blue / n) + Math.abs(out[FAR_SIDE] - red / n)
          cells++
        }
        // Exact where every nibble is fixed across the cell; otherwise as close as a sample of n draws to its mean.
        expect(err / cells).toBeLessThan(0.12)
      }
    }
  })
})

/** A volume of `radius` round `centre` at `scaleExp`, values from `k` (UNKNOWN or K) and `share` if given. */
function volumeAt(centre: Position, scaleExp: number, radius: number, k: (p: Position, c: number, r: number, d: number) => number) {
  const N = radius * 2 + 1
  const values = new Uint8Array(N * N * N)
  const step = 1n << BigInt(scaleExp)
  for (let d = 0; d < N; d++) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const p = { x: centre.x + BigInt(c - radius) * step, y: centre.y + BigInt(r - radius) * step, z: centre.z + BigInt(d - radius) * step }
    values[(d * N + r) * N + c] = k(p, c, r, d)
  }
  return { values, radius, centre, axes: AXES, scaleExp }
}

interface Seen { area: number; chroma: [number, number, number]; centroid: [number, number]; lum: Float32Array }
const PX = 2 // pixels per cell of your zoom
const SIDE = 16

/** What a build shows over the region's square, seen down its out axis: puffs `shift` cells from the region's corner. */
function seen(built: NebulaPuffs, shift: [number, number, number]): Seen {
  const W = SIDE * PX
  const rgb = new Float32Array(W * W * 3)
  for (let i = 0; i < built.count; i++) {
    const o = i * PUFF_STRIDE
    const x = built.puff[o] + shift[0], y = built.puff[o + 1] + shift[1], z = built.puff[o + 2] + shift[2]
    if (z < -1 || z > SIDE + 1) continue
    const level = built.look[o], side = Math.sign(built.look[o + 1]) as -1 | 1, boost = Math.abs(built.look[o + 1]), r = built.look[o + 3]
    const lo = Math.floor(level), f = level - lo
    const light = (NEBULA_PUFFS[lo].light * (1 - f) + NEBULA_PUFFS[Math.min(4, lo + 1)].light * f) * boost
    const col = nebulaColour(level, side)
    for (let py = 0; py < W; py++) for (let px = 0; px < W; px++) {
      const dx = (px + 0.5) / PX - x, dy = (py + 0.5) / PX - y
      const q = 1 - (dx * dx + dy * dy) / (r * r)
      if (q <= 0) continue
      const w = light * q * q
      const p = (py * W + px) * 3
      rgb[p] += col[0] * w; rgb[p + 1] += col[1] * w; rgb[p + 2] += col[2] * w
    }
  }
  // Seen: a pixel with a soft puff's tenth of light or more.
  const seenAt = NEBULA_PUFFS[2].light * 0.1
  const lum = new Float32Array(W * W)
  let area = 0, sr = 0, sg = 0, sb = 0, cx = 0, cy = 0, sl = 0
  for (let i = 0; i < W * W; i++) {
    const l = Math.max(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2])
    lum[i] = l
    if (l >= seenAt) area++
    sr += rgb[i * 3]; sg += rgb[i * 3 + 1]; sb += rgb[i * 3 + 2]
    cx += l * ((i % W) + 0.5) / PX; cy += l * (Math.floor(i / W) + 0.5) / PX; sl += l
  }
  const t = sr + sg + sb || 1
  return { area: area / (W * W), chroma: [sr / t, sg / t, sb / t], centroid: sl ? [cx / sl, cy / sl] : [SIDE / 2, SIDE / 2], lum }
}

/** The region's cube (SIDE cells of zoom 2^s from `corner`) drawn as the volume round you does. */
function near(corner: Position, s: number): Seen {
  const R = 14, step = 1n << BigInt(s)
  const centre = { x: corner.x + 8n * step, y: corner.y + 8n * step, z: corner.z + 8n * step }
  const inCube = (c: number, r: number, d: number): boolean => [c, r, d].every((i) => i - R >= -8 && i - R < 8)
  const v = volumeAt(centre, s, R, (p, c, r, d) => (inCube(c, r, d) ? terrainK(p.x, p.y, p.z, 1) : 8))
  // Only the stronger cloud: what a far level draws (the weak haze is the volume's alone, by ruling).
  return seen(buildNebulaPuffs(v, () => 0, { minTier: 2 }), [8, 8, 8])
}

/**
 * The same cube drawn by far level m: its cells the mean of the cells inside, light as deep as they are (stride), or as
 * the page draws it (`asDrawn`: farOptions, FAR_LIGHT of that, before its darkening with distance).
 */
function far(corner: Position, s: number, m: number, asDrawn = false): Seen {
  const R = 14, per = SIDE >> m, stride = 2 ** m
  const share = new Float32Array((2 * R + 1) ** 3 * FAR_SHARE_STRIDE)
  const inCube = (c: number, r: number, d: number): boolean => [c, r, d].every((i) => i - R >= 0 && i - R < per)
  const v = volumeAt(corner, s + m, R, (p, c, r, d) => {
    // Outside the cube: known, and no cloud (as the near volume's K 8 there).
    if (!inCube(c, r, d)) return 0
    farCellShare(p.x, p.y, p.z, 1, s + m, share, ((d * (2 * R + 1) + r) * (2 * R + 1) + c) * FAR_SHARE_STRIDE)
    return 0
  })
  const opts = asDrawn ? { ...farOptions(m), share } : { stride, boost: stride, maxPuffs: 2, share }
  return seen(buildNebulaPuffs(v, () => 0, opts), [0, 0, 0])
}

/** Each pixel's square of `size` pixels (from the square's corner), as its mean: what a far cell stands for. */
function blockMean(lum: Float32Array, size: number): Float32Array {
  const W = SIDE * PX
  const out = new Float32Array(lum.length)
  for (let by = 0; by < W; by += size) for (let bx = 0; bx < W; bx += size) {
    let sum = 0, n = 0
    for (let y = by; y < Math.min(W, by + size); y++) for (let x = bx; x < Math.min(W, bx + size); x++) { sum += lum[y * W + x]; n++ }
    for (let y = by; y < Math.min(W, by + size); y++) for (let x = bx; x < Math.min(W, bx + size); x++) out[y * W + x] = sum / n
  }
  return out
}

/**
 * Each pixel's square of `size` pixels with the squares round it (three by three of them, cut at the edge), as its
 * mean: what a far cell stands for when its own few cells are too few to stand for it alone (a scatter, below).
 */
function nearbyMean(lum: Float32Array, size: number): Float32Array {
  const W = SIDE * PX, n = Math.ceil(W / size)
  const block = blockMean(lum, size), out = new Float32Array(lum.length)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let sum = 0, k = 0
    for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) { sum += block[b * size * W + a * size]; k++ }
    for (let y = j * size; y < Math.min(W, (j + 1) * size); y++) for (let x = i * size; x < Math.min(W, (i + 1) * size); x++) out[y * W + x] = sum / k
  }
  return out
}

/** How much of the square a map lights (a soft puff's tenth of light or more), as `seen` counts it. */
function litArea(lum: Float32Array): number {
  let n = 0
  for (const l of lum) if (l >= NEBULA_PUFFS[2].light * 0.1) n++
  return n / lum.length
}

// Real places in the world (nebula-pass-2's probe scenes, plane 1): strong and weak clouds of both sides at 2^0, and
// anywhere at 2^20, where every cell's K is its own draw.
const PLACES: { name: string; at: Position; s: number; levels: number[] }[] = [
  { name: 'strong red', at: { x: 10436878108191043394656832n, y: 6482171450978586118752576n, z: 26980298092821694634498240n }, s: 0, levels: [2, 3, 4] },
  { name: 'strong blue', at: { x: 10436878108191043394657344n, y: 6482171450978586118748736n, z: 26980298092821694634499008n }, s: 0, levels: [2, 3, 4] },
  { name: 'weak red', at: { x: 10436878108191043394648256n, y: 6482171450978586118748608n, z: 26980298092821694634499776n }, s: 0, levels: [2, 3, 4] },
  { name: 'weak blue', at: { x: 10436878108191043394648384n, y: 6482171450978586118750400n, z: 26980298092821694634499776n }, s: 0, levels: [2, 3, 4] },
  // Every far level from the first (the hand-off into the volume round you) at the zooms between (review of #1326):
  // 2^4 and 2^8, where some nibbles hold across a far cell; 2^12 and 2^20, where none does: every far cell's share is
  // the base rate (about 1/476), under FAR_MIN_SHARE, so no far level draws anything there (checked below), and you
  // see only the scatter round you.
  { name: 'strong red at 2^4', at: { x: 10436878108191043394656832n, y: 6482171450978586118752576n, z: 26980298092821694634498240n }, s: 4, levels: [1, 2, 3, 4] },
  { name: 'strong red at 2^8', at: { x: 10436878108191043394656832n, y: 6482171450978586118752576n, z: 26980298092821694634498240n }, s: 8, levels: [1, 2, 3, 4] },
  { name: 'scatter at 2^12', at: { x: 10436878108191043394656832n, y: 6482171450978586118752576n, z: 26980298092821694634498240n }, s: 12, levels: [1, 2, 3, 4] },
  { name: 'scatter at 2^20', at: { x: 10436878108191043394656832n, y: 6482171450978586118752576n, z: 26980298092821694634498240n }, s: 20, levels: [1, 2, 3, 4] },
]

describe('an approach', () => {
  for (const place of PLACES) {
    it(`${place.name}: from every distance the cloud covers the same ground in the same colour, and never shows where it is not`, () => {
      clearNibbles()
      const size = 1n << BigInt(place.s + 4)
      // The region's corner on every far level's grid, so each level's cells tile it.
      const corner = { x: place.at.x / size * size, y: place.at.y / size * size, z: place.at.z / size * size }
      const up = near(corner, place.s)
      for (const m of place.levels) {
        const away = far(corner, place.s, m)
        // Never a cloud from afar where there is none up close: under a tenth of the square lit far and dark near. Up
        // close is read over each far cell's own square. Where the cells are a scatter (a zoom past 2^3, where K's
        // finest nibble changes cell to cell) a far cell is the faint haze of the share of its cells that are cloud,
        // the mean of what you find there: its own few cells are one draw of that mean (at 2^8 a far cell of level 1
        // with a share of 0.14 holds no cloud at all three times in ten), so there both are read with the far cells
        // round them as well, the far cloud against the ground it stands for.
        const scatter = place.s > 3
        const b = 2 ** m * PX
        const near = scatter ? nearbyMean(up.lum, b) : blockMean(up.lum, b)
        const awayLum = scatter ? nearbyMean(away.lum, b) : away.lum
        let phantom = 0
        for (let i = 0; i < awayLum.length; i++) if (awayLum[i] >= NEBULA_PUFFS[2].light * 0.1 && near[i] < NEBULA_PUFFS[2].light * 0.02) phantom++
        expect(phantom / away.lum.length, `${place.name}, level ${m}: lit far, dark near`).toBeLessThan(0.1)
        // Never brighter from afar than up close, as the page draws it (farOptions): over the whole square, and over each
        // far cell's ground with the far cells round it (a far cell stands for the mean of what is there, so it is
        // read against that, not against its own few cells). The light before the shoulder, which only lowers both.
        const drawn = far(corner, place.s, m, true)
        const mean = (a: Float32Array): number => a.reduce((t, v) => t + v, 0) / a.length
        expect(mean(drawn.lum), `${place.name}, level ${m}: brighter from afar`).toBeLessThanOrEqual(mean(up.lum))
        const drawnNear = nearbyMean(drawn.lum, b), upNear = nearbyMean(up.lum, b)
        let brighter = 0
        // By no more than half the faintest light that reads as cloud (`seen`: a soft puff's tenth): a scatter's haze
        // over ground whose own few cells hold none comes to a fiftieth.
        for (let i = 0; i < drawnNear.length; i++) if (drawnNear[i] > upNear[i] + NEBULA_PUFFS[2].light * 0.05) brighter++
        expect(brighter, `${place.name}, level ${m}: a far cell brighter than its ground`).toBe(0)
        // Where every far cell is the base rate (2^12 and past), nothing at all.
        if (place.s >= 12) expect(away.area + mean(away.lum), `${place.name}, level ${m}: drawn past 2^11`).toBe(0)
        // No more ground from afar than up close (up close it may show more: the detail); a haze over a scatter
        // against the scatter read as the far cells read it.
        if (scatter) expect(litArea(awayLum), `${place.name}, level ${m}: area`).toBeLessThanOrEqual(litArea(near) + 0.1)
        else expect(away.area, `${place.name}, level ${m}: area`).toBeLessThanOrEqual(up.area + 0.1)
        // A cloud that fills the ground up close fills it from afar too: never smaller or gone.
        if (up.area > 0.5) expect(away.area, `${place.name}, level ${m}: kept`).toBeGreaterThan(up.area * 0.7)
        // In its colour, and in its place.
        if (up.area > 0.05 && away.area > 0.05) {
          // A haze over a scatter is drawn in its cells' mean tier, the scatter in each cell's own (a little further
          // apart: the colour is not straight in the tier).
          const hue = scatter ? 0.1 : 0.08
          for (let i = 0; i < 3; i++) expect(Math.abs(away.chroma[i] - up.chroma[i]), `${place.name}, level ${m}: colour`).toBeLessThan(hue)
          if (up.area > 0.3) for (let i = 0; i < 2; i++) expect(Math.abs(away.centroid[i] - up.centroid[i]), `${place.name}, level ${m}: place`).toBeLessThan(2.5)
        }
      }
    }, 60_000)
  }
})

describe('every puff is anchored in the world', () => {
  it('half a chunk of moving leaves every puff still drawn where it was, as big, in its colour, near and far', () => {
    for (const s of [0, 20]) {
      clearNibbles()
      const step = 1n << BigInt(s)
      const at = PLACES[0].at
      const a = { x: at.x >> BigInt(s) << BigInt(s), y: at.y >> BigInt(s) << BigInt(s), z: at.z >> BigInt(s) << BigInt(s) }
      const b = { ...a, x: a.x + 8n * step }
      // The volume round you, here and half a chunk on: each puff by its world place (cells from a).
      const puffs = (centre: Position, offset: [number, number, number]) => {
        const v = volumeAt(centre, s, 9, (p) => terrainK(p.x, p.y, p.z, 1))
        const built = buildNebulaPuffs(v, () => 0)
        const out = new Map<string, string>()
        for (let i = 0; i < built.count; i++) {
          const o = i * PUFF_STRIDE
          const x = built.puff[o] + offset[0], y = built.puff[o + 1] + offset[1], z = built.puff[o + 2] + offset[2]
          // Only well inside both balls: at a ball's edge a group may be cut, which is the edge, not the cloud.
          if (Math.hypot(x, y, z) > 6 || Math.hypot(x - 8, y, z) > 6) continue
          out.set(`${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`, `${built.look[o].toFixed(4)},${built.look[o + 1].toFixed(4)},${built.look[o + 2].toFixed(4)},${built.look[o + 3].toFixed(4)}`)
        }
        return out
      }
      const here = puffs(a, [0, 0, 0]), there = puffs(b, [8, 0, 0])
      if (s === 0) expect(here.size).toBeGreaterThan(0)
      expect(here.size).toBe(there.size)
      for (const [k, v] of here) expect(there.get(k), `${s}: ${k}`).toBe(v)
      // A far level likewise: its cells by the world's coarse grid, each the same mean wherever you stand.
      const m = 2
      const g = BigInt(s + m)
      const jobA = newFarJob(m, s + m, { x: a.x >> g << g, y: a.y >> g << g, z: a.z >> g << g }, AXES, 1, null)
      const jobB = newFarJob(m, s + m, { ...jobA.centre, x: jobA.centre.x + (4n << BigInt(s + m)) }, AXES, 1, null)
      stepFarJob(jobA, Infinity)
      stepFarJob(jobB, Infinity)
      const N = 19
      for (let d = 0; d < N; d++) for (let r = 0; r < N; r++) for (let c = 4; c < N; c++) {
        const ia = (d * N + r) * N + c, ib = ia - 4
        if (jobA.values[ia] === UNKNOWN || jobB.values[ib] === UNKNOWN) continue
        for (let q = 0; q < FAR_SHARE_STRIDE; q++) expect(jobB.share[ib * FAR_SHARE_STRIDE + q]).toBe(jobA.share[ia * FAR_SHARE_STRIDE + q])
      }
    }
    // Four whole volumes of K and two far levels: a few seconds on a loaded machine.
  }, 60_000)
})

describe('while you move', () => {
  it('a far level keeps what it had through a step and works out only the new cells, a little at a time', () => {
    clearNibbles()
    const s = 6, m = 2
    const centre = { x: 10436878108191043394656832n >> 8n << 8n, y: 6482171450978586118752576n >> 8n << 8n, z: 26980298092821694634498240n >> 8n << 8n }
    const first = newFarJob(m, s + m, centre, AXES, 1, null)
    // A slice at a time: a tight budget stops early, and the nearest cells come first.
    let t = 0
    const clock = (): number => (t += 0.25)
    expect(stepFarJob(first, 2, clock)).toBe(false)
    expect(first.done).toBeGreaterThan(0)
    expect(first.done).toBeLessThan(3000)
    expect(first.values[(9 * 19 + 9) * 19 + 9]).not.toBe(UNKNOWN)
    stepFarJob(first, Infinity)
    const shown = farVolumeOf(first)!
    expect(shown.values).toBe(first.values)
    // One far cell on: everything it shared kept at once, only the new face left to work out.
    const next = newFarJob(m, s + m, { ...centre, x: centre.x + (1n << BigInt(s + m)) }, AXES, 1, first)
    expect(next.done).toBeGreaterThan(first.done * 0.85)
    expect(farVolumeOf(next)).not.toBeNull()
    stepFarJob(next, Infinity)
    expect(next.done).toBe(first.done)
  })

  it('a far level worked out off the page arrives as cells the page takes in, the same as worked out on it', () => {
    expect(FAR_RADIUS).toBe(VOLUME_RADIUS)
    clearNibbles()
    const s = 0, m = 3
    const centre = { x: 10436878108191043394656832n >> 3n << 3n, y: 6482171450978586118752576n >> 3n << 3n, z: 26980298092821694634498240n >> 3n << 3n }
    // On the page, whole.
    const here = newFarJob(m, s + m, centre, AXES, 1, null)
    stepFarJob(here, Infinity)
    // The worker's way: its own job, cells handed back in batches as they come, taken into the page's.
    const page = newFarJob(m, s + m, centre, AXES, 1, null)
    const off = newFarJob(m, s + m, centre, AXES, 1, null)
    let t = 0
    const clock = (): number => (t += 1)
    let batches = 0
    for (;;) {
      const got: number[] = []
      const finished = stepFarJob(off, t + 40, clock, (at) => { got.push(at) })
      const cells = Int32Array.from(got)
      const share = new Float32Array(cells.length * FAR_SHARE_STRIDE)
      for (let i = 0; i < cells.length; i++) share.set(off.share.subarray(cells[i] * FAR_SHARE_STRIDE, (cells[i] + 1) * FAR_SHARE_STRIDE), i * FAR_SHARE_STRIDE)
      expect(takeFarCells(page, cells, share)).toBe(cells.length)
      batches++
      if (finished) break
    }
    expect(batches).toBeGreaterThan(3)
    expect(page.done).toBe(BALL.length)
    expect(page.done).toBe(here.done)
    expect(Array.from(page.values)).toEqual(Array.from(here.values))
    expect(Array.from(page.share)).toEqual(Array.from(here.share))
    // A cell sent twice (an answer crossing a step's kept cells) is taken once.
    expect(takeFarCells(page, Int32Array.of(BALL[0]), new Float32Array(FAR_SHARE_STRIDE))).toBe(0)
  })

  it('the nebula\'s window follows a moving cursor every NEBULA_FOLLOW_MS, where the terrain\'s waits for it to stop', () => {
    vi.useFakeTimers()
    try {
      let now = 0
      const clock = (): number => now
      let followed = 0, settled = 0
      const stopFollow = watchCursorFollow(() => { followed++ }, NEBULA_FOLLOW_MS, clock)
      const stopSettle = watchCursorSettle(() => { settled++ }, clock)
      // The install's own call.
      vi.advanceTimersByTime(CURSOR_SETTLE_MS + 10); now += CURSOR_SETTLE_MS + 10
      const f0 = followed, s0 = settled
      // Two seconds of a held key: a move every 50 ms.
      const start = useCyberspace.getState().cursor
      for (let i = 1; i <= 40; i++) {
        useCyberspace.setState({ cursor: { ...start, x: start.x + BigInt(i) } })
        vi.advanceTimersByTime(50); now += 50
      }
      expect(followed - f0).toBeGreaterThanOrEqual(Math.floor(2000 / NEBULA_FOLLOW_MS) - 1)
      expect(settled - s0).toBe(0)
      // Stopped: both catch up.
      vi.advanceTimersByTime(CURSOR_SETTLE_MS + 10); now += CURSOR_SETTLE_MS + 10
      expect(settled - s0).toBe(1)
      useCyberspace.setState({ cursor: start })
      stopFollow()
      stopSettle()
    } finally {
      vi.useRealTimers()
    }
  })
})
