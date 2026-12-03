/**
 * cameraFollow.ts - how the third-person camera goes with the cursor
 * (arkinox, 2026-12-03):
 *
 *   "i hate how when im moving the cursor or trying to place a shard, the
 *   camera doesnt move equally with my cursor movements; the angle of the
 *   camera changes as it stays stationary and follows the cursor [...] also
 *   i hate how if i am looking toward Y-, which is very useful for placing
 *   shards, the camera often flips 180 suddenly when i move the cursor [...]
 *   every cursor movement should equally (and smoothly) move the camera so it
 *   isnt jarring but so the camera doesnt swing to watch the cursor."
 *
 * The rig (scene/Scene.tsx) eases its follow point onto the cursor. Until
 * now the camera only went with it while "locked"; any orbit, pinch or wheel
 * unlocked it, and from then on the camera stood still and turned to watch
 * the cursor go by. Looking down toward Y-, the camera stands almost straight
 * above what it looks at, so a step of the cursor passed under it and the
 * line of sight swung through the pole: the view spun half a turn and the
 * keys swapped with it (they follow the screen, Scene.tsx ScreenAxes).
 *
 * Now the camera always moves by exactly what the follow point moves
 * (followBy): the same eased step, so the angle and the distance never
 * change and the keys keep their screen directions. The orbit also stops a
 * hair short of the poles (POLE_MARGIN), so the line of sight never lies
 * along the up the controls turn about.
 *
 * OrbitUndo is the two-finger half of the same request: a second finger
 * that lands a beat after the first (lib/viewCamera.ts PanGesture.takeUndo)
 * takes back the turn the first finger's drag made meanwhile, eased.
 */

import { Quaternion, Vector3 } from 'three'

/**
 * How near the orbit may come to looking straight down or straight up, in
 * radians (OrbitControls' minPolarAngle, and PI less its maxPolarAngle).
 * About a third of a degree: looking down onto a placement still looks
 * straight down, and the line of sight never lies along the controls' up,
 * where the way the camera is turned about it is undefined.
 */
export const POLE_MARGIN = 0.006

/** A position in render space, written in place. */
export interface Vec3Like { x: number; y: number; z: number }

/**
 * One frame of the follow: the follow point steps by (dx, dy, dz) toward the
 * cursor, and the camera by exactly the same, so it translates with the
 * cursor and never turns to watch it.
 */
export function followBy(camera: Vec3Like, follow: Vec3Like, dx: number, dy: number, dz: number): void {
  camera.x += dx; camera.y += dy; camera.z += dz
  follow.x += dx; follow.y += dy; follow.z += dz
}

/** The time constant of OrbitUndo's ease back, in seconds. */
export const UNDO_TAU = 0.06
/** OrbitUndo gives up after this long, in seconds, wherever it has got to. */
export const UNDO_MAX_S = 0.4

const scratchQ = new Quaternion()
const identity = new Quaternion()
const dirNow = new Vector3()
const dirTo = new Vector3()

/**
 * Takes back the turn a touch's first finger made before its second landed.
 *
 * `rest` is kept, every frame with no finger on the scene, as the camera's
 * offset from its target (note). When a second finger lands within
 * STAGGER_UNDO_MS, `begin` starts the way back and `step` eases the line of
 * sight back to that direction, frame by frame, at whatever distance the
 * camera is (a pinch under way keeps its zoom).
 */
export class OrbitUndo {
  private rest = new Vector3(0, 0, 1)
  private hasRest = false
  private left = 0

  /** Whether the way back is under way. */
  get active(): boolean {
    return this.left > 0
  }

  /** The camera less its target, while nothing is pressed on the scene. */
  note(camLessTarget: Vec3Like): void {
    if (this.left > 0) return
    const l = Math.hypot(camLessTarget.x, camLessTarget.y, camLessTarget.z)
    if (l < 1e-9) return
    this.rest.set(camLessTarget.x / l, camLessTarget.y / l, camLessTarget.z / l)
    this.hasRest = true
  }

  /** A second finger came in time: start back to the direction last noted. */
  begin(): void {
    if (this.hasRest) this.left = UNDO_MAX_S
  }

  /** Stop where it is (the rig framed the camera itself). */
  cancel(): void {
    this.left = 0
  }

  /**
   * One frame, `dt` seconds: the camera turns about its target back toward
   * the noted direction, its distance kept. Returns whether it moved it.
   */
  step(camera: Vector3, target: Vector3, dt: number): boolean {
    if (this.left <= 0) return false
    this.left = Math.max(0, this.left - Math.max(0, dt))
    dirNow.copy(camera).sub(target)
    const d = dirNow.length()
    if (d < 1e-9) { this.left = 0; return false }
    dirNow.divideScalar(d)
    dirTo.copy(this.rest)
    const angle = dirNow.angleTo(dirTo)
    // Close enough, or out of time: land on it exactly and stop.
    const k = angle < 1e-4 || this.left === 0 ? 1 : 1 - Math.exp(-Math.max(0, dt) / UNDO_TAU)
    scratchQ.setFromUnitVectors(dirNow, dirTo)
    dirNow.applyQuaternion(identity.identity().slerp(scratchQ, k)).normalize()
    camera.copy(target).addScaledVector(dirNow, d)
    if (k === 1) this.left = 0
    return true
  }
}
