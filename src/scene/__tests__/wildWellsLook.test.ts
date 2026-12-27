/**
 * wildWellsLook.test.ts - the wild wells' look (scene/WildWells.tsx, scene/wildLensRegistry.ts): the ring's soft
 * brightening after a new block and back, how seen a well is with distance, and which lenses are bent.
 */
import { describe, expect, it } from 'vitest'
import { blockGlow, cragIdOf, seenAt } from '../WildWells'
import { cragsOf } from '../wellCrags'
import { lensSlot, strongestLenses, type LensSlot } from '../wildLensRegistry'
import { SIGHT, type WildWell } from '../../lib/wildWells/wildWells'
import { HEART_EMBER, RING_AT, RING_HALF, ringFar, ringUniforms } from '../GravityWells'
import { farSign, floorPx } from '../../lib/gravityWell/farSize'

describe('a new block brightens the ring for a few seconds (owner, 2026-12-25: the look only)', () => {
  it('comes up softly, is whole at 0.6 s, and is gone by 4 s; nothing before the block', () => {
    expect(blockGlow(-1)).toBe(0)
    expect(blockGlow(Number.NaN)).toBe(0)
    expect(blockGlow(0)).toBe(0)
    expect(blockGlow(0.3)).toBeGreaterThan(0.3)
    expect(blockGlow(0.6)).toBeCloseTo(1, 6)
    expect(blockGlow(2)).toBeGreaterThan(0)
    expect(blockGlow(2)).toBeLessThan(1)
    expect(blockGlow(4)).toBe(0)
    let last = 1
    for (let s = 0.6; s < 4; s += 0.1) { const g = blockGlow(s); expect(g).toBeLessThanOrEqual(last + 1e-12); last = g }
  })
})

describe('how seen a well is', () => {
  for (const tier of [0, 1, 2]) it(`size ${tier}: whole in plain sight, faint past it, gone at twice it`, () => {
    const s = SIGHT[tier]
    expect(seenAt(10, tier)).toBe(1)
    expect(seenAt(s * 0.9, tier)).toBe(1)
    expect(seenAt(s, tier)).toBeCloseTo(0.45, 6)
    expect(seenAt(s * 1.5, tier)).toBeGreaterThan(0)
    expect(seenAt(s * 1.5, tier)).toBeLessThan(0.45)
    expect(seenAt(s * 2, tier)).toBe(0)
  })
})

describe('the lenses bent', () => {
  it('the largest on screen first, at most as many as asked, none out of sight', () => {
    const made: LensSlot[] = []
    for (const [r, strength] of [[0.01, 1], [0.2, 1], [0.05, 0], [0.1, 0.5], [0.3, 1], [0.02, 1]] as const) {
      const s = lensSlot(); s.r = r; s.strength = strength; made.push(s)
    }
    const out: LensSlot[] = []
    expect(strongestLenses(out, 3)).toBe(3)
    expect(out.map((s) => s.r)).toEqual([0.3, 0.2, 0.1])
    made[4].free()
    expect(strongestLenses(out, 4)).toBe(4)
    expect(out.map((s) => s.r)).toEqual([0.2, 0.1, 0.02, 0.01])
    for (const s of made) s.free()
    expect(strongestLenses(out, 4)).toBe(0)
  })
})


describe('each wild core cracked its own way (scene/wellCrags.ts)', () => {
  const of = (id: string): WildWell => ({ id }) as WildWell
  it('a nearer copy is cracked as its original, a pair\'s two cores apart, two wells apart', () => {
    const a = of('2:10,20,30:0')
    expect(cragIdOf(a, 0)).toBe('2:10,20,30:0')
    expect(cragIdOf(of('near:2:10,20,30:0@4,5,6'), 0)).toBe('2:10,20,30:0')
    expect(cragIdOf(of('near:2:10,20,30:0@4,5,6'), 1)).toBe(cragIdOf(a, 1))
    expect(cragIdOf(a, 1)).not.toBe(cragIdOf(a, 0))
    expect(cragsOf(cragIdOf(a, 0), 32)[3]).not.toBe(cragsOf(cragIdOf(a, 1), 32)[3])
    expect(cragsOf(cragIdOf(a, 0), 32)[3]).not.toBe(cragsOf(cragIdOf(of('2:11,20,30:0'), 0), 32)[3])
  })
})

describe('the ring\'s quad from far off (scene/GravityWells.tsx ringFar)', () => {
  const sign = (core: number) => farSign(core, RING_AT, RING_HALF)
  it('near, nothing is changed: the quad the faint ring alone needs, the far sign off', () => {
    for (const core of [1, 32, 256]) {
      const u = ringUniforms(HEART_EMBER)
      expect(ringFar(u, sign(core), core, 6, 120)).toBe(RING_HALF)
      expect(u.uFar.value).toBe(0)
      expect(u.uHalf.value).toBe(RING_HALF)
      expect((u.uHeart.value as { w: number }).w).toBe(0)
    }
  })
  it('far, a giant\'s quad reaches many times further than a small well\'s, and its ring is stronger', () => {
    const small = ringUniforms(HEART_EMBER), giant = ringUniforms(HEART_EMBER)
    const hs = ringFar(small, sign(4), 4, 100, 20)
    const hg = ringFar(giant, sign(256), 256, 100, 20)
    expect(hg).toBeGreaterThan(hs * 4)
    expect(giant.uGain.value as number).toBeGreaterThan((small.uGain.value as number) * 2)
    expect(giant.uRings.value as number).toBeGreaterThan(small.uRings.value as number)
    expect((small.uHalo.value as { y: number }).y).toBe(0)
    expect((giant.uHalo.value as { y: number }).y).toBeGreaterThan(0)
  })
  it('a core too small to see keeps its least size, a line never thinner than a pixel, and a heart', () => {
    const u = ringUniforms(HEART_EMBER)
    const s = sign(16)
    const half = ringFar(u, s, 16, 400, 0.5)
    // Drawn floorPx / 0.5 times larger than life.
    expect(half).toBeCloseTo(s.half * (floorPx(16) / 0.5), 6)
    expect((u.uWide.value as number) * floorPx(16)).toBeGreaterThanOrEqual(1)
    expect((u.uHeart.value as { w: number }).w).toBeGreaterThan(0.3)
    // At its true size there is no heart: the core itself is there.
    const v = ringUniforms(HEART_EMBER)
    ringFar(v, s, 16, 60, 13)
    expect((v.uHeart.value as { w: number }).w).toBe(0)
  })
})
