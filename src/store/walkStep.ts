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
 * | a blocking face is in the way | the same step lifted by 1 gibson, else by 2: the lift must be clear (headroom), the step at the lifted height must be clear, and you must stand where it lands (on top of what was in the way); the smallest lift whose step is clear is taken |
 * | no lift up to 2 works | the step stops short, as before: a wall, a riser of 3 or more, a ceiling in the way, or a parapet or a rail with nothing to stand on beyond it |
 * | the way ahead is clear, but where it lands has less than BODY_ROOM between the ground and a face over it (a log or a rock lying a little above the ground) | it is held as a blocking face is: lifted onto it, else stopped short, never walked in under it |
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
import { faceDistance, stepLimit, underSolid, type WallItem } from './walkWalls'

/** The highest a press lifts you over what is in its way, in gibsons: the Maze Kit's stairs need 2. */
export const STEP_UP_MAX = 2n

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
 * The least room, in gibsons, a walker needs between the ground it stands
 * on and a face over it: the eye's height (the Ship's is 1.33) and a little
 * over it. The walker is a point, so a level step went in under anything
 * whose underside was over that point: a fallen log or a rock lying a
 * little above the ground. The eye was then inside it, or pulled down under
 * it (arkinox, 2026-12-02: "spots on the landscape kit where I still fall
 * into the surface oddly"). A way a gibson and a half tall still walks.
 */
export const BODY_ROOM = 1.5

/** How far under BODY_ROOM still counts as it: a whole-gibson tunnel's faces, measured, can be a hair closer. */
const ROOM_SLACK = 1e-3

/**
 * The face over `at` when there is less than BODY_ROOM between it and the
 * ground under `at` (both within two gibsons); null when there is room, or
 * nothing over it, or no ground under it.
 */
function lowOver(at: Position, items: readonly WallItem[], down: AxisDirection): WallItem | null {
  const rise = upOf(down)
  const over = faceDistance(at, rise.axis, rise.dir, items, 2n)
  if (over === null || over >= BODY_ROOM) return null
  const under = faceDistance(at, down.axis, down.dir, items, 2n)
  if (under === null || over + under >= BODY_ROOM - ROOM_SLACK) return null
  return stepLimit(at, rise.axis, rise.dir, 2n, items).by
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
 * refused it is named (`lid`), so the WALL chip names it and not the riser.
 */
function lifted(at: Position, axis: AxisName, dir: 1 | -1, items: readonly WallItem[], down: AxisDirection): { on: Position | null; lid: WallItem | null } {
  // A solid whose underside is in your own plane: no lift at all goes into it.
  const lid = underSolid(at, items, down)
  if (lid) return { on: null, lid }
  const rise = upOf(down)
  for (let lift = 1n; lift <= STEP_UP_MAX; lift++) {
    const up = raised(at, down, lift)
    if (clampAxis(up[rise.axis]) !== up[rise.axis]) return { on: null, lid: null }
    // Headroom: a face over you holds this lift and every higher one.
    if (stepLimit(at, rise.axis, rise.dir, lift, items).reach !== lift) return { on: null, lid: null }
    if (stepLimit(up, axis, dir, 1n, items, false, null, rise).reach !== 1n) continue
    const on = moved(up, axis, dir, 1n)
    // Standing where it lands, with room to stand in (BODY_ROOM): never lifted in under something either.
    return { on: standing(on, items, true, down) && !lowOver(on, items, down) ? on : null, lid: null }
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
export function walkStep(from: Position, axis: AxisName, dir: 1 | -1, length: bigint, items: readonly WallItem[], gravity = false, down: AxisDirection = WORLD_DOWN): WalkStep {
  if (!gravity || axis === down.axis || length > STEP_SUBSTEP_MAX || !standing(from, items, true, down)) {
    const wall = stepLimit(from, axis, dir, length, items, false, null, upOf(down))
    return stopOf(moved(from, axis, dir, wall.reach), wall)
  }
  let at = from
  for (let n = 0n; n < length; n++) {
    let ahead = stepLimit(at, axis, dir, 1n, items, false, null, upOf(down))
    // Clear ahead, but too low to stand in (BODY_ROOM): held as by a face, so lifted onto it or stopped.
    if (ahead.reach === 1n) {
      const low = lowOver(settled(moved(at, axis, dir, 1n), items, down).at, items, down)
      if (low) ahead = { reach: 0n, by: low }
    }
    const lift = ahead.reach === 1n ? null : lifted(at, axis, dir, items, down)
    const next = lift ? lift.on : moved(at, axis, dir, 1n)
    // Held: the press stops on the last gibson it reached.
    // A lid overhead says nothing of its faces' owner (judged by the shard); else the stop ahead.
    if (next === null) return lift?.lid ? { to: at, by: lift.lid } : stopOf(at, ahead)
    const floor = settled(next, items, down)
    at = floor.at
    // Off an edge higher than a step-down, with no floor near: the press
    // ends here, and the fall starts from this gibson.
    if (!floor.standing) break
  }
  return { to: at, by: null }
}
