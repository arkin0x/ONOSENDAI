/**
 * tail.ts - a wild well's tail, seen from far off (scene/WildWells.tsx; owner, 2026-12-27: "the tail on wells should
 * show where it has been", and "the length of the tail currently is good"): where one of its wells was over the last
 * twelfth of a lap, worked out again each frame from its orbit and the clock (stateAt), so it is right on the first
 * frame after the page was away, and nothing is kept from frame to frame.
 *
 * Points from where it is now back into the past, as offsets from where it is now, gibsons: point 0 now, the last
 * TAIL_SHARE of a lap ago. None is inside its core: those that would be are set on the core's surface where the tail
 * leaves it, so the line starts at the ball's edge and never runs into it. Nothing allocated.
 */

import { stateAt, type Orbit } from './wildWells'

/** The tail: this share of a lap behind the well, in this many points. */
export const TAIL_SHARE = 1 / 12
export const TAIL_POINTS = 48

/** Scratch for tailInto: where the well is now and was, and how fast (stateAt's p and vel, twice). */
export interface TailScratch { p: Float64Array; v: Float64Array; q: Float64Array; qv: Float64Array }

/** When point `i` of the tail was, Unix ms: `now` for point 0, back to TAIL_SHARE of a lap before it. */
export const tailTime = (w: Pick<Orbit, 'P'>, now: number, i: number): number => now - (i / (TAIL_POINTS - 1)) * TAIL_SHARE * w.P * 1000

/**
 * Well `member` (0, or 1 for a pair's other) of `w`: its tail at Unix ms `now` into `out` (TAIL_POINTS x 3 offsets from
 * where it is now, gibsons), its core's radius `rc`. Where it is now is left in s.p (stateAt's layout).
 */
export function tailInto(w: Orbit, member: number, now: number, rc: number, out: Float64Array, s: TailScratch): void {
  const j = 3 * member
  stateAt(w, now, s.p, s.v)
  let first = -1
  for (let i = 0; i < TAIL_POINTS; i++) {
    stateAt(w, tailTime(w, now, i), s.q, s.qv)
    const dx = s.q[j] - s.p[j], dy = s.q[j + 1] - s.p[j + 1], dz = s.q[j + 2] - s.p[j + 2]
    out[3 * i] = dx
    out[3 * i + 1] = dy
    out[3 * i + 2] = dz
    if (first < 0 && dx * dx + dy * dy + dz * dz >= rc * rc) first = i
  }
  // Inside the core: on its surface, where the tail leaves it (or nothing at all, if the whole tail is inside).
  const k = first < 0 ? TAIL_POINTS : first
  let ux = 0, uy = 0, uz = 0
  if (first >= 0) {
    const fx = out[3 * first], fy = out[3 * first + 1], fz = out[3 * first + 2]
    const d = Math.hypot(fx, fy, fz)
    if (d > 0) { ux = (fx / d) * rc; uy = (fy / d) * rc; uz = (fz / d) * rc }
  }
  for (let i = 0; i < k; i++) {
    out[3 * i] = ux
    out[3 * i + 1] = uy
    out[3 * i + 2] = uz
  }
}
