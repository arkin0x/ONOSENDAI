/**
 * swarmFxLook.test.ts - the swarm's look after the owner's 2026-12-17 test: the explosion a touch bigger (1.4x) and
 * longer (1.5x), with debris room for the longer life; the dart's fins tagged apart from its body (red fins, white
 * body) and its tip still its own; the flash a little bigger for a bigger roll (the 3D plus).
 */

import { describe, expect, it } from 'vitest'
import { IMPACT_GROW, IMPACT_LONG, ROLL_GROW, dartGeometry, swarmBudget } from '../SwarmFx'

describe('the swarm\'s look (owner, 2026-12-17)', () => {
  it('explosions about 1.4x the size and 1.5x the time, not a blowout', () => {
    expect(IMPACT_GROW).toBeCloseTo(1.4)
    expect(IMPACT_LONG).toBeCloseTo(1.5)
  })

  it('the debris ring holds the longer life at 20 a second, every strike a 6 (the whole plus: 6 blocks)', () => {
    for (const p of ['desktop', 'phone'] as const) {
      const b = swarmBudget(p)
      expect(b.debris).toBeGreaterThanOrEqual(Math.ceil(20 * 6 * b.perBlock * 0.9 * IMPACT_LONG))
    }
  })

  it('the impact flash a little bigger for a bigger roll: a 6 about a third over a 1', () => {
    expect(1 + 5 * ROLL_GROW).toBeGreaterThan(1.25)
    expect(1 + 5 * ROLL_GROW).toBeLessThan(1.45)
  })

  it('the dart: a tip, a body and four fins, each tagged for its colour', () => {
    const part = dartGeometry().getAttribute('aPart').array as Float32Array
    const tags = new Set(part)
    expect([...tags].sort()).toEqual([0, 0.5, 1])
    // Four fins, both faces: 8 triangles, 24 corners.
    expect(part.filter((v) => v === 0.5).length).toBe(24)
  })
})
