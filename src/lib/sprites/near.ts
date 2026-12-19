/**
 * near.ts - DECK-0011 §7: the sprites near a place, and §10's level of
 * detail by class.
 *
 * A sprite never leaves its region, so the class-n sprites within r gibsons
 * of a point on every axis can only be residents of the regions of height n
 * that meet the box [p - r, p + r]. For r = 2^n, the sight distance, that is
 * at most three regions per axis: 13 x 27 = 351 regions for every class.
 * A view W gibsons wide draws the classes whose range 2^n is at least W / 4,
 * up to 15 (§10), so at most about 6^3 = 216 regions per drawn class.
 * The cost is the number of regions, never the number of blocks.
 */

import { AXIS_MAX, type Plane } from 'cyberspace-core'
import type { Position } from '../space'
import { CLASS_MAX, CLASS_MIN } from './constants'
import { residentOf, type KReader, type Sprite } from './resident'

/** A box of aligned regions of one class: the base of its lowest region and how many regions per axis. */
export interface RegionBox { n: number; x0: bigint; y0: bigint; z0: bigint; nx: number; ny: number; nz: number }

/** The classes a view W gibsons wide draws (§10): those whose range 2^n is at least W / 4, up to 15. Empty when even a legend is below a quarter of the view. */
export function classesForWidth(width: number): number[] {
  const out: number[] = []
  for (let n = CLASS_MIN; n <= CLASS_MAX; n++) if (2 ** n * 4 >= width) out.push(n)
  return out
}

/** ONOSENDAI's view width at zoom 2^e, `cells` cells a side (§3.6 and §10 count 19). */
export const viewWidth = (scaleExp: number, cells = 19): number => cells * 2 ** scaleExp

const axisLo = (c: bigint, r: bigint, n: bigint): bigint => {
  const v = c - r
  return ((v < 0n ? 0n : v) >> n) << n
}
const axisCount = (c: bigint, r: bigint, n: bigint, lo: bigint): number => {
  const v = c + r
  const hi = ((v > AXIS_MAX ? AXIS_MAX : v) >> n) << n
  return Number((hi - lo) >> n) + 1
}

/** The class-n regions that meet the box [p - r, p + r] on every axis, clipped to the axis (§7). */
export function regionBox(n: number, at: Position, r: bigint): RegionBox {
  const N = BigInt(n)
  const x0 = axisLo(at.x, r, N), y0 = axisLo(at.y, r, N), z0 = axisLo(at.z, r, N)
  return { n, x0, y0, z0, nx: axisCount(at.x, r, N, x0), ny: axisCount(at.y, r, N, y0), nz: axisCount(at.z, r, N, z0) }
}

/** The number of regions in a box. */
export const regionCount = (b: RegionBox): number => b.nx * b.ny * b.nz

/** The residents of every region in the boxes, lowest class first, then x, y, z. */
export function residentsIn(boxes: readonly RegionBox[], plane: Plane, k?: KReader): Sprite[] {
  const out: Sprite[] = []
  for (const b of boxes) {
    const side = 1n << BigInt(b.n)
    for (let i = 0; i < b.nx; i++) for (let j = 0; j < b.ny; j++) for (let l = 0; l < b.nz; l++) {
      const s = residentOf(b.n, b.x0 + BigInt(i) * side, b.y0 + BigInt(j) * side, b.z0 + BigInt(l) * side, plane, k)
      if (s) out.push(s)
    }
  }
  return out
}

/** The region boxes a view draws: for each class of §10, the regions meeting [at - W/2, at + W/2]. */
export function viewBoxes(at: Position, width: number): RegionBox[] {
  const r = BigInt(Math.ceil(width / 2))
  return classesForWidth(width).map((n) => regionBox(n, at, r))
}

/**
 * The region boxes that can hold a sprite within sight of `at` (§7, §8.1):
 * for every class, the regions meeting [at - 2^n, at + 2^n]. At most 351.
 */
export function sightBoxes(at: Position): RegionBox[] {
  const out: RegionBox[] = []
  for (let n = CLASS_MIN; n <= CLASS_MAX; n++) out.push(regionBox(n, at, 1n << BigInt(n)))
  return out
}
