/**
 * earthBody.ts - Earth as a solid in render space: the WGS84 ellipsoid, flattened at the poles, where the scene's
 * axes put it (owner, 2026-12-13: "I dont know why I can see inside of the earth. it should be opaque" and "i
 * shouldnt be able to see blocks that are occluded by the wgs84").
 *
 * Three questions are asked of it, all in render space (x, y and z the view's right, up and out, one unit a cell):
 *
 * | Asked by | The question |
 * |---|---|
 * | a tap in VIEW (scene/ViewTapLayer.tsx) | does the finger's ray meet the planet? A tap on the globe is never a tap on VIEW's plane |
 * | the globe's own click (scene/Earth.tsx) | where does that ray first meet the ground? |
 * | labels and blocks (scene/blockTap.ts behindEarth) | does the line from the eye to a point pass through the planet? |
 *
 * Pure numbers, no three.js and no allocation: a label asks every frame.
 */

import { EARTH_RADIUS_KM, WGS84_A_M, WGS84_B_M } from './earthSurface'
import type { ViewAxes } from './space'

/**
 * The drawn body's size, as a share of the WGS84 ground: a hair under it, so the lines and dots on the near side are
 * never z-fought away (scene/Earth.tsx). The horizon test hides by the same share (behindEarth), so nothing behind the
 * body peeks out at its limb and nothing in front of it is hidden.
 */
export const EARTH_BODY_SHARE = 0.995

/** Earth in render space: its centre, its mean radius, and its semi-axes along the render axes (right, up, out). */
export interface EarthBody {
  centre: readonly [number, number, number]
  /** The mean radius (6371 km), in cells. */
  radius: number
  /** The WGS84 semi-axes along render x, y and z, in cells; a sphere of `radius` when absent. */
  semi?: readonly [number, number, number]
}

/**
 * The WGS84 semi-axes along the render axes for a globe of mean radius `radius` cells: the polar one (cyberspace y,
 * §9.4) along whichever render axis shows y, the equatorial one along the other two. Pure.
 */
export function wgs84Semi(radius: number, axes: ViewAxes): [number, number, number] {
  const per = radius / (EARTH_RADIUS_KM * 1000)
  const of = (a: { axis: string }): number => (a.axis === 'y' ? WGS84_B_M : WGS84_A_M) * per
  return [of(axes.right), of(axes.up), of(axes.out)]
}

/**
 * Where the ray from (ox, oy, oz) along (dx, dy, dz) (any length) enters the planet, scaled by `share` (1: the WGS84
 * ground): the ray's parameter t > 0 at the nearer crossing, so the point is o + t d. Null when it misses, or when the
 * eye is inside the planet already (nothing is in front of it there). Pure.
 */
export function rayEntersEarth(
  g: EarthBody, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, share = 1,
): number | null {
  const [sx, sy, sz] = g.semi ?? [g.radius, g.radius, g.radius]
  // In the frame where the planet is the unit sphere (each axis over its semi-axis).
  const qx = (ox - g.centre[0]) / (sx * share), qy = (oy - g.centre[1]) / (sy * share), qz = (oz - g.centre[2]) / (sz * share)
  const ex = dx / (sx * share), ey = dy / (sy * share), ez = dz / (sz * share)
  const c = qx * qx + qy * qy + qz * qz - 1
  if (!(c > 0)) return null
  const a = ex * ex + ey * ey + ez * ez
  if (!(a > 0)) return null
  const b = qx * ex + qy * ey + qz * ez
  if (b >= 0) return null
  const disc = b * b - a * c
  if (disc < 0) return null
  return (-b - Math.sqrt(disc)) / a
}

/**
 * Whether the line from the eye (ox, oy, oz) to the point (px, py, pz) passes inside the planet scaled by `share`: a
 * point the planet hides. The drawn body by default (EARTH_BODY_SHARE, a hair under the ground), so a block or a label on
 * the near crust stays seen. The eye inside the planet hides nothing (the drawn body has only an outside). Pure.
 */
export function behindEarth(
  g: EarthBody, ox: number, oy: number, oz: number, px: number, py: number, pz: number, share = EARTH_BODY_SHARE,
): boolean {
  const [sx, sy, sz] = g.semi ?? [g.radius, g.radius, g.radius]
  const qx = (ox - g.centre[0]) / (sx * share), qy = (oy - g.centre[1]) / (sy * share), qz = (oz - g.centre[2]) / (sz * share)
  if (qx * qx + qy * qy + qz * qz <= 1) return false
  const ex = (px - ox) / (sx * share), ey = (py - oy) / (sy * share), ez = (pz - oz) / (sz * share)
  const len2 = ex * ex + ey * ey + ez * ez
  if (!(len2 > 0)) return false
  // The nearest the segment comes to the centre, in the unit-sphere frame.
  const t = Math.max(0, Math.min(1, -(qx * ex + qy * ey + qz * ez) / len2))
  const cx = qx + ex * t, cy = qy + ey * t, cz = qz + ez * t
  return cx * cx + cy * cy + cz * cz < 1
}
