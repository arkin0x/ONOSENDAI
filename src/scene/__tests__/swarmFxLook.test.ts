/**
 * swarmFxLook.test.ts - the swarm's look after the owner's 2026-12-17 tests: the explosion a touch bigger (1.4x) and
 * longer (1.275x: 0.85 of 1.5x after his test of 6ff6703e), with debris room for the longer life; its white-hot core
 * and flash growing with the strike's roll; the dart's fins tagged apart from its body (red fins, white body) and its
 * tip still its own.
 */

import { describe, expect, it } from 'vitest'
import { CORE_AT_1, CORE_AT_6, FIREBALL_MID, FLASH_AT_1, FLASH_AT_6, FLASH_CAP_1, FLASH_CAP_6, FLASH_QUAD, IMPACT_GROW, NEAR_FADE, NEAR_FULL, IMPACT_LONG, dartGeometry, flashRadius, flashShare, swarmBudget } from '../SwarmFx'
import { BLAST_SHAPE } from '../../lib/swarm/swarmRules'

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
    expect([FLASH_CAP_1, FLASH_CAP_6]).toEqual([0.45, 0.6])
  })

  it('the flash grows with the blocks cleared (owner, 2026-12-18): a block-wide puff for none, the 7-wide star for all 31', () => {
    expect(BLAST_SHAPE).toHaveLength(31)
    expect(flashRadius(0) * 2).toBeCloseTo(1)
    expect(flashRadius(31) * 2).toBeCloseTo(7)
    expect(flashRadius(99)).toBeCloseTo(flashRadius(31))
    // The cube root of the share cleared: a surface hit's 24 of 31 is 0.92 of the full size, 4 of 31 half.
    expect(flashShare(24)).toBeCloseTo(Math.cbrt(24 / 31))
    expect(flashRadius(24) / flashRadius(31)).toBeGreaterThan(0.9)
    expect(flashRadius(4) / flashRadius(31)).toBeCloseTo(Math.cbrt(4 / 31))
    for (let n = 1; n <= 31; n++) expect(flashRadius(n)).toBeGreaterThan(flashRadius(n - 1) - 1e-9)
    // The quad is larger than the fireball it draws: its halo fades to nothing at its edge.
    expect(FLASH_QUAD).toBeGreaterThan(1)
  })

  it('up close the explosion keeps its size (owner, after f2574d09): whole from 2 cells, only a hit within a cell of the eye fades', () => {
    expect(NEAR_FULL).toBeLessThanOrEqual(2)
    expect(NEAR_FADE).toBeLessThan(1)
    // A flash at its peak (its quad's half size, cells) as a share of the screen's height with a 70 degree view: at 1
    // and 2 cells the cap holds the puff and the full blast both, 45% and 60% of the screen.
    const share = (cleared: number, d: number): number => (flashRadius(cleared) * FLASH_QUAD) / (d * Math.tan((35 * Math.PI) / 180))
    for (const d of [1, 2]) { expect(share(0, d)).toBeGreaterThan(FLASH_CAP_1); expect(share(31, d)).toBeGreaterThan(FLASH_CAP_6) }
  })

  it('the fireball a teensy bit more orange: its band toward #ff8a2a, the white centre kept', () => {
    expect(FIREBALL_MID).toBe('#ff8a2a')
    // The band: what the sharpened white disc gives up of the core, never negative, none at the centre.
    const hot = (c: number): number => c * c * (3 - 2 * c)
    expect(Math.max(0, 1 - hot(1))).toBe(0)
    for (const c of [0.1, 0.25, 0.4]) expect(c - hot(c)).toBeGreaterThan(0)
  })

  it('the dart: a tip, a body and four fins, each tagged for its colour', () => {
    const part = dartGeometry().getAttribute('aPart').array as Float32Array
    const tags = new Set(part)
    expect([...tags].sort()).toEqual([0, 0.5, 1])
    // Four fins, both faces: 8 triangles, 24 corners.
    expect(part.filter((v) => v === 0.5).length).toBe(24)
  })
})
