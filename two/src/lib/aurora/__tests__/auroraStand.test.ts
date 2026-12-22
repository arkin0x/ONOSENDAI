/**
 * auroraStand.test.ts - a placed Aurora in its gibson (lib/aurora/auroraStand.ts): the machine stands on the floor
 * inside its gibson, and while its model is missing the lamp stands in at the old stone's size (review of #1350).
 */

import { describe, expect, it } from 'vitest'
import { AURORA_BOX } from '../auroraModel'
import { AURORA_LIFT, AURORA_SCALE, AURORA_STANDS, LAMP_RADIUS, STONE_RADIUS, STONE_TALL, lampLook } from '../auroraStand'

describe('a placed Aurora', () => {
  it('the machine stands on its gibson\'s floor, inside the gibson', () => {
    expect(AURORA_BOX.min[1] * AURORA_SCALE + AURORA_LIFT).toBeCloseTo(0)
    expect(AURORA_BOX.max[1] * AURORA_SCALE + AURORA_LIFT).toBeCloseTo(AURORA_STANDS)
    expect(AURORA_STANDS).toBeLessThan(1)
    for (const k of [0, 2]) expect((AURORA_BOX.max[k] - AURORA_BOX.min[k]) * AURORA_SCALE).toBeLessThan(1)
  })

  it('with no model, the lamp stands in at the old stone\'s size, in the middle of the gibson', () => {
    const s = lampLook(false)
    expect(s.at).toEqual([0.5, 0.5, 0.5])
    expect(LAMP_RADIUS * s.scale[0]).toBeCloseTo(STONE_RADIUS)
    expect(LAMP_RADIUS * s.scale[2]).toBeCloseTo(STONE_RADIUS)
    expect(LAMP_RADIUS * s.scale[1]).toBeCloseTo(STONE_RADIUS * STONE_TALL)
    expect(STONE_RADIUS).toBe(0.22)
  })

  it('with the model, the lamp is small, over the dish', () => {
    const l = lampLook(true)
    expect(l.at[1]).toBeGreaterThan(AURORA_STANDS)
    expect(LAMP_RADIUS * l.scale[0]).toBeLessThan(STONE_RADIUS / 2)
    expect(l.at[0]).toBe(0.5)
    expect(l.at[2]).toBe(0.5)
  })
})
