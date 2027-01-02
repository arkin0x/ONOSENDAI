/**
 * offRoadThrottle.test.ts - full throttle everywhere on the track (owner, 2027-01-02, APSIS: "when I go off the main road
 * (but still on the track, should be just fine), my full throttle is disengaged automatically. That is not supposed to
 * happen."). DRIVE locked in its top detent, on the keys (W held into it) and on the touch lever (pushed past full),
 * then the craft steered off the deck onto THE TIDEWAY's curl and back, short of the lip: the throttle stays 1.0 and
 * locked, the speed asked stays the top, and the surface costs no speed the deck would not (the curl crossed at an angle
 * is no dip: technique.ts hoverAfter reads the squeeze along the road's own way). All three racers, APSIS at every float.
 * The ride as scene/trackRide.ts steps it: the drive (pad.ts), the hover frame, the ride, then the technique's after-step.
 * Plain numbers: nothing drawn, stored or sent.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { TIDEWAY } from '../../../track/hoverKit'
import { layCourse } from '../../../track/course'
import { freshRider, placeRider, stepRider } from '../../../track/follow'
import { CourseIndex } from '../../../track/surface'
import { steerRate } from '../../ground/ride'
import { hoverAuto, hoverFrame, hoverKeys, hoverReset } from '../../undertow/hover'
import { hoverDrive, hoverLockFrame, hoverPad, hoverPadLet, padAsk, padDriveMove } from '../../undertow/pad'
import { undertowLive } from '../../undertow/state'
import { hoverTuneOf, setHoverTuneForTest } from '../profile'
import { hoverAfter, hoverExtra, hoverLaunch, techniqueReset } from '../technique'
import { seatSteer } from './turnSim'
import { HOVER_KINDS } from '../../shipDef'

const DT = 1 / 60

/** Lock DRIVE at full: W held past the detent's time on the keys, or the lever pushed on past full on a touch screen. */
function lockFull(input: 'keys' | 'touch', lockS: number, drivePx: number, lockPx: number): void {
  if (input === 'keys') {
    hoverKeys.up = true
    for (let t = 0; t <= lockS + DT; t += DT) hoverLockFrame(DT)
    hoverKeys.up = false
  } else {
    hoverPad.on = true
    hoverPad.driving = true
    padDriveMove(drivePx + lockPx + 4)
    hoverPad.drive = 0; hoverPad.driving = false
  }
  hoverLockFrame(DT)
}

/** Full throttle on THE TIDEWAY's long straight at 256, steered to `to` across (the curl past 24), then back to the middle. */
function offRoad(id: string, input: 'keys' | 'touch', height: number, to: number) {
  const t = hoverTuneOf(id)!
  setHoverTuneForTest(t); hoverReset(); techniqueReset(t); hoverPadLet(); hoverAuto.on = input === 'touch'
  hoverExtra.height = height
  lockFull(input, t.pads.lockS, t.pads.drivePx, t.pads.lockPx)
  const c = layCourse(TIDEWAY), index = new CourseIndex(c.placed), r = freshRider()
  const pl = c.placed.find((q) => q.def.id === 'HV-ST-1024')!
  placeRider(c, r, pl.index, 20)
  r.v = 250
  const ride = seatSteer(t), lane = HOVER_KINDS.find((k) => k.id === id)!.ground!.lane!
  const hover = { wallGravity: t.wallRide.gravity, lipBand: t.wallRide.lipBand, lipCost: t.wallRide.lipCost, air: t.air, land: t.land, scrape: t.scrape }
  let asked: number | null = null, mostW = 0, lowest = Infinity, drives = new Set<number>(), unlocked = 0, bottomed = 0, lostToSurface = 0
  let back = false
  for (let k = 0; k < 3.2 / DT; k++) {
    const time = k * DT
    hoverLockFrame(DT)
    const d = hoverDrive()
    drives.add(d)
    if (!hoverPad.locked) unlocked++
    asked = padAsk(asked, d, DT, r.v, 256)
    // Out to `to`, then home, as a pilot holds a line.
    if (!back && r.w >= to - 3) back = true
    const line = back ? 0 : to
    const psiWant = Math.max(-0.14, Math.min(0.14, 0.01 * (line - r.w)))
    const push = Math.max(-1, Math.min(1, 5 * (psiWant - r.psi)))
    undertowLive.speed = r.v
    const hv = hoverFrame(DT, push, steerRate(push, r.v, ride), true, 0)
    stepRider(c, index, r, DT, { target: hv.full > 0.5 ? 0 : asked, accel: 40, decel: 22, yawRate: hv.yaw, push, laneOn: true, laneStrength: lane.strength ?? 1, rail: lane.rail, jump: hoverLaunch.next, top: 256, hover }, time)
    const after = hoverAfter(DT, r)
    if (hoverExtra.bottom > 0) { bottomed++; lostToSurface += (1 - after.keep) * r.v }
    r.v *= after.keep
    hoverLaunch.next = after.launch
    mostW = Math.max(mostW, r.w)
    if (time > 0.3) lowest = Math.min(lowest, r.v)
  }
  setHoverTuneForTest(null)
  return { drives: [...drives], unlocked, asked, mostW, endW: r.w, lowest, bottomed, lostToSurface, mode: r.mode }
}

afterEach(() => { hoverPadLet(); hoverKeys.up = false; hoverAuto.on = true })

describe('full throttle stays full off the deck, on the curl and back', () => {
  for (const input of ['keys', 'touch'] as const) for (const id of ['undertow', 'apsis', 'nocturne']) {
    const floats = id === 'apsis' ? [0, 0.4, 0.7] : [0.5]
    for (const h of floats) it(`${id}${id === 'apsis' ? ` at ${Math.round(h * 100)}% float` : ''}, ${input}: throttle 1.0 and locked throughout, no speed lost to the surface`, () => {
      const got = offRoad(id, input, h, 44)
      // It went off the deck (past 24) onto the curl, short of the lip (65), and came back onto the deck.
      expect(got.mostW).toBeGreaterThan(36)
      expect(got.mostW).toBeLessThan(56)
      expect(Math.abs(got.endW)).toBeLessThan(24)
      expect(got.mode).toBe('road')
      // The throttle as set: full and locked every frame, the speed asked the top.
      expect(got.drives).toEqual([1])
      expect(got.unlocked).toBe(0)
      expect(got.asked).toBe(256)
      // The curl crossed at an angle is no dip: it never bottoms out, and the craft keeps its speed there.
      expect(got.bottomed).toBe(0)
      expect(got.lostToSurface).toBe(0)
      expect(got.lowest).toBeGreaterThan(250)
    })
  }
})
