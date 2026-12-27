/**
 * walkStep.ts - one WALK press over stairs: the automatic step-up and
 * step-down (arkinox, 2026-10-23: "build the automatic stair step-up. I
 * think it should only work when bumping a shard with collision turned on").
 * Design: onosendai/gravity-walk-assessment-2026-10-23.md §3, decision 1.
 *
 * It is built only on the walls' own question, stepLimit (store/walkWalls.ts),
 * so it holds by exactly the faces the constraint holds by: those of a shard
 * set to ALL, or to OPAQUE while it is solid and fully opaque (DECK-0003
 * §1.12). A shard without collision has no faces here, so it is never
 * climbed, never stood on and never stepped down onto: you pass through it
 * as before.
 *
 * Standing means a blocking face is less than a gibson below you, which is
 * where the constraint stops a walker coming down onto a floor, and where
 * the Maze Kit puts its avatar ("one gibson above the sill"). Only while you
 * stand, and only under GRAVITY, does a level press (X or Z) do more than it did:
 *
 * | Case | What the press does |
 * |---|---|
 * | the way ahead is clear | the same step as before |
 * | a blocking face is in the way | the same step lifted by 1 gibson, else by 2: the lift must be clear (headroom, for the whole body), the step at the lifted height must be clear, and you must stand where it lands (on top of what was in the way) with the body's whole height clear over you; the smallest lift whose step is clear is taken |
 * | no lift up to 2 works | the step stops short, as before: a wall, a riser of 3 or more, a ceiling in the way, or a parapet or a rail with nothing to stand on beyond it |
 * | a blocking face is in the way of the point but not of the feet (on a lattice shard the point sits a whole gibson over the floor, so a block or lintel at head height is in its own plane; feetClear) | it is the body alone that meets it: lifted by 1 at most, as in the row below, so never onto a block hanging at head height |
 * | the way ahead is clear, but where it lands the body (the avatar's height, `body`) has less room than it needs between the ground and a face over it (a block at head height, a gap lower than the avatar, a log lying a little above the ground) | it is held as a blocking face is: lifted onto it by 1 at most (a log; never onto a block hanging at head height), else stopped short, never walked in under it; a walker already short of room (flown, fallen or jumped in) is never held going somewhere with as much room, more, or a little less (TIGHTER), and walks on and out, but never into a gap a block lower |
 * | after the step a blocking floor is 1 or 2 gibsons further down than standing height | it settles onto it, so you are standing again |
 * | no blocking floor within that | you stay at your height, as before |
 *
 * With GRAVITY off you fly, and a level press keeps your height (arkinox,
 * 2026-11-28: "When I have gravity off, when I am flying near blocks
 * underneath me, I seem to stick to them and I fall into holes, even though
 * gravity is off"): the step is exactly the one stepLimit gives, with no
 * settle down onto a floor or into a hole, and no lift up onto what is in
 * the way either. A block in the way holds you at its face, as a wall does,
 * and Up (Space) takes you over it: a lift you did not ask for is a change of
 * height in flight, the same surprise as a settle, and with Up a key away it
 * saves nothing. Floors and walls still hold, as every face does.
 *
 * The walker is a point with a body over it (arkinox, 2026-12-08: the
 * avatar collides with its bounding box, not its feet alone): its feet on
 * the ground, or on its gibson's floor in the air, and its head the avatar's
 * height over them (store/walkBody.ts walkerBody). Up to a tile, the body is
 * held as the point is, flying or walking: a level step never takes it in
 * under a face lower than its head, and a step up (a flight up, a jump,
 * store/walkGravity.ts jumpRise) stops with its head under a ceiling. The
 * point alone still stands on floors, climbs stairs and settles, exactly as
 * before; the body only ever holds a step short.
 *
 * A press of 2 to 16 gibsons (zoom 2^1 to 2^4, up to one tile) is walked
 * here as 1-gibson substeps, each with its step-up and step-down, so a coarse
 * press up a stair climbs it instead of stopping at the foot. Past a tile,
 * and for every press up or down, the step is exactly the one stepLimit
 * gives.
 *
 * The lift is counted from where you stand, which is up to a gibson above
 * the floor, so with a lift of 2 a riser climbs when its top is less than 2
 * above your standing height: every riser of 1 or 2 on the lattice (both
 * Maze Kit stairs, 53 and 58 degrees, with runs of 0.75 and 0.67, where one
 * gibson forward can cross two risers), and the kit's low water caps (2.2,
 * as the assessment listed); never a riser of 3.
 *
 * With gravity on (store/useWalk.ts), a press that walks off an edge with
 * no floor within a step-down stops on the first gibson past the edge,
 * where the fall starts: the press does not carry on through the air.
 *
 * Every piece of the move is a straight step stepLimit has cleared (the
 * lift, the step at the lifted height, the settle), so the landing is
 * reached from where you stood without crossing a blocking face: it is never
 * inside geometry you were outside of, never past a ceiling, and never on a
 * face. The chain sees none of this: the walk publishes where you went, as
 * one straight hop per segment (store/useWalk.ts), the same as any move
 * between those two places.
 *
 * Up, down, the floor and the lift are along the walker's gravity, `down`
 * (lib/walkDown.ts: the axis nearest the screen's down, arkinox
 * 2026-11-10), cyberspace -Y unless the view is turned.
 */

import { clampAxis, type AxisDirection, type AxisName, type Position } from '../lib/space'
import { WORLD_DOWN, raised, upOf } from '../lib/walkDown'
import { REST_FLOOR, bodyWalls, faceDistance, stepLimit, underSolid, type WallItem, type WallStop } from './walkWalls'

/** The highest a press lifts you over what is in its way, in gibsons: the Maze Kit's stairs need 2. */
export const STEP_UP_MAX = 2n

let upMax = STEP_UP_MAX
/** The highest riser a step climbs now: STEP_UP_MAX, or less while something holds the walker to less (Mossweave: store/mossCaught.ts). */
export function stepUpMax(): bigint {
  return upMax
}
/**
 * A riser that is climbed no higher than the walk's own stair, wherever it stands (Mossweave: store/mossCaught.ts sets
 * this, so the walk knows nothing of what the riser is made of). Asked of a step from `at` held by a face the way
 * `dir` along `axis`, with down `down`: the most gibsons that step may be lifted, or null for the walk's own.
 */
export type LiftCap = (at: Position, axis: AxisName, dir: 1 | -1, down: Readonly<AxisDirection>) => bigint | null
let liftCap: LiftCap | null = null
export function setLiftCap(cap: LiftCap | null): void {
  liftCap = cap
}
/** The highest riser a step from `at` the way `dir` along `axis` climbs: the walk's own (stepUpMax), or less where a riser says so (setLiftCap). */
export function liftMost(at: Position, axis: AxisName, dir: 1 | -1, down: AxisDirection): bigint {
  const own = stepUpMax()
  const cap = liftCap ? liftCap(at, axis, dir, down) : null
  return cap === null || cap > own ? own : cap < 0n ? 0n : cap
}

/** Hold the climb to `most` gibsons (never over STEP_UP_MAX); null for the walk's own. */
export function setStepUpMax(most: bigint | null): void {
  upMax = most === null || most > STEP_UP_MAX ? STEP_UP_MAX : most < 0n ? 0n : most
}

/** The furthest a press settles you down onto a floor, in gibsons. */
export const STEP_DOWN_MAX = 2n

/** The longest press walked as substeps with step-up and step-down: one Maze Kit tile, zoom 2^4. */
export const STEP_SUBSTEP_MAX = 16n

/** Where a press goes, and the shard that held it short, if one did. */
export interface WalkStep {
  to: Position
  /** The shard whose face stopped the press short, or null when it went its full way (climbing included). */
  by: WallItem | null
  /** Whether the face that stopped it is of an object no one can see (WallStop `unseen`), from the same stop as `by`. */
  unseen?: boolean
}

/** A stop's `by` and `unseen` together, from one WallStop. */
function stopOf(to: Position, wall: { by: WallItem | null; unseen?: boolean }): WalkStep {
  return { to, by: wall.by, ...(wall.by && wall.unseen !== undefined ? { unseen: wall.unseen } : {}) }
}

/**
 * Whether a blocking face is less than a gibson below `at`: you stand on it.
 * With `gravity`, a floor in your own plane with open space above it is under
 * you too (stepLimit `stand`). Below is along `down`.
 */
export function standing(at: Position, items: readonly WallItem[], gravity = false, down: AxisDirection = WORLD_DOWN): boolean {
  const under = stepLimit(at, down.axis, down.dir, 1n, items, gravity && down)
  return under.reach === 0n && under.by !== null
}

/**
 * The body a walker has when no avatar is given (a caller that does not know
 * it, and the tests written before bodies): the room it needs between the
 * ground it stands on and a face over it, in gibsons. It was every walker's,
 * the eye's height (the Ship's is 1.33) and a little over it: the walker is
 * a point, so a level step went in under anything whose underside was over
 * that point, a fallen log or a rock lying a little above the ground, and
 * the eye was then inside it, or pulled down under it (arkinox, 2026-12-02:
 * "spots where I still fall into the surface oddly"). WALK now gives the
 * avatar's own height (store/walkBody.ts walkerBody, lib/avatar.ts
 * avatarBodyHeight; arkinox, 2026-12-08: the avatar collides with its
 * bounding box), so a block at any height the avatar fills holds it, and a
 * gap lower than the avatar is never squeezed through.
 */
export const BODY_ROOM = 1.5

/** How far under the body still counts as it: a way exactly as tall as the body, measured, can be a hair less. */
const ROOM_SLACK = 1e-3

/**
 * How far under the walker's point the body's feet are, in gibsons: on the
 * ground when there is ground within a gibson under the point, else on the
 * point's gibson's floor (REST_FLOOR), which is where the avatar is drawn
 * standing (store/walkWalls.ts restDrop). Ground whose top is in `at`'s own
 * plane (on a whole gibson, as a walker stands on it) is met at 0.
 */
function feetUnder(at: Position, items: readonly WallItem[], down: AxisDirection): number {
  const under = faceDistance(at, down.axis, down.dir, items, 2n, null, down)
  return under === null || under > 1 ? REST_FLOOR : under
}

/** How far over the walker's point a face over the body is looked for, in whole gibsons: past the body's top. */
function bodySpan(body: number): bigint {
  return BigInt(Math.ceil(body)) + 1n
}

/**
 * The room at `at`: how far it is from the body's feet (feetUnder) to a face
 * over the point, or Infinity when that is `body` or more, or there is
 * nothing over it within the body's reach. A body of 0 always fits. `feet`
 * is feetUnder at `at` when the caller has it already.
 */
function roomAt(at: Position, items: readonly WallItem[], down: AxisDirection, body: number, feet?: number): number {
  const rise = upOf(down)
  // Over the feet is the body's: a wall that holds only the feet (STAY IN THIS CHUNK's top) is never in its way.
  const over = faceDistance(at, rise.axis, rise.dir, bodyWalls(items), bodySpan(body))
  if (over === null || over >= body) return Infinity
  const under = feet ?? feetUnder(at, items, down)
  if (over + under >= body - ROOM_SLACK) return Infinity
  return over + under
}

/**
 * How much less room than it already has, in gibsons, a walker short of room
 * may still walk into: anything short of a block lower. Floors and roofs
 * that slope, or boulders a little lower on every side of a crack, leave it
 * a little less room at each step, and it walks on and out of them; a
 * ceiling a whole block lower (a gap lower than the one it is in) holds it.
 */
const TIGHTER = 0.5

/** How far over the feet (feetUnder) feetClear asks: clear of the ground they stand on, under any riser that starts there. */
const FEET_CLEAR = 0.125

/**
 * Whether the feet's own level is clear one gibson along `axis` and `dir`:
 * the level step measured FEET_CLEAR over the feet (feetUnder) rather than
 * at the walker's point. When the point is held but this is clear, only the
 * body is in the way (a block or lintel at head height, on a lattice shard
 * where the point sits a whole gibson over the floor), and walkStep lifts
 * by 1 at most (lifted).
 */
function feetClear(at: Position, axis: AxisName, dir: 1 | -1, items: readonly WallItem[], down: AxisDirection): boolean {
  // Any face the step would meet, even one it would end on (as stepLimit holds you at it), is in the feet's way.
  return faceDistance(at, axis, dir, items, 1n, upOf(down), false, FEET_CLEAR - feetUnder(at, items, down)) === null
}

/**
 * Whether going to `to` would put the body in less room than it needs
 * (`stop`, the face over `to`, or null), and the room at `to` (roomAt), so
 * the next substep, starting there, need not measure it again. `fromRoom`
 * gives the room where you stand, asked only when `to` is low: a walker that
 * already has less room than its body could only be there by flying,
 * falling, jumping or being HOPped in, and is never held going somewhere with
 * as much room, more, or less by under TIGHTER, so it walks on and out, never
 * trapped; it is held going into a gap a block lower than the one it is in,
 * so a body that is short of room never squeezes through a lower one either.
 */
function lowOver(fromRoom: () => number, to: Position, items: readonly WallItem[], down: AxisDirection, body: number): { stop: WallStop | null; room: number } {
  const room = roomAt(to, items, down, body)
  if (room === Infinity) return { stop: null, room }
  const was = fromRoom()
  if (was !== Infinity && room > was - TIGHTER) return { stop: null, room }
  return { stop: overBody(to, items, down, body), room }
}

/** The face over the body at `at` that leaves it too little room, as a stop (the WALL chip names it), or null when none is named. */
function overBody(at: Position, items: readonly WallItem[], down: AxisDirection, body: number): WallStop | null {
  const rise = upOf(down)
  const over = stepLimit(at, rise.axis, rise.dir, bodySpan(body), bodyWalls(items))
  return over.by ? over : null
}

/**
 * How far a rise of up to `reach` gibsons from `from`, straight up against
 * `down` (a jump, a flight up, what is left of an arc), may go with the body
 * still clear of what is over it: the most whole gibsons, 0 to `reach`, at
 * which the body has the room it needs (roomAt), and the face that held it
 * when that is short of `reach`. The point's own way up is the caller's to
 * clear (stepLimit): this only keeps the head out of the ceiling. A body
 * already short of room where it stands does not rise at all, since rising
 * only leaves it less.
 */
export function bodyRise(from: Position, reach: bigint, items: readonly WallItem[], down: AxisDirection, body: number): { rise: bigint; by: WallStop | null } {
  if (body <= 0 || reach <= 0n) return { rise: reach, by: null }
  for (let k = 1n; k <= reach; k++) {
    if (roomAt(raised(from, down, k), items, down, body) !== Infinity) {
      return { rise: k - 1n, by: overBody(raised(from, down, k - 1n), items, down, body) }
    }
  }
  return { rise: reach, by: null }
}

/**
 * The body along a step the walls have already cleared for the walker's
 * point (stepLimit: `reach` gibsons from `from` along `axis` and `dir`),
 * for the plain step (gravity off, in the air, a press along gravity): the
 * step held on the last gibson before one where the body would have less
 * room than it needs and less than where it was (lowOver), with the face over
 * it; a step up against `down` held where the head would meet what is over
 * it (bodyRise); a step down, the feet first, is never held by it. Null when
 * the body goes the whole way.
 */
function bodyAlong(from: Position, axis: AxisName, dir: 1 | -1, reach: bigint, items: readonly WallItem[], down: AxisDirection, body: number): WalkStep | null {
  if (body <= 0 || reach <= 0n) return null
  if (axis === down.axis) {
    if (dir === down.dir) return null
    const up = bodyRise(from, reach, items, down, body)
    return up.rise < reach ? stopOf(raised(from, down, up.rise), up.by ?? { by: null }) : null
  }
  let at = from
  let room: number | null = null
  for (let k = 1n; k <= reach; k++) {
    const here = at
    const next = moved(from, axis, dir, k)
    const low = lowOver(() => (room ??= roomAt(here, items, down, body)), next, items, down, body)
    if (low.stop) return stopOf(at, low.stop)
    room = low.room
    at = next
  }
  return null
}

/** A stop's shard as a lift's `lid`, or null when it names none. */
function named(stop: WallStop | null): { by: WallItem; unseen?: boolean } | null {
  return stop?.by ? stop as { by: WallItem; unseen?: boolean } : null
}

/** Whether `a` and `b` are the same gibson. */
function samePlace(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z
}

/** `at` moved `n` gibsons along `axis` in direction `dir`. */
function moved(at: Position, axis: AxisName, dir: 1 | -1, n: bigint): Position {
  return { ...at, [axis]: at[axis] + BigInt(dir) * n }
}

/**
 * The 1-gibson step from `at` lifted onto what is in its way: up by 1, else
 * by 2, and then along. Both moves are cleared by stepLimit, so neither
 * crosses a blocking face nor ends within its tolerance of one, and the
 * smallest lift whose step is clear must land you standing: on top of the
 * riser, never over a rail into the air. Null when no lift works: a ceiling
 * over you (a solid whose underside is in your own plane included), nothing
 * clear at either height, or nothing to stand on. A solid over you that
 * refused it is named (`lid`, with whether it can be seen when the walls'
 * stop said), so the WALL chip names it and not the riser. The room where
 * it lands comes back with it.
 *
 * The body (arkinox, 2026-12-10: a single block or a lintel a block thick at
 * head height holds you; the step up lifts you only where the body fits):
 * the body must have its whole height clear over where it lands (roomAt),
 * short of room or not where it stands, and the lift must be clear for it
 * over where you stand: the head rises to the body's height over the feet
 * where they land, never through a ceiling on its way. `most` is the highest lift tried: STEP_UP_MAX
 * for a riser in the feet's way, 1 when only the body was held (a log lying a
 * little above the ground is climbed; a block hanging at head height, whose
 * top is 2 over the feet, is not).
 */
function lifted(at: Position, axis: AxisName, dir: 1 | -1, items: readonly WallItem[], down: AxisDirection, body: number, most: bigint = STEP_UP_MAX): { on: Position | null; lid: { by: WallItem; unseen?: boolean } | null; room?: number } {
  // A solid whose underside is in your own plane: no lift at all goes into it.
  const lid = underSolid(at, items, down)
  if (lid) return { on: null, lid: { by: lid } }
  const rise = upOf(down)
  for (let lift = 1n; lift <= most; lift++) {
    const up = raised(at, down, lift)
    if (clampAxis(up[rise.axis]) !== up[rise.axis]) return { on: null, lid: null }
    // Headroom: a face over you holds this lift and every higher one.
    if (stepLimit(at, rise.axis, rise.dir, lift, items).reach !== lift) return { on: null, lid: null }
    if (stepLimit(up, axis, dir, 1n, items, false, null, rise).reach !== 1n) continue
    const on = moved(up, axis, dir, 1n)
    if (!standing(on, items, true, down)) return { on: null, lid: null }
    // The body's whole height clear where it lands, and the face over it named when it is not.
    const feet = feetUnder(on, items, down)
    const room = roomAt(on, items, down, body, feet)
    if (room !== Infinity) return { on: null, lid: named(overBody(on, items, down, body)) }
    // And on the way up, over where you stand: the head rises to the body's height over the feet where they land, never through a ceiling.
    if (body > 0) {
      const top = Number(lift) - feet + body
      const over = faceDistance(at, rise.axis, rise.dir, bodyWalls(items), bodySpan(top))
      if (over !== null && over < top - ROOM_SLACK) return { on: null, lid: named(overBody(at, items, down, top)) }
    }
    return { on, lid: null, room }
  }
  return { on: null, lid: null }
}

/**
 * `at` settled onto a blocking floor 1 to STEP_DOWN_MAX gibsons further down
 * than standing height, and whether it stands there. It stays at `at` when
 * it stands already, or when there is no such floor (it does not stand
 * then). The settle is cleared by stepLimit and is the walls' own stop short
 * of the floor, so it ends at standing height.
 */
function settled(at: Position, items: readonly WallItem[], down: AxisDirection): { at: Position; standing: boolean } {
  const floor = stepLimit(at, down.axis, down.dir, STEP_DOWN_MAX + 1n, items, down)
  const to = raised(at, down, -floor.reach)
  if (floor.by === null || clampAxis(to[down.axis]) !== to[down.axis]) return { at, standing: false }
  return { at: to, standing: true }
}

/**
 * Where a WALK press of `length` gibsons from `from`, along `axis` in
 * direction `dir`, goes among `items`: the walls' stop short, with the
 * step-up and step-down above under `gravity` while you stand on a blocking
 * floor and step level, and a press off an edge stopping on the first gibson
 * past it. With gravity off, always the walls' stop short: you keep your
 * height. `down` is the walker's gravity: a press along its axis is the
 * plain step.
 */
export function walkStep(from: Position, axis: AxisName, dir: 1 | -1, length: bigint, items: readonly WallItem[], gravity = false, down: AxisDirection = WORLD_DOWN, body: number = BODY_ROOM): WalkStep {
  if (!gravity || axis === down.axis || length > STEP_SUBSTEP_MAX || !standing(from, items, true, down)) {
    const wall = stepLimit(from, axis, dir, length, items, false, null, upOf(down))
    // Up to a tile, the body too (bodyAlong): past it the avatar is drawn smaller than a step, and the step is the point's.
    const held = length <= STEP_SUBSTEP_MAX ? bodyAlong(from, axis, dir, wall.reach, items, down, body) : null
    return held ?? stopOf(moved(from, axis, dir, wall.reach), wall)
  }
  let at = from
  // The room where the walker stands (roomAt): carried from the substep that measured it, else measured when first asked.
  let room: number | null = null
  const roomHere = (): number => (room ??= roomAt(at, items, down, body))
  for (let n = 0n; n < length; n++) {
    let ahead: WallStop = stepLimit(at, axis, dir, 1n, items, false, null, upOf(down))
    // Clear ahead, but too low for the body: held as by a face, so lifted onto it or stopped.
    let landed: { at: Position; standing: boolean } | null = null
    let nextRoom: number | null = null
    // Held by the body alone (the feet's way clear, lowOver or feetClear): lifted by 1 at most (lifted).
    let byBody = false
    if (ahead.reach === 1n) {
      landed = settled(moved(at, axis, dir, 1n), items, down)
      const low = lowOver(roomHere, landed.at, items, down, body)
      if (low.stop) { ahead = { ...low.stop, reach: 0n }; landed = null; byBody = true } else nextRoom = low.room
    }
    // Held at the point with the feet's level clear: the body alone again.
    if (ahead.reach !== 1n && !byBody && body > 0 && feetClear(at, axis, dir, items, down)) byBody = true
    const lift = ahead.reach === 1n ? null : lifted(at, axis, dir, items, down, body, byBody ? 1n : liftMost(at, axis, dir, down))
    const next = lift ? lift.on : moved(at, axis, dir, 1n)
    // Held: the press stops on the last gibson it reached.
    // A lid overhead says nothing of its faces' owner (judged by the shard), a face over the landing what the walls said; else the stop ahead.
    if (next === null) return stopOf(at, lift?.lid ?? ahead)
    const floor = landed ?? settled(next, items, down)
    // A lift lands standing, so its settle stays where the lift measured the room.
    if (lift?.room !== undefined && samePlace(floor.at, next)) nextRoom = lift.room
    room = nextRoom
    at = floor.at
    // Off an edge higher than a step-down, with no floor near: the press
    // ends here, and the fall starts from this gibson.
    if (!floor.standing) break
  }
  return { to: at, by: null }
}
