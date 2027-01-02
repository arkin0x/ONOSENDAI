/**
 * ride.test.ts - a ground vehicle's numbers (lib/ships/ground/ride.ts): ACCEL's climb and its ease back to a stage,
 * the steering softened at speed, the lean into a turn and the camera's share of it, the fans, and whether a speed is
 * safe from going through a thin surface. The Cyber Hornet's own entry in the ship table too.
 */
import { describe, expect, it } from 'vitest'
import { accelFrame, aheadCap, camRollFor, fanOpen, fansStep, freshAccel, leanStep, leanTarget, noTunnel, ridePitch, saddleDrop, stageUnder, steerRate, steerShare, tanHalfFor, type GroundRide } from '../ride'
import { HORNET_EYE, HORNET_FRONT } from '../../hornet/look'
import { BRAWLER, HORNET, SHIP_CRUISE_MAX, SHIP_KINDS, shipByItem, shipKind, SHIP_ID_BASE, SHIP_ID_END } from '../../shipDef'
import { FLUID_SUB_DT } from '../../../../store/walkFluid'

const RIDE: GroundRide = HORNET.ground!
const STEPS = HORNET.steps

/** ACCEL held `ms` from the speed `from` (the throttle on that step), frames of 16 ms; the speed asked at the end. */
function hold(s: ReturnType<typeof freshAccel>, ms: number, from: number): number {
  for (let t = 0; t < ms; t += 16) accelFrame(s, true, 0.016, from, from, STEPS, RIDE)
  return s.asked!
}

describe('ACCEL', () => {
  it('held, it climbs from where you are, faster and faster, never past the top', () => {
    const s = freshAccel()
    const a = hold(s, 500, 32)
    const b = hold(s, 500, 32)
    const c = hold(s, 500, 32)
    expect(a).toBeGreaterThan(32)
    expect(b - a).toBeGreaterThan(a - 32)
    expect(c - b).toBeGreaterThan(b - a)
    hold(s, 10_000, 32)
    expect(s.asked).toBe(128)
  })

  it('frames of no time first (boarding, the cockpit built, the page stalled) leave it where it was, and it climbs from the first frame that has time', () => {
    const s = freshAccel()
    for (let i = 0; i < 30; i++) expect(accelFrame(s, true, 0, 0, 0, STEPS, RIDE)).toBeNull()
    expect(s.asked).toBe(0)
    for (const dt of [NaN, -0.5, Infinity]) accelFrame(s, true, dt, 0, 0, STEPS, RIDE)
    expect(s.asked).toBe(0)
    expect(hold(s, 500, 0)).toBeGreaterThan(4)
  })

  it('from a standstill to the top in about three seconds', () => {
    const s = freshAccel()
    let t = 0
    while ((s.asked ?? 0) < 128 && t < 10_000) { accelFrame(s, true, 0.016, 0, 0, STEPS, RIDE); t += 16 }
    expect(t).toBeGreaterThan(2500)
    expect(t).toBeLessThan(3500)
  })

  it('starts from the faster of the speed now and the step, so a press while braking never drops you', () => {
    const s = freshAccel()
    accelFrame(s, true, 0.016, 100, 0, STEPS, RIDE)
    expect(s.asked!).toBeGreaterThan(100)
  })

  it('let go, it eases down to the stage under it, then says that stage and asks nothing more', () => {
    const s = freshAccel()
    hold(s, 1800, 32)
    const reached = s.asked!
    const stage = stageUnder(STEPS, reached)
    expect(STEPS[stage]).toBeLessThanOrEqual(reached)
    let said: number | null = null
    let t = 0
    let last = reached
    while (said === null && t < 10_000) {
      said = accelFrame(s, false, 0.016, reached, 32, STEPS, RIDE)
      if (s.asked !== null) { expect(s.asked).toBeLessThanOrEqual(last); last = s.asked }
      t += 16
    }
    expect(said).toBe(stage)
    expect(s.asked).toBeNull()
    // Gradually: not in one frame.
    expect(t).toBeGreaterThan(16)
  })

  it('held to the top, let go it stays on the top stage at once', () => {
    const s = freshAccel()
    hold(s, 10_000, 0)
    expect(accelFrame(s, false, 0.016, 128, 0, STEPS, RIDE)).toBe(STEPS.length - 1)
  })

  it('never pressed, it says nothing', () => {
    expect(accelFrame(freshAccel(), false, 0.016, 50, 32, STEPS, RIDE)).toBeNull()
  })

  it('the stage under a speed', () => {
    expect([0, 31, 32, 63, 64, 100, 128, 500].map((v) => stageUnder(STEPS, v))).toEqual([0, 0, 1, 1, 2, 3, 4, 4])
  })
})

describe('steering', () => {
  it('turns right for a push right, left for a push left, evenly across the push (owner, 2026-12-31)', () => {
    expect(steerRate(1, 0, RIDE)).toBeCloseTo((RIDE.steer.degS * Math.PI) / 180)
    expect(steerRate(-1, 0, RIDE)).toBeCloseTo(-(RIDE.steer.degS * Math.PI) / 180)
    expect(steerRate(0.5, 0, RIDE)).toBeCloseTo(steerRate(1, 0, RIDE) / 2)
    // A kind with no power of its own keeps the square: a small push turns finely.
    expect(steerRate(0.5, 0, { ...RIDE, steer: { ...RIDE.steer, power: undefined } })).toBeCloseTo(steerRate(1, 0, RIDE) / 4)
    expect(steerRate(0, 50, RIDE)).toBe(0)
  })

  it('softens subtly as it speeds up: half its loss at halfAt, never under its floor', () => {
    expect(steerShare(0, RIDE)).toBe(1)
    expect(steerShare(RIDE.steer.halfAt, RIDE)).toBeCloseTo(RIDE.steer.floor + (1 - RIDE.steer.floor) / 2)
    const shares = [0, 16, 32, 64, 96, 128].map((v) => steerShare(v, RIDE))
    for (let i = 1; i < shares.length; i++) expect(shares[i]).toBeLessThan(shares[i - 1])
    expect(steerShare(1e6, RIDE)).toBeGreaterThanOrEqual(RIDE.steer.floor)
    expect(steerShare(-64, RIDE)).toBe(steerShare(64, RIDE))
  })

  it('a turn at full speed still turns: the turning circle at 128 is a few dozen gibsons, not hundreds', () => {
    const w = steerRate(1, 128, RIDE)
    expect(128 / w).toBeLessThan(150)
    expect(128 / w).toBeGreaterThan(20)
  })
})

describe('the lean, only how it looks', () => {
  it('leans into the turn as a bike does, atan(v w / g), the way of the turn', () => {
    expect(leanTarget(0, 1, RIDE)).toBe(0)
    expect(leanTarget(20, 0.5, RIDE)).toBeCloseTo(Math.atan((20 * 0.5) / RIDE.lean.g))
    expect(leanTarget(20, -0.5, RIDE)).toBeCloseTo(-Math.atan((20 * 0.5) / RIDE.lean.g))
  })

  it('never past its most, at any speed and turn', () => {
    const most = (RIDE.lean.maxDeg * Math.PI) / 180
    expect(leanTarget(128, 5, RIDE)).toBeCloseTo(most)
    expect(leanTarget(128, -5, RIDE)).toBeCloseTo(-most)
    expect(leanTarget(Number.NaN, 1, RIDE)).toBe(0)
  })

  it('eases toward it, about two thirds of the way in its tau, never past it', () => {
    let l = 0
    for (let t = 0; t < RIDE.lean.tau - 1e-9; t += 0.004) l = leanStep(l, 0.5, 0.004, RIDE)
    expect(l / 0.5).toBeGreaterThan(0.6)
    expect(l / 0.5).toBeLessThan(0.7)
    for (let i = 0; i < 1000; i++) l = leanStep(l, 0.5, 0.016, RIDE)
    expect(l).toBeLessThanOrEqual(0.5)
    expect(l).toBeCloseTo(0.5)
  })

  it('the chase camera rolls a third of it', () => {
    expect(camRollFor(0.6, RIDE)).toBeCloseTo(0.2)
  })
})

describe('the fans', () => {
  it('folded at rest and to 32 gibsons a second, opening to fully open at 128, eased', () => {
    expect([0, 20, 32].map((v) => fanOpen(v, RIDE))).toEqual([0, 0, 0])
    expect(fanOpen(80, RIDE)).toBeCloseTo(0.5)
    expect(fanOpen(128, RIDE)).toBe(1)
    expect(fanOpen(500, RIDE)).toBe(1)
    expect(fanOpen(40, RIDE)).toBeLessThan((40 - 32) / 96)
  })
})

describe('never through a thin surface', () => {
  it('the walk checks every gibson crossed: 128 gibsons a second crosses about two a substep, under its four', () => {
    expect(FLUID_SUB_DT).toBeCloseTo(1 / 60)
    expect(noTunnel(128, FLUID_SUB_DT, 4)).toBe(true)
    expect(noTunnel(HORNET.burn, FLUID_SUB_DT, 4)).toBe(true)
    // Where it would no longer be: past three a substep.
    expect(noTunnel(240, FLUID_SUB_DT, 4)).toBe(false)
  })

  it("the walk's substep shortens past 180 g/s, so the preview's 256 (shipDef.ts HORNET_TOP) is as safe", async () => {
    const { fluidSubDt, FLUID_CROSSINGS } = await import('../../../../store/walkFluid')
    expect(fluidSubDt(4)).toBe(FLUID_SUB_DT)
    expect(fluidSubDt(128)).toBe(FLUID_SUB_DT)
    for (const v of [181, 200, 256, 300]) {
      expect(fluidSubDt(v)).toBeLessThan(FLUID_SUB_DT)
      expect(noTunnel(v, fluidSubDt(v), FLUID_CROSSINGS)).toBe(true)
    }
  })
})

describe('the Cyber Hornet in the ship table', () => {
  it('is the fourth kind, with its own item, card and id, and rides surfaces', () => {
    // Then its colorways (lib/ships/shipDef.ts HORNET_PAINTED), each its own kind.
    expect(SHIP_KINDS.map((k) => k.id)).toEqual(['sailfin', 'skiff', 'brawler', 'hornet', 'hornetglow', 'hornetgibson', 'hornetrelic', 'hornetvoid', 'hornetaurora', 'hornetchrono', 'hornetchrome', 'hornetgenesis'])
    expect(shipKind('hornet')).toBe(HORNET)
    expect(shipByItem(1103)).toBe(HORNET)
    expect(HORNET.itemId).toBeGreaterThanOrEqual(SHIP_ID_BASE)
    expect(HORNET.itemId).toBeLessThan(SHIP_ID_END)
    expect(new Set(SHIP_KINDS.map((k) => k.itemId)).size).toBe(SHIP_KINDS.length)
    expect(HORNET.cardId).toBe('game:ship-hornet')
    expect(HORNET.ground).toBeDefined()
    expect(SHIP_KINDS.filter((k) => k.ground)).toEqual(SHIP_KINDS.filter((k) => k.id.startsWith('hornet')))
    expect(SHIP_KINDS.filter((k) => k.ground && !k.paint)).toEqual([HORNET])
  })

  it('throttle stages 0, 32, 64, 96 and 128, the top its fastest; no thrusters; the Brawler\'s eased band under the first stage, in yellow', () => {
    expect(HORNET.steps).toEqual([0, 32, 64, 96, 128])
    expect(HORNET.burn).toBe(128)
    expect(HORNET.thrust).toBe(0)
    expect(HORNET.analog).toMatchObject({ lockMs: expect.any(Number), tap: BRAWLER.analog!.tap, springMs: BRAWLER.analog!.springMs, tone: 'yellow' })
  })

  it('never runs out (no fuel); its blueprint is the guide with a colour slot, shown by crafting what it is built of (hornetRecipe.test.ts)', () => {
    expect(HORNET.power).toBeUndefined()
    expect(HORNET.recipe?.size).toEqual([3, 4, 11])
    expect(HORNET.unlock).toEqual([])
  })

  it('its fans open over its first stage, and its wrap needs a face two blocks deep', () => {
    expect(RIDE.fansFrom).toBe(HORNET.steps[1])
    expect(RIDE.fansFull).toBe(128)
    expect(RIDE.wrapDepth).toBe(2)
    expect(RIDE.grip).toBe('solid')
  })

  it('others still see the ships\' fastest as before: a ground vehicle does not raise how fast their moves glide', () => {
    expect(SHIP_CRUISE_MAX).toBe(Math.max(...SHIP_KINDS.filter((k) => !k.ground).flatMap((k) => k.steps)))
    expect(SHIP_CRUISE_MAX).toBeLessThan(128)
  })
})

describe("the rider's view (owner, 2026-12-30: \"the horizon is obscured by the bike's front\")", () => {
  const view = RIDE.view!
  const deg = (r: number): number => (r * 180) / Math.PI
  for (const [name, aspect] of [['1440x900', 1440 / 900], ['390x844', 390 / 844]] as const) {
    it(`${name}: the look tips down so the horizon sits a third of the way down the screen`, () => {
      const t = tanHalfFor(55, aspect)
      const p = ridePitch(t, view.horizon)
      // Where the horizon lands, as a share of the screen from the top: a third.
      expect(0.5 - Math.tan(p) / t / 2).toBeCloseTo(1 / 3, 6)
      expect(deg(p)).toBeGreaterThan(5)
    })
    it(`${name}: from the saddle the cowl's crown sits under the look's line, the road from a few gibsons on open over it`, () => {
      const t = tanHalfFor(55, aspect)
      const drop = saddleDrop(t, view, HORNET_FRONT)
      expect(drop).toBeGreaterThan(0)
      // The crown, from the eye, once lowered: `crown` of the way down the screen, under the horizon's third.
      const under = Math.atan2(HORNET_FRONT.under + drop, HORNET_FRONT.ahead)
      const crown = 0.5 + Math.tan(under - ridePitch(t, view.horizon)) / t / 2
      // Where asked, or, held to `most` on a tall phone screen, a little higher, and still well under the horizon.
      if (drop < HORNET_FRONT.most - 1e-9) expect(crown).toBeCloseTo(view.crown, 6)
      else expect(crown).toBeGreaterThan(view.horizon + 0.2)
      expect(crown).toBeLessThanOrEqual(view.crown + 1e-6)
      expect(view.crown - view.horizon).toBeGreaterThan(0.25)
      // The ground is seen from this far ahead, in eye heights: a few, never the bike's own length.
      const ahead = 1 / Math.tan(under)
      expect(ahead).toBeLessThan(6)
      expect(drop).toBeLessThanOrEqual(HORNET_FRONT.most)
      expect(HORNET_FRONT.most).toBeLessThanOrEqual(HORNET_EYE[1] * 0.6)
    })
  }
  it('an upright look and no view asked: nothing tipped', () => {
    expect(ridePitch(0.5, 0.5)).toBe(0)
    expect(ridePitch(0, 1 / 3)).toBe(0)
  })
})

describe('held short of ground still on its way (aheadCap)', () => {
  it('nothing on its way: no limit; on its way: the speed it stops from in the room left, nothing inside the margin', () => {
    expect(aheadCap(null, 64, 8)).toBe(Infinity)
    expect(aheadCap(8, 64, 8)).toBe(0)
    expect(aheadCap(4, 64, 8)).toBe(0)
    // From 128 at 64 g/s/s it stops in 128 gibsons: 136 ahead with a margin of 8 lets it go 128.
    expect(aheadCap(136, 64, 8)).toBeCloseTo(128, 6)
    expect(aheadCap(40, 64, 8)).toBeCloseTo(64, 6)
  })
  it("the Hornet asks for its way 2.5 s ahead and stops 8 short", () => {
    expect(RIDE.ahead).toEqual({ seconds: 2.5, margin: 8 })
  })
})

describe('the fans deploy and fold gracefully (owner, 2026-12-30: "they fold out stiffly")', () => {
  const g = HORNET.ground!
  const run = (from: number, to: number, ms: number, step: number): number[] => {
    let s = { open: from, rate: 0 }
    const out: number[] = []
    for (let t = 0; t < ms; t += step) { s = fansStep(s.open, s.rate, to, step / 1000, g); out.push(s.open) }
    return out
  }
  it('opening: eased in, never a jump, a little past open and settled there in about a second', () => {
    const p = run(0, 1, 1500, 16)
    // No step of more than a few percent in a frame: no snap.
    for (let i = 1; i < p.length; i++) expect(Math.abs(p[i] - p[i - 1])).toBeLessThan(0.08)
    // Starts slowly (eased in), passes open a little (a soft settle), and is there at the end.
    expect(p[2]).toBeLessThan(0.12)
    expect(Math.max(...p)).toBeGreaterThan(1.005)
    expect(Math.max(...p)).toBeLessThan(1.1)
    expect(p[p.length - 1]).toBeCloseTo(1, 2)
  })
  it('folding: the same, and never past folded; there exactly at the end', () => {
    const p = run(1, 0, 1500, 16)
    for (let i = 1; i < p.length; i++) expect(Math.abs(p[i] - p[i - 1])).toBeLessThan(0.08)
    expect(Math.min(...p)).toBeGreaterThanOrEqual(0)
    expect(p[p.length - 1]).toBe(0)
  })
  it('the same path at four frames a second as at sixty', () => {
    const a = run(0, 1, 1000, 250), b = run(0, 1, 1000, 1000 / 60)
    expect(a[a.length - 1]).toBeCloseTo(b[b.length - 1], 1)
  })
})
