/**
 * swarmRules.ts - the swarm pod's rules, without the app (design
 * craft-design/swarm-pod/DESIGN-2026-12-16.md §1; the owner's rulings of
 * 2026-12-14 and 2026-12-16).
 *
 * - The pod is a tool you build once (its recipe in lib/blueprint/recipes.ts);
 *   missiles are a count, 10 a compile, 1 a launch.
 * - LAUNCH: a spin-up of LAUNCH_SPINUP_MS on the hold bar, then a missile every
 *   LAUNCH_EVERY_MS while it is held, strictly alternating left and right
 *   (owner, 2026-12-16: "the timing to feel really consistent and mechanical").
 * - Each missile locks its aim at launch: a point picked round the block under
 *   the reticle, within MISSILE_SCATTER cells, nearer the centre more often
 *   (scatterOffset), then the first block along the ray through that point.
 * - A strike smashes the blast (owner, 2026-12-18, after 10,000 missiles left
 *   a chunk standing: "its up to 31 blocks per missile instead of 6"): 31
 *   cells centred on the struck cell (BLAST_SHAPE), every one that holds a
 *   block that may go. No die: the whole blast goes each time. Salvage
 *   (SALVAGE_SHARE, tier I) rolls once a missile (owner, 2026-12-18, after
 *   per block gave far too many pickups): on a success one block it took
 *   comes back as a drop, the struck one when it went. Nothing is ever
 *   carried or counted as mined.
 * - The open decisions, each one constant so a ruling changes one line:
 *   GRIEF_RULE (decision 1, default C) and RARE_ALWAYS_LOOSE (decision 5,
 *   default B).
 *
 * Pure: nothing here reads a store, the DOM or three.
 */

import { SALVAGE_SHARES } from '../salvage/salvage'
import { isMade } from '../terrain/blocks'

/* ---- The owner's tuning. Each ruling changes one line. ---- */
/** The spin-up, ms: the hold bar fills over it before the first missile (RULED 12-14). */
export const LAUNCH_SPINUP_MS = 3000
/** From one missile to the next while LAUNCH is held, ms: 20 a second (owner, 2026-12-16 after his preview test: 50 ms). */
export const LAUNCH_EVERY_MS = 50
/**
 * Missiles one compile of the missile recipe makes (owner, 2026-12-17: "I think the blueprint should yield 50
 * missiles"; was 10, RULED 12-14). The compile reads it here (lib/blueprint/smash.ts), never from a saved card.
 */
export const MISSILE_COUNT = 50
/**
 * Missiles one compile of the Missile Battery's recipe makes (owner, 2026-12-18: "4 missile blueprint builds adjacent in
 * a bundle of four ... 400 missiles in one smash"; DECK-0010 §8.13). Twice what the four Missiles make one at a time.
 */
export const MISSILE_BATTERY_COUNT = 400
/** How far from the reticle's block a missile may aim, in cells (owner, 2026-12-16 after his preview test: halved, 4, or 8 at most). */
export const MISSILE_SCATTER = 4
/** Salvage tier I (RULED 12-14): the chance a strike brings one block it took back as a drop, once a missile (owner, 2026-12-18). */
export const SALVAGE_SHARE = SALVAGE_SHARES[1]
/**
 * Decision 1, griefing (default C, the recommendation):
 * - 'A': a standard take everywhere;
 * - 'B': other people's placed blocks resist: the missile bursts and writes nothing, and the plus passes over one;
 * - 'C': B, and someone else's home (their 27 chunks) resists entirely.
 */
export const GRIEF_RULE: 'A' | 'B' | 'C' = 'C'
/** Decision 5 (default B): a rare-band block struck or in the plus always comes loose, never destroyed. */
export const RARE_ALWAYS_LOOSE = true
/** How far a missile reaches past the reticle's block along its own ray, cells: the drawn ring round you (DESIGN §1.4). */
export const LAUNCH_RANGE = 80
/** Strikes into the field within this long of the last write share one write and one remesh per chunk, ms (DESIGN §2.4). */
export const STRIKE_COALESCE_MS = 150
/**
 * A missile whose cell is gone when it arrives flies on through the open space along its way, up to this many cells,
 * to the next block, else bursts in the air (DESIGN §2.2; owner, 2026-12-18: "add the longer 16 block flight", was 3).
 * Tunable on a preview (lib/swarm/swarmTuning.ts flyOnNow).
 */
export const FLY_ON_CELLS = 16
/* ---- end of the owner's tuning ---- */

/** The rare band, Voidpearl to Genesis shard (DECK-0009 §3.9): never Glowcore (decision 5 B, not C). */
export const RARE_BAND: ReadonlySet<number> = new Set([193, 194, 195, 43, 196, 192, 197])

/** Whether a block is one decision 5 always loosens. A crafted one is too: a Thruster has a Glowcore in it. */
export const alwaysLoose = (id: number): boolean => RARE_ALWAYS_LOOSE && (RARE_BAND.has(id) || isMade(id))

/** A small seeded generator (mulberry32): the same seed, the same numbers, so a swarm can be replayed exactly. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** One missile's seed: the barrage's start and the missile's place in it (DESIGN §2.2). */
export function missileSeed(barrage: number, index: number): number {
  let h = (Math.floor(barrage) ^ 0x9e3779b9) >>> 0
  h = Math.imul(h ^ (index + 0x85ebca6b), 0xc2b2ae35) >>> 0
  return (h ^ (h >>> 16)) >>> 0
}

/**
 * How far from the reticle's block a missile aims, as a fraction of the radius (0 to 1): nearer the centre more often
 * than a point spread evenly over the disc (that one's median would be 0.71 of the radius; this one's is 0.35), so the
 * stream reads as aimed and still scatters (owner, 2026-12-16).
 */
export const SCATTER_POWER = 1.5
export function scatterRadius(u: number): number {
  return Math.pow(Math.min(1, Math.max(0, u)), SCATTER_POWER)
}

/**
 * Where a missile aims, as an offset from the reticle's point, in the plane square to the look (`right`, `up`: unit
 * and square to it), into `out`: a random direction round the look, at scatterRadius of `radius`.
 */
export function scatterOffset(rand: () => number, radius: number, right: readonly number[], up: readonly number[], out: number[]): number[] {
  const r = radius * scatterRadius(rand())
  const a = rand() * Math.PI * 2
  const c = Math.cos(a) * r, s = Math.sin(a) * r
  out[0] = right[0] * c + up[0] * s
  out[1] = right[1] * c + up[1] * s
  out[2] = right[2] * c + up[2] * s
  return out
}

export type Cell = readonly [number, number, number]

/** One cell a strike empties: `loose` when its block floats free as a drop (salvage, or a rare block), `salvaged` when it was salvage's roll that did it. */
export interface StruckCell { at: [number, number, number]; loose: boolean; salvaged?: true }

/**
 * Why a missile cleared nothing: its cell already empty or only air ahead (`empty`), its block someone else's or in
 * someone else's home (`protected`), a chunk it may not write, locked or not surveyed (`locked`), past the ring you
 * publish from (`range`), or anything else (the field or identity changed in flight, the tour).
 */
export type StrikeWhy = 'empty' | 'protected' | 'locked' | 'range' | 'other'

/** What one strike does: the cells it empties; `burst` when the struck block resists or is gone; `why` when none go. */
export interface StrikePlan { cells: StruckCell[]; burst: boolean; why: StrikeWhy | null }

/** How far the blast reaches from the struck cell along each axis, cells. */
export const BLAST_REACH = 3

/**
 * Whether an offset from the struck cell is in the blast (owner's blueprint, 2026-12-18), 7 by 7 by 7 round it, layer
 * by layer from dy -3 to 3: 1, 1, 5, 17, 5, 1, 1 cells, 31 in all.
 * - dy 0, the struck cell's layer: the 3 by 3 round it, and arms along X and along Z out to 3 (17);
 * - dy +-1: a plus of five, the middle and its four X and Z neighbours;
 * - dy +-2 and +-3: the middle only.
 * So an axis star of reach 3 on all three axes, the 3 by 3 in the middle layer and the pluses just above and below it.
 */
export function inBlast(dx: number, dy: number, dz: number): boolean {
  const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz)
  if (Math.max(ax, ay, az) > BLAST_REACH) return false
  if (ay === 0) return (ax <= 1 && az <= 1) || ax === 0 || az === 0
  if (ay === 1) return ax + az <= 1
  return ax === 0 && az === 0
}

/** The blast's 31 offsets from the struck cell: the struck cell first, then the rest in scan order (Y, then Z, then X). */
export const BLAST_SHAPE: ReadonlyArray<Cell> = (() => {
  const out: Cell[] = [[0, 0, 0]]
  for (let dy = -BLAST_REACH; dy <= BLAST_REACH; dy++) for (let dz = -BLAST_REACH; dz <= BLAST_REACH; dz++) for (let dx = -BLAST_REACH; dx <= BLAST_REACH; dx++) {
    if ((dx !== 0 || dy !== 0 || dz !== 0) && inBlast(dx, dy, dz)) out.push([dx, dy, dz])
  }
  return out
})()

/** The salt on a missile's seed for its strike's salvage rolls (store/useSwarm.ts). */
export const STRIKE_SALT = 0x27d4eb2f

/**
 * One strike on the cell `hit` (DESIGN §1.3; owner, 2026-12-18): `read` gives a cell's block, `solid` whether a block
 * may be smashed, `resists` whether a cell's block resists (decision 1: someone else's placed block, or someone else's
 * home), `blocked` why a cell holding a block may not be written (store/useTerrain.ts strikeGate), or null.
 * - The struck block resists, or is gone: a burst, nothing changes.
 * - Otherwise every cell of the blast (BLAST_SHAPE) goes, the struck cell first. A cell that is empty, resists or is
 *   blocked is passed over: fewer go.
 * - Salvage, once a missile (`salvage`, SALVAGE_SHARE by default): one roll; on a success one cell that goes comes
 *   loose, the struck one when it goes, else one picked at random. Nothing goes, no drop. A rare block always comes
 *   loose besides (decision 5). The rest are destroyed.
 */
export function planStrike(hit: Cell, read: (x: number, y: number, z: number) => number, solid: (id: number) => boolean, resists: (c: Cell) => boolean, rand: () => number, opts: { salvage?: number; blocked?: (c: Cell) => StrikeWhy | null } = {}): StrikePlan {
  const salvage = opts.salvage ?? SALVAGE_SHARE
  const blocked = opts.blocked ?? (() => null)
  const id = read(hit[0], hit[1], hit[2])
  if (id <= 0) return { cells: [], burst: true, why: 'empty' }
  if (resists(hit)) return { cells: [], burst: true, why: 'protected' }
  const hitWhy = blocked(hit)
  const cells: StruckCell[] = hitWhy ? [] : [{ at: [hit[0], hit[1], hit[2]], loose: alwaysLoose(id) }]
  for (let k = 1; k < BLAST_SHAPE.length; k++) {
    const d = BLAST_SHAPE[k]
    const c: [number, number, number] = [hit[0] + d[0], hit[1] + d[1], hit[2] + d[2]]
    const b = read(c[0], c[1], c[2])
    if (!solid(b) || resists(c) || blocked(c)) continue
    cells.push({ at: c, loose: alwaysLoose(b) })
  }
  if (cells.length && rand() < salvage) {
    const back = cells[hitWhy ? Math.floor(rand() * cells.length) : 0]
    back.loose = true
    back.salvaged = true
  }
  return { cells, burst: false, why: cells.length ? null : hitWhy }
}
