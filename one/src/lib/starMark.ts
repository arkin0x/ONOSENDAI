/**
 * starMark.ts: how large a Starred Place's star stands in the scene, and how
 * far off it can still be seen (scene/StarredMarks.tsx), kept apart from the
 * scene so the rule can be reasoned about and tested.
 *
 * arkinox, 2026-12-10, in WALK beside a star about 25 nm off: "stars should
 * not be the same size regardless of distance. Can you fix that? this star is
 * about 25nm away and it shouldnt even be visible at this distance." The star
 * was held at 20 pixels on screen at any distance and drawn out to the
 * layers' reach, so a place a walker could not see a block of stood as large
 * and as bright as one at his feet.
 *
 * Now it is a thing in the world:
 *
 *   - It is STAR_GIBSONS across, one gibson at every zoom, the size of a
 *     chest, a coin or a message box (WorldMessages.tsx NOTE_BOX_GIBSONS), so
 *     it shrinks with distance as a block, a shard or an avatar does. At 2^0
 *     a render cell is a gibson and the star is the cursor's size; zoomed out
 *     it is a smaller and smaller part of the cursor, as a coin is.
 *     #1215 first made it one render cell, the cursor's size at every zoom,
 *     so in VIEW at 2^84 a star 2^84 gibsons wide filled the cursor (arkinox,
 *     2026-12-11: "the star is ridiculous at cyberspace scale. I thought we
 *     gave them a definite size and fade out").
 *   - It fades out with the fog: whole up to where the fog begins, gone
 *     STAR_GONE of the way from there to where the fog is black (eased,
 *     smoothstep), and not drawn beyond. Its distance is counted in gibsons
 *     against the fog's band (starShareAt), so at 2^0 it is the fog's own
 *     distance in cells and zoomed out the star goes as a one-gibson thing
 *     would: a star at the cursor in VIEW is gone by 2^3 at the usual orbit
 *     (26 cells), by 2^6 with the camera right up to the cursor, and never
 *     drawn at cyberspace scale. The fog follows the camera's distance from
 *     what it looks at (scene/fog.ts), so the reach does too: in WALK at 2^0
 *     (fog from 80 cells, black at 300) a star is whole to 80 cells and gone
 *     at 190, about 22 nm, so one 25 nm off is not drawn; in VIEW at 2^0 with
 *     the orbit pulled all the way back (96 cells) it is whole to 184 and
 *     gone at 340. Its name fades with it.
 *   - While it shows clearly (STAR_SHOWN_ON) its tap target is a fingertip at
 *     least (TAP_PX), or the star itself once that is larger; faint in the
 *     fog, or a speck under a few pixels, it takes no taps.
 */

/** How wide the star stands, in gibsons, at every zoom: a coin's or a message box's size. */
export const STAR_GIBSONS = 1

/** The star's width in scene units at the zoom 2^`scaleExp`: a scene unit (a render cell) is 2^scaleExp gibsons. */
export function starSide(scaleExp: number): number {
  return STAR_GIBSONS / 2 ** scaleExp
}

/** Where the star is gone, as a share of the way from the fog's start to its end. */
export const STAR_GONE = 0.5

/** A fingertip over the star, in CSS pixels, however small it is drawn. */
export const TAP_PX = 44

/**
 * The share of the star that must show before it counts as shown, and the
 * share it must fall under before it stops (review of #1215). Counted as
 * shown, it takes taps with its fingertip, which wins over a shard's box,
 * and its name stands in for the Earth pin's. A star nearly gone in the fog
 * did both: in WALK one 180 cells off behind a shard took the tap meant for
 * the shard. Two lines, so a star held at the edge does not flicker in and out.
 */
export const STAR_SHOWN_ON = 0.25
export const STAR_SHOWN_OFF = 0.15

/** Whether the star counts as shown this frame, from its `share` and whether it did last frame. */
export function starShownNext(was: boolean, share: number): boolean {
  return was ? share >= STAR_SHOWN_OFF : share >= STAR_SHOWN_ON
}

/**
 * How much of the star shows `depth` gibsons from the camera (render cells at 2^0), from 1 to
 * 0, with the fog beginning at `fogNear` and black at `fogFar`: whole up to
 * the fog's start, gone STAR_GONE of the way to its end, eased between. With
 * no fog to go by (the distances not a band) it is whole, as it always was.
 */
export function starShare(depth: number, fogNear: number, fogFar: number): number {
  if (!(fogFar > fogNear) || !(fogNear >= 0)) return 1
  if (!(depth > fogNear)) return 1
  const gone = fogNear + (fogFar - fogNear) * STAR_GONE
  if (depth >= gone) return 0
  const t = (depth - fogNear) / (gone - fogNear)
  return 1 - t * t * (3 - 2 * t)
}

/**
 * How much of the star shows `depthCells` render cells from the camera at the
 * zoom 2^`scaleExp`: its distance in gibsons against the fog's band
 * (starShare), so at 2^0 it is starShare itself and zoomed out it goes as a
 * one-gibson thing would.
 */
export function starShareAt(depthCells: number, scaleExp: number, fogNear: number, fogFar: number): number {
  return starShare(depthCells * 2 ** scaleExp, fogNear, fogFar)
}

/** How far from the camera the star is gone, in gibsons (render cells at 2^0), for this fog. */
export function starGoneAt(fogNear: number, fogFar: number): number {
  if (!(fogFar > fogNear) || !(fogNear >= 0)) return Infinity
  return fogNear + (fogFar - fogNear) * STAR_GONE
}

/** CSS pixels the star spans on screen `depth` cells from a camera of `fovDegrees` over a view `viewportHeight` pixels tall, at the zoom 2^`scaleExp`. */
export function starPixels(depth: number, fovDegrees: number, viewportHeight: number, scaleExp = 0): number {
  return (starSide(scaleExp) * viewportHeight) / (2 * Math.tan((fovDegrees * Math.PI) / 360) * Math.max(depth, 1e-6))
}
