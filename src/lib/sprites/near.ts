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

/** A class is looked for this many times its own range 2^n from the view's centre, where a view asks for more than its own width (classReach). */
export const REACH_RANGES = 4
/** A class below §10's is still drawn while it is looked for at least this many of the view's cells off (classReach). */
export const REACH_MIN_CELLS = 3
/** The cells a view's width is counted in (viewWidth). */
const VIEW_CELLS = 19

/**
 * How far from the view's centre class n is looked for, in gibsons, on every axis; 0 where the class is not drawn.
 *
 * With no `range`, §10 as written: the classes whose range 2^n is at least a quarter of the view's width, half the
 * width off. §10 is guidance for drawing, not a rule of the protocol, and a client may draw more: with `range`
 * (gibsons) a class is looked for REACH_RANGES of its own range off, or `near` gibsons if that is further, and no
 * further than `range`. So the larger a sprite the further off it is seen, and every sprite within `near` is seen
 * whatever its class. A class under §10's quarter is drawn as well while that reach is at least REACH_MIN_CELLS of
 * the view's cells: zoomed out, a homebody a few chunks off is still there, far and faint (arkinox, 2026-12-19:
 * sprites 64 times rarer, "then they feel more special", and "be seen from a few chunks away"; by §10 alone a
 * view at zoom 2^1 drew no homebody at all, and about one view in 72 any sprite).
 */
export function classReach(n: number, width: number, range = 0, near = 0): number {
  const ten = 2 ** n * 4 >= width
  if (!(range > 0)) return ten ? Math.ceil(width / 2) : 0
  const r = Math.min(Math.ceil(range), Math.max(REACH_RANGES * 2 ** n, Math.ceil(near)))
  if (ten) return Math.max(Math.ceil(width / 2), r)
  return r * VIEW_CELLS >= REACH_MIN_CELLS * width ? r : 0
}

/**
 * The region boxes a view draws: for each class of §10, the regions meeting [at - W/2, at + W/2]; with `range`,
 * for each class classReach draws, those meeting [at - r, at + r] for its own r.
 */
export function viewBoxes(at: Position, width: number, range = 0, near = 0): RegionBox[] {
  const out: RegionBox[] = []
  for (let n = CLASS_MIN; n <= CLASS_MAX; n++) {
    const r = classReach(n, width, range, near)
    if (r > 0) out.push(range > 0 ? reachBox(n, at, r) : regionBox(n, at, BigInt(r)))
  }
  return out
}

/** With a range, a class's box moves a chunk at a time at the least (2^BOX_SNAP gibsons), not a region of 8 at a time. */
export const BOX_SNAP = 5

/**
 * The class-n regions within r of `at`, and a little more: the box is laid round the middle of the chunk `at` is in
 * (of the class's own region, for a class larger than a chunk) and reaches half of that further, so it holds every
 * region within r of anywhere in the chunk. The set of regions is then the same until the view leaves the chunk:
 * three chunks of the smallest class are some 24,000 regions, a quarter of a second of the worker's time to go
 * through even when every one is kept, which a view moving a region of 8 at a time would ask for four times as often.
 */
export function reachBox(n: number, at: Position, r: number): RegionBox {
  const bits = BigInt(Math.max(n, BOX_SNAP))
  const half = 1n << (bits - 1n)
  const mid = (v: bigint): bigint => ((v >> bits) << bits) + half
  return regionBox(n, { x: mid(at.x), y: mid(at.y), z: mid(at.z) }, BigInt(r) + half)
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
