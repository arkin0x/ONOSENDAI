/**
 * AUTO AIRBRAKE and the air, before and after (owner, 2027-01-02), as numbers for the round's graphs: AIRBRAKE_DUMP=dir
 * writes deploy.csv (steer input, the grip turn's strength against full lock's, the airbrake, over time; a partial turn
 * and a full held turn; each craft, before and after), slip.csv (NOCTURNE's drift slip in a held corner) and air.csv (the
 * heading airborne, full steer with no airbrake and with one). Before is the old trigger (steerAirbrake past 90% of the
 * travel, at once). Plain numbers: nothing drawn, stored or sent.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { keySteerOut, keySteerStep } from '../../ground/keySteer'
import { steerRate } from '../../ground/ride'
import { hover, hoverAuto, hoverFrame, hoverKeys, hoverReset, steerAirbrake } from '../../undertow/hover'
import { undertowLive } from '../../undertow/state'
import { hoverTuneOf, setHoverTuneForTest } from '../profile'
import { hoverExtra } from '../technique'
import { seatSteer, SIM_DT } from './turnSim'
import { freshRider, placeRider, stepRider, type RideInput } from '../../../track/follow'
import { layCourse } from '../../../track/course'
import { CourseIndex } from '../../../track/surface'
import { TIDEWAY } from '../../../track/hoverKit'

const RAD = 180 / Math.PI
type Mode = 'before' | 'after'

/** One held turn: `input` keys (D held) or a thumb at `share`; a row a frame: t, steer, grip turn share, airbrake, slip (deg), yaw (deg/s). */
function heldTurn(id: string, mode: Mode, input: 'keys' | 'thumb', share: number, speed: number, seconds: number): number[][] {
  const t = hoverTuneOf(id)!
  setHoverTuneForTest(t)
  hoverReset()
  hoverExtra.slip = 0
  undertowLive.speed = speed
  const ride = seatSteer(t)
  const wind = { wind: 0 }
  // Before: the old trigger, at once past `airbrakeFrom` (fed through the thumb's push-past, the hold never reached).
  const a = t.autoAirbrake as { satAt: number; turnAt: number; holdS: number; easeS: number }
  const was = { ...a }
  if (mode === 'before') Object.assign(a, { satAt: t.airbrakeFrom, turnAt: 0, holdS: 1e9 })
  hoverAuto.on = true
  const rows: number[][] = []
  let steer = 0
  for (let i = 0; i * SIM_DT < seconds; i++) {
    let push = share
    if (input === 'keys') { keySteerStep(wind, 1, SIM_DT, t.keys); push = keySteerOut(wind, t.keys) * share }
    steer += (push - steer) * (1 - Math.exp(-SIM_DT / 0.03))
    const yawAsk = steerRate(steer, speed, ride)
    const fullLock = steerRate(1, speed, ride)
    const out = hoverFrame(SIM_DT, steer, yawAsk, true, 0, mode === 'before' ? steerAirbrake(steer).r : 0)
    rows.push([i * SIM_DT, steer, hover.gripYaw / Math.max(1e-6, fullLock), undertowLive.brakeR, hoverExtra.slip * RAD, out.yaw * RAD])
  }
  Object.assign(a, was)
  setHoverTuneForTest(null)
  hoverReset()
  return rows
}

/** Airborne off THE TIDEWAY's start straight (a launch off the deck), full steer held, with or without the right airbrake by hand: the heading over time, degrees. */
function airHeading(id: string, brake: boolean, seconds = 1.2): number[][] {
  const t = hoverTuneOf(id)!
  setHoverTuneForTest(t)
  hoverReset()
  hoverAuto.on = false
  const c = layCourse(TIDEWAY), index = new CourseIndex(c.placed), r = freshRider()
  placeRider(c, r, 1, 200)
  r.v = 200
  undertowLive.speed = 200
  const ride = seatSteer(t)
  const hv0: RideInput['hover'] = { wallGravity: t.wallRide.gravity, lipBand: t.wallRide.lipBand, lipCost: t.wallRide.lipCost, air: t.air, land: t.land, scrape: t.scrape }
  const rows: number[][] = []
  let clock = 0, first: number | null = null
  for (let i = 0; i * SIM_DT < seconds; i++) {
    const air = r.mode !== 'road'
    hoverKeys.right = brake && air
    const yawAsk = steerRate(1, r.v, ride)
    const out = hoverFrame(SIM_DT, 1, yawAsk, true, 0, 0, air)
    stepRider(c, index, r, SIM_DT, { target: 200, accel: 40, decel: 22, yawRate: out.yaw, airYaw: hover.yawAdd, push: 1, laneOn: false, laneStrength: 1, jump: i === 0 ? 160 : 0, top: 256, hover: hv0 }, clock)
    clock += SIM_DT
    if (r.mode !== 'road') {
      const h = Math.atan2(r.vel[0], -r.vel[2]) * RAD
      if (first === null) first = h
      rows.push([clock, h - first, undertowLive.brakeR])
    }
  }
  hoverKeys.right = false
  hoverAuto.on = true
  setHoverTuneForTest(null)
  hoverReset()
  return rows
}

describe('the airbrake graphs', () => {
  it('in the air, full steer alone holds the heading; the airbrake turns it', () => {
    for (const id of ['undertow', 'apsis', 'nocturne']) {
      const free = airHeading(id, false), braked = airHeading(id, true)
      expect(free.length).toBeGreaterThan(30)
      expect(Math.abs(free.at(-1)![1])).toBeLessThan(0.01)
      expect(Math.abs(braked.at(-1)![1])).toBeGreaterThan(5)
    }
  })
  it('a partial turn never opens the airbrake now (it did past 90%, at once)', () => {
    for (const id of ['undertow', 'apsis', 'nocturne']) {
      expect(Math.max(...heldTurn(id, 'before', 'thumb', 0.95, 200, 3).map((r) => r[3]))).toBeGreaterThan(0.4)
      expect(Math.max(...heldTurn(id, 'after', 'thumb', 0.95, 200, 3).map((r) => r[3]))).toBe(0)
    }
  })
  it.runIf(!!process.env.AIRBRAKE_DUMP)('writes the numbers', () => {
    const dir = process.env.AIRBRAKE_DUMP!
    mkdirSync(dir, { recursive: true })
    const dep = ['craft,mode,turn,t,steer,turnShare,brake,slipDeg,yawDeg']
    for (const id of ['undertow', 'apsis', 'nocturne']) for (const mode of ['before', 'after'] as Mode[]) {
      for (const [name, input, share] of [['partial', 'thumb', 0.95], ['full', 'keys', 1]] as const) {
        for (const r of heldTurn(id, mode, input, share, 200, 3)) dep.push([id, mode, name, ...r.map((x) => x.toFixed(4))].join(','))
      }
    }
    writeFileSync(`${dir}/deploy.csv`, dep.join('\n') + '\n')
    const air = ['craft,brake,t,headingDeg,brakeR']
    for (const id of ['undertow', 'apsis', 'nocturne']) for (const b of [false, true]) for (const r of airHeading(id, b)) air.push([id, b ? 'E held' : 'none', ...r.map((x) => x.toFixed(4))].join(','))
    writeFileSync(`${dir}/air.csv`, air.join('\n') + '\n')
  })
})
