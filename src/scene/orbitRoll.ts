/**
 * orbitRoll.ts - the camera turned with a ship held in a parking orbit (store/shipOrbit.ts; owner, RULED 2026-12-31,
 * ruling 3): belly to the core, nose along the lane, or as the player turned it. The rig (scene/Scene.tsx Rig) works as
 * ever, upright, and at the end of its frame the camera is turned in place, about its own eye, to the ship's turn; the
 * third-person camera (scene/followCam.ts) and the ship seen from outside (scene/ships/ShipOutside.tsx, which points
 * where that camera does) follow it. Before the next frame the rig's own camera is put back, as a gravity well's roll is
 * (scene/wellRoll.ts), so the orbit controls and the walk's look never see the turn.
 *
 * A ship that flies (store/shipAttitude.ts) is drawn by its one attitude the whole time it is flown, in an orbit or not
 * (owner, 2026-12-31): the camera is that attitude, nothing levels it. Out of the seat, the picture eases over
 * ORBIT_ROLL_S from the ship's last turn to the rig's upright one (you stand facing the nose laid flat).
 *
 * Display only. Nothing allocated in a frame.
 */

import { Matrix4, Quaternion, Vector3, type Camera } from 'three'
import { ORBIT_ROLL_S } from '../lib/ships/orbit'
import type { ViewAxes } from '../lib/space'
import { orbitShip } from '../store/shipOrbit'
import { shipAtt } from '../store/shipAttitude'

const kept = { applied: false, quat: new Quaternion() }
const target = new Quaternion()
const last = new Quaternion()
const turn = new Quaternion()
const leave = new Quaternion()
const I = new Quaternion()
const inv = new Quaternion()
const f = new Vector3(), u = new Vector3(), r = new Vector3(), b = new Vector3()
const m = new Matrix4()
const shownUp = new Vector3(0, 1, 0)
let was = false
/** Seconds since the orbit let go, while the roll level lasts; -1 for none. */
let leaving = -1

const idx = (a: 'x' | 'y' | 'z'): 0 | 1 | 2 => (a === 'x' ? 0 : a === 'y' ? 1 : 2)
function toRender(v: ArrayLike<number>, axes: ViewAxes, out: Vector3): Vector3 {
  return out.set(v[idx(axes.right.axis)] * axes.right.dir, v[idx(axes.up.axis)] * axes.up.dir, v[idx(axes.out.axis)] * axes.out.dir)
}

/** Put back the rig's own camera: first thing in the rig's frame. */
export function unOrbitCamera(camera: Camera): void {
  if (!kept.applied) return
  camera.quaternion.copy(kept.quat)
  kept.applied = false
}

function apply(camera: Camera, body: Quaternion, q: Quaternion): void {
  kept.quat.copy(camera.quaternion)
  kept.applied = true
  turn.copy(q).multiply(inv.copy(camera.quaternion).invert())
  camera.quaternion.copy(q)
  camera.updateMatrixWorld()
  body.premultiply(turn)
  shownUp.set(0, 1, 0).applyQuaternion(q)
}

/**
 * Turn the camera to the ship held in an orbit (render axes by `axes`), and `body` (the walker's drawn turn) with it,
 * or ease it level after the orbit let go, `dt` seconds on: last thing in the rig's frame before VIEW behind you. True
 * when it turned it.
 */
export function orbitCamera(camera: Camera, axes: ViewAxes, body: Quaternion, dt: number): boolean {
  // A ship that flies is one whole attitude (store/shipAttitude.ts), held in an orbit or not; without one (a test with no
  // seat taken the usual way), the orbit's own turn.
  const att = shipAtt.on
  if (att || orbitShip.held) {
    toRender(att ? shipAtt.nose : orbitShip.nose, axes, f).normalize()
    toRender(att ? shipAtt.up : orbitShip.up, axes, u)
    r.crossVectors(f, u)
    if (r.lengthSq() < 1e-12) return false
    r.normalize()
    u.crossVectors(r, f).normalize()
    target.setFromRotationMatrix(m.makeBasis(r, u, b.copy(f).negate()))
    last.copy(target)
    was = true
    leaving = -1
    apply(camera, body, target)
    return true
  }
  if (was) {
    was = false
    leaving = 0
    leave.copy(last).multiply(inv.copy(camera.quaternion).invert())
  }
  if (leaving < 0) return false
  leaving += Math.max(0, dt)
  const t = Math.min(1, leaving / ORBIT_ROLL_S)
  if (t >= 1) { leaving = -1; return false }
  turn.slerpQuaternions(leave, I, t * t * (3 - 2 * t))
  target.copy(turn).multiply(camera.quaternion)
  apply(camera, body, target)
  return true
}

/** The ship's up as the camera is turned now, render space, into `out`; null when no ship turns it. For VIEW behind you. */
export function orbitUp(out: Vector3): Vector3 | null {
  return kept.applied ? out.copy(shownUp) : null
}
