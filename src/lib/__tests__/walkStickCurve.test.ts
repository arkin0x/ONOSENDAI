/**
 * walkStickCurve.test.ts - the walking stick's speed curve (lib/walkStick.ts STICK_CURVE; owner, 2026-12-25: "a wider
 * gradient of speed with a wider low end ... the top speeds should live out near the edge"):
 * - nothing at the centre or in the dead zone;
 * - a quarter of the stick's travel barely moves, half of it walks at about a quarter of the top speed, three quarters
 *   at a little over half;
 * - the top speed only in the outer edge of the travel, and the speed never drops as the push grows;
 * - the keys walk exactly as before, and a ship's side push keeps its straight line.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { STICK_DEAD, STICK_RUN_FROM, quantize8, stickArcStrength, stickShipShare, stickSpeedShare, stickVector } from '../walkStick'
import { FLUID_RUN_SPEED, FLUID_WALK_SPEED } from '../fluidWalk'
import { heldLevel, holdEnd, holdStart, stickHold } from '../../store/walkHold'
import { useCyberspace } from '../../store/useCyberspace'

/** The ring's reach, CSS px (hud/WalkStick.tsx STICK_REACH). */
const R = 48
const WALK_OF_RUN = FLUID_WALK_SPEED / FLUID_RUN_SPEED
/** The share of the top speed for a thumb pushed `travel` (0..1 of the reach) straight up. */
const speedAt = (travel: number): number => stickSpeedShare(stickVector(0, -travel * R, R).mag, WALK_OF_RUN)

describe('the walking stick\'s speed, by how far it is pushed', () => {
  it('nothing at the centre or inside the dead zone', () => {
    expect(speedAt(0)).toBe(0)
    // A small dead zone: a tenth of the way out still nothing, and it is no more than an eighth.
    expect(speedAt(0.1)).toBe(0)
    expect(STICK_DEAD).toBeGreaterThan(0.05)
    expect(STICK_DEAD).toBeLessThanOrEqual(0.125)
  })

  it('a quarter of the way out barely moves: about a twentieth of the top speed', () => {
    expect(speedAt(0.25)).toBeGreaterThan(0.02)
    expect(speedAt(0.25)).toBeLessThan(0.07)
  })

  it('half of the way out walks at about a quarter of the top speed', () => {
    expect(speedAt(0.5)).toBeGreaterThan(0.22)
    expect(speedAt(0.5)).toBeLessThan(0.28)
  })

  it('three quarters of the way out, a little over half of it', () => {
    expect(speedAt(0.75)).toBeGreaterThan(0.5)
    expect(speedAt(0.75)).toBeLessThan(0.62)
  })

  it('at the edge, and past it, the top speed', () => {
    expect(speedAt(1)).toBe(1)
    expect(speedAt(1.5)).toBe(1)
  })

  it('the top speed only in the outer edge of the travel (its last 10 to 15%), and never less for a harder push', () => {
    let first: number | null = null
    let before = 0
    for (let i = 0; i <= 100; i++) {
      const travel = i / 100
      const s = speedAt(travel)
      expect(s, `at ${travel}`).toBeGreaterThanOrEqual(before)
      before = s
      if (s === 1 && first === null) first = travel
      // Short of the edge, well short of the top: the walk's own full speed at most.
      if (first === null) expect(s, `at ${travel}`).toBeLessThanOrEqual(WALK_OF_RUN + 1e-9)
    }
    expect(first).not.toBeNull()
    expect(first!).toBeGreaterThanOrEqual(0.85)
    expect(first!).toBeLessThanOrEqual(0.9)
  })
})

describe('the ring shows the push along the curve, nothing new drawn', () => {
  it('its arc is faint for a light push, half-strength near half the travel, full only at the edge', () => {
    const arc = (travel: number): number => stickArcStrength(stickVector(0, -travel * R, R).mag, WALK_OF_RUN)
    expect(arc(0.25)).toBeLessThan(0.4)
    expect(arc(0.5)).toBeGreaterThan(0.48)
    expect(arc(0.5)).toBeLessThan(0.54)
    expect(arc(0.8)).toBeLessThan(0.9)
    expect(arc(1)).toBe(1)
  })
  it('the stick sets its arc from the curve', () => {
    const src = readFileSync(resolve(__dirname, '../../hud/WalkStick.tsx'), 'utf8')
    expect(src).toMatch(/setProperty\('--stick-m', `\$\{s\.dir \? stickArcStrength\(s\.vec\.mag, FLUID_WALK_SPEED \/ FLUID_RUN_SPEED\) : 0\}`\)/)
  })
})

describe('what the curve leaves alone', () => {
  // WALK on, so its input is open (store/walkInput.ts).
  beforeEach(() => { useCyberspace.setState({ walking: true }) })
  afterEach(() => {
    stickHold({ fwd: 0, strafe: 0, mag: 0 }, null)
    holdEnd('key:w')
    holdEnd('key:d')
    useCyberspace.setState({ walking: false })
  })

  it('the keys walk at full push, as before', () => {
    holdStart('key:w', { fwd: 1, strafe: 0, vert: 0 })
    expect(heldLevel()).toEqual({ fwd: 1, strafe: 0 })
    holdStart('key:d', { fwd: 0, strafe: 1, vert: 0 })
    expect(heldLevel()).toEqual({ fwd: 1, strafe: 1 })
  })

  it('a ship\'s side push from the stick keeps its straight line; the walk takes the curve', () => {
    const v = stickVector(R * 0.5, 0, R)
    stickHold(v, quantize8(v)!.dir)
    expect(heldLevel(stickShipShare).strafe).toBeCloseTo(v.mag / STICK_RUN_FROM, 9)
    expect(heldLevel().strafe).toBeLessThan(heldLevel(stickShipShare).strafe)
  })
})
