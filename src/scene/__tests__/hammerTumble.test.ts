/**
 * hammerTumble.test.ts - the Hammer coming out of the third block taken (scene/HammerPickup.tsx tumble; owner,
 * 2026-12-26): up out of the cell, down, a small bounce, then floating, all smooth, and settled before it may fly to you.
 */

import { describe, expect, it } from 'vitest'
import { SHOW_MS, tumble } from '../HammerPickup'

describe('the tumble out of the block', () => {
  it('starts in the middle of the cell, rises, comes down and is settled before it may fly to you', () => {
    expect(tumble(0).y).toBe(0)
    const top = Math.max(...Array.from({ length: 60 }, (_, i) => tumble(i * 10).y))
    expect(top).toBeGreaterThan(0.1)
    expect(top).toBeLessThan(0.5)
    expect(tumble(SHOW_MS).y).toBeLessThan(0)
    expect(tumble(SHOW_MS).y).toBeGreaterThan(-0.4)
  })

  it('never jumps: every value moves a little from one ms to the next', () => {
    for (let e = 0; e < 4000; e++) {
      const a = tumble(e), b = tumble(e + 1)
      expect(Math.abs(b.y - a.y)).toBeLessThan(0.01)
      expect(Math.abs(b.drift - a.drift)).toBeLessThan(0.01)
      expect(Math.abs(b.rx - a.rx)).toBeLessThan(0.05)
      expect(Math.abs(b.rz - a.rz)).toBeLessThan(0.05)
    }
  })

  it('tumbles a whole turn and ends turned as it began, spinning slowly about its haft', () => {
    const start = tumble(0), late = tumble(5000)
    expect(Math.cos(late.rx)).toBeCloseTo(Math.cos(start.rx), 2)
    expect(Math.cos(late.rz)).toBeCloseTo(Math.cos(start.rz), 2)
    expect(Math.abs(tumble(6000).rx - late.rx)).toBeLessThan(1e-3)
  })
})
