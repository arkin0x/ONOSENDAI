/**
 * hammerTumble.test.ts - the Hammer coming out of the third block taken (scene/HammerPickup.tsx tumble; owner,
 * 2026-12-26; coordinator after the look review of #1609): at its true size, a little up, then down as a thing falls
 * and a little away, to rest on the block below where the block was (or hovering just under the cell), off the aim
 * within about a quarter second, all smooth.
 */

import { describe, expect, it } from 'vitest'
import { DRIFT, LENGTH, REST_HOVERING, REST_ON_GROUND, SHOW_MS, awayOf, landS, restOf, tumble } from '../HammerPickup'

describe('the fall out of the block', () => {
  it('is drawn at its true size: about a third of a block long, never a block', () => {
    expect(LENGTH).toBeGreaterThan(0.25)
    expect(LENGTH).toBeLessThan(0.45)
  })

  it('starts in the middle of the cell, barely rises, and is well below the aim within a quarter second', () => {
    expect(tumble(0).y).toBe(0)
    const top = Math.max(...Array.from({ length: 60 }, (_, i) => tumble(i * 10).y))
    expect(top).toBeLessThan(0.05)
    const at = tumble(250)
    expect(Math.hypot(at.y, at.drift)).toBeGreaterThan(LENGTH / 2)
  })

  it('comes to rest on the block below, lying flat, or with nothing below hovering just under the cell, before it may fly to you', () => {
    expect(landS(REST_ON_GROUND)).toBeLessThan(0.5)
    expect(tumble(SHOW_MS).y).toBeCloseTo(REST_ON_GROUND, 5)
    expect(Math.cos(tumble(SHOW_MS).rz)).toBeCloseTo(0, 5)
    expect(tumble(SHOW_MS).drift).toBeCloseTo(DRIFT, 5)
    expect(tumble(3000).y).toBe(tumble(SHOW_MS).y)
    expect(Math.abs(tumble(SHOW_MS, REST_HOVERING).y - REST_HOVERING)).toBeLessThan(0.04)
    // Away from you only a little: still where the block was.
    expect(DRIFT).toBeLessThan(0.5)
  })

  it('falls away from you on the level; looked down on from above, toward a corner, its haft along the way it fell', () => {
    const side = awayOf([5.5, 2.5, 0.5], { x: 0.5, y: 3, z: 0.5 })
    expect(side.x).toBeCloseTo(1, 5)
    expect(side.z).toBeCloseTo(0, 5)
    const above = awayOf([0.5, 0.5, 0.5], { x: 0.6, y: 2.4, z: 0.4 })
    expect(Math.abs(above.x)).toBeCloseTo(Math.SQRT1_2, 5)
    expect(Math.abs(above.z)).toBeCloseTo(Math.SQRT1_2, 5)
    // Lying, the haft (the model's up, turned a quarter about z, then by the yaw) points the way it fell.
    for (const w of [side, above]) {
      expect(-Math.cos(w.yaw)).toBeCloseTo(w.x, 5)
      expect(Math.sin(w.yaw)).toBeCloseTo(w.z, 5)
    }
    // Its nearer end is off the middle of the cell, and its far end still in the cell.
    expect(DRIFT - LENGTH / 2).toBeGreaterThan(0.1)
    expect((DRIFT + LENGTH / 2) * Math.SQRT1_2).toBeLessThan(0.5)
  })

  it('rests on the block below, or hovers with none', () => {
    const world = (below: number) => ({ world: { blockCs: (_x: number, y: number) => (y === 4 ? below : 0) } }) as never
    expect(restOf(world(7), [3.5, 5.5, 9.5])).toBe(REST_ON_GROUND)
    expect(restOf(world(0), [3.5, 5.5, 9.5])).toBe(REST_HOVERING)
  })

  it('never jumps: every value moves a little from one ms to the next', () => {
    for (const rest of [REST_ON_GROUND, REST_HOVERING]) for (let e = 0; e < 4000; e++) {
      const a = tumble(e, rest), b = tumble(e + 1, rest)
      expect(Math.abs(b.y - a.y)).toBeLessThan(0.01)
      expect(Math.abs(b.drift - a.drift)).toBeLessThan(0.01)
      expect(Math.abs(b.rx - a.rx)).toBeLessThan(0.05)
      expect(Math.abs(b.rz - a.rz)).toBeLessThan(0.05)
    }
  })
})
