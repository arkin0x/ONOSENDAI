/**
 * swarmFxLook.test.ts - the swarm's look after the owner's 2026-12-17 tests: the explosion a touch bigger (1.4x) and
 * longer (1.275x: 0.85 of 1.5x after his test of 6ff6703e), with debris room for the longer life; its white-hot core
 * and flash growing with the strike's roll; the dart's fins tagged apart from its body (red fins, white body) and its
 * tip still its own.
 */

import { describe, expect, it } from 'vitest'
import { CORE_AT_1, CORE_AT_6, FLASH_AT_1, FLASH_AT_6, FLASH_CAP_1, FLASH_CAP_6, IMPACT_GROW, IMPACT_LONG, dartGeometry, swarmBudget } from '../SwarmFx'

describe('the swarm\'s look (owner, 2026-12-17)', () => {
  it('explosions about 1.4x the size; 0.85 of the 1.5x time (owner, after 6ff6703e: a teensy bit faster), still longer than 12-16', () => {
    expect(IMPACT_GROW).toBeCloseTo(1.4)
    expect(IMPACT_LONG).toBeCloseTo(1.275)
    expect(IMPACT_LONG).toBeGreaterThan(1)
  })

  it('the debris ring holds the longer life at 20 a second, every strike a 6 (the whole plus: 6 blocks)', () => {
    for (const p of ['desktop', 'phone'] as const) {
      const b = swarmBudget(p)
      expect(b.debris).toBeGreaterThanOrEqual(Math.ceil(20 * 6 * b.perBlock * 0.9 * IMPACT_LONG))
    }
  })

  it('the white-hot core 1.6x at a 1 to 2.4x at a 6; the flash round it grows a bit; the cap 15% to 22% (owner, 2026-12-17)', () => {
    expect([CORE_AT_1, CORE_AT_6]).toEqual([1.6, 2.4])
    expect(FLASH_AT_1).toBeGreaterThan(1)
    expect(FLASH_AT_6).toBeGreaterThan(FLASH_AT_1)
    // The core grows more than the flash round it: it fills more of the flash on a bigger roll.
    expect(CORE_AT_6 / FLASH_AT_6).toBeGreaterThan(CORE_AT_1 / FLASH_AT_1)
    // Inside its quad (the core's falloff k = 24 (flash / core)^2 keeps it well inside r = 1).
    for (const [f, c] of [[FLASH_AT_1, CORE_AT_1], [FLASH_AT_6, CORE_AT_6]]) expect(Math.exp(-24 * (f / c) ** 2)).toBeLessThan(0.001)
    expect([FLASH_CAP_1, FLASH_CAP_6]).toEqual([0.15, 0.22])
  })

  it('the dart: a tip, a body and four fins, each tagged for its colour', () => {
    const part = dartGeometry().getAttribute('aPart').array as Float32Array
    const tags = new Set(part)
    expect([...tags].sort()).toEqual([0, 0.5, 1])
    // Four fins, both faces: 8 triangles, 24 corners.
    expect(part.filter((v) => v === 0.5).length).toBe(24)
  })
})
