/**
 * lockUpright.test.ts - LOCK UPRIGHT (store/lockUpright.ts, store/rightShip.ts; owner, 2027-01-01: "pressing RIGHT SHIP
 * rights your ship as it does today. the button turns to unlocked LOCK UPRIGHT white, and pressing again locks and turns
 * to gold"; "while locked, we go back to non-quaternion Y+ rotation").
 *
 * RIGHT SHIP rights the ship as ever and the button turns to LOCK UPRIGHT, unlocked; locked, the ship is brought level
 * (heading and climb kept) and the attitude parks, so the walk's upright look flies it (a yaw about the world's up and
 * a pitch held short of straight up or down); unlocked again, the attitude is taken up from that look as it is. The
 * choice is kept per identity and goes to your other devices in the player record.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

import { Vector3 } from 'three'
import { orbitOffset } from '../../workshop/benchAxes'
import { walkFacing } from '../../lib/walkEye'
import { clearWalkLook, faceWalkToward } from '../../lib/walkLook'
import type { SelfRecord } from '../../lib/selfRecord'
import {
  GIMBAL_LIMIT, RIGHT_SHIP_S, resetShipAttForTest, shipAtt, shipAttBegin, shipAttFlying, shipAttStep, shipRighting, shipTilt, shipTurn,
} from '../shipAttitude'
import { rightShipFrame, rightShipPress, shipAttParked, useRightShip } from '../rightShip'
import {
  adoptLockUpright, lockIsOn, lockUprightFor, lockUprightOn, resetLockUprightForTest, setLockUpright, showLockUprightFor,
} from '../lockUpright'
import { PLAYER_RULES, playerAdopt, playerLocal } from '../playerSync'

const UP = { axis: 'y', dir: 1 } as const
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const v = (a: ArrayLike<number>): number[] => [a[0], a[1], a[2]]
const flat = (a: ArrayLike<number>): number[] => { const k = Math.hypot(a[0], a[2]) || 1; return [a[0] / k, 0, a[2] / k] }
const climb = (a: ArrayLike<number>): number => Math.asin(Math.max(-1, Math.min(1, a[1])))

function upright(): void { expect(shipAttBegin({ x: 0, y: 0, z: -1 }, { x: -1, y: 0, z: 0 }, UP)).toBe(true) }
/** Frames of the walk as store/walkFluid.ts runs them: RIGHT SHIP's turn, then the button's frame. */
function frames(s: number): void { for (let t = 0; t < s; t += 1 / 60) { shipAttStep(1 / 60); rightShipFrame(UP) } }

beforeEach(() => { localStorage.clear(); resetShipAttForTest(); resetLockUprightForTest(); clearWalkLook(); faceWalkToward(null); walkFacing.valid = false; useRightShip.setState({ shows: false }) })
afterEach(() => { resetShipAttForTest(); resetLockUprightForTest(); walkFacing.valid = false })

describe('the button: RIGHT SHIP as ever, then LOCK UPRIGHT', () => {
  it('RIGHT SHIP rights it exactly as before; after, the button is LOCK UPRIGHT, unlocked, the whole attitude still free', () => {
    upright()
    shipTurn(0.6, -0.4, 2.2)
    const heading = flat(shipAtt.nose)
    rightShipFrame(UP)
    expect(useRightShip.getState().shows).toBe(true)
    rightShipPress(UP)
    expect(shipRighting()).toBe(true)
    expect(lockUprightOn()).toBe(false)
    frames(RIGHT_SHIP_S + 0.1)
    expect(shipAtt.up[1]).toBeCloseTo(1, 6)
    expect(dot(flat(shipAtt.nose), heading)).toBeCloseTo(1, 6)
    // RIGHT SHIP gone, the slot LOCK UPRIGHT (off); the attitude on, free to loop.
    expect(useRightShip.getState().shows).toBe(false)
    expect(lockUprightOn()).toBe(false)
    expect(shipAttFlying()).toBe(true)
    for (let i = 0; i < 60; i++) shipTurn(0, -Math.PI / 60)
    expect(shipAtt.up[1]).toBeCloseTo(-1, 6)
  })

  it('unlocked, tipped again past 15 degrees: RIGHT SHIP again', () => {
    upright()
    rightShipFrame(UP)
    expect(useRightShip.getState().shows).toBe(false)
    shipTurn(0, 0, 0.4)
    rightShipFrame(UP)
    expect(useRightShip.getState().shows).toBe(true)
  })

  it('LOCK UPRIGHT locks (gold), pressed again unlocks; locked, RIGHT SHIP never shows', () => {
    upright()
    rightShipFrame(UP)
    rightShipPress(UP)
    expect(lockUprightOn()).toBe(true)
    frames(0.1)
    expect(useRightShip.getState().shows).toBe(false)
    rightShipPress(UP)
    expect(lockUprightOn()).toBe(false)
  })
})

describe('locked: levelled, then the upright look flies it', () => {
  it('a small tip is levelled at once and the attitude parks: heading and climb kept', () => {
    upright()
    shipTurn(0.3, -0.5, 0.02)
    const heading = flat(shipAtt.nose), up0 = climb(shipAtt.nose)
    setLockUpright(true)
    rightShipFrame(UP)
    expect(shipAttFlying()).toBe(false)
    expect(shipAttParked()).toBe(true)
    // What the walk's look takes up: the nose as it was left, level.
    expect(dot(flat([walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z]), heading)).toBeCloseTo(1, 6)
    expect(climb([walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z])).toBeCloseTo(up0, 6)
    expect(walkFacing.right.y).toBeCloseTo(0, 6)
  })

  it('tipped far (locked from another device mid-flight): eased level with RIGHT SHIP\'s turn, then parked', () => {
    upright()
    shipTurn(0, -0.3, 1.2)
    setLockUpright(true)
    rightShipFrame(UP)
    expect(shipRighting()).toBe(true)
    expect(shipAttFlying()).toBe(true)
    shipAttStep(RIGHT_SHIP_S / 2); rightShipFrame(UP)
    expect(shipTilt(UP)).toBeGreaterThan(0.05)
    frames(RIGHT_SHIP_S)
    expect(shipAttFlying()).toBe(false)
    expect(walkFacing.right.y).toBeCloseTo(0, 6)
  })

  it('nose straight up or down: held short of the pole, the heading the belly\'s way, never flipped over', () => {
    for (const pitch of [-Math.PI / 2, Math.PI / 2]) {
      resetShipAttForTest(); resetLockUprightForTest()
      upright()
      shipTurn(0, pitch)
      setLockUpright(true)
      frames(RIGHT_SHIP_S + 0.2)
      expect(shipAttFlying()).toBe(false)
      const f = [walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z]
      expect(Math.abs(climb(f))).toBeCloseTo(GIMBAL_LIMIT, 6)
      expect(Math.sign(f[1])).toBe(-Math.sign(pitch))
      // Pitched up or down from facing -Z: the belly's way laid flat is -Z still.
      expect(dot(flat(f), [0, 0, -1])).toBeCloseTo(1, 6)
    }
  })

  it('the upright look: pitching up stops short of straight up, no flip past it and no spin of the heading', () => {
    // The walk's look (Scene.tsx turnBy, workshop/benchAxes.ts orbitOffset) that flies a parked ship.
    let along = new Vector3(0, 0, -1)
    const heading = Math.atan2(along.x, along.z)
    for (let i = 0; i < 400; i++) along = orbitOffset(along, 0, 5, 0.01)
    expect(along.y).toBeGreaterThan(0.999)
    expect(along.y).toBeLessThan(1)
    expect(Math.atan2(along.x, along.z)).toBeCloseTo(heading, 9)
    for (let i = 0; i < 800; i++) along = orbitOffset(along, 0, -5, 0.01)
    expect(along.y).toBeLessThan(-0.999)
    expect(Math.atan2(along.x, along.z)).toBeCloseTo(heading, 9)
    // A yaw is about the world's up: the climb stays.
    along = orbitOffset(new Vector3(0, 0.5, -1).normalize(), 40, 0, 0.01)
    expect(along.y).toBeCloseTo(new Vector3(0, 0.5, -1).normalize().y, 9)
  })

  it('held in an orbit the orbit keeps the attitude: the lock parks only once it lets go (shipAttParked)', () => {
    setLockUpright(true)
    expect(shipAttParked()).toBe(true)
    setLockUpright(false)
    expect(shipAttParked()).toBe(false)
  })
})

describe('unlocked again: nothing turns', () => {
  it('the attitude is taken up from the look as it is, pitched and all', () => {
    upright()
    shipTurn(0.4, -0.7)
    setLockUpright(true)
    rightShipFrame(UP)
    expect(shipAttFlying()).toBe(false)
    // The look moves on (the old path), then the lock comes off.
    const f = { x: 0.3, y: 0.6, z: -0.74 }, k = Math.hypot(f.x, f.y, f.z)
    walkFacing.forward = { x: f.x / k, y: f.y / k, z: f.z / k }
    const r = { x: -0.74, y: 0, z: -0.3 }, kr = Math.hypot(r.x, r.z)
    walkFacing.right = { x: r.x / kr, y: 0, z: r.z / kr }
    walkFacing.valid = true
    rightShipPress(UP)
    expect(lockUprightOn()).toBe(false)
    expect(shipAttParked()).toBe(false)
    // store/walkFluid.ts's next frame: the attitude from the walk's facing.
    shipAttBegin(walkFacing.forward, walkFacing.right, UP)
    expect(v(shipAtt.nose)).toEqual([f.x / k, f.y / k, f.z / k].map((x) => expect.closeTo(x, 9)))
    expect(v(shipAtt.right)).toEqual([r.x / kr, 0, r.z / kr].map((x) => expect.closeTo(x, 9)))
    expect(shipRighting()).toBe(false)
  })

  it('turned off while flying on the attitude: not a hair of it changes', () => {
    upright()
    shipTurn(0.2, 0.3, 0.9)
    const n = v(shipAtt.nose), u = v(shipAtt.up)
    setLockUpright(true)
    setLockUpright(false)
    frames(0.5)
    expect(v(shipAtt.nose)).toEqual(n)
    expect(v(shipAtt.up)).toEqual(u)
  })
})

describe('kept per player, on every device', () => {
  const A = 'a'.repeat(64), B = 'b'.repeat(64)
  it('kept per identity on this device', () => {
    showLockUprightFor(A)
    setLockUpright(true, 1000)
    expect(lockUprightOn()).toBe(true)
    showLockUprightFor(B)
    expect(lockUprightOn()).toBe(false)
    showLockUprightFor(A)
    expect(lockUprightOn()).toBe(true)
    expect(lockIsOn(lockUprightFor(A))).toBe(true)
  })

  it('in the player record: the later of on and off wins on either device', () => {
    showLockUprightFor(A)
    setLockUpright(true, 1000)
    const rec = playerLocal(A)
    expect(rec.lu).toEqual({ on: 1000 })
    expect(PLAYER_RULES.lu).toBeDefined()
    // Turned off later on another device: off here too.
    playerAdopt(A, { lu: { on: 1000, off: 2000 } } as SelfRecord)
    expect(lockUprightOn()).toBe(false)
    // An older copy says nothing new.
    playerAdopt(A, { lu: { on: 1500 } } as SelfRecord)
    expect(lockUprightOn()).toBe(false)
    // On again here, after: the record carries the newer on.
    setLockUpright(true, 1200)
    expect(lockUprightFor(A).on).toBeGreaterThan(2000)
    expect(lockUprightOn()).toBe(true)
  })

  it('another identity\'s copy changes nothing on screen', () => {
    showLockUprightFor(A)
    adoptLockUpright(B, { on: 5000 })
    expect(lockUprightOn()).toBe(false)
    showLockUprightFor(B)
    expect(lockUprightOn()).toBe(true)
  })
})
