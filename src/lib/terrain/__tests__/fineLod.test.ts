/** A chunk's finer copy (lib/terrain/fineLod.ts). */
import { describe, expect, it } from 'vitest'
import { FINE_BYTES, FINE_SIDE, fineQuads } from '../fineLod'
import { FACE_AXES, lodColour } from '../farLod'

const cell = (x: number, y: number, z: number): number => x | (z << 5) | (y << 10)
const rows = (q: Uint8Array): number[][] => Array.from({ length: q.length / FINE_BYTES }, (_, i) => [...q.subarray(i * FINE_BYTES, (i + 1) * FINE_BYTES)])

describe('the finer copy', () => {
  it('nothing for an empty chunk, and none for one block alone', () => {
    const b = new Uint8Array(32768)
    expect(fineQuads(b)).toHaveLength(0)
    b[cell(5, 5, 5)] = 1
    expect(fineQuads(b)).toHaveLength(0)
  })
  it('a floor one block thick stands, its top one rectangle', () => {
    const b = new Uint8Array(32768)
    for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) b[cell(x, 0, z)] = 1
    const top = rows(fineQuads(b)).filter((r) => r[0] === 3)
    expect(top).toHaveLength(1)
    expect(top[0].slice(1, 6)).toEqual([0, 0, 0, FINE_SIDE, FINE_SIDE])
    const want = lodColour(1, 3)
    for (let c = 0; c < 3; c++) expect(top[0][6 + c] / 255).toBeCloseTo(want[c], 1)
  })
  it('a face is the mean of the blocks on it', () => {
    const b = new Uint8Array(32768)
    for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) b[cell(x, y, z)] = x ? 1 : 3
    const top = rows(fineQuads(b)).find((r) => r[0] === 3)!
    const p = lodColour(1, 3), q = lodColour(3, 3)
    for (let c = 0; c < 3; c++) expect(Math.abs(top[6 + c] / 255 - (p[c] + q[c]) / 2)).toBeLessThan(0.04)
  })
  it('covers every open face once', () => {
    const b = new Uint8Array(32768)
    for (let i = 0; i < b.length; i++) { const x = i & 31, z = (i >> 5) & 31, y = i >> 10; if (y < 9 + ((x * 3 + z * 5) % 7)) b[i] = 1 + ((x >> 1) % 3) }
    const solid = (x: number, y: number, z: number): boolean => {
      if (Math.min(x, y, z) < 0 || Math.max(x, y, z) >= FINE_SIDE) return false
      let n = 0
      for (let k = 0; k < 8; k++) if (b[cell(2 * x + (k & 1), 2 * y + (k >> 2), 2 * z + ((k >> 1) & 1))]) n++
      return n >= 2
    }
    const want = new Set<string>()
    for (let y = 0; y < FINE_SIDE; y++) for (let z = 0; z < FINE_SIDE; z++) for (let x = 0; x < FINE_SIDE; x++) for (let f = 0; f < 6; f++) {
      if (!solid(x, y, z)) continue
      const q = [x, y, z]; q[f >> 1] += f & 1 ? 1 : -1
      if (!solid(q[0], q[1], q[2])) want.add(`${f}|${x},${y},${z}`)
    }
    let n = 0
    for (const r of rows(fineQuads(b))) {
      const [u, v] = FACE_AXES[r[0] >> 1]
      for (let j = 0; j < r[5]; j++) for (let i = 0; i < r[4]; i++) { const p = [r[1], r[2], r[3]]; p[u] += i; p[v] += j; expect(want.has(`${r[0]}|${p}`)).toBe(true); n++ }
    }
    expect(n).toBe(want.size)
  })
})
