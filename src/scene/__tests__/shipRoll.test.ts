/**
 * shipRoll.test.ts - the view swinging with a ship a well turns (scene/shipRoll.ts): the nose drawn is the nose
 * turned, over the top too, it never jumps, and levelling a roll never turns the ship.
 */
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { ShipRoll, handOf } from '../shipRoll'
import type { ViewAxes } from '../../lib/space'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const PIVOT = new Vector3(0, 0, 0)

/** The rig's frame: the look, the upright camera on it, then the roll. */
function rig() {
  const roll = new ShipRoll(), cam = new PerspectiveCamera(), along = new Vector3(0, 0, 1), body = new Quaternion()
  return {
    roll, cam, along,
    frame(by: Quaternion | null, dt = 1 / 60, out = false, axes = AXES) {
      roll.restore(cam)
      roll.step(along, by, axes, dt, out)
      cam.position.copy(along)
      cam.up.set(0, 1, 0)
      cam.lookAt(0, 0, 0)
      roll.apply(cam, PIVOT, body)
      return new Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
    },
  }
}
const about = (x: number, y: number, z: number, deg: number): Quaternion => new Quaternion().setFromAxisAngle(new Vector3(x, y, z).normalize(), (deg * Math.PI) / 180)

describe('ShipRoll', () => {
  it('nothing turned: the camera is the rig\'s own to the bit', () => {
    const r = rig()
    r.along.set(0.3, 0.2, 0.9).normalize()
    const was = r.along.clone()
    r.frame(null)
    expect(r.along.equals(was)).toBe(true)
    expect(r.roll.held).toBe(false)
  })

  it('a level turn is a plain turn of the head, with no roll kept', () => {
    const r = rig()
    for (let i = 0; i < 90; i++) r.frame(about(0, 1, 0, 1))
    expect(r.along.x).toBeCloseTo(1, 6)
    expect(r.roll.held).toBe(false)
  })

  it('goes right over the top with the nose where it was turned to and no jump between frames', () => {
    const r = rig(), nose = new Vector3(0, 0, -1), was = new Quaternion()
    r.frame(null); was.copy(r.cam.quaternion)
    for (let i = 0; i < 200; i++) {
      const q = about(1, 0.2, 0.1, 1)
      nose.applyQuaternion(q)
      expect(r.frame(q).distanceTo(nose)).toBeLessThan(1e-6)
      expect((was.angleTo(r.cam.quaternion) * 180) / Math.PI).toBeLessThan(2.2)
      was.copy(r.cam.quaternion)
    }
  })

  it('levels about the nose alone, gently, and is the rig\'s own camera again', () => {
    const r = rig()
    let nose = new Vector3()
    for (let i = 0; i < 60; i++) nose = r.frame(about(0.4, 0.6, 1, 1))
    expect(r.roll.held).toBe(true)
    const was = r.cam.quaternion.clone()
    let n = 0
    for (; n < 600 && r.roll.held; n++) {
      expect(r.frame(null).distanceTo(nose)).toBeLessThan(1e-6)
      expect((was.angleTo(r.cam.quaternion) * 180) / Math.PI).toBeLessThan(0.9)
      was.copy(r.cam.quaternion)
    }
    expect(r.roll.held).toBe(false)
    expect(n).toBeGreaterThan(60)
  })

  it('left upside down, comes upright', () => {
    const r = rig()
    for (let i = 0; i < 170; i++) r.frame(about(1, 0.05, 0, 1))
    for (let i = 0; i < 900 && r.roll.held; i++) r.frame(null)
    expect(r.roll.held).toBe(false)
  })

  it('the pilot turns while it is rolled, on the screen as ever: no jump', () => {
    const r = rig()
    for (let i = 0; i < 60; i++) r.frame(about(0, 0, 1, 1))
    const was = r.cam.quaternion.clone()
    r.along.applyQuaternion(about(0, 1, 0, 1))
    r.frame(null)
    expect((was.angleTo(r.cam.quaternion) * 180) / Math.PI).toBeLessThan(2.2)
  })

  it('a turn in cyberspace is the same turn in a view that looks along another axis', () => {
    const side: ViewAxes = { right: { axis: 'z', dir: -1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'x', dir: 1 } }
    expect(handOf(AXES)).toBe(1)
    expect(handOf(side)).toBe(1)
    expect(handOf({ ...AXES, right: { axis: 'x', dir: -1 } })).toBe(-1)
    // Facing -x in that view. A quarter turn about +y takes -x to +z, which is that view's left.
    const r = rig()
    for (let i = 0; i < 90; i++) r.frame(about(0, 1, 0, 1), 1 / 60, false, side)
    expect(-r.along.x).toBeCloseTo(-1, 6)
  })
})
