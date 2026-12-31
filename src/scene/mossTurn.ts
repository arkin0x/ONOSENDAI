/**
 * mossTurn.ts - the view comes round onto a Mossweave face, and back (lib/materials/mossWalls.ts viewTurnLeft): the rig
 * (scene/Scene.tsx Rig) works as ever in the view as it now is, and at the end of its frame the camera is held back
 * about the walker's point by what is left of the turn. Before the next frame the rig's own camera is put back, so the
 * orbit controls, the eye and the walk's look never see it, as with a gravity well's roll (scene/wellRoll.ts).
 *
 * Display only. Nothing allocated in a frame.
 */

import { Quaternion, Vector3, type Camera } from 'three'
import { viewTurnLeft, viewTurnShare, viewTurnsBegun } from '../lib/materials/mossWalls'

const kept = { applied: false, pos: new Vector3(), quat: new Quaternion(), turn: -1 }
const scratch = new Quaternion()
const left = new Quaternion()
const off = new Vector3()

/**
 * The eye, too. A face that takes you turns the view, and puts the walker's point on it: from the floor under you to
 * the wall's face, half a block up and half a block toward the wall, in one frame, and the eye with it (0.7 of a block
 * in the frame after the wall took you, where a walk is 0.1: scripts/mossweave-meet-probe.mjs, 2026-12-26; the owner:
 * "i feel like the camera freaks out because of the collision"). So on the first frame of a turn the camera is also
 * held where it was drawn the frame before, and that hold goes with the turn's own ease.
 *
 * The new stance takes two frames to come: on the frame the face takes you the walker is still drawn on the floor (the
 * ground was read before the face took you) with the wall's up, and the eye waits at the walker's feet, 0.875 of a
 * block low; on the next the point is on the face and the eye is back. So the hold is taken on each of a turn's first
 * EYE_HOLD_FRAMES frames, from where the camera was drawn the frame before and how far the walk goes in a frame.
 *
 * `was`: where the camera was drawn at the end of the last frame, in the space of the view it was drawn under
 * (`wasView`). `shift`: how far the scene's origin has moved since (Scene.tsx, a cursor that crossed a cell), in the
 * space of the view as it now is. `seat`: the hold, a move in the space of the view as it now is, for turn `turn`,
 * which the rig has drawn `frames` frames of.
 */
const eye = { valid: false, was: new Vector3(), wasView: new Quaternion(), shift: new Vector3(), seat: new Vector3(), turn: -1, frames: 0 }
/** The frames of a turn the hold is taken on: the one the face takes you in, and the one the new stance is whole in. */
const EYE_HOLD_FRAMES = 2
const carry = new Quaternion()
const from = new Vector3()
/** Further than this from where it was drawn is no step of a walk onto a face: a cut, which is not glided. Render units. */
const EYE_HOLD_MOST = 4

/** The scene is drawn from a new origin this frame, by this much: where the eye was goes with it. */
export function noteEyeShift(x: number, y: number, z: number): void {
  eye.shift.x += x; eye.shift.y += y; eye.shift.z += z
}

/**
 * The scene is drawn from a new middle, everything in it `(x, y, z)` from where it was: the rig's camera and the
 * walker's point go with it, and so does where the eye was drawn, for a turn of the view begun this frame.
 */
export function shiftWithScene(camera: { position: Vector3 }, point: Vector3, x: number, y: number, z: number): void {
  camera.position.x += x; camera.position.y += y; camera.position.z += z
  point.x += x; point.y += y; point.z += z
  noteEyeShift(x, y, z)
}

/** No eye drawn before (a test, a walk begun). */
export function forgetEye(): void {
  eye.valid = false
  eye.turn = -1
  eye.frames = 0
  eye.shift.set(0, 0, 0)
  eye.seat.set(0, 0, 0)
}

/** Put back the rig's own camera: first thing in the rig's frame, before a well's roll is undone. */
export function unturnCamera(camera: Camera): void {
  if (!kept.applied) return
  camera.position.copy(kept.pos)
  camera.quaternion.copy(kept.quat)
  kept.applied = false
}

/**
 * Hold the camera back about `pivot` by what is left of the turn: after a well's roll, before the view from behind.
 * With `view` (the view as it now is) the eye is held too, from where it was drawn the frame before; `walked` is how
 * far the walk goes in this frame, in the scene's space, so the eye goes on at the walk's pace and never stops.
 */
export function turnCamera(camera: Camera, pivot: Vector3, now: number, view?: Quaternion, walked?: Vector3): void {
  const q = viewTurnLeft(now, left)
  if (q) {
    kept.pos.copy(camera.position)
    kept.quat.copy(camera.quaternion)
    kept.applied = true
    off.copy(camera.position).sub(pivot).applyQuaternion(q)
    camera.position.copy(pivot).add(off)
    camera.quaternion.premultiply(q)
    if (view) {
      const begun = viewTurnsBegun()
      if (eye.turn !== begun) { eye.turn = begun; eye.frames = 0; eye.seat.set(0, 0, 0) }
      const share = viewTurnShare(now)
      if (eye.frames < EYE_HOLD_FRAMES && eye.valid && share > 0.5) {
        // From where the camera would stand, held back by the turn alone, to where it was drawn the frame before (as
        // that place is under the view as it now is) and a frame's walk on from there.
        from.copy(eye.was).applyQuaternion(carry.copy(view).invert().multiply(eye.wasView)).add(eye.shift)
        if (walked) from.add(walked)
        eye.seat.copy(from).sub(camera.position)
        if (eye.seat.length() > EYE_HOLD_MOST) eye.seat.set(0, 0, 0)
        else eye.seat.divideScalar(share)
      }
      eye.frames++
      camera.position.addScaledVector(eye.seat, share)
    }
    kept.turn = viewTurnsBegun()
    camera.updateMatrixWorld()
  }
  if (view) {
    eye.was.copy(camera.position)
    eye.wasView.copy(view)
    eye.shift.set(0, 0, 0)
    eye.valid = true
  }
}

/**
 * Which way the walk is to go by while the view comes round (scene/Scene.tsx ScreenAxes, lib/walkEye.ts walkFacing).
 * The camera on screen is held back by what is left of the turn, so at the start of a turn onto a wall it still looks
 * into the wall, which is down now: steered by it, forward was whatever little the look had along the wall, and a look
 * a little down walked you back down the wall into the ground (the owner, 2026-12-26: "walking into a mossweave jumps
 * and jitters 5 or 6 times rapidly until it finally accepts you for the turn"). The walk goes by the rig's own camera,
 * the one in the view as it now is.
 *
 * `own`: that camera, once the rig has drawn a frame of this turn. `wait`: a turn has begun that the rig has not yet
 * drawn a frame of, so no camera is the new view's yet, and the walk goes by the view's own axes for that frame. With
 * no turn on, neither: the camera on screen is the rig's.
 */
export function steerCamera(now: number): { own: Quaternion | null; wait: boolean } {
  if (!viewTurnLeft(now, scratch)) return STEER_NONE
  if (kept.applied && kept.turn === viewTurnsBegun()) { STEER_OWN.own = kept.quat; return STEER_OWN }
  return STEER_WAIT
}
const STEER_NONE = { own: null as Quaternion | null, wait: false }
const STEER_OWN = { own: null as Quaternion | null, wait: false }
const STEER_WAIT = { own: null as Quaternion | null, wait: true }
