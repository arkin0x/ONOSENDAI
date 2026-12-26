/**
 * hammerTumble.test.ts - the Hammer coming out of the third block taken (scene/HammerPickup.tsx tumble; owner,
 * 2026-12-26; coordinator after the look review of #1609): at its true size, a little up, then down as a thing falls
 * and a little away, to rest on the block below where the block was (or hovering just under the cell), off the aim
 * within about a quarter second, all smooth.
 */

import { describe, expect, it } from 'vitest'
import { DRIFT, FACE_BELOW, HEAD_END, LENGTH, POMMEL_END, REST_HOVERING, REST_ON_GROUND, SHOW_MS, awayOf, landS, restFromEye, restOf, tumble } from '../HammerPickup'

describe('the fall out of the block', () => {
  it('is drawn about two thirds of a block long (owner, 2026-12-26: double the old third), never a block', () => {
    expect(LENGTH).toBeGreaterThan(0.6)
    expect(LENGTH).toBeLessThan(0.8)
  })

  it('starts in the middle of the cell, barely rises, and is well below the aim within a third of a second', () => {
    expect(tumble(0).y).toBe(0)
    const top = Math.max(...Array.from({ length: 60 }, (_, i) => tumble(i * 10).y))
    expect(top).toBeLessThan(0.05)
    const at = tumble(330)
    expect(Math.hypot(at.y, at.drift)).toBeGreaterThan(LENGTH / 2)
  })

  it('comes to rest on the block below, lying flat, or with nothing below hovering just under the cell, before it may fly to you', () => {
    expect(landS(REST_ON_GROUND)).toBeLessThan(0.5)
    expect(tumble(SHOW_MS).y).toBeCloseTo(REST_ON_GROUND, 5)
    expect(Math.cos(tumble(SHOW_MS).rz)).toBeCloseTo(0, 5)
    expect(tumble(SHOW_MS).drift).toBeCloseTo(DRIFT, 5)
    expect(tumble(3000).y).toBe(tumble(SHOW_MS).y)
    expect(Math.abs(tumble(SHOW_MS, REST_HOVERING).y - REST_HOVERING)).toBeLessThan(0.04)
    // Lying, its face (the lowest of it) is on the block below, not in it, at any size.
    expect(REST_ON_GROUND - FACE_BELOW).toBeGreaterThanOrEqual(-0.5 - 1e-9)
    expect(REST_ON_GROUND - FACE_BELOW).toBeLessThan(-0.49)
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
    // Lying, its head's end (the way it fell) is still in the cell, level or toward a corner, so it never pokes into
    // the block beside; the pommel's end comes back toward you, still inside the cell's open side.
    expect(DRIFT + HEAD_END).toBeLessThan(0.5)
    expect((DRIFT + HEAD_END) * Math.SQRT1_2).toBeLessThan(0.5)
    expect(POMMEL_END - DRIFT).toBeLessThan(0.5)
  })

  it('from a cell at eye level right beside you, it only ever moves farther from your eye as it falls (its small bounce aside)', () => {
    // The eye half a cell over the body's middle; the cell one along, its middle at eye level (look review of #1609).
    for (const [bx, bz] of [[0.5, 0.5], [0.9, 0.1], [0.2, 0.8]]) {
      const body = { x: bx, y: 2.0, z: bz }, eye = { x: bx, y: 2.5, z: bz }, at = [1.5, 2.5, 0.5] as const
      const w = awayOf(at, body)
      let last = 0
      for (let e = 0; e <= landS(REST_ON_GROUND) * 1000; e += 10) {
        const k = tumble(e)
        const far = Math.hypot(at[0] + w.x * k.drift - eye.x, at[1] + k.y - eye.y, at[2] + w.z * k.drift - eye.z)
        expect(far).toBeGreaterThanOrEqual(last - 1e-9)
        last = far
      }
    }
  })

  it('from any cell near your eye, over your head too, it never comes nearer your eye than it fell out', () => {
    // Cells all round an eye at the origin, up to two cells off: beside, below, above, straight overhead.
    for (const eye of [{ x: 0.3, y: 0.7, z: 0.4 }, { x: 0.5, y: 0.875, z: 0.5 }, { x: 0.1, y: 0.2, z: 0.9 }]) for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) {
      if (!x && !y && !z) continue
      const at = [x + 0.5, y + 0.5, z + 0.5] as const
      const w = awayOf(at, eye)
      for (const rest0 of [REST_ON_GROUND, REST_HOVERING]) {
        const r = restFromEye(rest0, at, eye, w)
        const far = (e: number) => { const k = tumble(e, r.rest, w.yaw, r.ground, r.sink); return Math.hypot(at[0] + w.x * k.drift - eye.x, at[1] + k.y - eye.y, at[2] + w.z * k.drift - eye.z) }
        const start = far(0)
        for (let e = 0; e <= 3000; e += 20) expect(far(e)).toBeGreaterThanOrEqual(start - 0.035)
        // The pictures' check (scripts/tutorial-walk-shots.mjs): no nearer at 250 and 420 ms than at 120.
        expect(far(250)).toBeGreaterThanOrEqual(far(120) - 0.01)
        expect(far(420)).toBeGreaterThanOrEqual(far(120) - 0.01)
        // From a cell above your eye it sinks, with no pop: farther every moment of its fall, and farther at rest than it began.
        expect(r.sink).toBe(at[1] > eye.y)
        // (Its fall, to its landing: at rest it bobs in place, by no more than the 0.035 above.)
        if (r.sink) for (let e = 1; e <= landS(r.rest) * 1000; e++) expect(far(e)).toBeGreaterThanOrEqual(far(e - 1) - 1e-6)
        // Landed on the block below from a sink: still, no bounce back toward you.
        if (r.sink && r.ground) for (let e = Math.ceil(landS(r.rest) * 1000); e <= 3000; e += 5) expect(far(e)).toBeGreaterThanOrEqual(far(e - 5) - 1e-6)
        expect(far(1300)).toBeGreaterThan(far(0))
      }
    }
  })

  it('from a block above you and off to the side, it sinks as far as it can, to the block below when that keeps it going away', () => {
    // code review of #1609: a wrong sign kept it at the cell's middle height. Eye a little under a cell one over and up.
    const eye = { x: 0.5, y: 0.875, z: 0.5 }
    const at = [1.5, 1.5, 0.5] as const
    const w = awayOf(at, eye)
    const r = restFromEye(REST_ON_GROUND, at, eye, w)
    expect(r.sink).toBe(true)
    expect(r.rest).toBe(REST_ON_GROUND)
    expect(r.ground).toBe(true)
    // With nothing below it sinks to below the cell's middle (well under it), not staying at its height.
    const h = restFromEye(REST_HOVERING, at, eye, w)
    expect(h.rest).toBeLessThan(-0.3)
    // Straight overhead it barely sinks: going down there is going at you.
    const o = restFromEye(REST_ON_GROUND, [0.5, 1.5, 0.5], eye, awayOf([0.5, 1.5, 0.5], eye))
    expect(o.rest).toBeGreaterThan(REST_ON_GROUND)
    expect(o.ground).toBe(false)
  })

  it('rests on the block below, or hovers with none', () => {
    const world = (below: number) => ({ world: { blockCs: (_x: number, y: number) => (y === 4 ? below : 0) } }) as never
    expect(restOf(world(7), [3.5, 5.5, 9.5])).toBe(REST_ON_GROUND)
    expect(restOf(world(0), [3.5, 5.5, 9.5])).toBe(REST_HOVERING)
  })

  it('never jumps: every value moves a little from one ms to the next', () => {
    for (const rest of [REST_ON_GROUND, REST_HOVERING, -0.2]) for (const sink of [false, true]) for (let e = 0; e < 4000; e++) {
      const a = tumble(e, rest, 0.4, rest > -0.5, sink), b = tumble(e + 1, rest, 0.4, rest > -0.5, sink)
      expect(Math.abs(b.y - a.y)).toBeLessThan(0.01)
      expect(Math.abs(b.drift - a.drift)).toBeLessThan(0.01)
      expect(Math.abs(b.rx - a.rx)).toBeLessThan(0.05)
      expect(Math.abs(b.rz - a.rz)).toBeLessThan(0.05)
    }
  })
})
