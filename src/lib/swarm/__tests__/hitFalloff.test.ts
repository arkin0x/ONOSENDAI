/**
 * hitFalloff.test.ts - a missile's hit fades with distance and dulls behind you (owner, 2026-12-17): full near,
 * falling as one over the distance, never under the floor; the top taken off farther away and more so behind.
 */

import { describe, expect, it } from 'vitest'
import { AIR_FAR_HZ, AIR_NEAR_HZ, BEHIND_HZ, BEHIND_LEVEL, FAR_BLOCKS, HIT_TUNING, behindLevel, hitCutoff, hitLevel } from '../hitFalloff'

describe('a hit fades with distance', () => {
  it('is full within hitNear blocks, then never rises as it goes farther, and never falls under the floor', () => {
    expect(hitLevel(0)).toBe(1)
    expect(hitLevel(HIT_TUNING.hitNear)).toBe(1)
    let last = 1
    for (let d = 0; d <= 1000; d += 0.5) {
      const l = hitLevel(d)
      expect(l).toBeLessThanOrEqual(last + 1e-12)
      expect(l).toBeGreaterThanOrEqual(HIT_TUNING.hitFloor)
      last = l
    }
    expect(hitLevel(1e9)).toBeCloseTo(HIT_TUNING.hitFloor, 6)
  })

  it('the defaults over the missile\'s reach: clearly quieter far off, never silent', () => {
    const at = (d: number): number => Math.round(hitLevel(d) * 100) / 100
    expect([6, 12, 24, 48, FAR_BLOCKS].map(at)).toEqual([1, 0.64, 0.46, 0.37, 0.33])
    expect(hitLevel(FAR_BLOCKS)).toBeLessThan(0.4)
  })

  it('keeps any floor and any rolloff the tuning panel sets, monotonic', () => {
    for (const hitFloor of [0, 0.1, 0.5, 1]) for (const hitRolloff of [0, 0.5, 1, 2]) {
      const t = { ...HIT_TUNING, hitFloor, hitRolloff }
      let last = Infinity
      for (let d = 0; d <= 200; d += 1) {
        const l = hitLevel(d, t)
        expect(l).toBeLessThanOrEqual(last + 1e-12)
        expect(l).toBeGreaterThanOrEqual(hitFloor - 1e-12)
        expect(l).toBeLessThanOrEqual(1)
        last = l
      }
    }
  })
})

describe('a hit dulls with distance and behind you', () => {
  it('in front: bright near, duller to AIR_FAR_HZ at FAR_BLOCKS, never brighter farther', () => {
    expect(hitCutoff(0, 1)).toBeCloseTo(AIR_NEAR_HZ, 6)
    expect(hitCutoff(FAR_BLOCKS, 1)).toBeCloseTo(AIR_FAR_HZ, 6)
    let last = Infinity
    for (let d = 0; d <= 120; d++) { const c = hitCutoff(d, 1); expect(c).toBeLessThanOrEqual(last + 1e-9); last = c }
  })

  it('beside you is as in front; straight behind is BEHIND_HZ and BEHIND_LEVEL, and between them a smooth slide', () => {
    expect(hitCutoff(20, 0)).toBeCloseTo(hitCutoff(20, 1), 6)
    expect(hitCutoff(20, -1)).toBeCloseTo(BEHIND_HZ, 6)
    expect(hitCutoff(20, -0.5)).toBeLessThan(hitCutoff(20, 0))
    expect(hitCutoff(20, -0.5)).toBeGreaterThan(BEHIND_HZ)
    expect(behindLevel(1)).toBe(1)
    expect(behindLevel(0)).toBe(1)
    expect(behindLevel(-1)).toBeCloseTo(BEHIND_LEVEL, 9)
  })
})
