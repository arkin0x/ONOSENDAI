/**
 * UNDERTOW after the owner's first ride (2026-12-31): the touch airbrake opens late and eases in, its bite halved; the
 * drive pad asks for speed by how far it is slid and brakes on both airbrakes; the turn shows as `turn` for the
 * antigrav waves on the outside.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { hoverFrame, hoverKeys, hoverReset, steerAirbrake } from '../hover'
import { keySteerOut, keySteerStep } from '../../ground/keySteer'
import { landingCost, scrapeCost } from '../../../track/follow'
import { hoverDrive, hoverLockFrame, hoverPad, hoverPadLet, padAsk, padBrake, padDriveMove, padShare } from '../pad'
import { undertowLive } from '../state'
import { UNDERTOW_TUNE as T } from '../tune'

afterEach(() => { hoverReset(); hoverPadLet(); hoverPad.on = false })

describe('the touch airbrake', () => {
  it('stays shut up to 90% of the steering, then eases open, never snapping', () => {
    expect(T.airbrakeFrom).toBe(0.9)
    expect(steerAirbrake(0.6)).toEqual({ l: 0, r: 0 })
    expect(steerAirbrake(0.9)).toEqual({ l: 0, r: 0 })
    const a = steerAirbrake(0.92).r, b = steerAirbrake(0.95).r, c = steerAirbrake(0.98).r
    expect(a).toBeGreaterThan(0)
    expect(a).toBeLessThan(0.15)
    expect(b).toBeCloseTo(0.5, 5)
    expect(c).toBeGreaterThan(0.85)
    expect(steerAirbrake(-1)).toEqual({ l: 1, r: 0 })
  })
  it('bites half what it did (60 degrees a second was)', () => {
    expect(T.airbrakeBiteDeg).toBe(30)
    let out = hoverFrame(0.016, 1, 0, true)
    for (let i = 0; i < 120; i++) out = hoverFrame(0.016, 1, 0, true)
    expect(undertowLive.brakeR).toBeCloseTo(1, 3)
    expect((out.yaw * 180) / Math.PI).toBeCloseTo(30, 0)
  })
})

describe('the drive pad', () => {
  it('reads a slide as a share, the first px asking nothing', () => {
    expect(padShare(2, 70)).toBe(0)
    expect(padShare(70, 70)).toBe(1)
    expect(padShare(-200, 70)).toBe(-1)
    expect(padShare(36.5, 70)).toBeCloseTo(0.5, 5)
  })
  it('asks for that share of the top, climbing; let go it coasts; pulled down it brakes below the speed now', () => {
    let a: number | null = null
    for (let i = 0; i < 600; i++) a = padAsk(a, 0.5, 0.05, a ?? 0, 256)
    expect(a).toBeCloseTo(128, 5)
    for (let i = 0; i < 600; i++) a = padAsk(a, 1, 0.05, a!, 256)
    expect(a).toBe(256)
    const coast = padAsk(256, 0, 0.25, 256, 256)
    expect(coast).toBeCloseTo(256 - T.coast.decel * 0.25, 5)
    const braked = padAsk(256, -1, 0.1, 240, 256)
    expect(braked).toBeCloseTo(240 - T.fullBrake * 0.1, 5)
  })
  it('pulled down puts both airbrakes out: the full brake', () => {
    hoverPad.on = true; hoverPad.driving = true; hoverPad.drive = -1
    expect(padBrake()).toBe(1)
    let out = hoverFrame(0.016, 0, 0, true, padBrake())
    for (let i = 0; i < 60; i++) out = hoverFrame(0.016, 0, 0, true, padBrake())
    expect(out.full).toBeCloseTo(1, 3)
    expect(Math.abs(out.yaw)).toBeLessThan(1e-6)
  })
  it('W drives on a touch laptop whose pads are the finger\'s, whenever no pointer holds DRIVE', () => {
    hoverPad.on = true
    hoverKeys.up = true
    expect(hoverDrive()).toBe(1)
    hoverPad.driving = true; hoverPad.drive = 0.4
    expect(hoverDrive()).toBeCloseTo(0.4, 6)
    hoverKeys.up = false
  })
})

describe('the turn shown', () => {
  it('is the turn asked against the steering at this speed: left negative, right positive, none straight', () => {
    for (let i = 0; i < 60; i++) hoverFrame(0.016, -1, -1.1, true)
    expect(undertowLive.turn).toBeLessThan(-0.9)
    for (let i = 0; i < 120; i++) hoverFrame(0.016, 0, 0, true)
    expect(Math.abs(undertowLive.turn)).toBeLessThan(0.01)
    for (let i = 0; i < 60; i++) hoverFrame(0.016, 0.5, 0.55, true)
    expect(undertowLive.turn).toBeCloseTo(0.5, 1)
  })
  it('banks only a few degrees, and the camera never rolls with it', () => {
    expect(T.bank.maxDeg).toBeLessThanOrEqual(4)
    expect(T.bank.camShare).toBe(0)
  })
})

describe('on a keyboard (owner, 2027-01-01)', () => {
  it('A held is a full stick within a quarter second, eased in, and opens the left airbrake past 90% as a thumb does', () => {
    const wind = { wind: 0 }
    const dt = 1 / 120
    const at = (t: number): number => { wind.wind = 0; for (let i = 0; i < Math.round(t / dt); i++) keySteerStep(wind, -1, dt, T.keys); return keySteerOut(wind, T.keys) }
    // Eased in: a short press is a small steer, then it runs up to full lock.
    expect(Math.abs(at(0.05))).toBeLessThan(0.15)
    expect(at(0.25)).toBeCloseTo(-1, 3)
    expect(at(1)).toBe(-1)
    // The full stick from A, through the airbrake's frame: the left panel eased out, the right shut.
    let out = hoverFrame(dt, at(0.25), 0, true)
    for (let i = 0; i < 120; i++) out = hoverFrame(dt, -1, 0, true)
    expect(undertowLive.brakeL).toBeCloseTo(1, 3)
    expect(undertowLive.brakeR).toBe(0)
    expect((out.yaw * 180) / Math.PI).toBeCloseTo(-T.airbrakeBiteDeg, 0)
  })
  it('S held puts both airbrakes out, the full brake, as DRIVE pulled down; let go, they close', () => {
    hoverKeys.both = true
    let out = hoverFrame(0.016, 0, 0, true)
    for (let i = 0; i < 60; i++) out = hoverFrame(0.016, 0, 0, true)
    expect(out.full).toBeCloseTo(1, 3)
    expect(Math.abs(out.yaw)).toBeLessThan(1e-6)
    hoverKeys.both = false
    for (let i = 0; i < 90; i++) out = hoverFrame(0.016, 0, 0, true)
    expect(out.full).toBeLessThan(0.01)
  })
  it('the menu over the controls shuts them: S held asks nothing', () => {
    hoverKeys.both = true
    let out = hoverFrame(0.016, 0, 0, false)
    for (let i = 0; i < 60; i++) out = hoverFrame(0.016, 0, 0, false)
    expect(out.full).toBe(0)
  })
})

describe('air, landings and walls cost speed (owner, 2027-01-01)', () => {
  it('a short flat hop off a crest barely costs; a long crooked fall costs a lot, capped', () => {
    expect(landingCost(0.2, 2, T.land)).toBeLessThan(0.02)
    expect(landingCost(1.5, 18, T.land)).toBeGreaterThan(0.25)
    expect(landingCost(10, 80, T.land)).toBe(T.land.most)
    expect(landingCost(1, 20, T.land)).toBeGreaterThan(landingCost(1, 5, T.land))
  })
  it('only a piece\'s edge scrapes: along it a little, angled in far more', () => {
    const along = scrapeCost(0, T.scrape), into = scrapeCost(0.5, T.scrape), away = scrapeCost(-0.5, T.scrape)
    expect(along.share).toBeGreaterThan(0.2)
    expect(into.share).toBeGreaterThan(along.share * 2)
    expect(away.share).toBe(along.share)
    expect(along.strength).toBeGreaterThan(0.3)
    expect(into.strength).toBeGreaterThan(along.strength)
    // The hull's half width: its side at the edge.
    expect(T.scrape.touch).toBeCloseTo((9 * T.size) / 2, 5)
  })
})

describe('the top detent (owner, 2027-01-01: "a stage at the very top of the throttle where it sticks to max speed")', () => {
  it('DRIVE pushed on past full locks it at full; the thumb may leave; a slide down lets it go to a coast', () => {
    padDriveMove(T.pads.drivePx)
    expect(hoverPad.locked).toBe(false)
    padDriveMove(T.pads.drivePx + T.pads.lockPx)
    expect(hoverPad.locked).toBe(true)
    // Let go: still full.
    hoverPad.drive = 0; hoverPad.driving = false
    expect(hoverDrive()).toBe(1)
    // A thumb landing on it again, not moved: still full.
    padDriveMove(0)
    expect(hoverDrive()).toBe(1)
    // Slid down past the dead px: let go, and only let go (a coast, no brake) for the rest of that slide.
    padDriveMove(-(T.pads.dead + 10))
    expect(hoverPad.locked).toBe(false)
    expect(hoverDrive()).toBe(0)
    padDriveMove(-(T.pads.dead + 40))
    expect(hoverDrive()).toBe(0)
    // Lifted, then slid down afresh: the brake.
    hoverPad.drive = 0; hoverPad.driving = false
    hoverLockFrame(0.016)
    expect(hoverDrive()).toBe(0)
    padDriveMove(-(T.pads.dead + 10))
    expect(hoverDrive()).toBeLessThan(0)
    hoverPad.drive = 0; hoverPad.driving = false
    // Let go, it coasts down at the coast's rate (no brake).
    expect(padAsk(200, 0, 0.25, 200, 256)).toBeCloseTo(200 - T.coast.decel * 0.25, 5)
  })
  it('W (or Shift) held at full a moment locks it; S lets it go', () => {
    hoverKeys.up = true
    hoverLockFrame(T.pads.lockS / 2)
    expect(hoverPad.locked).toBe(false)
    hoverLockFrame(T.pads.lockS / 2 + 0.01)
    expect(hoverPad.locked).toBe(true)
    hoverKeys.up = false
    hoverLockFrame(0.1)
    expect(hoverDrive()).toBe(1)
    hoverKeys.both = true
    hoverLockFrame(0.016)
    expect(hoverPad.locked).toBe(false)
    // The press that lets it go coasts; let go and pressed again, S brakes.
    expect(hoverDrive()).toBe(0)
    hoverKeys.both = false
    hoverLockFrame(0.016)
    expect(hoverDrive()).toBe(0)
    hoverKeys.both = true
    hoverLockFrame(0.016)
    expect(hoverDrive()).toBe(-1)
    hoverKeys.both = false
    hoverLockFrame(0.016)
    // Shift (ACCEL) the same way.
    hoverLockFrame(T.pads.lockS + 0.01, true)
    expect(hoverPad.locked).toBe(true)
  })
  it('a tap of W never locks', () => {
    hoverKeys.up = true
    hoverLockFrame(0.2)
    hoverKeys.up = false
    hoverLockFrame(0.016)
    hoverKeys.up = true
    hoverLockFrame(0.2)
    expect(hoverPad.locked).toBe(false)
  })
})

