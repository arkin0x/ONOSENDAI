/**
 * mossVinePath.test.ts - the vines round the GRAVITY button (lib/materials/mossVinePath.ts): two tendrils from the
 * bottom left, one each way, wholly inside the button, hugging its edge, with leaves along them that open in order.
 */
import { describe, expect, it } from 'vitest'
import { leafPath, vineAround } from '../mossVinePath'

const points = (d: string): [number, number][] => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])])

describe('the vines round the button', () => {
  for (const [name, w, h, round] of [['the round pad button', 64, 64, true], ['the chamfered chip', 104, 34, false], ['a small chip', 70, 26, false]] as const) {
    it(`${name}: two tendrils, both from the bottom left, going opposite ways, never outside the button`, () => {
      const v = vineAround(w, h, round)
      expect(v.stems).toHaveLength(2)
      const [a, b] = v.stems.map(points)
      // They start together, low on the left.
      expect(Math.hypot(a[0][0] - b[0][0], a[0][1] - b[0][1])).toBeLessThan(0.01)
      expect(a[0][0]).toBeLessThan(w / 2)
      expect(a[0][1]).toBeGreaterThan(h / 2)
      // One goes up the left side first, the other along the bottom.
      expect(a[8][1]).toBeLessThan(a[0][1])
      expect(b[8][0]).toBeGreaterThan(b[0][0])
      for (const [x, y] of [...a, ...b]) {
        expect(x).toBeGreaterThanOrEqual(1)
        expect(x).toBeLessThanOrEqual(w - 1)
        expect(y).toBeGreaterThanOrEqual(1)
        expect(y).toBeLessThanOrEqual(h - 1)
      }
    })

    it(`${name}: the tendrils hug the edge (the middle, where the word is, stays clear) and their tips pass each other`, () => {
      const v = vineAround(w, h, round)
      const [a, b] = v.stems.map(points)
      for (const [x, y] of [...a, ...b]) {
        const edge = round ? w / 2 - Math.hypot(x - w / 2, y - h / 2) : Math.min(x, y, w - x, h - y)
        expect(edge).toBeLessThan(6)
      }
      // Together they go all the way round: each a little over half.
      const far = (p: [number, number][]): number => Math.hypot(p[p.length - 1][0] - p[0][0], p[p.length - 1][1] - p[0][1])
      expect(far(a)).toBeGreaterThan(Math.min(w, h) * 0.8)
      expect(far(b)).toBeGreaterThan(Math.min(w, h) * 0.8)
      expect(Math.hypot(a[a.length - 1][0] - b[b.length - 1][0], a[a.length - 1][1] - b[b.length - 1][1])).toBeLessThan(Math.max(w, h) * 0.2)
    })

    it(`${name}: leaves along both, small, each opening as the tendril reaches it`, () => {
      const v = vineAround(w, h, round)
      expect(v.leaves.length).toBeGreaterThan(6)
      for (const l of v.leaves) {
        expect(l.at).toBeGreaterThan(0)
        expect(l.at).toBeLessThan(1)
        expect(l.size).toBeGreaterThan(2)
        expect(l.size).toBeLessThanOrEqual(7.5)
      }
      // The same button, the same vines.
      expect(vineAround(w, h, round)).toEqual(v)
    })
  }

  it('a leaf is a fine point: several times longer than wide, closed', () => {
    const d = leafPath(6)
    expect(d.startsWith('M0 0C')).toBe(true)
    expect(d.endsWith('Z')).toBe(true)
    // Every number in the path, in pairs: the second of each pair is how far off its centre line it is.
    const ys = (d.match(/-?[\d.]+/g) ?? []).map(Number).filter((_, i) => i % 2 === 1).map(Math.abs)
    expect(ys.length).toBeGreaterThan(5)
    expect(Math.max(...ys)).toBeLessThan(6 / 3)
  })

  it('too small to draw round: nothing', () => {
    expect(vineAround(4, 4, false)).toEqual({ stems: [], leaves: [] })
  })
})
