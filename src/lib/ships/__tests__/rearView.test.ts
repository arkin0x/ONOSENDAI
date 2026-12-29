/**
 * rearView.test.ts - the rear view, every ship (owner, 2026-12-28; lib/ships/rearView.ts, scene/followCam.ts): in
 * VIEW behind the ship, flying backward at FULL reverse speed swings the camera round in FRONT of the ship, looking back
 * past it; once you leave full reverse it swings back. The coordinator's defaults: 0.4 s at full reverse before it
 * swings, a 0.6 s eased swing, 0.5 s after leaving full reverse before it swings back, so it never flickers. First person
 * never swings; the keys never see it; the camera's cast keeps it out of walls all the way round.
 */

import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { RearSwing, atFullReverse, rearMaySwing, reverseTop } from '../rearView'
import { BRAWLER, SAILFIN, SKIFF, SHIP_KINDS } from '../shipDef'
import { REAR_VIEW } from '../../followSettings'
import { FollowCam, type FollowFrame } from '../../../scene/followCam'
import { CAMERA_NEAR } from '../../../scene/camera'

const DT = 1 / 60
const run = (s: RearSwing, seconds: number, full: boolean, on = true): number => {
  let v = s.share
  for (let t = 0; t < seconds - 1e-9; t += DT) v = s.frame(DT, full, on)
  return v
}

describe('what full reverse is, for every ship', () => {
  it('backing at the kind\'s own top: the Brawler on its band (7), the others on their thrusters', () => {
    expect(reverseTop(BRAWLER)).toBe(BRAWLER.steps[1])
    expect(reverseTop(SAILFIN)).toBe(SAILFIN.thrust)
    expect(reverseTop(SKIFF)).toBe(SKIFF.thrust)
    // An empty tank's crawl is the top then.
    expect(reverseTop(SAILFIN, 2)).toBe(2)
  })

  it('back thrust held and backing at nearly the top; not while still speeding up, nor moving forward with it held', () => {
    for (const k of SHIP_KINDS) {
      const top = reverseTop(k)
      expect(atFullReverse(k, { reverse: true, forward: -top })).toBe(true)
      expect(atFullReverse(k, { reverse: true, forward: -top * REAR_VIEW.share })).toBe(true)
      expect(atFullReverse(k, { reverse: true, forward: -top * 0.5 })).toBe(false)
      expect(atFullReverse(k, { reverse: false, forward: -top })).toBe(false)
      // The Brawler on a detent with back held still goes forward: no rear view.
      expect(atFullReverse(k, { reverse: true, forward: top })).toBe(false)
    }
  })
})

describe('the swing\'s timing (coordinator\'s defaults)', () => {
  it('waits 0.4 s at full reverse, then swings round in 0.6 s, eased', () => {
    const s = new RearSwing()
    expect(run(s, 0.35, true)).toBe(0)
    const mid = run(s, 0.05 + 0.3, true)
    expect(mid).toBeGreaterThan(0.3)
    expect(mid).toBeLessThan(0.7)
    expect(run(s, 0.35, true)).toBe(1)
  })

  it('eases: slow away, quickest in the middle, slow to rest', () => {
    const s = new RearSwing()
    run(s, REAR_VIEW.waitS, true)
    const v: number[] = []
    for (let i = 0; i < 36; i++) v.push(s.frame(DT, true, true))
    const d = v.slice(1).map((x, i) => x - v[i])
    expect(d[1]).toBeLessThan(d[17])
    expect(d[33]).toBeLessThan(d[17])
  })

  it('a moment off full reverse never swings it back: only 0.5 s off does; a brush of full reverse never swings it round', () => {
    const s = new RearSwing()
    run(s, 1.2, true)
    expect(run(s, 0.3, false)).toBe(1)
    expect(run(s, 0.3, true)).toBe(1)
    expect(run(s, 0.45, false)).toBe(1)
    expect(run(s, 0.1 + 0.65, false)).toBe(0)
    const t = new RearSwing()
    for (let i = 0; i < 10; i++) { run(t, 0.3, true); run(t, 0.1, false) }
    expect(t.share).toBe(0)
  })

  it('off (first person, out of the seat) it is behind at once', () => {
    const s = new RearSwing()
    run(s, 1.2, true)
    expect(s.frame(DT, true, false)).toBe(0)
    expect(run(s, 0.3, true)).toBe(0)
  })
})

describe('the WORK PAD (owner, 2026-12-29: with the pad set down the ship cannot thrust)', () => {
  it('never swings while the ship is held by its pad, nor stood on the pad, and an earlier swing goes at once', () => {
    expect(rearMaySwing(true, true, false)).toBe(true)
    // Back in the cockpit with the pad down: frozen.
    expect(rearMaySwing(true, true, true)).toBe(false)
    // Stood on the pad: on foot, not seated.
    expect(rearMaySwing(false, true, false)).toBe(false)
    // First person.
    expect(rearMaySwing(true, false, false)).toBe(false)
    const s = new RearSwing()
    expect(run(s, 1.2, true, rearMaySwing(true, true, false))).toBe(1)
    // The pad set down while swung: back behind on the next frame, and held there even with back thrust still read as full.
    expect(s.frame(DT, true, rearMaySwing(true, true, true))).toBe(0)
    expect(run(s, 2, true, rearMaySwing(true, true, true))).toBe(0)
  })
})

describe('the camera swung', () => {
  const UP = new Vector3(0, 1, 0)
  const open = (_f: Vector3, _d: Vector3, length: number): number => length
  const frame = (o: Partial<FollowFrame> = {}): FollowFrame => ({ on: true, dt: 1 / 30, shift: [0, 0, 0], up: UP, body: 1.5, zoom: 1, slidesIn: true, free: open, ...o })
  function rig() {
    const cam = new PerspectiveCamera(55, 0.46, CAMERA_NEAR, 6000)
    const eye = new Vector3(3, 1, -2), look = new Quaternion(), f = new FollowCam()
    return { cam, eye, look, f, step: (o: Partial<FollowFrame> = {}) => { f.restore(cam); cam.position.copy(eye); cam.quaternion.copy(look); f.apply(cam, frame(o)) } }
  }
  const fwd = (q: Quaternion): Vector3 => new Vector3(0, 0, -1).applyQuaternion(q)

  it('at 0 it is behind the ship looking ahead, at 1 in front of its nose looking back past it, a little above', () => {
    const r = rig()
    for (let i = 0; i < 30; i++) r.step({ swing: 0 })
    expect(r.cam.position.z).toBeGreaterThan(r.eye.z + 3)
    expect(fwd(r.cam.quaternion).z).toBeLessThan(-0.9)
    for (let i = 0; i < 30; i++) r.step({ swing: 1 })
    // The nose is toward -Z: the camera stands out there and looks back toward +Z.
    expect(r.cam.position.z).toBeLessThan(r.eye.z - 3)
    expect(fwd(r.cam.quaternion).z).toBeGreaterThan(0.9)
    expect(r.cam.position.y).toBeGreaterThan(r.eye.y)
    expect(fwd(r.cam.quaternion).y).toBeLessThan(0)
    // Never rolled: its right stays level.
    expect(Math.abs(new Vector3(1, 0, 0).applyQuaternion(r.cam.quaternion).y)).toBeLessThan(1e-6)
  })

  it('halfway it is out to the side, the same distance off', () => {
    const r = rig()
    for (let i = 0; i < 30; i++) r.step({ swing: 0 })
    const behind = r.cam.position.distanceTo(r.eye)
    for (let i = 0; i < 30; i++) r.step({ swing: 0.5 })
    expect(Math.abs(r.cam.position.x - r.eye.x)).toBeGreaterThan(3)
    expect(r.cam.position.distanceTo(r.eye)).toBeCloseTo(behind, 1)
  })

  it('the keys and the look never see it: your eye\'s own camera comes back to the bit', () => {
    const r = rig()
    for (let i = 0; i < 30; i++) r.step({ swing: 1 })
    r.f.restore(r.cam)
    expect(r.cam.position.toArray()).toEqual(r.eye.toArray())
    expect(r.cam.quaternion.toArray()).toEqual(r.look.toArray())
    expect(r.f.head.toArray()).toEqual(r.look.toArray())
    expect(r.f.pilot.toArray()).toEqual(r.look.toArray())
  })

  it('never through a wall: with a wall ahead of the nose it comes in, as it does behind', () => {
    const r = rig()
    // A wall 2 cells ahead of the eye, all across.
    const wall = (from: Vector3, dir: Vector3, length: number): number => (dir.z >= -0.2 ? length : Math.min(length, Math.max(0, (r.eye.z - 2 - from.z) / dir.z)))
    for (let i = 0; i < 60; i++) r.step({ swing: 1, free: wall })
    expect(r.cam.position.z).toBeGreaterThanOrEqual(r.eye.z - 2 - 1e-6)
  })

  it('looking steeply up while swung, its tilt never takes it past straight down', () => {
    const r = rig()
    r.look.setFromAxisAngle(new Vector3(1, 0, 0), 1.4)
    for (let i = 0; i < 30; i++) r.step({ swing: 1 })
    expect(fwd(r.cam.quaternion).y).toBeGreaterThan(-1 + 1e-3)
    // Its up still points up-ish: not flipped over.
    expect(new Vector3(0, 1, 0).applyQuaternion(r.cam.quaternion).y).toBeGreaterThan(0)
  })
})
