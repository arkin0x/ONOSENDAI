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
 * drei wraps it), with the rig's eased follow (Scene.tsx FOLLOW_TAU) and its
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
import { followBy, OrbitUndo, POLE_MARGIN, UNDO_MAX_S } from '../../lib/cameraFollow'
import { claimScreenAxes, viewAxes } from '../../lib/space'
import { Quaternion } from 'three'

/** The rig's follow time constant (Scene.tsx FOLLOW_TAU), seconds. */
const FOLLOW_TAU = 0.09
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
    undo.begin()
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

  it('does nothing until begun, and nothing with no turn noted', () => {
    const undo = new OrbitUndo()
    const camera = new Vector3(0, 0, 5)
    undo.begin()
    expect(undo.step(camera, new Vector3(), DT)).toBe(false)
    expect(camera.toArray()).toEqual([0, 0, 5])
  })
})
