/**
 * tubeCam.ts - the chase camera kept on the rider's side of a closed glass ring (lib/track/glassTubes.ts, THE BORE, the
 * barrels): riding the inside it stays inside the glass, clear of the wall; riding the outer skin it stays outside,
 * clear of the glass, so the view is never through the tube's own wall from the wrong side. Plain numbers, nothing drawn.
 */

import { edgeR, sectionPoint } from './pieces'
import { frameAt, freshFrame, type Face, type V3 } from './surface'
import { sectionClosed } from './laneData'
import type { Placed } from './course'

/** How far the camera is kept from the glass, gibsons. */
export const TUBE_CAM_CLEAR = 1.5

const fr = freshFrame(), fr2 = freshFrame()
const sp = new Float64Array(6)

/**
 * `cam` (course space) moved onto the rider's side of the closed ring of `pl` near `s`, in place, for a rider on `face`.
 * True where it was moved; false where the section there is open, not a ring, or the camera was already clear.
 */
export function keepCamInTube(pl: Placed, s: number, face: Face, cam: V3): boolean {
  if (face !== 'top' && face !== 'under') return false
  // The ring where the camera stands along the piece (it trails the rider).
  const f0 = frameAt(pl, Math.max(0, Math.min(pl.L, s)), fr)
  const along = (cam[0] - f0.p[0]) * f0.T[0] + (cam[1] - f0.p[1]) * f0.T[1] + (cam[2] - f0.p[2]) * f0.T[2]
  const f = frameAt(pl, Math.max(0, Math.min(pl.L, s + along)), fr2)
  if (!sectionClosed(f.sec)) return false
  sectionPoint(f.sec, edgeR(f.sec), sp)
  const yTop = sp[1]
  if (Math.abs(sp[0]) > 1 || Math.abs(yTop) < 4) return false
  const rt = Math.abs(yTop) / 2, th = f.sec.th
  // The top face is the ring's inside where it curls up (yTop > 0), its outer skin where it curls down.
  const innerTop = yTop > 0
  const inside = (face === 'top') === innerTop
  const rIn = innerTop ? rt : rt - th, rOut = innerTop ? rt + th : rt
  const c = [0, 1, 2].map((k) => f.p[k] + f.U[k] * (yTop / 2))
  const d = [cam[0] - c[0], cam[1] - c[1], cam[2] - c[2]]
  const t = d[0] * f.T[0] + d[1] * f.T[1] + d[2] * f.T[2]
  for (let k = 0; k < 3; k++) d[k] -= f.T[k] * t
  const dist = Math.hypot(d[0], d[1], d[2])
  let want: number
  if (inside) { want = rIn - TUBE_CAM_CLEAR; if (dist <= want) return false }
  else { want = rOut + TUBE_CAM_CLEAR; if (dist >= want) return false }
  // Straight out from the axis (on the axis itself, toward the floor's side for a rider outside: up the rider's normal).
  const dir = dist > 1e-6 ? d.map((v) => v / dist) : [f.U[0] * (innerTop ? -1 : 1), f.U[1] * (innerTop ? -1 : 1), f.U[2] * (innerTop ? -1 : 1)]
  for (let k = 0; k < 3; k++) cam[k] = c[k] + f.T[k] * t + dir[k] * Math.max(0, want)
  return true
}
