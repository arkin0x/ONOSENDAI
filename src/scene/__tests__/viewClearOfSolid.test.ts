/**
 * viewClearOfSolid.test.ts - VIEW's camera behind you is never inside what holds you up: a gravity well's core (which it
 * did not know of: looking up on one, it stood 3.4 gibsons under its surface) and the ground. It slides in along it and
 * looks past you, and always where it looks in open air for the same look of yours, so the middle of the picture is what
 * you aim at all the way up. Walls, ceilings and the rest are cut away as they were (owner, 2026-12-21), to the number.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { FollowCam, type FollowFrame } from '../followCam'
import { FollowRoom } from '../followRoom'
import { CAMERA_NEAR, FOV } from '../camera'
import { FOLLOW_ZOOM_MAX, FOLLOW_ZOOM_MIN } from '../../lib/followSettings'
import { CORE_STEPS } from '../../lib/gravityWell/wellRules'
import { wellField } from '../../store/wellHold'
import type { Position, ViewAxes } from '../../lib/space'
import { roomIn, viewWalk, walled, type Solid } from './viewWalk'
import asOnV2 from './viewWalk.v2.json'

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
  const air = new Rig(open, undefined, r.cam.aspect, r.zoom)
  air.eye.copy(r.eye); air.look.copy(r.look); air.up.copy(r.up)
  air.step(); air.step({ dt: 1 })
  return new Vector3(0, 0, -1).applyQuaternion(air.cam.quaternion).angleTo(new Vector3(0, 0, -1).applyQuaternion(r.cam.quaternion))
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
type Ground = FollowFrame['ground']
const open: Free = (_from, _dir, length) => length
class Rig {
  readonly cam: PerspectiveCamera
  readonly f = new FollowCam()
  readonly eye = new Vector3()
  readonly look = new Quaternion()
  up = new Vector3(0, 1, 0)
  constructor(readonly free: Free, readonly ground: Ground, aspect: number, readonly zoom = 1) { this.cam = new PerspectiveCamera(FOV, aspect, CAMERA_NEAR, 6000) }
  step(o: Partial<FollowFrame> = {}): void {
    this.f.restore(this.cam)
    this.cam.position.copy(this.eye); this.cam.quaternion.copy(this.look)
    this.f.apply(this.cam, { on: true, dt: 1 / 30, shift: [0, 0, 0], up: this.up, body: 0.5, zoom: this.zoom, slidesIn: false, free: this.free, ground: this.ground, ...o })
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
  const r = new Rig(room.free, room.ground, aspect, zoom)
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
  const air = new Rig(open, undefined, r.cam.aspect)
  air.eye.copy(r.eye); air.up.copy(up)
  air.look.copy(r.look)
  for (let i = 0; i < 60; i++) air.step()
  const frames = 178
  for (let i = 1; i <= 2 * frames; i++) {
    const deg = (i <= frames ? i : 2 * frames - i) / 2
    r.look.copy(lookOf(up, 0, deg * RAD)); air.look.copy(r.look)
    r.step(); air.step()
    const at = `looking ${deg} up, on the way ${i <= frames ? 'up' : 'down'}`
    expect(r.cam.quaternion.angleTo(air.cam.quaternion), at).toBeLessThan(1e-6)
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

/** What holds you up in a world of blocks (followRoom.ts ground): those wholly under your feet, or under them before a jump. */
const groundIn = (solid: Solid): NonNullable<Ground> => (from, dir, length, right, up, eye, stand, air) =>
  roomIn((i, j, k) => new Vector3(i + 0.5, j + 0.5, k + 0.5).sub(eye).dot(stand) < -0.75 - air && solid(i, j, k))(from, dir, length, right, up)
const inside = (solid: Solid, p: Vector3): boolean => solid(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))
const flat: Solid = (_i, j) => j < 0
/** A world of blocks, you in the middle of the cell at the origin. */
function among(solid: Solid, zoom = 1): Rig {
  const r = new Rig(roomIn(solid), groundIn(solid), 390 / 844, zoom)
  r.eye.set(0.5, EYE, 0.5)
  return r
}

describe('VIEW on the ground', () => {
  it('every look from level to straight up and back, evenly, and home again', () => {
    const r = among(flat)
    sweep(r, r.up, (p) => p.y)
    expect(r.f.near).toBe(CAMERA_NEAR)
  })

  it('the same with a wall right at your back: the wall cut away, you in the picture', () => {
    const solid: Solid = (_i, j, k) => j < 0 || (k >= 1 && j < 4)
    for (const roof of [solid, (i: number, j: number, k: number) => solid(i, j, k) || j > 2]) {
      const r = among(roof)
      for (let i = 0; i < 60; i++) r.step()
      expect(r.f.distance).toBeCloseTo(1.9, 5)
      for (let deg = 0; deg <= 89; deg += 0.5) {
        r.look.copy(lookOf(r.up, 0, deg * RAD)); r.step()
        const what = `looking ${deg} up`
        if (roof === solid) expect(aimOff(r), what).toBeLessThan(0.05)
        for (const p of nearCorners(r.cam)) expect(p.y, what).toBeGreaterThan(0)
        // Whatever part of the wall is before the camera is not drawn, and all of you is.
        const ahead = new Vector3(0, 0, -1).applyQuaternion(r.cam.quaternion)
        const depth = r.eye.clone().sub(r.cam.position).dot(ahead)
        expect(r.f.near, what).toBeLessThanOrEqual(Math.max(CAMERA_NEAR, depth - 0.4))
        if (inside(roof, r.cam.position)) expect(r.f.near, what).toBeGreaterThanOrEqual(Math.max(CAMERA_NEAR, depth - 0.75))
        if (deg >= 65) pastYou(r, what)
      }
    }
  })

  it('a jump beside a wall does not make the wall your ground, VIEW open before the jump or opened in it', () => {
    const low: Solid = (_i, j, k) => j < 0 || (k >= 1 && j < 1)
    for (const opened of [0, 6]) {
      const now = among(low), v2 = among(low)
      for (const r of [now, v2]) {
        r.look.copy(lookOf(r.up, 0, 30 * RAD))
        const o = r === v2 ? { ground: undefined } : {}
        for (let i = 0; i < 60; i++) r.step({ on: opened === 0, ...o })
        for (let i = 1; i <= 12; i++) { r.eye.y = EYE + 0.1 * i; r.step({ on: i >= opened, falling: true, ...o }) }
      }
      expect(now.f.applied).toBe(true)
      expect(now.cam.position.toArray()).toEqual(v2.cam.position.toArray())
    }
  })
})

describe('VIEW among walls', () => {
  it('is as it was on v2, to the number, on the same walk', () => {
    let n = 0, cut = 0
    viewWalk(() => new FollowCam(), 25, { ground: groundIn(walled) }, (frame, cam, near) => {
      if (frame % 5 !== 0) return
      const [at, position, turn, plane] = asOnV2[n++] as [number, number[], number[], number]
      expect(at).toBe(frame)
      cam.position.toArray().forEach((v, i) => expect(Math.abs(v - position[i]), `frame ${frame}`).toBeLessThan(1e-9))
      cam.quaternion.toArray().forEach((v, i) => expect(Math.abs((v as number) - turn[i]), `frame ${frame}`).toBeLessThan(1e-9))
      expect(Math.abs(near - plane), `frame ${frame}`).toBeLessThan(1e-9)
      if (near > CAMERA_NEAR) cut++
    })
    expect(n).toBe(asOnV2.length)
    // It is a walk with walls at your back.
    expect(cut).toBeGreaterThan(40)
  })

  it('looking as far up as you like it is never in the ground, and you are in the picture', () => {
    viewWalk(() => new FollowCam(), 88, { ground: groundIn(walled) }, (frame, cam, _near, eye) => {
      expect(cam.position.y, `frame ${frame}`).toBeGreaterThan(0)
      if (frame % 150 < 20) return
      const you = eye.clone().sub(cam.position), ahead = new Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
      expect(you.angleTo(ahead) - Math.asin(Math.min(1, 0.5 / you.length())), `frame ${frame}`).toBeLessThan((FOV / 2) * RAD)
    })
  })
})
