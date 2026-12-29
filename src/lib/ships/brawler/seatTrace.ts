/**
 * seatTrace.ts - where a seat's missile is drawn, frame by frame (owner, 2026-12-29: "take a screenshot every 10
 * milliseconds and make sure that the flight of a single missile is correct"): the middle of the dart as the cockpit's
 * pass and the world's draw it (scene/SwarmFx.tsx BODY_VERTEX, the same sums), in the eye's own space, cells. Leaving its
 * tube it is drawn through the cockpit's matrix and its launcher as it pointed when it left (launch.ts seatLeavePoint),
 * handed over to its place in the world between SEAT_LEAVE.from and .to; from there on, the world's place. For the
 * probes and the tests: nothing draws with it.
 */

import { Matrix4, Vector3 } from 'three'
import { BRAWLER_SCALE, launcherMatrix, type LauncherPlace } from './model'
import { SEAT_LEAVE, seatHandOver, seatLeavePoint } from './launch'
import type { TubeMissileShape } from './tubeMissiles'
import { drawnPoint, endOf, pathU, posAt, DEFAULT_TUNING } from '../../swarm/swarmFlight'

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
 * False when it is not drawn (not yet left, or done).
 */
export function seatDrawn(p: Float32Array, at: number, t: number, s: SeatView, out: number[]): boolean {
  const tf = p[at + 7]
  if (!(tf > 0) || t < 0 || t >= endOf(p, at)) return false
  posAt(p, at, t, w)
  v.set(w[0], w[1], w[2]).applyMatrix4(s.view)
  // The world's place, in the cockpit's units (scene/SwarmFx.tsx uNearScale).
  const k = 1 / (BRAWLER_SCALE * s.field)
  out[0] = v.x * k; out[1] = v.y * k; out[2] = v.z * k
  const tube = p[at + 31]
  if (tube > 0.5 && s.shape) {
    const ex = Math.max(0.1, p[at + 24] || DEFAULT_TUNING.exponent)
    drawnPoint(p, at, pathU(t, tf, ex), p[at + 25], q)
    const trav = Math.hypot(q[0] - p[at], q[1] - p[at + 1], q[2] - p[at + 2]) / BRAWLER_SCALE
    if (trav < SEAT_LEAVE.to) {
      // Its middle: the flight's (out) plus the tube's own middle's offset from the tube's straight line in the world,
      // given up as it is handed over (scene/SwarmFx.tsx, the seat's pass).
      seatLeavePoint(s.shape, tube - 1, trav, 0, ZERO, q)
      m.multiplyMatrices(s.rig, launcherMatrix(s.place, p[at + 15] > 0 ? 1 : -1, new Matrix4(), Math.min(1, Math.max(0, p[at + 27]))))
      const ea = new Vector3(q[0], q[1], q[2]).applyMatrix4(m)
      const d = [p[at + 4] - p[at], p[at + 5] - p[at + 1], p[at + 6] - p[at + 2]], dl = Math.hypot(d[0], d[1], d[2]) || 1, r = (trav * BRAWLER_SCALE) / dl
      const sv = new Vector3(p[at] + d[0] * r, p[at + 1] + d[1] * r, p[at + 2] + d[2] * r).applyMatrix4(s.view).multiplyScalar(k)
      const b = 1 - seatHandOver(trav)
      out[0] += (ea.x - sv.x) * b; out[1] += (ea.y - sv.y) * b; out[2] += (ea.z - sv.z) * b
    }
  }
  for (let a = 0; a < 3; a++) out[a] *= BRAWLER_SCALE
  return true
}

/** The eye's space (cells) back into the world's cells, through the view. */
export function eyeToWorld(e: readonly number[], s: SeatView, out: number[]): number[] {
  v.set(e[0] * s.field, e[1] * s.field, e[2] * s.field).applyMatrix4(m.copy(s.view).invert())
  out[0] = v.x; out[1] = v.y; out[2] = v.z
  return out
}
