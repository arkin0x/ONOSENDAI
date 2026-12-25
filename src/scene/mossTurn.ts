/**
 * mossTurn.ts - the view comes round onto a Mossweave face, and back (lib/materials/mossWalls.ts viewTurnLeft): the rig
 * (scene/Scene.tsx Rig) works as ever in the view as it now is, and at the end of its frame the camera is held back
 * about the walker's point by what is left of the turn. Before the next frame the rig's own camera is put back, so the
 * orbit controls, the eye and the walk's look never see it, as with a gravity well's roll (scene/wellRoll.ts).
 *
 * Display only. Nothing allocated in a frame.
 */

import { Quaternion, Vector3, type Camera } from 'three'
import { viewTurnLeft } from '../lib/materials/mossWalls'

const kept = { applied: false, pos: new Vector3(), quat: new Quaternion() }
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
  off.copy(camera.position).sub(pivot).applyQuaternion(q)
  camera.position.copy(pivot).add(off)
  camera.quaternion.premultiply(q)
  camera.updateMatrixWorld()
}
