/**
 * route.ts - ROUTE on a sprite's card (owner, 2026-12-25: "a button where you could see their route and it would zoom
 * out until you could see their whole route in one screen and it would have the route traced and show their current
 * position").
 *
 * Pure. Which route a sprite shows, and the zoom and middle that fit it on one screen. The store that shows it and keeps
 * the view with the sprite is store/spriteFollow.ts; the line and the mark are scene/SpriteRoute.tsx.
 *
 * WHICH ROUTE. A sprite's path is fixed by the blocks and the same for everyone (DECK-0011 §5), so any stretch of it can
 * be worked out. A watched sprite's route is its trail since WATCH (watch.ts trailOf), the one the scene already draws
 * faintly; any sprite's, watched or not, is at most its newest ROUTE_TURNS turns, about eight hours of blocks. A
 * traveller's glides are hundreds or thousands of gibsons each, so that limit is what keeps its route to one screen a
 * player can still read, and the line to a few dozen points.
 *
 * THE FIT. The view looks at the middle of the route and where the sprite is now, at the closest zoom where the farthest
 * of them from there is inside ROUTE_FILL of the screen's narrower half. A change of zoom frames the camera straight on
 * from START_DISTANCE cells (scene/Scene.tsx), so the half height is that distance times tan(angle / 2), the angle being
 * the camera's real one (the portrait lens widens it on a phone held upright, store/portraitFov.ts); a phone held upright
 * is narrower than it is tall, and its half width is that times its aspect.
 */

import type { Position } from '../space'
import { MAX_SCALE_EXP } from '../space'
import type { Units } from './motion'
import type { Sprite } from './resident'
import { isMissing, targetOf, trailOf, turnBefore, TRAIL_TURNS, type Missing, type PathCtx, type PathNow, type Trail, type WatchMark } from './watch'

/** The most turns a route holds: the trail's own limit, about eight hours of blocks. */
export const ROUTE_TURNS = TRAIL_TURNS
/** The share of the screen's narrower half the route may fill. */
export const ROUTE_FILL = 0.8
/** The camera's distance and field of view after a change of zoom (scene/Scene.tsx START_DISTANCE, scene FOV). */
const START_DISTANCE = 26
const FOV_DEG = 55
/** Half the screen's height in cells at that distance and a vertical angle of `fov` degrees. */
const halfHeight = (fov: number): number => START_DISTANCE * Math.tan((fov / 2) * Math.PI / 180)
/** Half the screen's height in cells at that distance with FOV. */
export const ROUTE_HALF_HEIGHT_CELLS = halfHeight(FOV_DEG)

/**
 * The newest `cap` turns of `s`'s path up to the start of the glide it is in at `now`, oldest first: the same points
 * a watch's trail has once it reaches back past them. Null when it has passed no turn the headers held show.
 */
export function recentRoute(s: Sprite, now: PathNow, ctx: PathCtx, cap = ROUTE_TURNS): Trail | Missing | null {
  const last = now.kLo - 1
  const turns: number[] = []
  for (let v: number | null = last; v !== null && turns.length < cap; ) {
    turns.push(v)
    const before: number | null | Missing = turnBefore(s, v, ctx)
    if (isMissing(before)) return before
    v = before
  }
  if (turns.length === 0) return null
  turns.reverse()
  const points = new Float64Array(turns.length * 3)
  for (let i = 0; i < turns.length; i++) {
    const t = targetOf(s, turns[i], ctx)
    if (isMissing(t)) return t
    points[i * 3] = t[0]; points[i * 3 + 1] = t[1]; points[i * 3 + 2] = t[2]
  }
  return { last, points, whole: false }
}

/** The route ROUTE shows: the trail since WATCH when there is one (`mark`), else the newest turns. */
export function routeOf(s: Sprite, mark: WatchMark | null, now: PathNow, ctx: PathCtx, cap = ROUTE_TURNS): Trail | Missing | null {
  if (mark) {
    const t = trailOf(s, mark, now, ctx, cap)
    if (t !== null) return t
  }
  return recentRoute(s, now, ctx, cap)
}

/**
 * The middle of a route and the sprite now (gibsons), and how far the farthest of them is from it, gibsons. `across`:
 * the two axes (0 x, 1 y, 2 z) the screen shows, right and up; the depth then counts for nothing in the radius, as the
 * camera looks straight along it after a change of zoom. Left out, all three count.
 */
export function routeFrame(base: readonly [bigint, bigint, bigint], points: ArrayLike<number>, P: Units, across?: readonly [number, number]): { centre: Position; radius: number } {
  const lo = [P[0], P[1], P[2]], hi = [P[0], P[1], P[2]]
  for (let i = 0; i + 2 < points.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], points[i + a])
      hi[a] = Math.max(hi[a], points[i + a])
    }
  }
  const mid = [0, 1, 2].map((a) => (lo[a] + hi[a]) / 2 / 65536)
  const centre = { x: base[0] + BigInt(Math.round(mid[0])), y: base[1] + BigInt(Math.round(mid[1])), z: base[2] + BigInt(Math.round(mid[2])) }
  const radius = Math.hypot(...(across ?? [0, 1, 2]).map((a) => (hi[a] - lo[a]) / 2 / 65536))
  return { centre, radius }
}

/**
 * The closest zoom at which `radius` gibsons fit ROUTE_FILL of the narrower half of a screen `aspect` (width / height)
 * wide whose camera's vertical angle is `fov` degrees; never closer than `floor`.
 */
export function routeScale(radius: number, aspect: number, floor: number, fov = FOV_DEG): number {
  const tall = fov > 0 && fov < 180 ? halfHeight(fov) : ROUTE_HALF_HEIGHT_CELLS
  const half = ROUTE_FILL * tall * Math.min(1, aspect > 0 ? aspect : 1)
  const fit = radius > half ? Math.ceil(Math.log2(radius / half) - 1e-9) : 0
  return Math.min(MAX_SCALE_EXP, Math.max(floor, fit))
}
