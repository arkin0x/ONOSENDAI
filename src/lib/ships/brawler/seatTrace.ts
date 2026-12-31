/**
 * seatTrace.ts - where a seat's missile is drawn, frame by frame (owner, 2026-12-29: "take a screenshot every 10
 * milliseconds and make sure that the flight of a single missile is correct"): the middle of the dart as the cockpit's
 * pass and the world's draw it (scene/SwarmFx.tsx BODY_VERTEX, the same sums), in the eye's own space, cells: since round
 * 9 every missile starts at its tube's mouth as drawn (launch.ts drawnMouth), so both draw it at its place in the
 * world from its first frame. For the probes and the tests: nothing draws with it.
 */

import { Matrix4, Vector3 } from 'three'
import type { LauncherPlace } from './model'
import type { TubeMissileShape } from './tubeMissiles'
import { endOf, posAt } from '../../swarm/swarmFlight'

/** What the drawing knows besides the path: the cockpit's matrix, the seat's placement, the tubes, the world's view. */
export interface SeatView {
  /** The cockpit's matrix (look/cockpitSway.ts), ship units to the eye's (cockpit units). */
  rig: Matrix4
  place: LauncherPlace | null
  shape: TubeMissileShape | null
  /** Cells to the eye's space in the scene's units (the camera's view times the field's matrix). */
  view: Matrix4
  /** The scene's units a cell (the field's scale). */
  field: number
}

const m = new Matrix4(), v = new Vector3(), q = [0, 0, 0], w = [0, 0, 0], ZERO = [0, 0, 0] as const

/**
 * The missile in slot `at` of `p`, `t` s after it left, as drawn: its middle in the eye's space, cells, into `out`.
 * False when it is not drawn (not yet left, or done). `pt`: another point of the dart than its middle (its own frame,
 * lib/swarm/dartShape.ts, +Z ahead: its nose [0, 0, DART_NOSE]), along its way.
 */
export function seatDrawn(p: Float32Array, at: number, t: number, s: SeatView, out: number[], pt: readonly number[] = ZERO): boolean {
  const tf = p[at + 7]
  if (!(tf > 0) || t < 0 || t >= endOf(p, at)) return false
  posAt(p, at, t, w)
  if (pt[2] !== 0) {
    // Its way now: from a moment before.
    posAt(p, at, Math.max(0, t - 0.002), q)
    let dx = w[0] - q[0], dy = w[1] - q[1], dz = w[2] - q[2], l = Math.hypot(dx, dy, dz)
    if (!(l > 1e-9)) { dx = p[at + 4] - p[at]; dy = p[at + 5] - p[at + 1]; dz = p[at + 6] - p[at + 2]; l = Math.hypot(dx, dy, dz) || 1 }
    w[0] += (pt[2] * dx) / l; w[1] += (pt[2] * dy) / l; w[2] += (pt[2] * dz) / l
  }
  v.set(w[0], w[1], w[2]).applyMatrix4(s.view)
  out[0] = v.x / s.field; out[1] = v.y / s.field; out[2] = v.z / s.field
  return true
}

/** The eye's space (cells) back into the world's cells, through the view. */
export function eyeToWorld(e: readonly number[], s: SeatView, out: number[]): number[] {
  v.set(e[0] * s.field, e[1] * s.field, e[2] * s.field).applyMatrix4(m.copy(s.view).invert())
  out[0] = v.x; out[1] = v.y; out[2] = v.z
  return out
}
