/**
 * behindMarker.ts - where a target behind you is pointed at: pinned to the
 * left or the right edge of the screen, the side you would turn toward.
 *
 * A target in front of the camera but out of frame gets a chevron on the
 * edge along its bearing (lib/markerClear edgePlace). Behind the camera that
 * bearing means little: a target nearly straight behind projects close to
 * the middle of the picture, so the slightest turn swung its chevron from
 * the top edge to the bottom one, across the hotbar and the pad on the way.
 * Behind you the marker stands on a side edge instead: the right edge when
 * turning right is the shorter way round, the left edge otherwise.
 *
 * Which side comes from the yaw to the target: its angle from the line of
 * sight, measured about the camera's own up, plus to the right. Straight
 * behind is where the sign flips, and a target wobbling across it would
 * flick the marker from edge to edge, so a side is kept until the target is
 * BEHIND_FLIP past straight behind on the other side (pickSide).
 *
 * The height on that edge follows how far above or below the line of sight
 * the target is, matched to the chevron's height where the two meet at the
 * screen's side (backY), then moved to the nearest height clear of the HUD
 * at that edge: the pad, the hotbar, the chips and every other marker
 * already pinned there (clearY). Pure functions, so the rules can be
 * asserted without a browser.
 */

import type { Box } from './coverBand'
import type { Reach } from './markerClear'

export type BackSide = 'left' | 'right'

/**
 * How far past straight behind a target must come, in radians, before its
 * marker crosses to the other edge: about 17 degrees.
 */
export const BEHIND_FLIP = 0.3

/** Where a target is, seen from the camera. */
export interface ViewBearing {
  /** Radians from the line of sight about the camera's up, -PI to PI, plus to the right. */
  yaw: number
  /** Height over the horizontal distance, in the camera's frame: the tangent of the angle above the line of sight's level. */
  rise: number
}

/**
 * The bearing of a point given in the camera's own frame (three's view
 * space: x right, y up, the camera looking down -z).
 */
export function viewBearing(x: number, y: number, z: number): ViewBearing {
  const flat = Math.hypot(x, z)
  return { yaw: Math.atan2(x, -z), rise: flat > 1e-12 ? y / flat : y === 0 ? 0 : Math.sign(y) * 1e6 }
}

/**
 * The edge for a target behind you at `yaw`: by its sign, except that a
 * marker already on one side stays there while the target is within `flip`
 * of straight behind.
 */
export function pickSide(prev: BackSide | null, yaw: number, flip: number = BEHIND_FLIP): BackSide {
  const raw: BackSide = yaw >= 0 ? 'right' : 'left'
  if (prev === null || prev === raw) return raw
  return Math.PI - Math.abs(yaw) < flip ? prev : raw
}

/**
 * The height on the `side` edge for a target with `rise`, on a screen whose
 * picture is centred at (cx, cy), the edge `inset` in: where the front
 * chevron stands at the same edge for a target just beside the camera, so
 * the marker does not leap as the target passes behind.
 */
export function backY(width: number, cx: number, cy: number, side: BackSide, rise: number, inset: number): number {
  const span = side === 'right' ? width - inset - cx : cx - inset
  return cy - rise * span
}

/** The heights a marker's point may not stand at without touching `b`, given how far the marker reaches. */
function forbidden(b: Box, reach: Reach, gap: number): [number, number] {
  return [b.top - reach.bottom - gap, b.bottom - reach.top + gap]
}

/** Whether a marker at `x` with `reach` overlaps `b` across the screen. */
export function acrossOverlap(x: number, reach: Reach, b: Box): boolean {
  return x + reach.left < b.right && b.left < x + reach.right
}

/** The gap kept between a pinned marker and anything it stands clear of, px. */
export const BACK_GAP = 4

/**
 * The height nearest `want`, between `lo` and `hi`, at which a marker at `x`
 * (drawn `reach` about its point) touches none of `blocks`. When no height
 * is clear, `want` clamped to the band: drawn under whatever covers it, as
 * a marker always is (the HUD draws over the markers).
 */
export function clearY(want: number, lo: number, hi: number, x: number, reach: Reach, blocks: readonly Box[], gap: number = BACK_GAP): number {
  const clamped = Math.min(hi, Math.max(lo, want))
  if (hi < lo) return want
  const spans: Array<[number, number]> = []
  for (const b of blocks) if (acrossOverlap(x, reach, b)) spans.push(forbidden(b, reach, gap))
  if (spans.length === 0) return clamped
  spans.sort((a, b) => a[0] - b[0])
  // The free stretches of [lo, hi] once every forbidden span is taken out.
  let best: number | null = null
  let from = lo
  const take = (a: number, z: number): void => {
    if (z < a) return
    const y = Math.min(z, Math.max(a, clamped))
    if (best === null || Math.abs(y - clamped) < Math.abs(best - clamped)) best = y
  }
  for (const [a, z] of spans) {
    if (a > from) take(from, Math.min(a, hi))
    from = Math.max(from, z)
    if (from >= hi) break
  }
  if (from <= hi) take(from, hi)
  return best ?? clamped
}


/** The screen a marker is pinned on: its size, the picture's middle, the inset frame and the band it stays in. */
export interface PinFrame {
  width: number
  height: number
  cx: number
  cy: number
  inset: number
  /** The top and the foot of the band a pinned marker stays in, px from the top. */
  lo: number
  hi: number
}

/**
 * Where a marker for a target behind you stands on the `side` edge, `rise`
 * its target's height (ViewBearing): at the height backY gives, moved to the
 * nearest one clear of `blocks` (the HUD and the markers already pinned) at
 * that edge, and stopped short of the edge by a side column the way a
 * chevron is (`slide`, lib/markerClear edgePlace along the level line).
 * Measured once at the frame's edge and, when a column stops it short, once
 * more where it then stands, in case the HUD there differs.
 */
export function pinBehind(
  f: PinFrame, side: BackSide, rise: number, reach: Reach, blocks: readonly Box[],
  slide: (y: number, edgeX: number) => number,
): { x: number; y: number; angle: number } {
  const edgeX = side === 'right' ? f.width - f.inset : f.inset
  const want = backY(f.width, f.cx, f.cy, side, rise, f.inset)
  let y = clearY(want, f.lo, f.hi, edgeX, reach, blocks)
  let x = slide(y, edgeX)
  if (x !== edgeX) {
    y = clearY(want, f.lo, f.hi, x, reach, blocks)
    x = slide(y, edgeX)
  }
  return { x, y, angle: side === 'right' ? 0 : Math.PI }
}
