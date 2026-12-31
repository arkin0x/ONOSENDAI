import { describe, expect, it } from 'vitest'
import { VINE_FACES_FULL, VINE_FLOATS, VINE_PAD, vinePoint, vinesOf } from '../vines'

/** A wall's front faces, five across and three high, as build.ts lists them. */
const wall = (): number[] => { const f: number[] = []; for (let y = 0; y < 3; y++) for (let x = 0; x < 5; x++) f.push(x + 0.5, y + 0.5, 4, 5, 1000 + 37 * x + 101 * y); return f }
const each = (v: Float32Array): number[][] => Array.from({ length: v.length / VINE_FLOATS }, (_, i) => Array.from(v.subarray(i * VINE_FLOATS, (i + 1) * VINE_FLOATS)))

describe('Mossweave vines', () => {
  it('grows the same vines from the same faces every time', () => {
    expect(Array.from(vinesOf(wall()))).toEqual(Array.from(vinesOf(wall())))
  })
  it('grows a thicket on every face: dozens, never more than sixty', () => {
    const n = vinesOf(wall()).length / VINE_FLOATS / 15
    expect(n).toBeGreaterThan(40); expect(n).toBeLessThanOrEqual(60)
  })
  it('hangs nothing under a block', () => {
    expect(vinesOf([0.5, 0, 0.5, 3, 77]).length).toBe(0)
  })
  it('gives every vine its own height and loop radius, widely spread', () => {
    const v = each(vinesOf(wall())), tall = v.map((a) => a[10] + a[11] * (1.25 * a[12] + 1)), rad = v.map((a) => a[11])
    expect(Math.max(...tall) / Math.min(...tall)).toBeGreaterThan(2)
    expect(Math.max(...rad) / Math.min(...rad)).toBeGreaterThan(2)
    expect(new Set(tall.map((t) => t.toFixed(5))).size).toBeGreaterThan(v.length * 0.9)
  })
  it('keeps a face\'s first three always and ranks the rest for thinning', () => {
    const v = each(vinesOf(wall()))
    for (const a of v) { expect(a[3]).toBeGreaterThanOrEqual(0); expect(a[3]).toBeLessThanOrEqual(1) }
    const kept = v.filter((a) => a[3] === 0).length / 15
    expect(kept).toBeGreaterThan(1.5); expect(kept).toBeLessThanOrEqual(3)
  })
  it('keeps a wall\'s vines short: none reaches half a block from its foot\'s height', () => {
    expect(Math.max(...each(vinesOf(wall())).map((a) => a[10] + a[11] * (1.25 * a[12] + 1)))).toBeLessThan(0.6)
  })
  it('draws a vine from its foot, finite all the way, and never far from its face', () => {
    const v = vinesOf([...wall(), 0.5, 0.05, 0.5, 2 + VINE_PAD, 5])
    for (let o = 0; o < v.length; o += VINE_FLOATS) {
      const foot = vinePoint(v, o, 0)
      expect(Math.hypot(foot[0] - v[o], foot[1] - v[o + 1], foot[2] - v[o + 2])).toBeLessThan(1e-6)
      for (let s = 0; s <= 1; s += 0.05) { const p = vinePoint(v, o, s); expect(p.every(Number.isFinite)).toBe(true); expect(Math.hypot(p[0] - v[o], p[1] - v[o + 1], p[2] - v[o + 2])).toBeLessThan(1.6) }
    }
  })
  it('roots a wall\'s vines evenly over the whole of every face, right up to the block edges', () => {
    // Where each root stands within its own block, across and up: no band along a block's edge is left bare, at any thinning.
    for (const most of [1, 0.3]) {
      const v = each(vinesOf(wall())).filter((a) => a[3] <= most), bands = [new Array(10).fill(0), new Array(10).fill(0)]
      for (const a of v) { bands[0][Math.min(9, Math.floor((a[0] - Math.floor(a[0])) * 10))]++; bands[1][Math.min(9, Math.floor((a[1] - Math.floor(a[1])) * 10))]++ }
      for (const b of bands) for (const n of b) { expect(n).toBeGreaterThan(v.length / 10 * 0.7); expect(n).toBeLessThan(v.length / 10 * 1.3) }
    }
    const far = each(vinesOf(wall())).map((a) => Math.abs(a[0] - Math.floor(a[0]) - 0.5))
    expect(Math.max(...far)).toBeGreaterThan(0.49)
  })
  it('roots a face that looks along x on that face too: evenly over it, never off it', () => {
    // Faces at x = 4 looking along +x, five along z and three up: every root stays in the face's plane and fills z and y.
    const f: number[] = []; for (let y = 0; y < 3; y++) for (let z = 0; z < 5; z++) f.push(4, y + 0.5, z + 0.5, 0, 2000 + 41 * z + 97 * y)
    const v = each(vinesOf(f)), bands = [new Array(10).fill(0), new Array(10).fill(0)]
    for (const a of v) { expect(a[0]).toBeCloseTo(4, 6); bands[0][Math.min(9, Math.floor((a[2] - Math.floor(a[2])) * 10))]++; bands[1][Math.min(9, Math.floor((a[1] - Math.floor(a[1])) * 10))]++ }
    for (const b of bands) for (const n of b) { expect(n).toBeGreaterThan(v.length / 10 * 0.7); expect(n).toBeLessThan(v.length / 10 * 1.3) }
    expect(Math.min(...v.map((a) => a[2]))).toBeLessThan(0.05); expect(Math.max(...v.map((a) => a[2]))).toBeGreaterThan(4.95)
  })
  it('grows every face its full thicket up to the chunk\'s limit, and past it thins every face alike', () => {
    /** A sheet's top faces, `n` by `n`, each with a number of its own. */
    const sheet = (n: number): number[] => { const f: number[] = []; for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) f.push(x + 0.5, 1, z + 0.5, 2, (Math.imul(x * 73856093 ^ z * 19349663, 2654435761) >>> 8) & 0xffffff); return f }
    // At the limit a face's vines are what it grows alone: nothing is thinned.
    const full = each(vinesOf(sheet(32))), alone = each(vinesOf(sheet(32).slice(0, 5)))
    expect(sheet(32).length / 5).toBe(VINE_FACES_FULL)
    expect(full.slice(0, alone.length)).toEqual(alone)
    // Four times the faces: no more vines than the limit's sheet has, the same every time, and every part of the sheet as thick as every other.
    const big = vinesOf(sheet(64)), v = each(big)
    expect(v.length).toBeLessThanOrEqual(full.length * 1.05)
    expect(v.length).toBeGreaterThan(full.length * 0.9)
    expect(Array.from(vinesOf(sheet(64)))).toEqual(Array.from(big))
    const parts = new Array(64).fill(0), faces = new Set<number>()
    for (const a of v) { parts[Math.min(7, Math.floor(a[0] / 8)) + 8 * Math.min(7, Math.floor(a[2] / 8))]++; faces.add(Math.min(63, Math.floor(a[0])) + 64 * Math.min(63, Math.floor(a[2]))) }
    for (const n of parts) { expect(n).toBeGreaterThan(v.length / 64 * 0.8); expect(n).toBeLessThan(v.length / 64 * 1.2) }
    // No face of it is bare.
    expect(faces.size).toBeGreaterThan(64 * 64 * 0.99)
    // A lone pad in the same chunk keeps its whole tuft.
    expect(vinesOf([...sheet(64), 100.5, 0.05, 100.5, 2 + VINE_PAD, 5]).length / VINE_FLOATS - v.length).toBe(9)
  })
  it('gives a lone pad a tuft of nine', () => {
    expect(vinesOf([0.5, 0.05, 0.5, 2 + VINE_PAD, 5]).length / VINE_FLOATS).toBe(9)
  })
})
