/**
 * cameraFollowPole.test.ts - the third-person camera goes with the cursor and
 * never swings to watch it (lib/cameraFollow.ts; arkinox, 2026-12-03):
 *
 *   "the camera doesnt move equally with my cursor movements; the angle of
 *   the camera changes as it stays stationary and follows the cursor [...]
 *   if i am looking toward Y-, which is very useful for placing shards, the
 *   camera often flips 180 suddenly when i move the cursor."
 *
 * Driven through the same OrbitControls the scene uses (three-stdlib, as
 * drei wraps it), with the rig's eased follow (lib/cameraFollow.ts FOLLOW_TAU) and its
 * pole margin. Looking toward Y- (render down in the starting view: the
 * world group carries no rotation, so render +Y is the view's up), the cursor
 * is swept a cell at a time in every direction, under the camera and past
 * it. With the camera following, its turn never changes by a hair and the
 * keys (Scene.tsx ScreenAxes, claimScreenAxes) keep their meanings. With the
 * old rule, the camera standing still and turning to watch, the same sweep
 * swings the view about half a turn: that was the flip.
 */

import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { OrbitControls } from 'three-stdlib'
import { DollyEase, FAR_FOLLOW_TAU, FOLLOW_TAU, followBy, followTau, OrbitUndo, POLE_MARGIN, UNDO_MAX_S, UNDO_MAX_TURN } from '../../lib/cameraFollow'
import { Spherical } from 'three'
import { claimScreenAxes, viewAxes } from '../../lib/space'
import { Quaternion } from 'three'

const DT = 1 / 60

/** A camera and controls as the scene makes them, looking almost straight down at the origin from `height` cells. */
function rig(height = 12, lean = 0.02): { camera: PerspectiveCamera; controls: OrbitControls; follow: Vector3 } {
  const camera = new PerspectiveCamera(55, 1, 0.05, 6000)
  camera.position.set(lean * height, height, lean * height * 0.5)
  const controls = new OrbitControls(camera)
  controls.enableDamping = true
  controls.dampingFactor = 0.12
  controls.minPolarAngle = POLE_MARGIN
  controls.maxPolarAngle = Math.PI - POLE_MARGIN
  controls.enablePan = false
  controls.target.set(0, 0, 0)
  controls.update()
  return { camera, controls, follow: new Vector3() }
}

/** The screen's right and up in render space, as ScreenAxes reads them. */
function basis(camera: PerspectiveCamera): { right: Vector3; up: Vector3; out: Vector3 } {
  camera.updateMatrixWorld()
  const right = new Vector3(), up = new Vector3(), out = new Vector3()
  camera.matrixWorld.extractBasis(right, up, out)
  return { right, up, out }
}

/** A sweep of the cursor, a cell at a time: right, under and past the camera, down (Y-), back, and round. */
const SWEEP: Array<[number, number, number]> = [
  ...Array.from({ length: 6 }, (): [number, number, number] => [1, 0, 0]),
  ...Array.from({ length: 6 }, (): [number, number, number] => [0, 0, 1]),
  ...Array.from({ length: 4 }, (): [number, number, number] => [0, -1, 0]),
  ...Array.from({ length: 12 }, (): [number, number, number] => [-1, 0, 0]),
  ...Array.from({ length: 12 }, (): [number, number, number] => [0, 0, -1]),
  ...Array.from({ length: 6 }, (): [number, number, number] => [1, 0, 1]),
]

/**
 * Drive the sweep: each press moves the cursor a cell, then frames run with
 * the follow point easing onto it (the rig's exponential follow). `follows`:
 * the camera moves with the follow point (now), or stands and re-aims (the
 * old unlocked rule). Calls `each` after every frame.
 */
function sweep(r: ReturnType<typeof rig>, follows: boolean, each: () => void): void {
  const cursor = new Vector3()
  for (const [x, y, z] of SWEEP) {
    cursor.x += x; cursor.y += y; cursor.z += z
    for (let f = 0; f < 6; f++) {
      const k = 1 - Math.exp(-DT / FOLLOW_TAU)
      const dx = (cursor.x - r.follow.x) * k, dy = (cursor.y - r.follow.y) * k, dz = (cursor.z - r.follow.z) * k
      if (follows) followBy(r.camera.position, r.follow, dx, dy, dz)
      else { r.follow.x += dx; r.follow.y += dy; r.follow.z += dz }
      r.controls.target.copy(r.follow)
      r.controls.update()
      each()
    }
  }
}

describe('the camera translates with the cursor, looking toward Y- (arkinox, 2026-12-03)', () => {
  it('looks straight down within the pole margin', () => {
    const { camera, controls } = rig()
    const look = controls.target.clone().sub(camera.position).normalize()
    expect(look.angleTo(new Vector3(0, -1, 0))).toBeLessThan(0.03)
  })

  it('every cursor move moves the camera by the same, smoothly: its angle, distance and turn never change, so no flip', () => {
    const r = rig()
    const start = basis(r.camera)
    const offset0 = r.camera.position.clone().sub(r.controls.target)
    let lastPos = r.camera.position.clone()
    let maxStep = 0
    sweep(r, true, () => {
      const b = basis(r.camera)
      expect(b.right.angleTo(start.right)).toBeLessThan(1e-6)
      expect(b.up.angleTo(start.up)).toBeLessThan(1e-6)
      expect(r.camera.position.clone().sub(r.controls.target).distanceTo(offset0)).toBeLessThan(1e-6)
      maxStep = Math.max(maxStep, r.camera.position.distanceTo(lastPos))
      lastPos = r.camera.position.clone()
    })
    // Eased: no frame carries the whole step at once (a diagonal step is 1.41 cells).
    expect(maxStep).toBeLessThan(0.5)
  })

  it('the keys keep their screen directions all the way (ScreenAxes)', () => {
    const r = rig()
    const axes = viewAxes(new Quaternion())
    const b0 = basis(r.camera)
    const keys0 = claimScreenAxes(b0.right, b0.up, b0.out, axes)
    sweep(r, true, () => {
      const b = basis(r.camera)
      expect(claimScreenAxes(b.right, b.up, b.out, axes)).toEqual(keys0)
    })
  })

  it('the old rule (the camera stands and turns to watch) swings the view about half a turn on the same sweep: the cause', () => {
    const r = rig()
    const start = basis(r.camera)
    let worst = 0
    sweep(r, false, () => { worst = Math.max(worst, basis(r.camera).right.angleTo(start.right)) })
    expect(worst).toBeGreaterThan(Math.PI / 2)
  })
})

describe('OrbitUndo: a second finger a beat late takes back the first finger\'s turn', () => {
  it('eases the line of sight back to where it was before the touch, at the distance it is now, then stops', () => {
    const undo = new OrbitUndo()
    const target = new Vector3(1, 2, 3)
    const camera = new Vector3(1, 2, 13)
    undo.note(camera.clone().sub(target))
    // The first finger turned the camera 30 degrees about the target.
    camera.sub(target).applyAxisAngle(new Vector3(0, 1, 0), Math.PI / 6).add(target)
    // And a pinch has begun pulling it in.
    camera.sub(target).multiplyScalar(0.8).add(target)
    undo.begin(camera.clone().sub(target))
    expect(undo.active).toBe(true)
    let last = camera.clone().sub(target).angleTo(new Vector3(0, 0, 1))
    for (let t = 0; t < UNDO_MAX_S + 0.1; t += DT) {
      undo.step(camera, target, DT)
      const a = camera.clone().sub(target).angleTo(new Vector3(0, 0, 1))
      // Only ever back toward it, and smoothly.
      expect(a).toBeLessThanOrEqual(last + 1e-9)
      expect(last - a).toBeLessThan(0.3)
      last = a
    }
    expect(undo.active).toBe(false)
    expect(last).toBeLessThan(1e-6)
    expect(camera.distanceTo(target)).toBeCloseTo(8, 9)
  })

  /** A camera at `from` turned `yawDeg` about +Y and tipped `pitch` radians up, a frame at a time, tracked; returns the undo begun. */
  const flick = (camera: Vector3, yawDeg: number, pitch: number): OrbitUndo => {
    const undo = new OrbitUndo()
    undo.note(camera.clone())
    const frames = 40
    for (let i = 0; i < frames; i++) {
      camera.applyAxisAngle(new Vector3(0, 1, 0), (yawDeg * Math.PI / 180) / frames)
      const s1 = new Spherical().setFromVector3(camera)
      s1.phi -= pitch / frames
      camera.setFromSpherical(s1)
      undo.track(camera.clone())
    }
    undo.begin(camera.clone())
    return undo
  }

  it('unwinds the way the finger turned, yaw and pitch together: never across the shortest arc, never over the top (review of #1078, 3)', () => {
    const target = new Vector3()
    const camera = new Vector3(0, 4, 10)
    const start = new Spherical().setFromVector3(camera)
    const undo = flick(camera, 80, 0.5)
    const end = new Spherical().setFromVector3(camera)
    expect(undo.active).toBe(true)
    const lo = Math.min(start.phi, end.phi) - 1e-9
    const hi = Math.max(start.phi, end.phi) + 1e-9
    let unwound = 0
    let prev = end
    for (let t = 0; t < UNDO_MAX_S + 0.1; t += DT) {
      undo.step(camera, target, DT)
      const now = new Spherical().setFromVector3(camera)
      // The pitch stays between where it was and where the flick left it.
      expect(now.phi).toBeGreaterThanOrEqual(lo)
      expect(now.phi).toBeLessThanOrEqual(hi)
      // Always back the way it came (the flick turned +theta).
      const d = now.theta - prev.theta
      expect(d).toBeLessThanOrEqual(1e-9)
      unwound -= d
      prev = now
    }
    expect(undo.active).toBe(false)
    expect(unwound).toBeCloseTo(80 * Math.PI / 180, 6)
    expect(camera.clone().normalize().angleTo(new Vector3(0, 4, 10).normalize())).toBeLessThan(1e-6)
    expect(camera.length()).toBeCloseTo(Math.hypot(4, 10), 9)
  })

  it('a flick past UNDO_MAX_TURN (here 200 degrees round, where the short way back is the other way) is a turn the hand meant: it stays', () => {
    expect(UNDO_MAX_TURN).toBeLessThan(Math.PI)
    const camera = new Vector3(0, 4, 10)
    const undo = flick(camera, 200, 0)
    const after = camera.clone()
    expect(undo.active).toBe(false)
    expect(undo.step(camera, new Vector3(), DT)).toBe(false)
    expect(camera.toArray()).toEqual(after.toArray())
  })

  it('does nothing until begun, and nothing with no turn noted', () => {
    const undo = new OrbitUndo()
    const camera = new Vector3(0, 0, 5)
    undo.begin(camera.clone())
    expect(undo.step(camera, new Vector3(), DT)).toBe(false)
    expect(camera.toArray()).toEqual([0, 0, 5])
  })
})

describe('the follow\'s ease grows with the distance (review of #1078, 2)', () => {
  /** Follows a jump of `cells` along x from rest; the largest step in one frame and the time to come within 1% of it. */
  const follow = (cells: number): { worst: number; within: number } => {
    let at = 0
    let worst = 0
    let t = 0
    let within = Infinity
    while (t < 5) {
      const left = cells - at
      const k = 1 - Math.exp(-DT / followTau(Math.abs(left)))
      const step = left * k
      worst = Math.max(worst, Math.abs(step))
      at += step
      t += DT
      if (within === Infinity && Math.abs(cells - at) < cells * 0.01) within = t
    }
    return { worst, within }
  }

  it('a cell or two is as crisp as ever (FOLLOW_TAU)', () => {
    expect(followTau(0)).toBe(FOLLOW_TAU)
    expect(followTau(1)).toBe(FOLLOW_TAU)
    expect(followTau(3)).toBe(FOLLOW_TAU)
    const one = follow(1)
    expect(one.within).toBeLessThan(0.5)
  })

  it('a far jump (a portal, a far tap, under the 300-cell cut) glides: about a second, at most a few percent of the way per frame', () => {
    expect(followTau(250)).toBe(FAR_FOLLOW_TAU)
    const far = follow(250)
    // The old rule took 250 cells in about 0.3 s, near 45 cells in the first frame.
    expect(far.worst).toBeLessThan(250 * 0.04)
    expect(far.within).toBeGreaterThan(1)
    expect(far.within).toBeLessThan(3)
  })

  it('grows smoothly between, and never shrinks as the distance grows; still, the farther, the faster (a glide only ever slows as it comes in)', () => {
    let last = FOLLOW_TAU
    let speed = 0
    for (let c = 0; c <= 300; c += 0.5) {
      const tau = followTau(c)
      expect(tau).toBeGreaterThanOrEqual(last)
      expect(tau - last).toBeLessThan(0.02)
      last = tau
      expect(c / tau).toBeGreaterThanOrEqual(speed)
      speed = c / tau
    }
  })
})

describe('DollyEase: a pinch decided late catches up over a few frames (review of #1078, 4)', () => {
  it('the jump the controls make on the frame the pinch is decided goes in eased; nothing else is touched', () => {
    const e = new DollyEase()
    // Steady, undecided: nothing.
    e.mark(10)
    expect(e.step(10, DT)).toBe(10)
    e.arm()
    e.mark(10)
    // The controls catch up with 15 percent at once.
    let d = e.step(8.5, DT)
    expect(d).toBeGreaterThan(9.5)
    let last = d
    for (let i = 0; i < 60; i++) {
      e.mark(last)
      // The fingers hold still now: the controls leave the distance as drawn.
      d = e.step(last, DT)
      expect(d).toBeLessThanOrEqual(last + 1e-12)
      expect(last - d).toBeLessThan(0.5)
      last = d
    }
    expect(d).toBeCloseTo(8.5, 6)
    expect(e.busy).toBe(false)
  })

  it('disarmed before it moves: nothing owed', () => {
    const e = new DollyEase()
    e.arm()
    e.disarm()
    e.mark(10)
    expect(e.step(8, DT)).toBe(8)
    expect(e.busy).toBe(false)
  })
})
