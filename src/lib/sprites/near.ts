/**
 * near.ts - DECK-0011 §7: the sprites near a place, and §10's level of
 * detail.
 *
 * RESIDENTS (§7.1). One never leaves its region, so the class-n residents
 * within r gibsons of a point on every axis can only be those of the regions of
 * height n that meet the box [p - r, p + r]. For r = 2^n, the sight distance,
 * that is at most three regions per axis: 54 regions for the two classes.
 *
 * TRAVELLERS (§7.2). One's home may be 512 chunks away, but everyone on its
 * current has moved by the same offset O, so the homes that can hold one near
 * the point are those near the point with O taken off (homeCells): four or five
 * cells of 128 an axis for each of the 48 currents, some 3,100 in all.
 *
 * The cost is the number of regions and cells, never the number of blocks.
 */

import { AXIS_MAX, type Plane } from 'cyberspace-core'
import type { Position } from '../space'
import { CLASS_MAX, CLASS_MIN, CURRENTS, HOME_BITS, T_SIGHT, V_CLASS } from './constants'
import { classOfCurrent, laneOfCurrent } from './currents'
import { residentOf, type KReader, type Resident } from './resident'
import { travellerOf, type Traveller } from './traveller'
import { visitorOf } from './visitor'

/** A box of aligned regions of one class: the base of its lowest region and how many regions per axis. */
export interface RegionBox { n: number; x0: bigint; y0: bigint; z0: bigint; nx: number; ny: number; nz: number }

/** The residents' classes whose range 2^n is at least a quarter of a view W gibsons wide. */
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
export function residentsIn(boxes: readonly RegionBox[], plane: Plane, k?: KReader): Resident[] {
  const out: Resident[] = []
  for (const b of boxes) {
    const side = 1n << BigInt(b.n)
    for (let i = 0; i < b.nx; i++) for (let j = 0; j < b.ny; j++) for (let l = 0; l < b.nz; l++) {
      const s = residentOf(b.n, b.x0 + BigInt(i) * side, b.y0 + BigInt(j) * side, b.z0 + BigInt(l) * side, plane, k)
      if (s) out.push(s)
    }
  }
  return out
}

/** A resident's class is looked for this many times its own range 2^n from the view's centre, where a view asks for more than its own width (classReach). */
export const REACH_RANGES = 4
/** A class below §10's is still drawn while it is looked for at least this many of the view's cells off (classReach). */
export const REACH_MIN_CELLS = 3
/** The cells a view's width is counted in (viewWidth). */
const VIEW_CELLS = 19

/**
 * How far from the view's centre residents of class n are looked for, in gibsons, on every axis; 0 where the class is
 * not drawn. (Travellers have one distance of their own whatever the zoom: travellerReach.)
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
 * The region boxes that can hold a resident within sight of `at` (§7.1, §8.1):
 * for each class, the regions meeting [at - 2^n, at + 2^n]. At most 54 regions.
 */
export function sightBoxes(at: Position): RegionBox[] {
  const out: RegionBox[] = []
  for (let n = CLASS_MIN; n <= CLASS_MAX; n++) out.push(regionBox(n, at, 1n << BigInt(n)))
  return out
}

// ---- travellers --------------------------------------------------------------------------

/**
 * How far from the middle of the view travellers are drawn, gibsons: T_SIGHT, the distance they are within sight at,
 * whatever the zoom (§10: a sprite is met, not mapped; a view a thousand chunks wide would hold hundreds of thousands).
 * 0, none drawn, once that is under REACH_MIN_CELLS of the view's cells: past zoom 2^6.
 */
export function travellerReach(width: number): number {
  return T_SIGHT * VIEW_CELLS >= REACH_MIN_CELLS * width ? T_SIGHT : 0
}

/** The largest home cell number on an axis, 2^78 - 1. */
const CELL_MAX = AXIS_MAX >> BigInt(HOME_BITS)
/** Sprite units per home cell, as a shift: 2^23. */
const CELL_SHIFT = BigInt(HOME_BITS + 16)

/** A box of home cells: the number of its lowest cell on each axis (its base over 128) and how many cells per axis (0 for none). */
export interface CellBox { x0: bigint; y0: bigint; z0: bigint; nx: number; ny: number; nz: number }

/**
 * The home cells that can hold a traveller within `r` gibsons of anywhere in the gibson `at`, on every axis, for a
 * current whose offset is somewhere between `O` and `P` (from `o` in each; the same twice for one moment) (§7.2):
 *
 *   fdiv((p - r) * 65536 - O, 2^23)  to  fdiv((p + 1 + r) * 65536 - O, 2^23)
 *
 * kept on the axis. p * 65536 passes 2^53, so this one step is in BigInt; what comes of it is small.
 */
export function homeCells(at: Position, r: number, O: ArrayLike<number>, P: ArrayLike<number> = O, o = 0, p = o): CellBox {
  const R = BigInt(r)
  const axis = (c: bigint, a: number): { lo: bigint; n: number } => {
    const u = O[o + a], v = P[p + a]
    let lo = (((c - R) << 16n) - BigInt(Math.max(u, v))) >> CELL_SHIFT
    let hi = (((c + 1n + R) << 16n) - BigInt(Math.min(u, v))) >> CELL_SHIFT
    if (lo < 0n) lo = 0n
    if (hi > CELL_MAX) hi = CELL_MAX
    return { lo, n: hi < lo ? 0 : Number(hi - lo) + 1 }
  }
  const x = axis(at.x, 0), y = axis(at.y, 1), z = axis(at.z, 2)
  return { x0: x.lo, y0: y.lo, z0: z.lo, nx: x.n, ny: y.n, nz: z.n }
}

export const cellCount = (b: CellBox): number => b.nx * b.ny * b.nz

/**
 * Every traveller whose home is in §7.2's cells for a place, at the moment `offsets` are the 48 currents' (three
 * numbers each, in the order of currentIndex): all that can be within `r` gibsons, and a few that are a little further.
 */
export function travellersNear(at: Position, plane: Plane, r: number, offsets: ArrayLike<number>, k?: KReader, seasons: readonly number[] = []): Traveller[] {
  const out: Traveller[] = []
  const side = BigInt(HOME_BITS)
  for (let i = 0; i < CURRENTS; i++) {
    const b = homeCells(at, r, offsets, offsets, i * 3)
    const n = classOfCurrent(i), j = laneOfCurrent(i)
    for (let x = 0; x < b.nx; x++) for (let y = 0; y < b.ny; y++) for (let z = 0; z < b.nz; z++) {
      const bx = (b.x0 + BigInt(x)) << side, by = (b.y0 + BigInt(y)) << side, bz = (b.z0 + BigInt(z)) << side
      const t = travellerOf(n, j, bx, by, bz, plane, k)
      if (t) out.push(t)
      // A season's visitors ride the class-10 currents (visitor.ts, §3.9).
      if (n === V_CLASS) for (const p of seasons) { const v = visitorOf(j, p, bx, by, bz, plane, k); if (v) out.push(v) }
    }
  }
  return out
}
