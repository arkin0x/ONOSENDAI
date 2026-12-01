/**
 * layout.ts: where the first-arrival tutorial puts its things, from the
 * run's anchor (first-arrival tutorial design, 2026-11-10, T11): the player's
 * spawn for a first arrival, or where they stood when /tutorial or RESTART
 * TUTORIAL started the run (owner, 2026-11-13: "right where they are"). Below,
 * "the spawn" is that anchor, whichever it is.
 *
 * Pure: the same anchor always gives the same layout, so a reload stages the
 * same places (the anchor is kept with the progress, tutorial/gate.ts).
 *
 * The blue box is the nearest height-3 region (an aligned 8x8x8-gibson cube)
 * ahead of the spawn: the next one along +Z, into the screen from the
 * starting view, at the spawn's own X and Y cube. Everything else is laid out
 * in the box's frame: `f` forward (away from the spawn), `r` to one side, `u`
 * up, in gibsons from the box's near corner, inside a fixed footprint
 * (FOOTPRINT) that the later steps (the dirt plot, the course) fill.
 *
 * Spec §7.6: every item lies inside its bag's region, and the blue box is
 * seen before it is entered only if a bag covering the spawn holds it. So
 * the covering region is the smallest aligned cube, height COVER_MIN to
 * COVER_MAX, that holds the spawn and the whole footprint. Near a big
 * boundary ahead or to the side the footprint flips (behind, or the other
 * side), and near one above or below it moves up or down a cube; at
 * COVER_MAX one of the choices always fits, since a 4,096-gibson cube has at
 * least 2,048 gibsons on one side of any point along each axis, and the
 * footprint reaches only one way along X and Z.
 */

import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'

/** The blue box's height: an 8-gibson cube. */
export const BOX_HEIGHT = 3
/** The smallest covering region tried: the footprint is 96 deep, more than a height-6 cube holds. */
export const COVER_MIN = 7
/** The largest: within the discovery scan's heights (useShards SCAN_MAX_HEIGHT 12). */
export const COVER_MAX = 12

/**
 * What the tutorial may use, in the box's frame (gibsons, the box at f, r and
 * u 0 to 7): forward from the box's near face, to one side only, and from a
 * little below the box to a little above it. Fixed, so the covering region
 * does not change as later steps add things inside it.
 */
export const FOOTPRINT = { f: [0, 96], r: [0, 40], u: [-12, 16] } as const

/** The box's frame: where `f`, `r`, `u` land in the world. */
export interface Frame {
  /** +1 forward is +Z, -1 is -Z. */
  fwd: 1 | -1
  /** +1 to the side is +X, -1 is -X. */
  side: 1 | -1
  /** The blue box's aligned base (its lowest corner), in the world. */
  boxBase: Position
}

export interface TutorialLayout {
  plane: Plane
  /** The run's anchor: the spawn for a first arrival, or where the player stood when /tutorial or RESTART started it. */
  spawn: Position
  frame: Frame
  /** The covering region: height and aligned base. */
  cover: { height: number; base: Position }
}

const aligned = (v: bigint, h: number): bigint => (v >> BigInt(h)) << BigInt(h)

/** A point of the box's frame in the world. `f`, `r` and `u` may be fractional only where a caller rounds them. */
export function toWorld(frame: Frame, f: number, r: number, u: number): Position {
  const b = frame.boxBase
  return {
    x: frame.side === 1 ? b.x + BigInt(r) : b.x + 7n - BigInt(r),
    y: b.y + BigInt(u),
    z: frame.fwd === 1 ? b.z + BigInt(f) : b.z + 7n - BigInt(f),
  }
}

/** A world point in the box's frame: `toWorld` undone, in whole gibsons. */
export function toFrame(frame: Frame, p: Position): { f: number; r: number; u: number } {
  const b = frame.boxBase
  return {
    f: Number(frame.fwd === 1 ? p.z - b.z : b.z + 7n - p.z),
    r: Number(frame.side === 1 ? p.x - b.x : b.x + 7n - p.x),
    u: Number(p.y - b.y),
  }
}

const within = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n))

/**
 * The treasure chest's cell, in the box's frame: a little toward the near
 * side (f 3), so it shows from the way in, and in line with the spawn (its
 * r, and its u, its height), inside the box (0 to 7; only a box lifted a
 * cube off the spawn's needs the height kept in). The first move from the
 * spawn then comes straight at the chest along the forward axis.
 */
export function chestCell(layout: Pick<TutorialLayout, 'frame' | 'spawn'>): { f: number; r: number; u: number } {
  const s = toFrame(layout.frame, layout.spawn)
  return { f: 3, r: within(s.r, 0, 7), u: within(s.u, 0, 7) }
}

/**
 * Where the first move lands (tutorial feedback 2026-11-12, item 1): level
 * with the chest, two gibsons from it along one axis, so one empty gibson
 * lies between, inside the box (whose region holds the chest's key). In
 * front of it, toward the spawn, for a player at the spawn: the move runs
 * straight at the chest at its height, and the avatar, which turns to face
 * the way it moved (lib/facing.ts), ends looking at it. For a player
 * elsewhere (`from`, one who wandered off before a reload, say), the side of the chest
 * nearest them, so the move still ends facing the chest as nearly as one
 * axis allows.
 */
export function arrivalCell(layout: Pick<TutorialLayout, 'frame' | 'spawn'>, from: Position = layout.spawn): { f: number; r: number; u: number } {
  const c = chestCell(layout)
  const p = toFrame(layout.frame, from)
  const sides = [{ f: c.f - 2, r: c.r }, { f: c.f + 2, r: c.r }, { f: c.f, r: c.r - 2 }, { f: c.f, r: c.r + 2 }]
    .filter((a) => a.r >= 0 && a.r <= 7)
  const far = (a: { f: number; r: number }): number => (a.f - p.f) ** 2 + (a.r - p.r) ** 2
  // In front of the chest unless another side is strictly nearer.
  const best = sides.reduce((a, b) => (far(b) < far(a) ? b : a))
  return { ...best, u: c.u }
}

/** The world box a frame's footprint covers, lowest and highest gibson, inclusive. */
export function footprintBounds(frame: Frame): { lo: Position; hi: Position } {
  const a = toWorld(frame, FOOTPRINT.f[0], FOOTPRINT.r[0], FOOTPRINT.u[0])
  const b = toWorld(frame, FOOTPRINT.f[1] - 1, FOOTPRINT.r[1] - 1, FOOTPRINT.u[1] - 1)
  const lo = { x: a.x < b.x ? a.x : b.x, y: a.y < b.y ? a.y : b.y, z: a.z < b.z ? a.z : b.z }
  const hi = { x: a.x > b.x ? a.x : b.x, y: a.y > b.y ? a.y : b.y, z: a.z > b.z ? a.z : b.z }
  return { lo, hi }
}

/** Whether a world box lies inside the aligned cube of height `h` at `base`. */
function inside(lo: Position, hi: Position, base: Position, h: number): boolean {
  const size = 1n << BigInt(h)
  for (const k of ['x', 'y', 'z'] as const) if (lo[k] < base[k] || hi[k] >= base[k] + size) return false
  return true
}

/** Whether a point lies in the aligned cube of height `h` at `base`. */
export function inRegion(p: Position, base: Position, h: number): boolean {
  return inside(p, p, base, h)
}

/** The aligned base of the height-`h` region a point is in. */
export function regionBase(p: Position, h: number): Position {
  return { x: aligned(p.x, h), y: aligned(p.y, h), z: aligned(p.z, h) }
}

/** Whole cubes up or down the box may move, nearest first, for a spawn near a boundary above or below. */
const LIFTS = [0, 1, -1, 2, -2] as const

/** Where the tutorial goes for a run anchored at `spawn` (the spawn, or where the player stood) in `plane`. */
export function tutorialLayout(spawn: Position, plane: Plane): TutorialLayout {
  const own = regionBase(spawn, BOX_HEIGHT)
  const cube = 1n << BigInt(BOX_HEIGHT)
  // Ahead first, then level with the spawn, at any cover up to COVER_MAX:
  // the box is meant to be seen from the starting view. Then the smallest
  // cover, then the side.
  for (const fwd of [1, -1] as const) {
    for (const lift of LIFTS) {
      // The next cube along the forward axis, at the spawn's own X, and Y moved by `lift` cubes.
      const boxBase = { x: own.x, y: own.y + BigInt(lift) * cube, z: own.z + BigInt(fwd) * cube }
      for (let h = COVER_MIN; h <= COVER_MAX; h++) {
        const coverBase = regionBase(spawn, h)
        for (const side of [1, -1] as const) {
          const frame: Frame = { fwd, side, boxBase }
          const { lo, hi } = footprintBounds(frame)
          if (inside(lo, hi, coverBase, h)) return { plane, spawn, frame, cover: { height: h, base: coverBase } }
        }
      }
    }
  }
  // Unreachable (see the header), but never nothing: the plainest layout in the largest cover.
  const frame: Frame = { fwd: 1, side: 1, boxBase: { x: own.x, y: own.y, z: own.z + cube } }
  return { plane, spawn, frame, cover: { height: COVER_MAX, base: regionBase(spawn, COVER_MAX) } }
}

/** A TERRAIN chunk's height: an aligned 32-gibson cube (lib/terrain/coords.ts). */
export const CHUNK_HEIGHT = 5
/** How far into the dig chunk from its face nearest the box the player lands, in gibsons. */
export const DIG_INSET = 3

/** The dig chunk: where the TERRAIN steps send the player, and where they land in it. */
export interface DigChunk {
  /** The chunk's aligned base (its lowest corner), in the world. */
  base: Position
  /** Where the hop there lands: DIG_INSET in from the face nearest the box, level with the box where the chunk allows. */
  stand: Position
}

/** Whether the aligned chunk at `base` shares a gibson with the tutorial's footprint, where its staged pieces stand. */
export function holdsTutorial(frame: Frame, base: Position): boolean {
  const { lo, hi } = footprintBounds(frame)
  const top = (1n << BigInt(CHUNK_HEIGHT)) - 1n
  for (const k of ['x', 'y', 'z'] as const) if (base[k] + top < lo[k] || base[k] > hi[k]) return false
  return true
}

/**
 * The dig chunk (owner, 2026-12-01: "hopping out a chunk and surveying and
 * mining a few blocks"): the TERRAIN chunk nearest the green box that holds
 * none of the tutorial's footprint, so a survey there never fills the course
 * with rock, and lies inside the covering region, so the hop there and back
 * stays as short as the tutorial's other hops. Chunks level with the box are
 * preferred (a chunk up or down counts four times its distance). Pure: the
 * same layout always gives the same chunk. Null only when no chunk within
 * three of the spawn's fits, which the footprint's size rules out (it spans
 * at most three chunks to the side and two up, in a cover four or more
 * chunks wide).
 */
export function digChunk(layout: TutorialLayout): DigChunk | null {
  const size = 1n << BigInt(CHUNK_HEIGHT)
  const home = regionBase(layout.spawn, CHUNK_HEIGHT)
  const mid = toWorld(layout.frame, 4, 4, 4)
  const coverTop = 1n << BigInt(layout.cover.height)
  let best: { base: Position; score: bigint } | null = null
  for (const dy of [0, 1, -1, 2, -2, 3, -3]) for (const dz of [0, 1, -1, 2, -2, 3, -3]) for (const dx of [0, 1, -1, 2, -2, 3, -3]) {
    const base = { x: home.x + BigInt(dx) * size, y: home.y + BigInt(dy) * size, z: home.z + BigInt(dz) * size }
    if (!inside(base, { x: base.x + size - 1n, y: base.y + size - 1n, z: base.z + size - 1n }, layout.cover.base, layout.cover.height)) continue
    if (base.x < layout.cover.base.x || base.x + size > layout.cover.base.x + coverTop) continue
    if (holdsTutorial(layout.frame, base)) continue
    const d = (k: 'x' | 'y' | 'z'): bigint => base[k] + size / 2n - mid[k]
    const score = d('x') * d('x') + 4n * d('y') * d('y') + d('z') * d('z')
    if (best === null || score < best.score) best = { base, score }
  }
  if (!best) return null
  const { base } = best
  const near = (k: 'x' | 'y' | 'z'): bigint => {
    const lo = base[k] + BigInt(DIG_INSET)
    const hi = base[k] + size - 1n - BigInt(DIG_INSET)
    return mid[k] < lo ? lo : mid[k] > hi ? hi : mid[k]
  }
  return { base, stand: { x: near('x'), y: near('y'), z: near('z') } }
}

/** Whether a world point lies in the dig chunk. */
export function inDigChunk(dig: DigChunk, p: Position): boolean {
  return inRegion(p, dig.base, CHUNK_HEIGHT)
}
