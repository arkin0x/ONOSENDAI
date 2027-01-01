/**
 * UNDERTOW after the owner's first ride (2026-12-31): the touch airbrake opens late and eases in, its bite halved; the
 * drive pad asks for speed by how far it is slid and brakes on both airbrakes; the turn shows as `turn` for the
 * antigrav waves on the outside.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { hoverFrame, hoverReset, setHoverTouchForTest, steerAirbrake } from '../hover'
import { hoverPad, hoverPadLet, padAsk, padBrake, padShare } from '../pad'
import { undertowLive } from '../state'
import { UNDERTOW_TUNE as T } from '../tune'

afterEach(() => { hoverReset(); hoverPadLet(); hoverPad.on = false; setHoverTouchForTest(null) })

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
    setHoverTouchForTest(true)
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
    hoverPad.on = true; hoverPad.drive = -1
    expect(padBrake()).toBe(1)
    let out = hoverFrame(0.016, 0, 0, true, padBrake())
    for (let i = 0; i < 60; i++) out = hoverFrame(0.016, 0, 0, true, padBrake())
    expect(out.full).toBeCloseTo(1, 3)
    expect(Math.abs(out.yaw)).toBeLessThan(1e-6)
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
