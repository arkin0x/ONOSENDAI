/**
 * shipWellRule.test.ts - what a gravity well does to a ship, the rule alone (lib/ships/wells.ts): the slingshot past
 * the throttle's speed and its ease back, the swing toward a well, the nose kept off the poles, the cores.
 */
import { describe, expect, it } from 'vitest'
import { WALK_GRAVITY } from '../../../store/walkGravity'
import { BRAWLER, SAILFIN, SKIFF } from '../shipDef'
import {
  FEED_MIN, HULL, PITCH_MOST, PULL_MOST, SLING_EASE_S, SLING_HOLD_S, SLING_SHARE, TURN_MAX, WELL_G,
  capPull, keepLevel, keepOff, lend, newRide, shipPull, skim, swing, turnBy,
} from '../wells'

const v3 = (x = 0, y = 0, z = 0): Float64Array => Float64Array.of(x, y, z)
const size = (a: Float64Array): number => Math.hypot(a[0], a[1], a[2])

describe('the pull', () => {
  it("is WALK's own g, shared out: half of it at a one-core well's core, less in bigger wells, never more than 1 g from all together", () => {
    expect(WELL_G).toBe(WALK_GRAVITY)
    expect(shipPull(1, 1)).toBeCloseTo(WELL_G / 2, 9)
    expect(shipPull(1, 4)).toBeCloseTo(WELL_G / 4, 9)
    expect(shipPull(0, 1)).toBe(0)
    const G = v3(PULL_MOST * 3, 0, 0)
    capPull(G)
    expect(size(G)).toBeCloseTo(PULL_MOST, 9)
  })
})

describe('the slingshot', () => {
  for (const k of [SKIFF, SAILFIN, BRAWLER]) {
    it(`${k.name}: a fall lends speed past the throttle's, held, then eased back to exactly nothing in ${SLING_HOLD_S + SLING_EASE_S} s`, () => {
      const r = newRide()
      const dt = 1 / 60
      const asked = k.steps[k.steps.length - 1]
      // Two seconds falling in at 20 gibsons/s/s.
      for (let t = 0; t < 2; t += dt) lend(r, 20, 1, asked, k.burn, k.decel, dt)
      const top = r.lent
      expect(top).toBeGreaterThan(8)
      expect(top).toBeLessThanOrEqual(SLING_SHARE * k.burn + 1e-9)
      // Climbing out takes nothing back: held while the hold lasts.
      let t = 0
      for (; t < SLING_HOLD_S - dt; t += dt) { lend(r, -20, 1, asked, k.burn, k.decel, dt); expect(r.lent).toBe(top) }
      // Then eased down, never up, never below nothing, and gone by the end.
      let last = r.lent
      for (; t < SLING_HOLD_S + SLING_EASE_S + 2 * dt; t += dt) {
        lend(r, -20, 1, asked, k.burn, k.decel, dt)
        expect(r.lent).toBeLessThanOrEqual(last + 1e-12)
        expect(r.lent).toBeGreaterThanOrEqual(0)
        last = r.lent
      }
      expect(r.lent).toBe(0)
    })
  }

  it('never lends more than its share of the afterburner, however long the fall', () => {
    const r = newRide()
    for (let i = 0; i < 6000; i++) lend(r, PULL_MOST, 1, SAILFIN.steps[3], SAILFIN.burn, SAILFIN.decel, 1 / 60)
    expect(r.lent).toBeCloseTo(SLING_SHARE * SAILFIN.burn, 9)
  })

  it("a pull under FEED_MIN feeds nothing; going backward or from rest feeds nothing", () => {
    const r = newRide()
    for (let i = 0; i < 60; i++) lend(r, FEED_MIN * 0.9, 1, 22, 36, 72, 1 / 60)
    expect(r.lent).toBe(0)
    for (let i = 0; i < 60; i++) lend(r, 30, -1, 22, 36, 72, 1 / 60)
    expect(r.lent).toBe(0)
  })

  it('throttle at zero or back thrust: nothing is lent, and what was goes on the brakes', () => {
    const r = newRide()
    for (let i = 0; i < 60; i++) lend(r, 30, 1, 22, 36, 72, 1 / 60)
    expect(r.lent).toBeGreaterThan(10)
    const was = r.lent
    lend(r, 30, 1, 0, 36, 72, 0.1)
    expect(r.lent).toBeCloseTo(Math.max(0, was - 7.2), 9)
    for (let i = 0; i < 60; i++) lend(r, 30, 1, 0, 36, 72, 1 / 60)
    expect(r.lent).toBe(0)
  })
})

describe('the swing', () => {
  it('turns the nose toward the pull, as a free fall at that speed would bend, never faster than TURN_MAX', () => {
    const nose = v3(0, 0, -1)
    const turn = v3()
    swing(v3(10, 0, 0), nose, 20, 14, 0.1, turn)
    expect(size(turn)).toBeCloseTo((10 / 20) * 0.1, 9)
    const n = v3(...nose)
    turnBy(turn, n)
    expect(n[0]).toBeGreaterThan(0)
    const fast = v3()
    swing(v3(1000, 0, 0), nose, 1, 14, 0.1, fast)
    expect(size(fast)).toBeCloseTo(TURN_MAX * 0.1, 9)
  })

  it('a nose pointed straight at or away from the well is not turned', () => {
    const turn = v3()
    swing(v3(0, 0, 10), v3(0, 0, -1), 20, 14, 0.1, turn)
    swing(v3(0, 0, -10), v3(0, 0, -1), 20, 14, 0.1, turn)
    expect(size(turn)).toBe(0)
  })

  it('never lifts the nose past PITCH_MOST from level: only the swing left or right is kept there', () => {
    const up = v3(0, 1, 0)
    const steep = PITCH_MOST - 0.01
    const nose = v3(0, Math.sin(steep), -Math.cos(steep))
    // Up and to the right.
    const turn = v3(0.1, -0.05, 0)
    keepLevel(turn, nose, up)
    expect(Math.abs(turn[0])).toBe(0)
    expect(Math.abs(turn[2])).toBe(0)
    expect(turn[1]).toBeCloseTo(-0.05, 12)
    // Back down toward level is left alone.
    const down = v3(-0.1, 0, 0)
    keepLevel(down, nose, up)
    expect(down[0]).toBe(-0.1)
  })
})

describe('a core', () => {
  it('a ship coming straight at a core is braked as it nears and held HULL above it', () => {
    const c = v3(0, 0, 0)
    const p = v3(0, 0, 4 + HULL + 0.5)
    const v = v3(0, 0, -40)
    keepOff(p, v, c, 4, 72)
    expect(-v[2]).toBeLessThanOrEqual(Math.sqrt(2 * 72 * 0.5) + 1e-9)
    const inside = v3(0, 0, 3)
    const v2 = v3(0, 0, -10)
    expect(keepOff(inside, v2, c, 4, 72)).toBe(true)
    expect(size(inside)).toBeCloseTo(4 + HULL, 9)
    // Going past it, square to it, nothing changes.
    const by = v3(0, 0, 20)
    const side = v3(30, 0, 0)
    expect(keepOff(by, side, c, 4, 72)).toBe(false)
    expect([...side]).toEqual([30, 0, 0])
  })
})

describe('skimming a core', () => {
  it('near a core the nose turns along its surface and the swing lets go; far off nothing changes', () => {
    const c = v3(0, 0, 0)
    const turn = v3()
    expect(skim(v3(0, 0, 200), v3(0, 0, -1), c, 8, 20, 0.1, turn)).toBe(1)
    expect(size(turn)).toBe(0)
    // Grazing in, 1 gibson off the line: turned out, away from the core.
    const nose = v3(0, 0, -1)
    const left = skim(v3(1, 0, 12), nose, c, 8, 20, 0.1, turn)
    expect(left).toBeLessThan(1)
    expect(size(turn)).toBeGreaterThan(0)
    turnBy(turn, nose)
    expect(nose[0]).toBeGreaterThan(0)
    // A course that clears the core already is left alone, however near.
    const clear = v3()
    skim(v3(11, 0, 12), v3(0, 0, -1), c, 8, 20, 0.1, clear)
    expect(size(clear)).toBe(0)
    // Dead at the middle: still turned, over the top.
    const dead = v3()
    skim(v3(0, 0, 11), v3(0, 0, -1), c, 8, 20, 0.1, dead)
    expect(size(dead)).toBeGreaterThan(0)
  })
})
