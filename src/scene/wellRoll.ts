/**
 * wellRoll.ts - the camera follows the walker's up under gravity wells (DECK-0010 §8.12.7): the rig (scene/Scene.tsx
 * Rig) works as ever, upright, and at the end of its frame the camera (and the walker's drawn body) is turned about
 * the walker's point by `turn`, the rotation that carries the world's up onto the walker's. Before the next frame the
 * rig's own camera is put back, so the orbit controls, the eye and the walk's look never see the turn.
 *
 * `turn` is built up frame by frame, each frame's change the shortest arc from the last up to the new one: carried
 * along the way the walker went (walking right round a core never flips it), never measured from the world's up.
 * When the up is home again, what `turn` still holds is a turn about up alone (a heading), which goes into the way
 * the walker looks, and the turn is let go.
 *
 * Display only. Nothing allocated in a frame.
 */

import { Quaternion, Vector3, type Camera } from 'three'
import type { AxisDirection, ViewAxes } from '../lib/space'
import { upOf } from '../lib/walkDown'
import { wellHold, wellView } from '../store/wellHold'

const turn = new Quaternion()
/** Whether `turn` holds anything (it is not the identity). */
let turning = false
const step = new Quaternion()
const lastUp = new Vector3(0, 1, 0)
const nextUp = new Vector3()
const kept = { applied: false, pos: new Vector3(), quat: new Quaternion() }
const off = new Vector3()

/** Put back the rig's own (upright) camera: first thing in the rig's frame. */
export function unrollCamera(camera: Camera): void {
  if (!kept.applied) return
  camera.position.copy(kept.pos)
  camera.quaternion.copy(kept.quat)
  kept.applied = false
}

/**
 * The turn this frame's picture gets (render axes by `axes`), brought up to the walker's up now, or null when no well
 * turns it: the walls behind the walker's eye are asked about the eye as it is drawn (walkEyeRig.ts). Asked again in
 * the same frame it is the same.
 */
export function wellTurn(axes: ViewAxes): Quaternion | null {
  if (!wellView.turned && !turning) return null
  const u = wellView.up
  nextUp.set(
    u[axisIndex(axes.right.axis)] * axes.right.dir,
    u[axisIndex(axes.up.axis)] * axes.up.dir,
    u[axisIndex(axes.out.axis)] * axes.out.dir,
  ).normalize()
  turning = true
  step.setFromUnitVectors(lastUp, nextUp)
  turn.premultiply(step).normalize()
  lastUp.copy(nextUp)
  return turn
}

const WAYS = (['x', 'y', 'z'] as const).map((axis) => [{ axis, dir: 1 }, { axis, dir: -1 }] as const) satisfies ReadonlyArray<readonly AxisDirection[]>

/** The walker's up under gravity wells, as one of cyberspace's six ways: off the face it stands on, else the nearest. Null when no well turns it. */
export function wellUp(): AxisDirection | null {
  if (!wellView.turned || !wellHold.active) return null
  if (wellHold.stand) return upOf(wellHold.stand)
  const u = wellView.up
  const x = Math.abs(u[0]), y = Math.abs(u[1]), z = Math.abs(u[2])
  const i = y >= x && y >= z ? 1 : x >= z ? 0 : 2
  return WAYS[i][u[i] < 0 ? 1 : 0]
}

/**
 * Turn the camera about the walker's point `pivot` to the walker's up (render axes by `axes`), and `body` (the walker's
 * drawn turn) with it: last thing in the rig's frame. `look`, the way the walker looks while walking, takes the
 * heading left when the up is home.
 */
export function rollCamera(camera: Camera, pivot: Vector3, axes: ViewAxes, body: Quaternion, look: Vector3 | null): void {
  if (!wellTurn(axes)) return
  if (!wellView.turned) {
    // Home: the heading left in the turn goes into the look, and the camera stays as turned (upright now).
    if (look) look.applyQuaternion(turn)
    off.copy(camera.position).sub(pivot).applyQuaternion(turn)
    camera.position.copy(pivot).add(off)
    camera.quaternion.premultiply(turn)
    turn.identity()
    turning = false
    lastUp.set(0, 1, 0)
    return
  }
  kept.pos.copy(camera.position)
  kept.quat.copy(camera.quaternion)
  kept.applied = true
  off.copy(camera.position).sub(pivot).applyQuaternion(turn)
  camera.position.copy(pivot).add(off)
  camera.quaternion.premultiply(turn)
  camera.updateMatrixWorld()
  body.premultiply(turn)
}

/** Your up as the camera stands now, render space, into `out`: the screen's own, but under gravity wells. */
export function walkerUp(out: Vector3): Vector3 {
  return turning ? out.copy(lastUp) : out.set(0, 1, 0)
}

/**
 * The walker's up as gravity wells turn the picture this frame (render axes), into `out`: true while a well holds the
 * walker and turns it, false (and `out` untouched) otherwise. What the avatar is lifted along (scene/Avatar.tsx), so
 * its middle is under the eye, which the same turn carries (walkEyeRig.ts): lifted along the walk's six-way down it was
 * beside the eye anywhere off a face's middle (owner, 2027-01-02: "as if the eyes are on the left side of the avatar").
 */
export function walkerUpTurned(out: Vector3): boolean {
  if (!turning || !wellHold.active) return false
  out.copy(lastUp)
  return true
}

function axisIndex(a: 'x' | 'y' | 'z'): 0 | 1 | 2 {
  return a === 'x' ? 0 : a === 'y' ? 1 : 2
}
