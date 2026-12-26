/**
 * viewTurnUpright.ts - what keeps itself upright in the scene's own space comes round with the view.
 *
 * A change of view (onto a Mossweave face, and back) redraws the world turned at once, and the camera is held back by
 * what is left of the turn so the world comes round on screen (scene/mossTurn.ts, lib/materials/mossWalls.ts
 * viewTurnLeft). A thing placed in the world's own axes comes round with it. A thing that stands upright in the
 * scene's space does not: it is upright for the new view on the frame the view turns, which on screen is a quarter
 * turn in place in one frame (the spawn marker), or a quarter swing round its mark (a label dropped under it: the
 * Black Sun's words crossed 6.42 degrees of sky in a frame, scripts/mossweave-meet-probe.mjs 2026-12-26).
 *
 * Held by the same turn as the camera, such a thing stands on screen as it will when the turn is over, the whole way
 * round, which is also how it stood before: the camera's hold and its own cancel. Display only. Nothing allocated in
 * a frame.
 */

import { Matrix4, Quaternion, Vector3 } from 'three'
import { viewTurnLeft } from '../lib/materials/mossWalls'
import { renderDirection, type ViewAxes } from '../lib/space'

const left = new Quaternion()

/** What is left of the view's turn at `now`, into `out`: no turn at all when none is on. */
export function uprightTurn(now: number, out: Quaternion): Quaternion {
  return viewTurnLeft(now, out) ?? out.identity()
}

/** Turn `o`, which has no turn of its own, by what is left of the view's turn: upright again when it is over. */
export function holdUpright(o: { quaternion: Quaternion }, now: number): void {
  uprightTurn(now, o.quaternion)
}

/**
 * `o` held upright as holdUpright holds it, and `face`, a child of it that faces the camera wherever it looks from (a
 * beacon's star), still facing it whatever turn `o` now has.
 */
export function holdUprightFacing(o: { quaternion: Quaternion }, face: { quaternion: Quaternion }, camera: Quaternion, now: number): void {
  holdUpright(o, now)
  face.quaternion.copy(o.quaternion).invert().multiply(camera)
}

/** `offset`, a place by a mark in the scene's space (a label's drop under it), turned by what is left of the view's turn. */
export function turnedOffset(offset: readonly [number, number, number], now: number, out: Vector3): Vector3 {
  out.set(offset[0], offset[1], offset[2])
  const q = viewTurnLeft(now, left)
  return q ? out.applyQuaternion(q) : out
}

const basis = new Matrix4()
const cols = [new Vector3(), new Vector3(), new Vector3()]

/**
 * The turn that puts what was laid out for the view `laid` where it is in the world under the view `now`: none when
 * they are the same view.
 *
 * The nebula's far levels are worked out off the frame (hooks/useNebulaFar.ts), each cloud laid out along the axes of
 * the view it was asked under. When the view turns, the levels on screen are still the old view's until the new ones
 * arrive: drawn as they were laid, the far cloud stood a quarter turn off from the world for that while, and went back
 * in one frame when they came. Turned by this, a cloud laid for the old view stays where it is in the world.
 */
export function laidTurn(laid: ViewAxes, now: ViewAxes, out: Quaternion): Quaternion {
  // What was drawn along the old view's right, up and out is along these under the view as it now is.
  const was = [laid.right, laid.up, laid.out]
  for (let i = 0; i < 3; i++) { const d = renderDirection(now, was[i].axis); cols[i].set(d[0], d[1], d[2]).multiplyScalar(was[i].dir) }
  return out.setFromRotationMatrix(basis.makeBasis(cols[0], cols[1], cols[2]))
}
