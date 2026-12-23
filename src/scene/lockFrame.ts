/**
 * lockFrame.ts: where the chest or the door is seen while the Voidsiren is raised in front of it. You keep facing it, and
 * the instrument would hide it, so the picture slides (lib/coverBand.ts: the lens, never the camera) until it stands
 * where the instrument is open: in the arch under its handle on an upright phone, beside it on a wide screen. Nothing
 * slides for one behind you or far out of the picture. Put away, the picture slides back.
 */

import { Vector3, type Object3D, type PerspectiveCamera } from 'three'
import { useVoidsiren } from '../store/useVoidsiren'

interface Rect { left: number; top: number; width: number; height: number }

/** Its middle's place on the screen, for the room the instrument has (voidsiren.css .voidsiren__mark--room): `y` where it
 *  is, `half` its height there, halved. A door is taller than the arch: it stands lower, its top still in the picture. */
export function lockSpot(room: Rect, tall: boolean, y: number, half: number): { x: number; y: number } {
  const low = Math.min(room.height * 0.55, half + 10)
  if (tall) return { x: room.left + room.width * 0.56, y: room.top + Math.max(room.height * 0.155, low) }
  return { x: room.left - Math.min(room.left / 2, room.height * 0.28), y: Math.min(room.top + room.height * 0.65, Math.max(room.top + Math.max(room.height * 0.3, low), y)) }
}

const at = new Vector3(), top = new Vector3(), seenFrom = new Vector3(), tip = new Vector3()
/** Drawn frames it is still known for, after it was last said: none is missed however slowly they come. */
let told = 0
/** Where it stands in the scene, shut, from its foot to its head in the look's own measure; said each frame it is drawn (scene/MelodyLight.tsx). */
export function lockStands(look: Object3D, foot: number, head: number): void {
  look.localToWorld(at.set(0, (foot + head) / 2, 0)); look.localToWorld(top.set(0, head, 0))
  told = 3
}

/** Where it is on the screen now, in CSS pixels, or null: the light behind the instrument is calmer there (VoidsirenLight.tsx). */
let seen: { x: number; y: number } | null = null
export const lockSeen = (): { x: number; y: number } | null => (useVoidsiren.getState().lock ? seen : null)

/** How far the lens is to shift for it, or null: no lock is being played, or it cannot be shown. */
export function lockShift(cam: PerspectiveCamera, size: { width: number; height: number; left: number; top: number }): { x: number; y: number } | null {
  seen = null
  if (!useVoidsiren.getState().lock || told <= 0) return null
  told--
  const room = document.querySelector('.voidsiren__mark--room')?.getBoundingClientRect()
  if (!room || room.width <= 0) return null
  if (seenFrom.copy(at).applyMatrix4(cam.matrixWorldInverse).z >= 0) return null
  seenFrom.applyMatrix4(cam.projectionMatrix)
  const v = cam.view?.enabled ? cam.view : null
  const x = ((seenFrom.x + 1) / 2) * size.width + (v?.offsetX ?? 0), y = ((1 - seenFrom.y) / 2) * size.height + (v?.offsetY ?? 0)
  if (!(Math.abs(x / size.width - 0.5) < 1 && Math.abs(y / size.height - 0.5) < 1)) return null
  seen = { x: ((seenFrom.x + 1) / 2) * size.width + size.left, y: ((1 - seenFrom.y) / 2) * size.height + size.top }
  const half = Math.abs(((1 - tip.copy(top).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix).y) / 2) * size.height + size.top - seen.y)
  const to = lockSpot(room, size.height > size.width, y + size.top, half)
  return { x: x - (to.x - size.left), y: y - (to.y - size.top) }
}
