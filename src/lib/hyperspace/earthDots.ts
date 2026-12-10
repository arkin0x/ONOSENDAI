/**
 * earthDots.ts: how big Earth's hyperjump dots are on screen, how many are
 * drawn, and when they take a finger (owner item 13, ruled 2026-12-10).
 *
 * The landfall dots on the whole globe (2^50 and up) were sized in the world,
 * 0.24 cells and attenuated, tuned on a desktop's 55 degree lens. A phone held
 * upright looks through 120 degrees, which makes the planet about 3.3 times
 * smaller on screen while the dots kept their desktop size: at 2^52 the globe
 * was a solid orange ball, and the dots dropped from about 5.5 px to 1 px in
 * one step from 2^53 to 2^54 (research/earth-hyperjump-sizes-2026-12-10.md).
 *
 * The rules, all measured on screen from the planet's own radius there, so the
 * lens and the camera's distance drop out:
 *
 * 1. A dot is 1/60 of the planet's radius on screen, never under 1 px and
 *    never over 3 px.
 * 2. Where even that paints too much of a tiny planet, fewer are drawn: at most
 *    as many as cover a quarter of its disc, and always the same ones (the
 *    smallest identity hashes, sample.ts), so zooming back in brings the same
 *    dots back with no reshuffle.
 * 3. While the dots are closer together than 14 px on screen they take no
 *    tap: a tap on the globe picks the place, as it did before #1195. The
 *    line was ruled at 12 px and raised to 14 so a tablet at 2^52 (dots about
 *    13.8 px apart) behaves like a phone (review of #1216). Where they do take
 *    one, a mouse takes a dot only within 3 px of its edge.
 * 4. In the sphere of interest (2^49 and finer) a dot takes a finger across
 *    44 px.
 * 5. The marks over a chosen dot (the yellow destination cube, the cyan
 *    NEAREST cube) are twice the dot they mark, and no mark (those, or the 9 px
 *    destination dot) is ever wider than the planet's radius on screen.
 */

import { hashHeight } from './sample'
import { SPHERE_SCALE_MAX, sphereDotScale } from './interest'
import { DEST_CUBE_PX } from '../markerSize'

/** A dot's width as a share of the planet's radius on screen. */
export const EARTH_DOT_SHARE = 1 / 60
/** The least a dot on the globe is drawn, CSS pixels. */
export const EARTH_DOT_MIN_PX = 1
/** The most a dot on the globe is drawn, CSS pixels: where the sphere of interest's dots begin at 2^49. */
export const EARTH_DOT_MAX_PX = 3
/** The most of the planet's disc the dots facing the camera may cover. */
export const EARTH_DOT_COVER = 0.25
/** Closer together than this on screen, CSS pixels, the dots take no tap, finger or mouse. */
export const TAP_SPACING_MIN_PX = 14
/** How far past a dot's edge a mouse still takes it, CSS pixels (review of #1216: Points' own 0.35 cells was about 21 px on a desktop at 2^52). */
export const MOUSE_SLACK_PX = 3
/** How far from a dot on the open globe a finger still takes it, CSS pixels (#1195). */
export const FINGER_REACH_PX = 14
/** How far from a dot in the sphere of interest a finger still takes it, CSS pixels: a 44 px target. */
export const SPHERE_FINGER_REACH_PX = 22
/** The destination's own dot, CSS pixels, before the planet's cap. */
export const MARK_DOT_PX = 9
/** A cube over a chosen dot is this many times the dot's width on screen. */
export const MARK_CUBE_SHARE = 2

/**
 * The planet's radius on screen, CSS pixels: a ball of `radius` render units,
 * its centre `distance` from the eye, through a camera of `projScale` pixels
 * per unit at unit depth (markerSize.ts projScaleOf). The silhouette of a
 * ball is the cone tangent to it, so this is exact for a ball in the middle
 * of the view. Infinite with the eye inside (the planet fills everything).
 */
export function planetRadiusPx(radius: number, distance: number, projScale: number): number {
  if (!(radius > 0) || !(projScale > 0)) return 0
  if (!(distance > radius)) return Infinity
  return (projScale * radius) / Math.sqrt(distance * distance - radius * radius)
}

/** How wide a dot on the globe is drawn, CSS pixels: 1/60 of the planet's radius on screen, held to 1 px to 3 px. */
export function earthDotPx(radiusPx: number): number {
  if (Number.isNaN(radiusPx)) return EARTH_DOT_MAX_PX
  return Math.min(EARTH_DOT_MAX_PX, Math.max(EARTH_DOT_MIN_PX, radiusPx * EARTH_DOT_SHARE))
}

/**
 * How many of `total` dots are drawn on a planet `radiusPx` across on screen,
 * each `dotPx` wide: all of them, or as many as keep the half facing the
 * camera over at most a quarter of its disc ((n / 2) * dotPx² ≤ ¼ π R²), and
 * never none while there are any, so a planet far smaller than a pixel is
 * still a point of light.
 */
export function earthDotsDrawn(total: number, radiusPx: number, dotPx: number): number {
  if (total <= 0) return 0
  if (!(radiusPx < Infinity) || !(dotPx > 0)) return total
  const fit = Math.floor((EARTH_DOT_COVER * 2 * Math.PI * radiusPx * radiusPx) / (dotPx * dotPx))
  return Math.max(1, Math.min(total, fit))
}

/**
 * How far apart `count` dots spread evenly over a planet `radiusPx` on screen
 * lie on its disc, CSS pixels: the half facing the camera shares the disc's
 * πR², so each has πR² / (count / 2) of it. Infinite when there are none or
 * the planet fills the view.
 */
export function earthDotSpacingPx(count: number, radiusPx: number): number {
  if (count <= 0 || !(radiusPx < Infinity)) return Infinity
  return radiusPx * Math.sqrt((2 * Math.PI) / count)
}

/**
 * Whether the landfall dots take no tap at all, finger or mouse: on the open
 * globe while they are closer together than TAP_SPACING_MIN_PX on screen,
 * so the tap goes to the globe and picks the place (owner, 2026-12-10: the
 * globe must be tappable; #1195's wider fingertip had every tap on a phone's
 * globe select a random landfall, and a desktop mouse at 2^53 did the same).
 * Never in the sphere of interest, where they are spread out.
 */
export function earthDotsStandDown(sphere: boolean, spacingPx: number): boolean {
  return !sphere && spacingPx < TAP_SPACING_MIN_PX
}

/** How far from a landfall dot's centre a mouse takes it, CSS pixels: the dot itself and MOUSE_SLACK_PX around it. */
export function landfallMouseReachPx(dotPx: number): number {
  return dotPx / 2 + MOUSE_SLACK_PX
}

/** How far from a landfall dot a finger takes it, CSS pixels: a 44 px target in the sphere of interest, #1195's fingertip on the open globe. */
export function landfallFingerReachPx(sphere: boolean): number {
  return sphere ? SPHERE_FINGER_REACH_PX : FINGER_REACH_PX
}

/**
 * A landfall's full width inside a sphere of interest, CSS pixels (2^46 and
 * finer; interest.ts sphereDotScale ramps it in from 3 px at 2^49). Larger
 * than a port's 3 because these are things to aim at rather than scenery, and
 * under the destination's 9 so the one that is called out still stands out.
 */
export const SPHERE_DOT_PX = 5

/**
 * How wide a landfall dot is drawn, CSS pixels: inside a sphere of interest
 * its 09-24 ladder, 3 px at 2^49 to 5 px by 2^46; on the open globe 1/60 of
 * the planet's radius on screen (earthDotPx).
 */
export function landfallDotPx(sphere: boolean, scaleExp: number, radiusPx: number): number {
  return sphere ? SPHERE_DOT_PX * sphereDotScale(scaleExp) : earthDotPx(radiusPx)
}

/** A mark's width on screen, CSS pixels, held to the planet's radius there. */
export function capToPlanet(px: number, radiusPx: number): number {
  return radiusPx > 0 ? Math.min(px, radiusPx) : px
}

/** The width of the cube over a chosen dot `dotPx` wide, CSS pixels: twice the dot, held to the planet's radius. */
export function markCubePx(dotPx: number, radiusPx: number): number {
  return capToPlanet(MARK_CUBE_SHARE * dotPx, radiusPx)
}

/**
 * The yellow destination cube's width on Earth's shell, CSS pixels. Twice the dot it marks, held to the planet's
 * radius, only where the planet is framed whole (coarser than the sphere of interest's 2^49), where the dots are
 * sized by the planet on screen; at 2^49 and finer, the 16 px every other destination cube is (review of #1216: the
 * rule was meant for a planet small on screen, not for every zoom with a cube).
 */
export function destCubePx(scaleExp: number, radiusPx: number): number {
  return scaleExp > SPHERE_SCALE_MAX ? markCubePx(earthDotPx(radiusPx), radiusPx) : DEST_CUBE_PX
}

/**
 * The order the open globe's dots are stored in: by identity priority, the
 * smallest hash first (sample.ts drawnSet's own order, ties to the lower
 * height), so drawing the first n of them is always the same n dots, and a
 * larger n only adds to a smaller one.
 */
export function priorityOrder(heights: ArrayLike<number>): number[] {
  const order = Array.from({ length: heights.length }, (_, i) => i)
  order.sort((a, b) => hashHeight(heights[a]) - hashHeight(heights[b]) || heights[a] - heights[b])
  return order
}
