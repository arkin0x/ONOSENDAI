/**
 * course.ts: the tutorial's bounce course, laid out in the box's frame
 * (first-arrival tutorial design, 2026-11-10, steps 7 and 8, T7, T8).
 *
 * Built from AeroCarnival pieces (maze-kit main c34c9d9, tutorial/pieces/,
 * renamed plainly) to the measured WALK envelope with gravity on (maze-kit
 * docs/aerocarnival/README.md: a jump of 5, a double jump of 3, step-ups of
 * 1 or 2, a level gap of 3 EASY at three presses a second). Pure numbers,
 * so a test can walk the plan.
 *
 * The course frame: `x` to the side, `y` up, `z` forward, whole gibsons. A
 * shard's origin is drawn at its gibson's low corner in its own frame
 * (DECK-0003 §1.12; owner, 2026-11-28), so a piece placed at y Y has its top
 * at Y, the floor of gibson Y, and a walker on it stands at Y, its point half
 * a gibson above the top. Re-laid for that the same day (owner: "re-lay the
 * tutorial course so heights and gaps work as designed").
 *
 * A kit piece is symmetric about its origin, and a piece 2n wide covers 2n
 * cells: a walker no longer stands on its rim, which lies between cells. It
 * is placed (pieceToWorld) so that it covers the cells n back to n - 1 ahead
 * of its course point on each level axis, -n to n - 1, whichever way the
 * layout faces (a square 6 has 6, a square 4 has 4; a trampoline, just under
 * 4 wide, has 4). The tutorial's own boxes (slabPayload, wallPayload) cover
 * the cells -n to n about their gibson, 2n + 1, and need no such care. A gap
 * is counted as the kit counts it, edge to edge: the presses from the last
 * cell of one to the first of the next (tutorial/__tests__/courseWalk.test.ts
 * measures every one with the real WALK code).
 *
 *   START    a square 6 at y 1, and the start line butted to its forward
 *            edge, as the kit butts its lines (never laid on a platform)
 *   GAP 2    EASY, level, onto a square 4
 *   GAP 3    EASY, level, onto a second square 4
 *   GAP 3    EASY, level, onto a square 6 with the trampoline on it
 *            (bounce 12: a walker on it stands at y 2)
 *   BOOST    the finish deck at y 10 (stand at y 10): up 8 from the
 *            trampoline, out of reach of a jump and its double jump (7),
 *            so only the trampoline gets you there
 *   FINISH   two checkered flags near the deck's far corners, their cloth
 *            pointing in toward its middle whichever way the layout faces
 *            (stage.ts flagTurned), so neither pokes through a side wall;
 *            the finish chest in the deck's own height-3 region
 *   WALL     a low wall round the deck's far edge and its sides (owner,
 *            2026-11-14): a forward hold through the bounce used to carry
 *            the walker over the deck (about 1.2 s held, onto the floor
 *            past it; 2 s or more, past the floor's end, falling for good).
 *            Now the overshoot meets the wall and comes down on the deck.
 *            Its top is 6 above the deck's (stand y 10 to 15 are walled),
 *            over the bounce's top (stand y 14) and inside the footprint.
 *            It takes no taps, so the chest is tapped through it (director)
 *   FLOOR    a catch floor under it all (stand at y -2), and a step behind
 *            the start (stand at y 0): risers of 2 and 1, the stair rule,
 *            so a fall is never more than a walk back
 *
 * The course's z 0 is the box frame's f 25 and its x 0 is r 20, so the
 * finish deck (z 23 to 28, x -3 to 2, standing y 10) lies in one aligned
 * height-3 region whichever way the layout faces: f 48 to 55, r 16 to 23,
 * u 8 to 15, since the box's base is aligned to 8 on every axis.
 */

import type { Frame } from './layout'
import { toFrame, toWorld } from './layout'
import type { Position } from '../lib/space'

/** The course's origin in the box frame. */
export const COURSE_F = 25
export const COURSE_R = 20

/** A piece of the course, by its file under tutorial/pieces, at a point of the course frame. */
export interface CoursePart {
  piece: 'plat-square-6' | 'plat-square-4' | 'line-start-4x2' | 'trampoline-4' | 'trampoline-base' | 'flag-checkered' | 'catch-floor' | 'back-step' | 'wall-far' | 'wall-side'
  at: [number, number, number]
}

export const COURSE: CoursePart[] = [
  // START: the square (cells z -3 to 2) and the line butted to it (z 3 to 4)
  { piece: 'plat-square-6', at: [0, 1, 0] },
  { piece: 'line-start-4x2', at: [0, 1, 4] },
  // GAP 2 (4 to 6), GAP 3 (9 to 12), GAP 3 (15 to 18)
  { piece: 'plat-square-4', at: [0, 1, 8] },
  { piece: 'plat-square-4', at: [0, 1, 14] },
  { piece: 'plat-square-6', at: [0, 1, 21] },
  { piece: 'trampoline-4', at: [0, 1, 21] },
  { piece: 'trampoline-base', at: [0, 2, 21] },
  // BOOST onto the finish deck (cells z 23 to 28, x -3 to 2): its near edge 4 on from the trampoline's near cell, as before.
  // Its flags' poles are at its middle (x -0.5) plus and minus 2 (pieceToWorld puts a kit piece's origin half a cell back).
  { piece: 'plat-square-6', at: [0, 10, 26] },
  { piece: 'flag-checkered', at: [-2, 10, 28] },
  { piece: 'flag-checkered', at: [2, 10, 28] },
  // WALL: across the far edge (cells x -4 to 4 at z 29) and down each side (x -4 and 3, z 23 to 29)
  { piece: 'wall-far', at: [0, 10, 29] },
  { piece: 'wall-side', at: [-4, 10, 26] },
  { piece: 'wall-side', at: [3, 10, 26] },
  // FLOOR
  { piece: 'catch-floor', at: [0, -2, 13] },
  { piece: 'back-step', at: [0, 0, -6] },
]

/** The kit's pieces and the trampoline's base, each symmetric about its origin, so placed by pieceToWorld; the tutorial's other boxes are not. */
const KIT_PIECES: ReadonlySet<CoursePart['piece']> = new Set(['plat-square-6', 'plat-square-4', 'line-start-4x2', 'trampoline-4', 'trampoline-base', 'flag-checkered'])

/**
 * Where a course part is hidden, in the world. A kit piece is symmetric about
 * its origin, and its origin is drawn at its gibson's low corner in its own
 * frame, (x, y, z + 1) (lib/space.ts shardOriginPoint), which the layout's
 * mirror turns to the cell's other corner along a flipped axis. Moved a
 * gibson where that happens (+x when the side is -1, -z when forward is +1),
 * it covers the same course cells whichever way the layout faces: n back to
 * n - 1 ahead of its course point (-n to n - 1). The tutorial's own boxes
 * (slabPayload, wallPayload) cover -n to n about their gibson and go where
 * the course point is.
 */
export function pieceToWorld(frame: Frame, part: CoursePart): Position {
  const at = courseToWorld(frame, part.at)
  if (!KIT_PIECES.has(part.piece)) return at
  return { x: at.x + (frame.side === -1 ? 1n : 0n), y: at.y, z: at.z - (frame.fwd === 1 ? 1n : 0n) }
}

/** Where a walker stands at the start: the middle of the start square. */
export const START_STAND: [number, number, number] = [0, 1, 0]
/** The start square, where a walker counts as at the start: cells and standing heights. */
export const START_ZONE = { x: [-3, 2], y: [1, 4], z: [-3, 2] } as const
/**
 * The hop target (owner, 2026-11-13): over the middle of the start square,
 * 2 above where a walker stands on it. The course step has the player move
 * the cursor here with CONTROLS and HOP to it; once GRAVITY is on they fall
 * the 2 onto the start square, and the target is then over their head, out
 * of a forward view. Inside START_ZONE, so landing on it is at the start.
 */
export const TARGET: [number, number, number] = [START_STAND[0], START_STAND[1] + 2, START_STAND[2]]
/** The finish deck, where a walker counts as finished: cells and standing heights. */
export const DECK_ZONE = { x: [-3, 2], y: [10, 13], z: [23, 28] } as const
/** The finish chest: on the deck, near its far edge. */
export const FINISH_CHEST: [number, number, number] = [0, 10, 27]

/** A course point in the box frame. */
export function courseToFrame(p: readonly [number, number, number]): { f: number; r: number; u: number } {
  return { f: COURSE_F + p[2], r: COURSE_R + p[0], u: p[1] }
}

/** A course point in the world. */
export function courseToWorld(frame: Frame, p: readonly [number, number, number]): Position {
  const { f, r, u } = courseToFrame(p)
  return toWorld(frame, f, r, u)
}

/** Whether a world point is in a zone of the course frame. */
function inZone(frame: Frame, zone: { x: readonly [number, number]; y: readonly [number, number]; z: readonly [number, number] }, at: Position): boolean {
  const a = courseToWorld(frame, [zone.x[0], zone.y[0], zone.z[0]])
  const b = courseToWorld(frame, [zone.x[1], zone.y[1], zone.z[1]])
  for (const k of ['x', 'y', 'z'] as const) {
    const lo = a[k] < b[k] ? a[k] : b[k]
    const hi = a[k] > b[k] ? a[k] : b[k]
    if (at[k] < lo || at[k] > hi) return false
  }
  return true
}

/** Whether a world point is on the start square (START_ZONE). */
export function atStart(frame: Frame, at: Position): boolean {
  return inZone(frame, START_ZONE, at)
}

/** Where the hop target is in the world (TARGET). */
export function targetAt(frame: Frame): Position {
  return courseToWorld(frame, TARGET)
}

/**
 * How far the hop target reaches each way from its gibson: one, so the
 * region that counts is a 3-gibson cube (owner, 2026-11-23: "the space that we
 * are supposed to move to is too small ... make the acceptable movement
 * target a small region denoted by a green box"). Three is the smallest cube
 * with the target gibson in its middle, three times as forgiving on each axis
 * as the single gibson, and still wholly over the 6-gibson start square
 * (START_ZONE x and z -3 to 2, heights 1 to 4: the cube's are -1 to 1 and 2
 * to 4), so wherever in it the hop lands, GRAVITY drops the player onto the
 * start.
 */
export const TARGET_REACH = 1
/** The target cube's side, in gibsons. */
export const TARGET_SIDE = 2 * TARGET_REACH + 1
/** The target cube in the course frame: cells and heights, inclusive. */
export const TARGET_ZONE = {
  x: [TARGET[0] - TARGET_REACH, TARGET[0] + TARGET_REACH],
  y: [TARGET[1] - TARGET_REACH, TARGET[1] + TARGET_REACH],
  z: [TARGET[2] - TARGET_REACH, TARGET[2] + TARGET_REACH],
} as const

/** Whether a world point is in the hop target's cube (TARGET_ZONE): its edges count, one gibson past them does not. */
export function onTarget(frame: Frame, at: Position): boolean {
  return inZone(frame, TARGET_ZONE, at)
}

/** Whether a world point is on the finish deck (DECK_ZONE). */
export function onDeck(frame: Frame, at: Position): boolean {
  return inZone(frame, DECK_ZONE, at)
}

/**
 * A plain slab, for the catch floor, the back step and the plot: over the
 * cells `hx` and `hz` each way from its origin's gibson, its faces on those
 * cells' walls, its top at the origin's y and `thick` gibsons thick (one,
 * as a kit platform is, unless asked); solid to a walker. Its origin is drawn at its gibson's low
 * corner in its own frame (lib/space.ts shardOriginPoint), so the cells -n
 * to n are -n to n + 1 in the model on X and on Z (a shard's model Z runs
 * against the world's). That cell box is the same seen from either side, so
 * the slab lands the same whichever way the layout faces.
 */
export function slabPayload(name: string, hx: number, hz: number, color: number, thick = 1): Record<string, unknown> {
  const x = [-hx, hx + 1]
  const z = [-hz, hz + 1]
  const v: Array<[number, number, number]> = [
    [x[0], -thick, z[0]], [x[1], -thick, z[0]], [x[1], -thick, z[1]], [x[0], -thick, z[1]],
    [x[0], 0, z[0]], [x[1], 0, z[0]], [x[1], 0, z[1]], [x[0], 0, z[1]],
  ]
  const extent = Math.max(8, ...v.flat().map((n) => Math.abs(n)))
  return {
    v: 2,
    name,
    unit: 0,
    extent,
    mode: 'solid',
    vertices: v,
    colors: v.map(() => color),
    faces: [[4, 7, 6], [4, 6, 5], [0, 1, 2], [0, 2, 3], [3, 2, 6], [3, 6, 7], [1, 0, 4], [1, 4, 5], [2, 1, 5], [2, 5, 6], [0, 3, 7], [0, 7, 4]],
    constrain: 'all',
  }
}

/**
 * The trampoline's base: a block under its pad, over the pad's four by four
 * cells, its top flush with the pad's (one above the square's) and one gibson
 * thick, down to the square. The kit's trampoline is a pad on a rim, and its
 * rim does not reach down to the plane a walker's point moves in on the
 * square, half a gibson over it: a walker walked in under the pad instead of
 * stepping up onto it. While a shard was drawn from its gibson's centre that
 * plane ran through the rim's top edge, which held the walker, and the step
 * up launched. A walker steps up onto the base now, and the pad, flush with
 * it, wins over it (store/walkWalls.ts floorPad), so the step up still
 * launches. Symmetric about its origin, as a kit piece is (pieceToWorld).
 */
export const TRAMPOLINE_BASE: Record<string, unknown> = (() => {
  const v: Array<[number, number, number]> = [
    [-2, -1, -2], [2, -1, -2], [2, -1, 2], [-2, -1, 2],
    [-2, 0, -2], [2, 0, -2], [2, 0, 2], [-2, 0, 2],
  ]
  return {
    v: 2,
    name: 'Trampoline base',
    unit: 0,
    extent: 8,
    mode: 'solid',
    vertices: v,
    colors: v.map(() => 211),
    faces: [[4, 7, 6], [4, 6, 5], [0, 1, 2], [0, 2, 3], [3, 2, 6], [3, 6, 7], [1, 0, 4], [1, 4, 5], [2, 1, 5], [2, 5, 6], [0, 3, 7], [0, 7, 4]],
    constrain: 'all',
  }
})()

/**
 * The dirt plot (A5): a 5 by 5 patch, its top a gibson over the box's floor,
 * a little way from the box and away from the course (a walker stands on box
 * frame f 12 to 16, r 2 to 6, the same whichever way the layout faces).
 */
export const PLOT_AT = { f: 14, r: 4, u: 1 } as const
/** Where a player stands on the plot: in the gibson whose floor is the dirt's top, the dirt's own height. */
export const PLOT_STAND = { f: 14, r: 4, u: 1 } as const
export const PLOT = slabPayload('Dirt', 2, 2, 121)
/**
 * Where a seed planted on the plot sits: at the dirt's own height (owner,
 * 2026-11-13: "the cursor needs to be 1g lower so the seed is in the dirt").
 * The dirt is a slab whose top is at its origin's y (slabPayload), and a
 * seed's bloom grows up from the seed's own point, drawn through the same
 * placement as any shard (scene/WorldSeeds, WorldShards placeShard), from its
 * gibson's floor (DECK-0003 §1.12, 2026-11-28): at the dirt's height the
 * bloom grows from the dirt's top. That is the player's own height now, in
 * the cell beside them; while a shard was drawn from its gibson's centre it
 * was a gibson below the player, and a cell up the bloom floated a whole
 * gibson over the dirt.
 */
export const PLOT_SEED_U = PLOT_AT.u

/** Whether a world point lies over the plot's 5 by 5 cells, from `u0` to `u1` in the box's frame (inclusive). */
function overPlot(frame: Frame, at: Position, u0: number, u1: number): boolean {
  const a = toWorld(frame, PLOT_AT.f - 2, PLOT_AT.r - 2, u0)
  const b = toWorld(frame, PLOT_AT.f + 2, PLOT_AT.r + 2, u1)
  for (const k of ['x', 'y', 'z'] as const) {
    const lo = a[k] < b[k] ? a[k] : b[k]
    const hi = a[k] > b[k] ? a[k] : b[k]
    if (at[k] < lo || at[k] > hi) return false
  }
  return true
}

/** Whether a world point is standing on the plot: in the gibson on its top, or one above (the at-plot wait). */
export function onPlot(frame: Frame, at: Position): boolean {
  return overPlot(frame, at, PLOT_STAND.u, PLOT_STAND.u + 1)
}

/**
 * Whether a world point is on the plot as a seed may be: in the dirt
 * (PLOT_SEED_U), where PLANT THE SEED puts it, or one or two cells above it,
 * where a player standing there might nudge it. What PLANT THE SEED accepts
 * for the cursor it lines up; the plant wait itself is wider (director.ts
 * tutorialTreePlanted: anywhere in the tutorial's region).
 */
export function inPlot(frame: Frame, at: Position): boolean {
  return overPlot(frame, at, PLOT_SEED_U, PLOT_SEED_U + 2)
}

/**
 * Where the plant step puts the build cursor (tutorial feedback 2026-11-12,
 * item 6): in the dirt, beside the player rather than on or under them. The
 * cell to one side of where they stand, else to the other, else ahead or
 * behind: the first of those over the plot, at the dirt's own height
 * (PLOT_SEED_U, the height they stand at; owner, 2026-11-13: "the cursor
 * needs to be 1g lower so the seed is in the dirt"). A side first,
 * because the view looks along the forward axis (the layout's forward is the
 * starting view's +Z), and a cell ahead would sit right behind the avatar on
 * screen. Null when the player is not on the plot.
 */
export function plantCell(frame: Frame, at: Position): Position | null {
  if (!onPlot(frame, at)) return null
  const p = toFrame(frame, at)
  for (const [df, dr] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
    const cell = toWorld(frame, p.f + df, p.r + dr, PLOT_SEED_U)
    if (inPlot(frame, cell)) return cell
  }
  return null
}

/** How far the deck's wall rises above the deck's top, in gibsons (stand y 10 to 15 walled; the bounce tops out at 14). */
export const WALL_RISE = 6

/**
 * A wall: a box over the cells `hx` and `hz` each way from its origin's
 * gibson (its faces on those cells' walls), from the origin's y up `rise`.
 * As slabPayload's, the cells -n to n are -n to n + 1 in the model on X and
 * Z, the same cell box seen from either side, so it lands the same whichever
 * way the layout faces; solid to a walker.
 */
export function wallPayload(name: string, hx: number, hz: number, rise: number, color: number): Record<string, unknown> {
  const lo = (n: number): [number, number] => [-n, 0]
  const hi = (n: number): [number, number] => [n + 1, 0]
  const corners: Array<[[number, number], [number, number], [number, number]]> = []
  for (const y of [[0, 0], [rise, 0]] as Array<[number, number]>) {
    corners.push([lo(hx), y, lo(hz)], [hi(hx), y, lo(hz)], [hi(hx), y, hi(hz)], [lo(hx), y, hi(hz)])
  }
  const v = corners.map((c) => c.map((a) => a[0]) as [number, number, number])
  const ticks = corners.map((c) => c.map((a) => a[1]) as [number, number, number])
  const extent = Math.max(8, ...v.flat().map((n) => Math.abs(n) + 1))
  return {
    v: 2,
    name,
    unit: 0,
    extent,
    mode: 'solid',
    vertices: v,
    ticks,
    colors: v.map(() => color),
    faces: [[4, 7, 6], [4, 6, 5], [0, 1, 2], [0, 2, 3], [3, 2, 6], [3, 6, 7], [1, 0, 4], [1, 4, 5], [2, 1, 5], [2, 5, 6], [0, 3, 7], [0, 7, 4]],
    constrain: 'all',
  }
}

/** The wall across the deck's far edge: cells x -4 to 4, one deep, its origin at course (0, 10, 29). */
export const WALL_FAR = wallPayload('Wall', 4, 0, WALL_RISE, 211)
/** A wall down one side of the deck: cells z 23 to 29, one wide, its origin at course (-4 or 3, 10, 26). */
export const WALL_SIDE = wallPayload('Wall', 0, 3, WALL_RISE, 211)

/** The catch floor: x -7 to 7 and z -12 to 38 of the course (cells), its origin at course z 13, reaching behind the step. */
export const CATCH_FLOOR = slabPayload('Catch floor', 7, 25, 200)
/**
 * The step up from the catch floor to the start square's back edge (course z
 * -8 to -4), two gibsons thick, down to the floor: a walker on the floor is
 * in the gibson under a one-thick step's underside, and would walk in under
 * it (while a shard was drawn from its gibson's centre, the step's underside
 * lay in the walker's plane and its edge held them).
 */
export const BACK_STEP = slabPayload('Step', 3, 2, 211, 2)
