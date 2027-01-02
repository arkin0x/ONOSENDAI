/**
 * tubeDriver.ts - a steady pilot for the glass tubes (lib/track/glassTubes.ts), for the tests and the pictures: it
 * steers the way a player holds a line in a tube, toward where the surface under it faces the track's up (the floor
 * inside, the crown riding the skin), gently, never past the Hornet's own turn. No steering on a lip. Plain numbers.
 */

import type { Course } from './course'
import { frameAt, freshFrame, freshSurf, surfAt } from './surface'
import type { Rider } from './follow'

const fr = freshFrame()
const a = freshSurf(), b = freshSurf()

/** Radians a second the pilot turns at most. */
export const DRIVE_YAW = 1.6

/** The yaw rate (radians a second, positive to your right) that holds `r` to its upright line on the glass. */
export function tubeYaw(c: Course, r: Rider): number {
  if (r.mode !== 'road' || (r.face !== 'top' && r.face !== 'under')) return 0
  const pl = c.placed[r.piece]
  const s = Math.max(0, Math.min(pl.L, r.s))
  const U = frameAt(pl, s, fr).U
  const up = (w: number, o: typeof a): number => { surfAt(pl, r.face, s, w, o); return o.n[0] * U[0] + o.n[1] * U[1] + o.n[2] * U[2] }
  // Which way across the surface turns to face the track's up (the rider's right runs against u on the underside).
  const g = up(r.w + 1, a) - up(r.w - 1, b)
  const lean = (r.face === 'under' ? -1 : 1) * Math.max(-1, Math.min(1, g * 12))
  const want = 0.35 * lean
  return Math.max(-DRIVE_YAW, Math.min(DRIVE_YAW, (want - r.psi) * 4))
}
