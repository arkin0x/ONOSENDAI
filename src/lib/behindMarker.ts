/**
 * behindMarker.ts - where a target behind you is pointed at, and where every
 * marker on the screen's edge stands clear of the HUD.
 *
 * A target in front of the camera but out of frame gets a chevron on the
 * edge along its bearing (lib/markerClear edgePlace). Behind the camera the
 * bearing is the target's projection mirrored, and for anything nearly
 * straight behind that is a point close to the middle of the picture: the
 * slightest turn swung its chevron from the top edge to the bottom one,
 * across the hotbar and the pad on the way.
 *
 * Behind you the marker points the way you would turn instead. Its bearing
 * on the screen is the target's height against its whole level distance,
 * on the side it is on: so a target level and behind stands on the left or
 * the right edge, and one mostly above or below stands on the top or the
 * foot, as before (backDirection). At the camera's side, where a target
 * passes from in front to behind, this is the chevron's own bearing, so the
 * marker does not leap as it hands over.
 *
 * Two things are held so the marker does not flick:
 *   - Behind or not (backMode): a target counts as behind once it is
 *     BEHIND_BAND past the camera's side, and stops counting once it is that
 *     far in front again.
 *   - Which side (pickSide): from the target's sideways share of its whole
 *     distance, kept while that share is under SIDE_DEAD. Nearly straight
 *     behind, or nearly straight above or below, the side stays as it was.
 *
 * Every marker that ends on the edge (behind you, or a chevron) then moves
 * along the edge to the nearest place clear of the HUD standing there (the
 * pad, the hotbar, the chips, the compass, the menu's columns) and of the
 * markers already placed (perimeterClear). Pure functions, so the rules can
 * be asserted without a browser.
 */

import type { Box } from './coverBand'
import { markerBox, type Reach } from './markerClear'

export type BackSide = 'left' | 'right'

/**
 * How far past the camera's side a target must come before it counts as
 * behind you, and how far in front again before it stops: the sine of 8
 * degrees, as a share of the unit vector toward it.
 */
export const BEHIND_BAND = Math.sin((8 * Math.PI) / 180)

/**
 * The sideways share of a target's whole distance under which its marker
 * keeps the side it has: the sine of 17 degrees. A level target 17 degrees
 * off straight behind is past it; one nearly straight above never is.
 */
export const SIDE_DEAD = Math.sin((17 * Math.PI) / 180)

/**
 * Whether a target is behind you, `vz` the camera-frame z of the unit vector
 * toward it (three's view space: the camera looks down -z), `prev` what it
 * was last frame (null: never decided).
 */
export function backMode(prev: boolean | null, vz: number, band: number = BEHIND_BAND): boolean {
  const ahead = -vz
  if (prev === null) return ahead < 0
  return prev ? ahead < band : ahead < -band
}

/**
 * The edge side for a target behind you, `vx` the camera-frame x of the unit
 * vector toward it (plus to the right): by its sign, except that a side
 * already chosen stays while the target's sideways share is under `dead`.
 */
export function pickSide(prev: BackSide | null, vx: number, dead: number = SIDE_DEAD): BackSide {
  const raw: BackSide = vx >= 0 ? 'right' : 'left'
  if (prev === null || prev === raw) return raw
  return Math.abs(vx) < dead ? prev : raw
}

/**
 * Which way a marker for a target behind you points from the picture's
 * middle, in screen pixels (plus x right, plus y down): the target's level
 * distance on `side` across, its height up. `lens` is the projection's x and
 * y scale (its matrix's elements 0 and 5) and `width` by `height` the
 * screen, so the bearing matches the chevron's at the camera's side, where
 * the level distance is the sideways one.
 */
export function backDirection(
  vx: number, vy: number, vz: number, side: BackSide,
  lens: { x: number; y: number }, width: number, height: number,
): { dx: number; dy: number } {
  const across = Math.hypot(vx, vz) * (side === 'right' ? 1 : -1)
  return { dx: across * lens.x * width / 2, dy: -vy * lens.y * height / 2 }
}

/** A marker's reach turned round, for one whose name stands left of the chevron. */
export function mirrorReach(r: Reach): Reach {
  return { left: -r.right, top: r.top, right: -r.left, bottom: r.bottom }
}

/** How much clearer than "not touching" the other side must be before the HUD target's name goes back to it, px (labelLeft). */
export const SIDE_HOLD = 24

/**
 * Which side of its circle the HUD target's name stands on while the target is on screen: true, left of it. It stands
 * right, as every marker's does, and goes left when it would touch another marker (`others`: their boxes, names
 * included) or run off the screen's right side, provided the left is clear by SIDE_HOLD. Once left it stays until the
 * right is clear by SIDE_HOLD, so a marker drifting past while you fly does not send it back and forth; it also
 * returns if the left gets blocked and the right is free (owner's coordinator, 2026-12-24: the target's label must
 * stay readable). `reach` is the marker's unflipped reach; `was`, the side it stood on last.
 */
export function labelLeft(was: boolean, x: number, y: number, reach: Reach, others: readonly Box[], width: number): boolean {
  const right = markerBox(x, y, reach), left = markerBox(x, y, mirrorReach(reach))
  const hit = (b: Box, pad: number): boolean => others.some((o) => b.left - pad < o.right && o.left < b.right + pad && b.top - pad < o.bottom && o.top < b.bottom + pad)
  const rightBlocked = (pad: number): boolean => right.right + pad > width - 2 || hit(right, pad)
  const leftBlocked = (pad: number): boolean => left.left - pad < 2 || hit(left, pad)
  if (!was) return rightBlocked(0) && !leftBlocked(SIDE_HOLD)
  if (!rightBlocked(SIDE_HOLD)) return false
  return !(leftBlocked(0) && !rightBlocked(0))
}

/**
 * Where a marker's name goes left of the chevron instead of right: past this
 * x it would run off the screen's right side. `reach` is the marker's
 * unflipped reach.
 */
export function flipFrom(width: number, reach: Reach): number {
  return width - 2 - reach.right
}

/** The frame a marker on the edge stands on: the screen inset by `inset`, and the length of its outline. */
export interface EdgeRect { left: number; top: number; right: number; bottom: number; length: number }

export function edgeRect(width: number, height: number, inset: number): EdgeRect {
  const left = inset, top = inset, right = width - inset, bottom = height - inset
  return { left, top, right, bottom, length: 2 * Math.max(0, right - left) + 2 * Math.max(0, bottom - top) }
}

/** Whether (x, y) stands on the frame, within half a pixel. */
export function onFrame(r: EdgeRect, x: number, y: number): boolean {
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.5
  return near(x, r.left) || near(x, r.right) || near(y, r.top) || near(y, r.bottom)
}

/**
 * How far round the frame (x, y) is, clockwise from the top left corner:
 * along the top, down the right, back along the foot, up the left.
 */
export function perimeterOf(r: EdgeRect, x: number, y: number): number {
  const w = r.right - r.left, h = r.bottom - r.top
  const d = [Math.abs(y - r.top), Math.abs(x - r.right), Math.abs(y - r.bottom), Math.abs(x - r.left)]
  const side = d.indexOf(Math.min(...d))
  const cx = Math.min(r.right, Math.max(r.left, x))
  const cy = Math.min(r.bottom, Math.max(r.top, y))
  if (side === 0) return cx - r.left
  if (side === 1) return w + (cy - r.top)
  if (side === 2) return w + h + (r.right - cx)
  return 2 * w + h + (r.bottom - cy)
}

/** The point `p` round the frame (perimeterOf, wrapped). */
export function pointAt(r: EdgeRect, p: number): { x: number; y: number } {
  const w = r.right - r.left, h = r.bottom - r.top
  let q = r.length > 0 ? ((p % r.length) + r.length) % r.length : 0
  if (q <= w) return { x: r.left + q, y: r.top }
  q -= w
  if (q <= h) return { x: r.right, y: r.top + q }
  q -= h
  if (q <= w) return { x: r.right - q, y: r.bottom }
  q -= w
  return { x: r.left, y: r.bottom - q }
}

/** The gap kept between a marker on the edge and anything it stands clear of, px. */
export const EDGE_GAP = 4

/**
 * The stretches of [lo, hi] along one side of the frame where a marker
 * (drawn `reach` about its point) touches none of `blocks`. `axis` is the
 * coordinate that runs along that side; `fixed` the other one.
 */
export function freeSpans(axis: 'x' | 'y', fixed: number, lo: number, hi: number, reach: Reach, blocks: readonly Box[], gap: number = EDGE_GAP): Array<[number, number]> {
  if (hi < lo) return []
  const taken: Array<[number, number]> = []
  for (const b of blocks) {
    if (axis === 'y') {
      if (fixed + reach.left < b.right && b.left < fixed + reach.right) taken.push([b.top - reach.bottom - gap, b.bottom - reach.top + gap])
    } else if (fixed + reach.top < b.bottom && b.top < fixed + reach.bottom) {
      taken.push([b.left - reach.right - gap, b.right - reach.left + gap])
    }
  }
  taken.sort((a, b) => a[0] - b[0])
  const out: Array<[number, number]> = []
  let from = lo
  for (const [a, z] of taken) {
    if (a > from) out.push([from, Math.min(a, hi)])
    from = Math.max(from, z)
    if (from > hi) return out
  }
  if (from <= hi) out.push([from, hi])
  return out
}

/** Whether a marker at (x, y) drawn `reach` about it touches any of `blocks`. */
function touches(x: number, y: number, reach: Reach, blocks: readonly Box[], gap: number): boolean {
  for (const b of blocks) {
    if (x + reach.left < b.right + gap && b.left - gap < x + reach.right && y + reach.top < b.bottom + gap && b.top - gap < y + reach.bottom) return true
  }
  return false
}

/** A marker's place on the edge, and whether its name stands left of the chevron. */
export interface EdgeSpot { x: number; y: number; flip: boolean }

/**
 * The place on the frame nearest (x, y), going round it either way, where a
 * marker touches none of `blocks`; null when there is none. `reach` is the
 * marker's unflipped reach: its name stands left of the chevron past
 * flipFrom, so the reach turns round there (on the right side, and the
 * right end of the top and the foot).
 */
export function perimeterClear(r: EdgeRect, width: number, x: number, y: number, reach: Reach, blocks: readonly Box[], gap: number = EDGE_GAP): EdgeSpot | null {
  const flipAt = flipFrom(width, reach)
  const turned = mirrorReach(reach)
  const want = pointAt(r, perimeterOf(r, x, y))
  const wantFlip = want.x > flipAt
  if (!touches(want.x, want.y, wantFlip ? turned : reach, blocks, gap)) return { ...want, flip: wantFlip }
  const w = r.right - r.left, h = r.bottom - r.top
  const wantP = perimeterOf(r, want.x, want.y)
  const L = r.length
  const around = (a: number, b: number): number => { const d = Math.abs(a - b); return Math.min(d, L - d) }
  let best: number | null = null
  let bestD = Infinity
  const consider = (p: number): void => {
    const d = around(p, wantP)
    if (d < bestD - 1e-9) { bestD = d; best = p }
  }
  // Each side of the frame, the top and the foot split where the name turns round.
  const runs: Array<{ axis: 'x' | 'y'; fixed: number; lo: number; hi: number; flip: boolean; toP: (v: number) => number }> = [
    { axis: 'x', fixed: r.top, lo: r.left, hi: Math.min(r.right, flipAt), flip: false, toP: (v) => v - r.left },
    { axis: 'x', fixed: r.top, lo: Math.max(r.left, flipAt), hi: r.right, flip: true, toP: (v) => v - r.left },
    { axis: 'y', fixed: r.right, lo: r.top, hi: r.bottom, flip: r.right > flipAt, toP: (v) => w + (v - r.top) },
    { axis: 'x', fixed: r.bottom, lo: Math.max(r.left, flipAt), hi: r.right, flip: true, toP: (v) => w + h + (r.right - v) },
    { axis: 'x', fixed: r.bottom, lo: r.left, hi: Math.min(r.right, flipAt), flip: false, toP: (v) => w + h + (r.right - v) },
    { axis: 'y', fixed: r.left, lo: r.top, hi: r.bottom, flip: r.left > flipAt, toP: (v) => 2 * w + h + (r.bottom - v) },
  ]
  for (const run of runs) {
    for (const [a, z] of freeSpans(run.axis, run.fixed, run.lo, run.hi, run.flip ? turned : reach, blocks, gap)) {
      const pa = run.toP(a), pz = run.toP(z)
      const lo = Math.min(pa, pz), hi = Math.max(pa, pz)
      if (wantP >= lo && wantP <= hi) consider(wantP)
      consider(lo)
      consider(hi)
    }
  }
  if (best === null) return null
  const at = pointAt(r, best)
  return { ...at, flip: at.x > flipAt }
}
