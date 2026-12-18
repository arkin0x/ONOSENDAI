/**
 * walkAnchor.ts: movement anchoring, the arithmetic (arkinox, RULED
 * 2026-12-18; research in onosendai/movement-rate-2026-12-18/FINDINGS.md).
 *
 * WALK used to publish a movement action (kind 3333) every 1.3 to 1.8 s while
 * walking, about 2,000 an hour, each about 8 KB. Now, on by default for
 * everyone and in this client only (no spec change), a walk publishes one
 * only:
 *
 * | When | Why |
 * |---|---|
 * | you stop (store/useWalk.ts WALK_SETTLE_MS still) | where you stand is on the chain |
 * | every ANCHOR_EVERY_MS while you keep moving | others see you, and a reload loses little |
 * | early, before the straight line from the last published point would cross a wall | DECK-0003 §1.12 (D3, line-of-sight anchors only): no published hop goes through a wall |
 *
 * plus, as before, wherever one hop would cost more than the walk's segment
 * budget or cross a line above h12 (store/useWalk.ts segmentAffordable,
 * lib/walkSidestep.ts withinWalkHop).
 *
 * Why fewer, longer hops are sound (spec §4.8 and §5.2): a hop's Cantor work
 * is per axis at the LCA of its two ends, so one long hop never costs more
 * than the short hops it replaces, and each hop pays its own temporal tree at
 * the terrain's K, so fewer hops cost less in all. Verifiers check each hop's
 * two ends, its terrain and its previous id, never the path between, so a
 * longer hop is checked exactly as a short one is.
 *
 * Pure: no store, no walls. The walls are a `clear` question the caller
 * asks (store/walkWalls.ts sightLine).
 */

import type { Position } from './space'

/** While you keep moving, a movement action at least this often, ms of the walk's own clock (lib/stallDt walkNow). */
export const ANCHOR_EVERY_MS = 10_000

/** Whether the straight hop from `a` to `b` may be published: clear of walls, and whatever else the caller holds a hop to. */
export type Clear = (a: Position, b: Position) => boolean

const same = (a: Position, b: Position): boolean => a.x === b.x && a.y === b.y && a.z === b.z

type Axis = 'x' | 'y' | 'z'

/** The axes `a` and `b` differ on, in x, y, z order. */
function differing(a: Position, b: Position): Axis[] {
  return (['x', 'y', 'z'] as const).filter((k) => a[k] !== b[k])
}

/** Every order of `list`. */
function orders<T>(list: readonly T[]): T[][] {
  if (list.length <= 1) return [list.slice()]
  const out: T[][] = []
  list.forEach((first, i) => {
    for (const rest of orders([...list.slice(0, i), ...list.slice(i + 1)])) out.push([first, ...rest])
  })
  return out
}

/**
 * The points one hop from `a` to `b` could turn at, to go round what is
 * between them, best first. `up` is the walk's up (gravity's, or the
 * world's +Y with gravity off): heights are along it.
 *
 * | Kind | Points | Goes round |
 * |---|---|---|
 * | a corner | each axis of the point `a`'s or `b`'s (not `a` or `b`), climbing first when `b` is higher and dropping last when it is lower | a wall's corner (an L round it), a ledge walked off and fallen from, a riser climbed and stepped onto |
 * | a lift | `a` or `b`, one or two gibsons higher than the higher of the two | the noses of a flight of stairs: straight up from the foot, then one line down onto the tread you stand on (a whole flight in two hops), or one line up and then down |
 */
export function viaPoints(a: Position, b: Position, up: Axis): Position[] {
  const axes = differing(a, b)
  if (axes.length === 0) return []
  const out: Position[] = []
  // Corners: every mix of the two ends' coordinates but the ends themselves.
  const n = axes.length
  for (let mask = 1; mask < (1 << n) - 1; mask++) {
    const p: Position = { ...a }
    axes.forEach((k, i) => { if (mask & (1 << i)) p[k] = b[k] })
    out.push(p)
  }
  // Climbing: the corner at b's height first (up, then along). Dropping: at a's height first (along, then down).
  const climbing = b[up] > a[up]
  out.sort((p, q) => {
    const score = (v: Position): number => (climbing ? (v[up] === b[up] ? 0 : 1) : (v[up] === a[up] ? 0 : 1))
    return score(p) - score(q)
  })
  const top = a[up] > b[up] ? a[up] : b[up]
  for (const d of [1n, 2n]) {
    out.push({ ...a, [up]: top + d })
    out.push({ ...b, [up]: top + d })
  }
  return out.filter((p) => !same(p, a) && !same(p, b))
}

/**
 * How one published hop, or two, takes a walker from `a` to `b`, each hop
 * `clear`: `{ via: null }` when the straight hop is; else `{ via }`, a point
 * from viaPoints with both hops through it clear; else null.
 */
export function viaOf(a: Position, b: Position, clear: Clear, up: Axis): { via: Position | null } | null {
  if (same(a, b) || clear(a, b)) return { via: null }
  for (const v of viaPoints(a, b, up)) if (clear(a, v) && clear(v, b)) return { via: v }
  return null
}

/**
 * The points between `a` and `b` that one move along each axis in turn
 * passes, for every order of the axes they differ on, `up` first when it is
 * one of them. The corners only: `b` is not in a list.
 */
export function cornerPaths(a: Position, b: Position, up: Axis): Position[][] {
  const axes = differing(a, b)
  const all = orders(axes)
  if (axes.includes(up)) all.sort((p, q) => (q[0] === up ? 1 : 0) - (p[0] === up ? 1 : 0))
  return all.map((order) => {
    const out: Position[] = []
    let at: Position = { ...a }
    for (const k of order.slice(0, -1)) {
      at = { ...at, [k]: b[k] }
      out.push(at)
    }
    return out
  })
}

/**
 * The hops that take a walker from `a` to `b`, each one `clear`: `[b]` when
 * the straight one is; else round one point (viaOf: a wall's corner, a
 * stair's noses); else round two, one axis at a time (cornerPaths), for a
 * step that changes all three axes; then `b`. Null when no way is clear: the
 * caller publishes the step as it was walked (each part of it was held to
 * the walls by WALK's own step rules) and counts it (noteAnchorMiss).
 */
export function splitStep(a: Position, b: Position, clear: Clear, up: Axis): Position[] | null {
  if (same(a, b)) return []
  const way = viaOf(a, b, clear, up)
  if (way) return way.via ? [{ ...way.via }, { ...b }] : [{ ...b }]
  for (const corners of cornerPaths(a, b, up)) {
    if (corners.length < 2) continue
    const legs = [a, ...corners, b]
    let ok = true
    for (let i = 1; i < legs.length && ok; i++) ok = clear(legs[i - 1], legs[i])
    if (ok) return [...corners.map((c) => ({ ...c })), { ...b }]
  }
  return null
}

/** How many steps no clear way could be found for, published as walked (splitStep null): for tests and ?diag. */
let misses = 0
export function anchorMisses(): number {
  return misses
}
export function resetAnchorMisses(): void {
  misses = 0
}
/** One more step published as walked: no clear way round it was found (splitStep null). */
export function noteAnchorMiss(): void {
  misses++
}

/**
 * The hops to publish for a walker that went from `start` through `points`
 * in order (each point a place it stood): few, each `clear`. From each
 * anchor the hop goes on through the points for as long as one straight hop
 * from the anchor to the next of them stays clear (a string pulled along the
 * way it went), and ends at the last such point. A step between two
 * neighbours that is not clear itself goes round its corner (splitStep). The
 * last point is always the last hop's end, so the walker is published
 * exactly where it is. Each point is asked about once per anchor it is
 * reached from, so a long ride's trail costs a line test a point or so, not
 * one for every pair.
 */
export function anchorPath(start: Position, points: readonly Position[], clear: Clear, up: Axis): Position[] {
  const out: Position[] = []
  let from = start
  let i = 0
  while (i < points.length) {
    // As far along the points as one clear hop from `from` goes.
    let j = i
    while (j < points.length && (same(points[j], from) || clear(from, points[j]))) j++
    if (j > i) {
      const reach = points[j - 1]
      if (!same(reach, from)) out.push({ ...reach })
      from = reach
      i = j
      continue
    }
    // Not even the next point: that one step goes round a corner (splitStep), or is published as walked.
    const legs = splitStep(from, points[i], clear, up)
    if (legs === null) { noteAnchorMiss(); out.push({ ...points[i] }) } else out.push(...legs)
    from = points[i]
    i++
  }
  return out
}
