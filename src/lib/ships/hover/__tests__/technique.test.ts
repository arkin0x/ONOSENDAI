/**
 * The next ships each a technique to master (owner, 2027-01-01: "a different feel and a different technique to master
 * with the next ships"; UNDERTOW "feels good ... I don't think we should change it"): NOCTURNE drifts and pivots on its
 * airbrakes, APSIS sets its float height; UNDERTOW rides exactly as it did.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { pickHoverTune, setHoverTuneForTest } from '../profile'
import { heightIn, hoverAfter, hoverExtra, hoverJumps, hoverTechnique, techniqueReset } from '../technique'
import { hoverFrame, hoverKeys, hoverReset, setHoverTouchForTest } from '../../undertow/hover'
import { undertowLive } from '../../undertow/state'
import { APSIS_TUNE } from '../../apsis/tune'
import { NOCTURNE_TUNE } from '../../nocturne/tune'
import { UNDERTOW_TUNE } from '../../undertow/tune'

afterEach(() => { setHoverTuneForTest(null); hoverReset(); setHoverTouchForTest(null); undertowLive.speed = 0 })

const D = Math.PI / 180
const steer = (deg: number): number => deg * D

describe('UNDERTOW', () => {
  it('rides as it did: no technique touches its turn, and it keeps JUMP', () => {
    const out = hoverTechnique(0.016, { yaw: 0.5, full: 0, scrub: 0.01 }, 0.5, 0, true)
    expect(out).toEqual({ yaw: 0.5, full: 0, scrub: 0.01 })
    expect(hoverJumps(UNDERTOW_TUNE)).toBe(true)
    expect(hoverAfter(0.016, { mode: 'air', v: 200, up: [0, 1, 0], fwd: [0, 0, -1] }).keep).toBe(1)
  })
})

describe('NOCTURNE: DRIFT', () => {
  it('turns its nose at once and its path only as the cushion grips: the hull slides', () => {
    pickHoverTune('nocturne'); techniqueReset(); setHoverTouchForTest(false); undertowLive.speed = 200
    const out = hoverFrame(0.1, 1, steer(50), true)
    // The path turns far less than the nose asked in the first tenth of a second; the nose is drawn ahead.
    expect(out.yaw).toBeLessThan(steer(50) * 0.4)
    expect(undertowLive.noseYaw).toBeGreaterThan(0)
    // Held, the path catches up with the nose's turn, the slip settling at the turn over the grip.
    let o = out
    for (let i = 0; i < 60; i++) o = hoverFrame(0.05, 1, steer(50), true)
    expect(o.yaw).toBeCloseTo(steer(50), 2)
    expect(hoverExtra.slip).toBeCloseTo(steer(50) / NOCTURNE_TUNE.drift!.grip, 2)
    // Sliding costs speed.
    expect(o.scrub).toBeGreaterThan(0)
  })

  it('never turns at rest: a slide left over settles back onto the path', () => {
    pickHoverTune('nocturne'); techniqueReset(); setHoverTouchForTest(false); undertowLive.speed = 0
    hoverExtra.slip = 0.2
    let turned = 0
    for (let i = 0; i < 60; i++) turned += hoverFrame(0.05, 0, 0, true).yaw * 0.05
    expect(Math.abs(turned)).toBe(0)
    expect(Math.abs(hoverExtra.slip)).toBeLessThan(0.01)
  })

  it('pivots its nose on one airbrake: a tap swings the tail', () => {
    pickHoverTune('nocturne'); techniqueReset(); undertowLive.speed = 200
    setHoverTouchForTest(false)
    hoverKeys.right = true
    for (let i = 0; i < 20; i++) hoverFrame(0.016, 0, 0, true)
    hoverKeys.right = false
    // A third of a second on the right airbrake alone: the nose swung well round to the right, the path behind it.
    expect(hoverExtra.slip / D).toBeGreaterThan(10)
  })
})

describe('APSIS: FLOAT HEIGHT', () => {
  it('rises on R and sinks on F at its rate, and stays where it is let go', () => {
    pickHoverTune('apsis'); techniqueReset()
    expect(hoverExtra.height).toBeCloseTo(APSIS_TUNE.height!.start, 5)
    heightIn.up = true
    for (let i = 0; i < 100; i++) hoverFrame(0.016, 0, 0, true)
    heightIn.up = false
    expect(hoverExtra.height).toBe(1)
    heightIn.down = true
    for (let i = 0; i < 28; i++) hoverFrame(0.016, 0, 0, true)
    heightIn.down = false
    const h = hoverExtra.height
    expect(h).toBeCloseTo(1 - (28 * 0.016) / APSIS_TUNE.height!.rateS, 3)
    for (let i = 0; i < 30; i++) hoverFrame(0.016, 0, 0, true)
    expect(hoverExtra.height).toBe(h)
  })

  it('steers quicker low than high', () => {
    pickHoverTune('apsis'); techniqueReset()
    hoverExtra.height = 0
    const low = hoverTechnique(0.016, { yaw: 1, full: 0, scrub: 0 }, 1, 0, false).yaw
    hoverExtra.height = 1
    const high = hoverTechnique(0.016, { yaw: 1, full: 0, scrub: 0 }, 1, 0, false).yaw
    expect(low).toBeGreaterThan(high)
  })

  /** Ridden at `v` over a surface whose up turns `deg` a frame against the way along (a dip: up tips back). */
  function ride(v: number, degPerFrame: number, frames = 20, dt = 0.016): { keep: number; launch: number; bottom: number } {
    let a = 0, keep = 1, launch = 0, bottom = 0
    for (let i = 0; i < frames; i++) {
      const up = [0, Math.cos(a), Math.sin(a)]
      const r = hoverAfter(dt, { mode: 'road', v, up, fwd: [0, 0, -1] })
      keep *= r.keep; launch = Math.max(launch, r.launch); bottom = Math.max(bottom, hoverExtra.bottom)
      a += degPerFrame * D
    }
    return { keep, launch, bottom }
  }
  // A 1024 dip at 256: up turns 256 * 0.016 / 1024 radians a frame.
  const dip1024 = (256 * 0.016) / 1024 / D

  it('bottoms out low in a dip at speed (sparks, speed lost), and rides the same dip high', () => {
    pickHoverTune('apsis'); techniqueReset()
    hoverExtra.height = 0
    const low = ride(256, dip1024)
    expect(low.bottom).toBeGreaterThan(0.3)
    expect(low.keep).toBeLessThan(0.99)
    expect(undertowLive.lip).toBeGreaterThan(0)
    techniqueReset(); hoverExtra.height = 1
    const high = ride(256, dip1024)
    expect(high.bottom).toBe(0)
    expect(high.launch).toBe(0)
  })

  it('lifts off a crest high, and holds the same crest low', () => {
    pickHoverTune('apsis'); techniqueReset()
    hoverExtra.height = 1
    expect(ride(256, -dip1024).launch).toBeGreaterThan(1)
    techniqueReset(); hoverExtra.height = 0
    expect(ride(256, -dip1024).launch).toBe(0)
  })

  it('keeps its full top speed only low, and the air costs speed', () => {
    pickHoverTune('apsis'); techniqueReset()
    hoverExtra.height = 1
    expect(ride(256, 0).keep).toBeLessThan(1)
    techniqueReset(); hoverExtra.height = 0
    expect(ride(256, 0).keep).toBe(1)
    expect(hoverAfter(0.1, { mode: 'air', v: 200, up: [0, 1, 0], fwd: [0, 0, -1] }).keep).toBeCloseTo(1 - APSIS_TUNE.airCost! * 0.1, 5)
  })
})

describe('both', () => {
  it('have no JUMP', () => {
    expect(hoverJumps(APSIS_TUNE)).toBe(false)
    expect(hoverJumps(NOCTURNE_TUNE)).toBe(false)
  })
  it('never write a NaN, whatever comes in', () => {
    for (const id of ['apsis', 'nocturne']) {
      pickHoverTune(id); techniqueReset()
      hoverTechnique(NaN, { yaw: NaN, full: NaN, scrub: 0 }, NaN, NaN, true)
      const r = hoverAfter(NaN, { mode: 'road', v: NaN, up: [NaN, NaN, NaN], fwd: [0, 0, -1] })
      for (const v of [r.keep, r.launch, hoverExtra.height, hoverExtra.slip, hoverExtra.give, undertowLive.float]) expect(Number.isFinite(v)).toBe(true)
    }
  })
})

