/**
 * mossTurn.ts - the view comes round onto a Mossweave face, and back (lib/materials/mossWalls.ts viewTurnLeft): the rig
 * (scene/Scene.tsx Rig) works as ever in the view as it now is, and at the end of its frame the camera is held back
 * about the walker's point by what is left of the turn. Before the next frame the rig's own camera is put back, so the
 * orbit controls, the eye and the walk's look never see it, as with a gravity well's roll (scene/wellRoll.ts).
 *
 * Display only. Nothing allocated in a frame.
 */

import { Quaternion, Vector3, type Camera } from 'three'
import { viewTurnLeft, viewTurnsBegun } from '../lib/materials/mossWalls'

const kept = { applied: false, pos: new Vector3(), quat: new Quaternion(), turn: -1 }
const scratch = new Quaternion()
const left = new Quaternion()
const off = new Vector3()

/** Put back the rig's own camera: first thing in the rig's frame, before a well's roll is undone. */
export function unturnCamera(camera: Camera): void {
  if (!kept.applied) return
  camera.position.copy(kept.pos)
  camera.quaternion.copy(kept.quat)
  kept.applied = false
}

/** Hold the camera back about `pivot` by what is left of the turn: after a well's roll, before the view from behind. */
export function turnCamera(camera: Camera, pivot: Vector3, now: number): void {
  const q = viewTurnLeft(now, left)
  if (!q) return
  kept.pos.copy(camera.position)
  kept.quat.copy(camera.quaternion)
  kept.applied = true
  kept.turn = viewTurnsBegun()
  off.copy(camera.position).sub(pivot).applyQuaternion(q)
  camera.position.copy(pivot).add(off)
  camera.quaternion.premultiply(q)
  camera.updateMatrixWorld()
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
