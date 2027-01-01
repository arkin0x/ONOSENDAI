/**
 * camClear.ts - the chase camera kept out of the course's own geometry (owner, 2027-01-01: "the camera gets eaten by
 * the corkscrew when driving the UNDERTOW"). The arm from the rider's eye back to the chase camera is walked in steps
 * against the course's surfaces (lib/track/surface.ts CourseIndex near): the first point of it that lies in a deck or
 * behind one it crossed is where the arm is cut, a little short of it, so the camera is pulled in toward the craft along
 * its own line (no roll, no turn of its own). Pulled in at once, let back out smoothly (camArmStep), so it never jitters
 * against a wall it grazes. Every ground vehicle on the course (scene/trackRide.ts trackFrame): the racers and the Cyber
 * Hornet alike. Plain numbers, course space.
 */

import { freshNear, type CourseIndex, type Near } from './surface'

type V3 = readonly [number, number, number] | readonly number[]

/**
 * `samples` points along the arm; `clearance` gibsons over a deck's top a camera keeps; a point within `depth` under a
 * deck's top (its slab, a wall's thickness) is in it, deeper counts only where the arm crossed that deck on the way;
 * `margin` gibsons short of the cut; `least` the shortest share of the arm kept; `outS` the ease back out, seconds.
 */
export const CAM_CLEAR = { samples: 14, clearance: 0.6, depth: 4, margin: 0.8, least: 0.12, outS: 0.35 }

const nA: Near = freshNear(), nB: Near = freshNear()
const pt: number[] = [0, 0, 0]

/** Whether the point is over a deck's face (its nearest point not clamped to an edge or an end), and how high over it. */
function deckAt(index: CourseIndex, p: V3, out: Near): Near | null {
  const n = index.near(p as [number, number, number], out)
  if (!n) return null
  // Beside the section or past a piece's end: open air, whatever the sign.
  if (n.d - Math.abs(n.h) > 0.5) return null
  return n
}

/**
 * Whether a camera at `p` sits in the course's geometry: over a deck's face and under `clearance` over its top, no
 * deeper than `depth` (inside the slab or a wall).
 */
export function camInside(index: CourseIndex, p: V3, c = CAM_CLEAR): boolean {
  const n = deckAt(index, p, nA)
  return !!n && n.h < c.clearance && n.h > -c.depth
}

/**
 * The share of the arm from `eye` to `cam` (course space) the camera may keep, `least` to 1: cut where the arm first
 * enters a deck (in its slab, or behind a deck it crossed from the open side), `margin` short of it.
 */
export function camArmClear(index: CourseIndex, eye: V3, cam: V3, c = CAM_CLEAR): number {
  const dx = cam[0] - eye[0], dy = cam[1] - eye[1], dz = cam[2] - eye[2]
  const len = Math.hypot(dx, dy, dz)
  if (!(len > 1e-3)) return 1
  const at = (t: number): number[] => { pt[0] = eye[0] + dx * t; pt[1] = eye[1] + dy * t; pt[2] = eye[2] + dz * t; return pt }
  let prevPiece = -1, prevH = Infinity
  const blocked = (t: number): boolean => {
    const n = deckAt(index, at(t), nB)
    if (!n) { prevPiece = -1; prevH = Infinity; return false }
    const inSlab = n.h < c.clearance && n.h > -c.depth
    // Behind a deck the arm crossed: the last point was over the same deck's open side.
    const crossed = n.h < c.clearance && n.piece === prevPiece && prevH >= c.clearance
    prevPiece = n.piece; prevH = n.h
    return inSlab || crossed
  }
  let lo = 0
  for (let j = 1; j <= c.samples; j++) {
    const t = j / c.samples
    if (!blocked(t)) { lo = t; continue }
    // Found between the last clear sample and this one: narrowed down, then `margin` short of it.
    let a = lo, b = t
    for (let it = 0; it < 4; it++) {
      const m = (a + b) / 2
      const n = deckAt(index, at(m), nB)
      // Under the deck's clearance: past where the arm met it (in its slab or through it to the far side).
      if (n && n.h < c.clearance) b = m
      else a = m
    }
    return Math.max(c.least, Math.min(1, a - c.margin / len))
  }
  return 1
}

/**
 * The arm's share one frame on: pulled in at once to `want`, let back out toward it over `outS` (so grazing a wall
 * never jitters). `fresh` starts at `want`.
 */
export function camArmStep(now: number, want: number, dt: number, fresh = false, c = CAM_CLEAR): number {
  if (fresh || !Number.isFinite(now) || want <= now) return want
  return now + (want - now) * (1 - Math.exp(-Math.max(0, dt) / Math.max(1e-3, c.outS)))
}
