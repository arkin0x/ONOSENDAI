/**
 * tubeCam.ts - the chase camera kept on the rider's side of a closed glass ring (lib/track/glassTubes.ts, THE BORE, the
 * barrels): riding the inside it stays inside the glass, clear of the wall; riding the outer skin it stays outside,
 * clear of the glass, so the view is never through the tube's own wall from the wrong side. Plain numbers, nothing drawn.
 */

import { edgeL, edgeR, sectionPoint } from './pieces'
import { frameAt, freshFrame, type Face, type V3 } from './surface'
import { sectionClosed } from './laneData'
import type { Placed } from './course'

/** How far the camera is kept from the glass, gibsons. */
export const TUBE_CAM_CLEAR = 1.5

const fr = freshFrame(), fr2 = freshFrame()
const sp = new Float64Array(6), spL = new Float64Array(6)

/** A closed glass ring at a spot along a piece: its axis point and way, its inner and outer radius, which face is inside. */
export interface Ring { c: V3; T: V3; U: V3; rIn: number; rOut: number; innerTop: boolean }

/**
 * The closed ring of `pl` at `s` (course space) into `out`, or null where the section there is open or not a ring. The
 * top face is the ring's inside where it curls up, its outer skin where it curls down. With `slot`, a ring with a slot
 * in it no wider than its radius counts too (the drain's opening): the side that curls all the way round is its top.
 */
export function ringAt(pl: Placed, s: number, out: Ring, slot = false): Ring | null {
  const f = frameAt(pl, Math.max(0, Math.min(pl.L, s)), fr2)
  sectionPoint(f.sec, edgeR(f.sec), sp)
  if (!sectionClosed(f.sec)) {
    if (!slot || f.sec.lL < 1 || f.sec.lR < 1) return null
    sectionPoint(f.sec, edgeL(f.sec), spL)
    const gap = Math.hypot(sp[0] - spL[0], sp[1] - spL[1])
    if (Math.abs(spL[1]) > Math.abs(sp[1])) { sp[0] = spL[0]; sp[1] = spL[1] }
    if (gap > Math.abs(sp[1]) / 2) return null
  }
  const yTop = sp[1]
  if (Math.abs(sp[0]) > 1 || Math.abs(yTop) < 4) return null
  const rt = Math.abs(yTop) / 2, th = f.sec.th
  out.innerTop = yTop > 0
  out.rIn = out.innerTop ? rt : rt - th
  out.rOut = out.innerTop ? rt + th : rt
  for (let k = 0; k < 3; k++) { out.c[k] = f.p[k] + f.U[k] * (yTop / 2); out.T[k] = f.T[k]; out.U[k] = f.U[k] }
  return out
}

/** A fresh Ring to fill. */
export const freshRing = (): Ring => ({ c: [0, 0, 0], T: [0, 0, 0], U: [0, 0, 0], rIn: 0, rOut: 0, innerTop: true })

const ring = freshRing()

/**
 * `cam` (course space) moved onto the rider's side of the closed ring of `pl` near `s`, in place, for a rider on `face`.
 * True where it was moved; false where the section there is open, not a ring, or the camera was already clear.
 */
export function keepCamInTube(pl: Placed, s: number, face: Face, cam: V3): boolean {
  if (face !== 'top' && face !== 'under') return false
  // The ring where the camera stands along the piece (it trails the rider).
  const f0 = frameAt(pl, Math.max(0, Math.min(pl.L, s)), fr)
  const along = (cam[0] - f0.p[0]) * f0.T[0] + (cam[1] - f0.p[1]) * f0.T[1] + (cam[2] - f0.p[2]) * f0.T[2]
  const g = ringAt(pl, s + along, ring)
  if (!g) return false
  const inside = (face === 'top') === g.innerTop
  const c = g.c
  const d = [cam[0] - c[0], cam[1] - c[1], cam[2] - c[2]]
  const t = d[0] * g.T[0] + d[1] * g.T[1] + d[2] * g.T[2]
  for (let k = 0; k < 3; k++) d[k] -= g.T[k] * t
  const dist = Math.hypot(d[0], d[1], d[2])
  let want: number
  if (inside) { want = g.rIn - TUBE_CAM_CLEAR; if (dist <= want) return false }
  else { want = g.rOut + TUBE_CAM_CLEAR; if (dist >= want) return false }
  // Straight out from the axis (on the axis itself, toward the floor's side for a rider outside: up the rider's normal).
  const sg = g.innerTop ? -1 : 1
  const dir = dist > 1e-6 ? d.map((v) => v / dist) : [g.U[0] * sg, g.U[1] * sg, g.U[2] * sg]
  for (let k = 0; k < 3; k++) cam[k] = c[k] + g.T[k] * t + dir[k] * Math.max(0, want)
  return true
}
