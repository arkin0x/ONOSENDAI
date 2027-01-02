/**
 * The 256 class's three craft on the one hover ride (owner, 2027-01-01: "get all 3 hovercraft live so we can test ...
 * and feel out their handling"): each a profile of UNDERTOW's knobs, the ride reading the seated craft's live.
 */
import { HANDLING, withHandling } from '../handling'
import { afterEach, describe, expect, it } from 'vitest'
import { HOVER, hoverTuneOf, pickHoverTune, setHoverTuneForTest, type HoverTune } from '../profile'
import { hoverFrame, hoverReset } from '../../undertow/hover'
import { hoverDrive, hoverLockFrame, hoverPad, hoverPadLet, padAsk, padDriveMove } from '../../undertow/pad'
import { hoverKeys } from '../../undertow/hover'
import { undertowLive } from '../../undertow/state'
import { UNDERTOW_TUNE } from '../../undertow/tune'
import { APSIS_TUNE } from '../../apsis/tune'
import { NOCTURNE_TUNE } from '../../nocturne/tune'
import { APSIS, HOVER_KINDS, NOCTURNE, UNDERTOW } from '../../shipDef'
import { shipReleased } from '../../released'
import { heightSteer } from '../technique'

/** The airbrake's turn the seated craft settles at: its bite (APSIS's scaled by its float's steering), NOCTURNE's drift pivot held to its slide. */
function settledBite(t: HoverTune): number {
  const raw = t.drift ? Math.min(t.drift.pivotDeg, t.drift.grip * t.drift.maxSlipDeg) : t.airbrakeBiteDeg * heightSteer(t.height?.start ?? 0.5, t)
  // held softly under the craft's TURN most (hover/profile.ts)
  return t.turn ? t.turn.mostDeg * Math.tanh(raw / t.turn.mostDeg) : raw
}


afterEach(() => { setHoverTuneForTest(null); hoverReset() })

/** The path's turn, degrees a second, with the right airbrake held out for two seconds. */
function brakeTurn(): number {
  hoverReset()
  undertowLive.speed = 200
  // E held: the right airbrake by hand (the steering alone opens it only at full lock held, AUTO AIRBRAKE).
  hoverKeys.right = true
  let out = hoverFrame(0.016, 1, 0, true)
  for (let i = 0; i < 125; i++) out = hoverFrame(0.016, 1, 0, true)
  hoverKeys.right = false
  hoverReset()
  return (out.yaw * 180) / Math.PI
}

describe('the profiles', () => {
  it('has UNDERTOW until a hovercraft is sat in, and each craft its own once it is', () => {
    expect(HOVER).toBe(UNDERTOW_TUNE)
    pickHoverTune('apsis')
    expect(HOVER).toBe(APSIS_TUNE)
    pickHoverTune('nocturne')
    expect(HOVER).toBe(NOCTURNE_TUNE)
    // Not a hovercraft: the last knobs stay (nothing reads them).
    pickHoverTune('sailfin')
    expect(HOVER).toBe(NOCTURNE_TUNE)
    pickHoverTune('undertow')
    expect(HOVER).toBe(UNDERTOW_TUNE)
    expect(hoverTuneOf('sailfin')).toBeNull()
    expect(hoverTuneOf(undefined)).toBeNull()
  })

  it('writes out every knob UNDERTOW has', () => {
    for (const t of [APSIS_TUNE, NOCTURNE_TUNE]) {
      for (const k of Object.keys(UNDERTOW_TUNE)) expect(t).toHaveProperty(k)
      expect(t.top).toBe(256)
    }
  })

  it('gives the three their own feel: APSIS light and low, NOCTURNE heavy and high', () => {
    expect(APSIS_TUNE.float.height).toBeLessThan(UNDERTOW_TUNE.float.height)
    expect(NOCTURNE_TUNE.float.height).toBeGreaterThan(UNDERTOW_TUNE.float.height)
    expect(APSIS_TUNE.steer.degS * APSIS_TUNE.steer.floor).toBeGreaterThan(UNDERTOW_TUNE.steer.degS * UNDERTOW_TUNE.steer.floor)
    expect(NOCTURNE_TUNE.airbrakeBiteDeg).toBeGreaterThan(UNDERTOW_TUNE.airbrakeBiteDeg)
    expect(NOCTURNE_TUNE.arcLag).toBeGreaterThan(APSIS_TUNE.arcLag)
    expect(NOCTURNE_TUNE.coast.decel).toBeLessThan(APSIS_TUNE.coast.decel)
  })
})

describe('the ride reads the seated craft live', () => {
  it('turns on the airbrake by the seated craft\'s bite', () => {
    expect(brakeTurn()).toBeCloseTo(settledBite(UNDERTOW_TUNE), 0)
    pickHoverTune('nocturne')
    expect(brakeTurn()).toBeCloseTo(settledBite(NOCTURNE_TUNE), 0)
    pickHoverTune('apsis')
    expect(brakeTurn()).toBeCloseTo(settledBite(APSIS_TUNE), 0)
  })

  it('climbs on the drive pad at the seated craft\'s rate', () => {
    const climb = (): number => padAsk(100, 1, 0.1, 100, 256) - 100
    const u = climb()
    pickHoverTune('apsis')
    const a = climb()
    pickHoverTune('nocturne')
    const n = climb()
    expect(u).toBeCloseTo(UNDERTOW_TUNE.climb.to * 0.1, 5)
    expect(a).toBeGreaterThan(u)
    expect(n).toBeLessThan(u)
  })
})

describe('the kinds', () => {
  it('are UNDERTOW, APSIS, NOCTURNE in that order, each a hovercraft of its own item', () => {
    expect(HOVER_KINDS.map((k) => k.id)).toEqual(['undertow', 'apsis', 'nocturne'])
    const items = new Set(HOVER_KINDS.map((k) => k.itemId))
    expect(items.size).toBe(3)
    for (const k of HOVER_KINDS) {
      expect(k.ground?.hover).toBe(true)
      expect(k.burn).toBe(256)
      expect(shipReleased(k.id)).toBe(false)
    }
  })

  it('takes every ride number from its own profile', () => {
    for (const [k, t] of [[APSIS, APSIS_TUNE], [NOCTURNE, NOCTURNE_TUNE]] as const) {
      const g = k.ground!
      expect(g.accel).toEqual({ from: t.climb.from, to: t.climb.to, rampS: t.climb.rampS })
      expect(g.ease).toBe(t.coast.ease)
      expect(g.steer.degS).toBe(t.steer.degS)
      expect(g.steer.floor).toBe(t.steer.floor)
      expect(g.lean.maxDeg).toBe(t.bank.maxDeg)
      expect(k.decel).toBe(t.coast.decel)
      expect(k.name).toBe(k.id.toUpperCase())
      // UNDERTOW's rails; no JUMP among its controls (air only off the track's shape).
      expect(g.lane).toEqual(UNDERTOW.ground!.lane)
      expect(k.keys!.map((x) => x.label)).not.toContain('JUMP')
    }
    expect(APSIS.name).not.toMatch(/PERIGEE/)
    expect(APSIS.keys!.find((x) => x.label === 'FLOAT')?.keys).toEqual(['SPACE', 'C'])
    expect(UNDERTOW.keys!.map((x) => x.label)).not.toContain('JUMP')
  })
})

describe('UNDERTOW round 4 on APSIS and NOCTURNE', () => {
  afterEach(() => { hoverKeys.up = false; hoverKeys.both = false; hoverPadLet() })
  for (const id of ['apsis', 'nocturne'] as const) {
    it(`${id}: DRIVE's top detent on its own pad and keys, SHIFT on its THROTTLE cap, walls free and only the edge scrapes`, () => {
      pickHoverTune(id)
      hoverPadLet()
      padDriveMove(HOVER.pads.drivePx + HOVER.pads.lockPx)
      expect(hoverPad.locked).toBe(true)
      hoverPad.drive = 0; hoverPad.driving = false
      expect(hoverDrive()).toBe(1)
      hoverPadLet()
      hoverKeys.up = true
      hoverLockFrame(HOVER.pads.lockS + 0.01)
      expect(hoverPad.locked).toBe(true)
      hoverKeys.up = false; hoverKeys.both = true
      hoverLockFrame(0.016)
      expect(hoverPad.locked).toBe(false)
      const kind = id === 'apsis' ? APSIS : NOCTURNE
      expect((kind.keys ?? UNDERTOW.keys)!.find((x) => x.label === 'THROTTLE')?.keys).toContain('SHIFT')
      expect(HOVER.scrape.touch).toBeGreaterThan(0)
      expect('high' in HOVER.scrape).toBe(false)
    })
  }
})

describe('the handling lines (hover/handling.ts; owner, 2027-01-02)', () => {
  it('UNDERTOW and APSIS steer 20% weaker than their first tune, NOCTURNE exactly as it was; no airbrake changed', () => {
    expect(HANDLING).toEqual({ undertow: { steer: 0.8, airbrake: 1 }, apsis: { steer: 0.8, airbrake: 1 }, nocturne: { steer: 1, airbrake: 1 } })
    expect(UNDERTOW_TUNE.steer.degS).toBeCloseTo(72)
    expect(APSIS_TUNE.steer.degS).toBeCloseTo(80)
    expect(APSIS_TUNE.turn!.mostDeg).toBeCloseTo(52.8)
    expect(NOCTURNE_TUNE.steer.degS).toBe(80)
    expect(NOCTURNE_TUNE.turn!.mostDeg).toBe(64)
    expect([UNDERTOW_TUNE.airbrakeBiteDeg, APSIS_TUNE.airbrakeBiteDeg, NOCTURNE_TUNE.airbrakeBiteDeg]).toEqual([30, 14, 40])
  })
  it('a line scales the whole full-lock turn and the bite, and leaves everything else', () => {
    const t = withHandling(APSIS_TUNE, { steer: 0.5, airbrake: 2 })
    expect(t.steer.degS).toBeCloseTo(APSIS_TUNE.steer.degS / 2)
    expect(t.turn!.mostDeg).toBeCloseTo(APSIS_TUNE.turn!.mostDeg / 2)
    expect(t.airbrakeBiteDeg).toBeCloseTo(APSIS_TUNE.airbrakeBiteDeg * 2)
    expect({ ...t, steer: null, turn: null, airbrakeBiteDeg: null }).toEqual({ ...APSIS_TUNE, steer: null, turn: null, airbrakeBiteDeg: null })
    expect(t.steer.floor).toBe(APSIS_TUNE.steer.floor)
  })
})
