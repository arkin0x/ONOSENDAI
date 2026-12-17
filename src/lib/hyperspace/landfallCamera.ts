/**
 * landfallCamera.ts: where the camera stands for a view of a point on Earth's
 * surface (a landfall, a point picked on the globe, a place typed into the
 * View panel), so it never looks at the ground from inside the planet.
 *
 * The rig's plain reframe (scene/Scene.tsx) puts the camera START_DISTANCE
 * cells along the screen's out axis from what it looks at. For a point in
 * open space that is right. For a point on Earth it ignores the ground: a
 * stop link (/C/<root>) to block 1's landfall put the camera 2.7 cells above
 * the far side of the globe at 2^52, looking across and through it, and a
 * zoom keeps the orbit's distance and angle in cells (lib/zoomOrbit.ts), so
 * at 2^49, where Earth is 97 cells in radius, the same offset was deep inside
 * the planet (owner's queue item 44, found 2026-12-10).
 *
 * Three rules fix it, all decided here in plain numbers so they can be
 * tested without a canvas:
 *
 * - The reframe onto a surface point stands the camera up from the ground:
 *   along the outward radial at the point (Earth's centre through the point),
 *   leaned LANDFALL_TILT_DEG for a 3/4 look, so the point sits mid screen
 *   with the planet's curve and limb behind it.
 * - The camera's up is the screen's (render +y) for every view, so a point
 *   whose radial points down the screen (Earth's southern part in the usual
 *   view) cannot be seen from above with the sky up. Such a point leans the
 *   other way (toward the screen's up), which keeps the line of sight well
 *   off the camera's up; the sky is then down on screen. A stop link turns
 *   the view first instead (skyTurns, store/landfallTurn.ts), once, so its
 *   landfall is seen with the sky up; nothing else turns the view.
 * - A zoom never leaves the camera inside the planet: only when the camera
 *   ends up inside the ground's sphere, or within GROUND_CLEARANCE_CELLS of
 *   it, does it rise (same distance, same bearing round the target) to
 *   GROUND_MIN_ELEVATION_DEG above the ground under the target. An orbit
 *   that stays outside keeps its angle through every zoom (2026-10-01 rule),
 *   however low it is.
 *
 * Anything else (a port, a coordinate in ideaspace or in open dataspace,
 * Earth's centre) gets exactly the framing it always had.
 */

import type { Quaternion } from 'three'
import { rotateView, viewAxes, type Position, type RotateDirection, type ViewAxes } from '../space'
import { onEarthSurface, type FocusLike } from './interest'

export type V3 = [number, number, number]

/** §9.7: Earth's centre is the half-axis point on all three axes. */
const CENTRE = 1n << 84n

/**
 * How far the landfall framing leans off straight overhead, degrees: a 3/4
 * look, steep enough that the ground reads as ground and the point stays mid
 * screen, shallow enough that the planet's curve shows behind it.
 */
export const LANDFALL_TILT_DEG = 40

/**
 * How far the point's radial may point below the screen's level, degrees,
 * before the lean flips toward the screen's up (behind) and a stop link turns
 * the view (skyTurns). Above it the lean keeps the sky up on screen and the
 * line of sight at least 30 degrees off the camera's up.
 */
export const SKY_MIN_DEG = -20

/** A turned view's radial must point at least this far up the screen, degrees, for a single turn to do. */
const SKY_TURN_DEG = 20

/**
 * How near the ground's sphere, in cells, a zoom may leave the camera before
 * the clamp raises it: a quarter cell, so even an orbit skimming the ground
 * a cell up, or a degree or two over it, keeps its angle.
 */
export const GROUND_CLEARANCE_CELLS = 0.25

/**
 * The elevation above the ground's tangent plane under the target that the
 * zoom clamp raises a camera to, degrees. At the rig's 26 cell start that is about 9
 * cells of clearance; at the orbit's 2 cell minimum, 0.7 cells, still well
 * clear of the near plane.
 */
export const GROUND_MIN_ELEVATION_DEG = 20

const RAD = Math.PI / 180

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2])

/**
 * The outward radial at a focus on Earth's surface, unit length, in
 * cyberspace axes (x, y, z); null when the focus is not a point on Earth's
 * ground in dataspace (the same test the sphere of interest makes).
 */
export function surfaceUp(focus: FocusLike | null): V3 | null {
  if (focus === null || focus.plane !== 0 || !onEarthSurface(focus.position)) return null
  return radialFrom(focus.position)
}

/** Unit vector from Earth's centre through `p`, cyberspace axes; null at the centre itself. */
export function radialFrom(p: Position): V3 | null {
  const v: V3 = [Number(p.x - CENTRE), Number(p.y - CENTRE), Number(p.z - CENTRE)]
  const l = len(v)
  return l > 0 ? [v[0] / l, v[1] / l, v[2] / l] : null
}

/** A cyberspace-axes vector in the view's render axes, as Earth is placed (Earth.tsx earthInRender). */
export function toRender(v: V3, axes: ViewAxes): V3 {
  const c = { x: v[0], y: v[1], z: v[2] }
  return [c[axes.right.axis] * axes.right.dir, c[axes.up.axis] * axes.up.dir, c[axes.out.axis] * axes.out.dir]
}

/**
 * Which way along the ground the landfall framing leans, unit length, render
 * axes, for a camera whose up is the screen's (render +y).
 *
 * Normally away from the screen's up laid flat on the ground, so the camera
 * looks forward and down with the sky above the point; its line of sight is
 * then (radial elevation - tilt) off level. For a radial pointing more than
 * SKY_MIN_DEG below level that comes within 30 degrees of the camera's up
 * (exactly along it about 50 degrees down), so there the lean goes toward
 * the screen's up instead: the line of sight is then (radial elevation +
 * tilt) off level, at least 40 degrees off the camera's up, and the sky is
 * down on screen, which no lean can avoid without turning the view. Straight
 * along the screen's up or down there is no such direction, and the lean goes
 * toward the viewer (render +z).
 */
function behind(up: V3): V3 {
  const k = up[1]
  const t: V3 = [-up[0] * k, 1 - up[1] * k, -up[2] * k]
  const l = len(t)
  const sign = k < Math.sin(SKY_MIN_DEG * RAD) ? 1 : -1
  if (l > 1e-6) return [(sign * t[0]) / l, (sign * t[1]) / l, (sign * t[2]) / l]
  const kz = up[2]
  const z: V3 = [-up[0] * kz, -up[1] * kz, 1 - up[2] * kz]
  const lz = len(z)
  return [z[0] / lz, z[1] / lz, z[2] / lz]
}

/**
 * The offset from a surface point to the camera, render cells: `distance`
 * out from it, along `up` (the outward radial, render axes, unit length)
 * leaned LANDFALL_TILT_DEG along the ground (behind).
 */
export function landfallOffset(up: V3, distance: number, tiltDeg = LANDFALL_TILT_DEG): V3 {
  const b = behind(up)
  const c = Math.cos(tiltDeg * RAD)
  const s = Math.sin(tiltDeg * RAD)
  return [(c * up[0] + s * b[0]) * distance, (c * up[1] + s * b[1]) * distance, (c * up[2] + s * b[2]) * distance]
}

/**
 * The offset the rig's reframe gives a view: straight along the screen's out
 * axis for anything but a point on Earth's surface (exactly as before), and
 * the landfall framing for one.
 */
export function reframeOffset(focus: FocusLike | null, axes: ViewAxes, distance: number): V3 {
  const up = surfaceUp(focus)
  return up === null ? [0, 0, distance] : landfallOffset(toRender(up, axes), distance)
}

/**
 * The camera's offset from what it looks at, kept above the ground: `offset`
 * itself when the camera already stands at least `minElevationDeg` above the
 * ground's tangent plane, else the same distance at the same bearing round
 * the point, raised to that elevation. `up` is the outward radial at the
 * focus (render axes, unit length); `targetHeight` is how far what the camera
 * looks at sits above the ground through the focus, in cells (0 when it is
 * the focus itself), so a look at a point the cursor carried up into the sky
 * is not held to the ground's rule.
 */
export function keepAboveGround(offset: V3, up: V3, targetHeight = 0, minElevationDeg = GROUND_MIN_ELEVATION_DEG): V3 {
  const l = len(offset)
  if (!(l > 0)) return offset
  // The camera's height above the ground plane must be at least l * sin(min).
  const need = Math.min(1, (l * Math.sin(minElevationDeg * RAD) - targetHeight) / l)
  const along = dot(offset, up)
  if (along / l >= need) return offset
  // The bearing round the point: the offset laid flat on the ground; straight
  // down (or up) has none, so it takes the landfall framing's.
  let flat: V3 = [offset[0] - along * up[0], offset[1] - along * up[1], offset[2] - along * up[2]]
  const fl = len(flat)
  flat = fl > 1e-9 * l ? [flat[0] / fl, flat[1] / fl, flat[2] / fl] : behind(up)
  const sin = Math.max(-1, need)
  const cos = Math.sqrt(Math.max(0, 1 - sin * sin))
  return [(cos * flat[0] + sin * up[0]) * l, (cos * flat[1] + sin * up[1]) * l, (cos * flat[2] + sin * up[2]) * l]
}

/** Where the render radial points on screen: its height up the screen, render y, for the view `q`. */
function upScreen(up: V3, q: Quaternion): number {
  return toRender(up, viewAxes(q))[1]
}

/**
 * The 90 degree turns (rotateView, in order) that bring a surface point's
 * radial `up` (cyberspace axes, unit length) to point up the screen, so its
 * landfall framing has the sky up; none when it already points no lower
 * than SKY_MIN_DEG. One turn when one gets it SKY_TURN_DEG up the screen,
 * else the two that put its strongest axis straight up.
 */
export function skyTurns(up: V3, view: Quaternion): RotateDirection[] {
  if (upScreen(up, view) >= Math.sin(SKY_MIN_DEG * RAD)) return []
  const dirs: RotateDirection[] = ['up', 'down', 'left', 'right']
  let best: RotateDirection[] = []
  let bestY = -Infinity
  for (const a of dirs) {
    const y = upScreen(up, rotateView(view, a))
    if (y > bestY) { bestY = y; best = [a] }
  }
  if (bestY >= Math.sin(SKY_TURN_DEG * RAD)) return best
  for (const a of dirs) {
    const qa = rotateView(view, a)
    for (const b of dirs) {
      const y = upScreen(up, rotateView(qa, b))
      if (y > bestY + 1e-9) { bestY = y; best = [a, b] }
    }
  }
  return best
}

/** The ground's radius at a surface point, in cells at `scaleExp`: its own distance from Earth's centre. */
export function groundRadiusCells(p: Position, scaleExp: number): number {
  const v = [p.x - CENTRE, p.y - CENTRE, p.z - CENTRE].map(Number)
  return Math.hypot(v[0], v[1], v[2]) / 2 ** scaleExp
}

/**
 * After a zoom, with a surface point in view: the camera's new place when it
 * is inside the ground's sphere (Earth's centre `centre`, radius
 * `groundRadius`, render cells) or within GROUND_CLEARANCE_CELLS of it, else
 * null, so an orbit outside keeps its angle. The ground under the target is
 * the sphere's, along the radial through the target.
 */
export function zoomGroundClamp(camera: V3, target: V3, centre: V3, groundRadius: number): V3 | null {
  const fromCentre: V3 = [camera[0] - centre[0], camera[1] - centre[1], camera[2] - centre[2]]
  if (len(fromCentre) >= groundRadius + GROUND_CLEARANCE_CELLS) return null
  const t: V3 = [target[0] - centre[0], target[1] - centre[1], target[2] - centre[2]]
  const tl = len(t)
  if (!(tl > 0)) return null
  const up: V3 = [t[0] / tl, t[1] / tl, t[2] / tl]
  const off: V3 = [camera[0] - target[0], camera[1] - target[1], camera[2] - target[2]]
  const kept = keepAboveGround(off, up, tl - groundRadius)
  return kept === off ? null : [target[0] + kept[0], target[1] + kept[1], target[2] + kept[2]]
}
