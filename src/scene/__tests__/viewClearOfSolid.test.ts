/**
 * viewClearOfSolid.test.ts - VIEW's camera behind you is never inside something solid: a gravity well's core (which it did
 * not know of: looking up on one, it stood 3.4 gibsons under its surface), the ground, a wall at your back. It comes
 * closer, over your head or a shoulder, and goes back by itself; and it always looks where it looks in open air for the
 * same look of yours, so the middle of the picture is what you aim at all the way up.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { FollowCam, type FollowFrame } from '../followCam'
import { FollowRoom } from '../followRoom'
import { CAMERA_NEAR, FOV } from '../camera'
import { FOLLOW_DISTANCE, FOLLOW_ZOOM_MAX, FOLLOW_ZOOM_MIN } from '../../lib/followSettings'
import { CORE_STEPS } from '../../lib/gravityWell/wellRules'
import { wellField } from '../../store/wellHold'
import { openLength } from '../../lib/terrain/raycast'
import type { Position, ViewAxes } from '../../lib/space'

const RAD = Math.PI / 180
const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes
/** Another view of the same place: each screen axis along another of cyberspace's, one of them backwards. */
const TURNED = { right: { axis: 'z', dir: -1 }, up: { axis: 'x', dir: 1 }, out: { axis: 'y', dir: -1 } } as ViewAxes
/** How high the eye is over the core you stand on, gibsons. */
const EYE = 0.875
const SIZES = [['390 wide', 390 / 844], ['1440 wide', 1440 / 900]] as const

afterEach(() => { wellField.clear() })

/** The eye's own camera: looking `yaw` round and `pitch` up from level, with `up` for up. */
function lookOf(up: Vector3, yaw: number, pitch: number): Quaternion {
  return new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), up)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch))
}

/** The four corners of what the near plane shows, render space. */
function nearCorners(cam: PerspectiveCamera): Vector3[] {
  cam.updateProjectionMatrix(); cam.updateMatrixWorld()
  return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => new Vector3(x, y, -1).unproject(cam))
}

/** How far the picture's middle is from where it is in open air for the same look, radians. */
function aimOff(r: Rig): number {
  const open = new Rig((_from, _dir, length) => length, r.cam.aspect, r.zoom)
  open.eye.copy(r.eye); open.look.copy(r.look); open.up.copy(r.up)
  open.step(); open.step({ dt: 1 })
  return new Vector3(0, 0, -1).applyQuaternion(open.cam.quaternion).angleTo(new Vector3(0, 0, -1).applyQuaternion(r.cam.quaternion))
}

/** You are in the picture, low in it, and not over its middle. */
function pastYou(r: Rig, at: string): void {
  const ahead = new Vector3(0, 0, -1).applyQuaternion(r.cam.quaternion), over = new Vector3(0, 1, 0).applyQuaternion(r.cam.quaternion)
  const you = r.eye.clone().sub(r.cam.position), away = you.length()
  const clear = you.angleTo(ahead) - Math.asin(Math.min(1, 0.5 / away))
  expect(you.dot(over), at).toBeLessThan(0)
  expect(clear, `${at}: how far your edge is from the middle`).toBeGreaterThan(0)
  expect(clear, `${at}: how far your edge is from the middle`).toBeLessThan((FOV / 2) * RAD)
}

type Free = FollowFrame['free']
class Rig {
  readonly cam: PerspectiveCamera
  readonly f = new FollowCam()
  readonly eye = new Vector3()
  readonly look = new Quaternion()
  up = new Vector3(0, 1, 0)
  constructor(readonly free: Free, aspect: number, readonly zoom = 1) { this.cam = new PerspectiveCamera(FOV, aspect, CAMERA_NEAR, 6000) }
  step(o: Partial<FollowFrame> = {}): void {
    this.f.restore(this.cam)
    this.cam.position.copy(this.eye); this.cam.quaternion.copy(this.look)
    this.f.apply(this.cam, { on: true, dt: 1 / 30, shift: [0, 0, 0], up: this.up, body: 0.5, zoom: this.zoom, slidesIn: false, free: this.free, ...o })
    this.cam.near = this.f.near
  }
}

/** You, standing on a core of `cores` with `up` for up: the core's centre in render space, and the rig. */
function onCore(cores: number, up: Vector3, aspect: number, zoom = 1, axes = AXES): { centre: Vector3; r: Rig } {
  wellField.clear()
  // The well sits at whole gibsons; you stand where `up` says, and your cursor's gibson is the one you are in.
  const C = { x: (1n << 60n) + 2000n, y: (1n << 61n) + 2000n, z: (1n << 62n) + 2000n }
  const away = up.clone().multiplyScalar(cores + EYE)
  const cs = { x: 0, y: 0, z: 0 }
  cs[axes.right.axis] = away.x * axes.right.dir; cs[axes.up.axis] = away.y * axes.up.dir; cs[axes.out.axis] = away.z * axes.out.dir
  const cell = { x: Math.round(cs.x), y: Math.round(cs.y), z: Math.round(cs.z) }
  const cursor: Position = { x: C.x + BigInt(cell.x), y: C.y + BigInt(cell.y), z: C.z + BigInt(cell.z) }
  wellField.set([{ key: `w${cores}`, at: C, plane: 0, cores, strength: 1, instant: true }], 5000)
  const gibson = new Vector3(3, -2, 5)
  const render = (v: { x: number; y: number; z: number }): Vector3 => new Vector3(v[axes.right.axis] * axes.right.dir, v[axes.up.axis] * axes.up.dir, v[axes.out.axis] * axes.out.dir)
  const room = new FollowRoom()
  room.frame(axes, 0, cursor, [gibson.x, gibson.y, gibson.z])
  const r = new Rig(room.free, aspect, zoom)
  r.eye.copy(gibson).add(render({ x: cs.x - cell.x, y: cs.y - cell.y, z: cs.z - cell.z }))
  r.up = up.clone()
  return { centre: gibson.clone().sub(render(cell)), r }
}

const STANDS: Array<[string, Vector3]> = [
  ['on top', new Vector3(0, 1, 0)], ['on its side', new Vector3(1, 0, 0)], ['on its far side', new Vector3(0, 0, -1)],
  ['underneath, upside down', new Vector3(0, -1, 0)], ['on a slant below', new Vector3(0.6, -0.48, 0.64)],
]

describe('VIEW on a gravity well\'s core', () => {
  for (const cores of CORE_STEPS) for (const [where, up] of STANDS) {
    it(`${cores} cores, ${where}: outside the ball on every frame, whichever way you look, looking where you look, past you`, () => {
      for (const [size, aspect] of SIZES) for (const zoom of [FOLLOW_ZOOM_MIN, 1, FOLLOW_ZOOM_MAX]) for (const pitch of [-85, -45, -10, 0, 15, 30, 50, 70, 89]) for (const yaw of [0, 2]) {
        const { centre, r } = onCore(cores, up, aspect, zoom)
        r.look.copy(lookOf(up, yaw, pitch * RAD))
        const at = `${size}, zoom ${zoom}, looking ${pitch} up, ${yaw} round`
        for (let i = 0; i < 24; i++) {
          r.step()
          for (const p of nearCorners(r.cam)) expect(p.distanceTo(centre), `${at}, frame ${i}`).toBeGreaterThan(cores + 0.1)
        }
        expect(r.f.applied, at).toBe(true)
        // Nothing is cut away to see you: there is always room round a ball.
        expect(r.f.near, at).toBe(CAMERA_NEAR)
        expect(aimOff(r), at).toBeLessThan(1e-6)
        if (pitch >= 70) pastYou(r, at)
      }
    })
  }

  it('is the same in another view of the same place, whose axes are turned', () => {
    for (const [, up] of STANDS) for (const pitch of [0, 50, 89]) {
      const { centre, r } = onCore(4, up, 0.46, 1, TURNED)
      r.look.copy(lookOf(up, 1, pitch * RAD))
      for (let i = 0; i < 24; i++) r.step()
      for (const p of nearCorners(r.cam)) expect(p.distanceTo(centre)).toBeGreaterThan(4.1)
    }
  })

  it('behind you and a bit above by your own up, upside down as on top', () => {
    for (const [where, up] of STANDS) {
      const { r } = onCore(16, up, 0.46)
      r.look.copy(lookOf(up, 0.7, 0))
      for (let i = 0; i < 40; i++) r.step()
      const from = r.cam.position.clone().sub(r.eye)
      const ahead = new Vector3(0, 0, -1).applyQuaternion(r.look)
      expect(from.dot(up), where).toBeGreaterThan(0.5)
      expect(from.dot(ahead), where).toBeLessThan(-4)
    }
  })

  for (const cores of CORE_STEPS) it(`${cores} cores: every look from level to straight up and back, evenly, and home again`, () => {
    const up = new Vector3(0.6, -0.48, 0.64)
    const { centre, r } = onCore(cores, up, 0.46)
    sweep(r, up, (p) => p.distanceTo(centre) - cores)
  })
})

/**
 * The look goes from level to straight up and back at half a degree a frame: the picture looks where you look on every
 * frame, nothing of it is under the surface (`over`), and the camera moves by small, even steps, near to far as far to near.
 */
function sweep(r: Rig, up: Vector3, over: (p: Vector3) => number): void {
  r.look.copy(lookOf(up, 0, 0))
  for (let i = 0; i < 60; i++) r.step()
  const home = r.cam.position.clone(), was = home.clone(), move = new Vector3(), lastMove = new Vector3()
  const open = new Rig((_from, _dir, length) => length, r.cam.aspect)
  open.eye.copy(r.eye); open.up.copy(up)
  open.look.copy(r.look)
  for (let i = 0; i < 60; i++) open.step()
  const frames = 178
  for (let i = 1; i <= 2 * frames; i++) {
    const deg = (i <= frames ? i : 2 * frames - i) / 2
    r.look.copy(lookOf(up, 0, deg * RAD)); open.look.copy(r.look)
    r.step(); open.step()
    const at = `looking ${deg} up, on the way ${i <= frames ? 'up' : 'down'}`
    expect(r.cam.quaternion.angleTo(open.cam.quaternion), at).toBeLessThan(1e-6)
    for (const p of nearCorners(r.cam)) expect(over(p), at).toBeGreaterThan(0.05)
    move.copy(r.cam.position).sub(was)
    expect(move.length(), at).toBeLessThan(0.28)
    if (i > 1) expect(move.distanceTo(lastMove), at).toBeLessThan(0.14)
    if (deg >= 65) pastYou(r, at)
    was.copy(r.cam.position); lastMove.copy(move)
  }
  for (let i = 0; i < 120; i++) r.step()
  expect(r.cam.position.distanceTo(home)).toBeLessThan(1e-3)
}

describe('a ship on a core', () => {
  it('keeps its own rule: with no room behind, into the seat, and never into the ball', () => {
    for (const cores of [1, 32]) {
      const up = new Vector3(0, -1, 0)
      const { centre, r } = onCore(cores, up, 0.46)
      r.look.copy(lookOf(up, 0, 85 * RAD))
      for (let i = 0; i < 40; i++) {
        r.step({ slidesIn: true, body: 1.8 })
        expect(r.cam.position.distanceTo(centre)).toBeGreaterThan(cores + 0.1)
      }
      expect(r.f.applied).toBe(false)
      r.look.copy(lookOf(up, 0, 0))
      for (let i = 0; i < 90; i++) r.step({ slidesIn: true, body: 1.8 })
      expect(r.f.distance).toBeGreaterThan(5)
    }
  })
})

/** Room as the field's blocks give it, for a world told by `solid`, cells whole numbers from 0. */
const blocks = (solid: (i: number, j: number, k: number) => boolean): Free => (from, dir, length, right, up) => {
  let best = length
  for (let n = 0; n < 5; n++) {
    const e = dir.clone().multiplyScalar(length)
    if (n > 0) e.addScaledVector(right, n & 1 ? 0.22 : -0.22).addScaledVector(up, n & 2 ? 0.22 : -0.22)
    best = Math.min(best, openLength(from.x - 0.5, from.y - 0.5, from.z - 0.5, e.x, e.y, e.z, best, solid))
  }
  return best
}
const at = (solid: (i: number, j: number, k: number) => boolean, p: Vector3): boolean => solid(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))
const ground = (_i: number, j: number): boolean => j < 0

describe('VIEW among blocks', () => {
  it('every look from level to straight up on flat ground and back, evenly, and home again', () => {
    const r = new Rig(blocks(ground), 0.46)
    r.eye.set(0.5, EYE, 0.5)
    sweep(r, r.up, (p) => p.y)
    expect(r.f.near).toBe(CAMERA_NEAR)
  })

  it('with a wall at your back it comes close over you, a low roof or not, never in either, and backs out by itself', () => {
    for (const roof of [Infinity, 2]) for (const pitch of [-60, -20, 0, 20, 40, 60, 85]) {
      let there = true
      const solid = (_i: number, j: number, k: number): boolean => j < 0 || j >= roof || (there && k >= 1)
      const r = new Rig(blocks(solid), 0.46)
      r.eye.set(0.5, EYE, 0.5)
      r.look.copy(lookOf(r.up, 0, pitch * RAD))
      const what = `roof ${roof}, looking ${pitch} up`
      for (let i = 0; i < 40; i++) {
        r.step()
        expect(at(solid, r.cam.position), `${what}, frame ${i}`).toBe(false)
      }
      expect(r.f.applied, what).toBe(true)
      expect(r.f.near, what).toBe(CAMERA_NEAR)
      expect(aimOff(r), what).toBeLessThan(roof === 2 ? 0.2 : 1e-6)
      there = false
      for (let i = 0; i < 150; i++) { r.step(); expect(at(solid, r.cam.position), what).toBe(false) }
      if (pitch === 0 || pitch === -20) expect(r.f.distance, what).toBeGreaterThan(roof === 2 ? 2.5 : FOLLOW_DISTANCE * 0.95)
    }
  })

  it('in a hole one block wide and two high it is over you, in the hole', () => {
    const solid = (i: number, j: number, k: number): boolean => i !== 0 || j < 0 || j > 1 || k !== 0
    for (let pitch = -85; pitch <= 85; pitch += 5) {
      const r = new Rig(blocks(solid), 0.46)
      r.eye.set(0.5, EYE, 0.5)
      r.look.copy(lookOf(r.up, 0, pitch * RAD))
      for (let i = 0; i < 40; i++) { r.step(); expect(at(solid, r.cam.position), `looking ${pitch} up`).toBe(false) }
      expect(r.f.applied).toBe(true)
      expect(r.f.near).toBe(CAMERA_NEAR)
    }
  })
})
