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
 * - A strike rolls the die (MISSILE_DIE). The top face loosens the struck block
 *   (it floats as a drop); any other face empties the struck cell and that many
 *   more of its 26 neighbours. Salvage (SALVAGE_SHARE, tier I) brings the struck
 *   block back as a drop. Nothing is ever carried or counted as mined.
 * - The open decisions, each one constant so a ruling changes one line:
 *   GRIEF_RULE (decision 1, default C) and RARE_ALWAYS_LOOSE (decision 5,
 *   default B).
 *
 * Pure: nothing here reads a store, the DOM or three.
 */

/* ---- The owner's tuning. Each ruling changes one line. ---- */
/** The spin-up, ms: the hold bar fills over it before the first missile (RULED 12-14). */
export const LAUNCH_SPINUP_MS = 3000
/** How long before the first missile the big red button lights, ms: the ready cue (owner, 2026-12-16). */
export const READY_LIGHT_MS = 500
/** From one missile to the next while LAUNCH is held, ms: 20 a second (owner, 2026-12-16 after his preview test: 50 ms). */
export const LAUNCH_EVERY_MS = 50
/** Missiles one compile of the missile recipe makes (RULED 12-14). */
export const MISSILE_COUNT = 10
/** The die a strike rolls: its sides (RULED 12-14: a tunable, D6 to start). */
export const MISSILE_DIE = 6
/** How far from the reticle's block a missile may aim, in cells (owner, 2026-12-16 after his preview test: halved, 4, or 8 at most). */
export const MISSILE_SCATTER = 4
/** Salvage tier I (RULED 12-14): the share of strikes that bring the struck block back as a drop. */
export const SALVAGE_SHARE = 0.25
/**
 * Decision 1, griefing (default C, the recommendation):
 * - 'A': a standard take everywhere;
 * - 'B': other people's placed blocks resist: the missile bursts and writes nothing, and the die never picks one;
 * - 'C': B, and someone else's home (their 27 chunks) resists entirely.
 */
export const GRIEF_RULE: 'A' | 'B' | 'C' = 'C'
/** Decision 5 (default B): a rare-band block struck or picked by the die always comes loose, never destroyed. */
export const RARE_ALWAYS_LOOSE = true
/** How far a missile reaches past the reticle's block along its own ray, cells: the drawn ring round you (DESIGN §1.4). */
export const LAUNCH_RANGE = 80
/** Strikes into the field within this long of the last write share one write and one remesh per chunk, ms (DESIGN §2.4). */
export const STRIKE_COALESCE_MS = 150
/** A missile whose cell is gone when it arrives flies on this many cells to the next block, else bursts in the air (DESIGN §2.2). */
export const OVERSHOOT_CELLS = 3
/* ---- end of the owner's tuning ---- */

/** The rare band, Voidpearl to Genesis shard (DECK-0009 §3.9): never Glowcore (decision 5 B, not C). */
export const RARE_BAND: ReadonlySet<number> = new Set([193, 194, 195, 43, 196, 192, 197])

/** Whether a block is one decision 5 always loosens. */
export const alwaysLoose = (id: number): boolean => RARE_ALWAYS_LOOSE && RARE_BAND.has(id)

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

/** The die rolled: 1 to MISSILE_DIE. */
export function rollDie(rand: () => number, sides: number = MISSILE_DIE): number {
  return 1 + Math.min(sides - 1, Math.floor(rand() * sides))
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

/** One cell a strike empties: `loose` when its block floats free as a drop (the top face, salvage, or a rare block). */
export interface StruckCell { at: [number, number, number]; loose: boolean }

/** What one strike does: the die's roll, and the cells it empties; `burst` when the struck block resists (nothing written). */
export interface StrikePlan { roll: number; cells: StruckCell[]; burst: boolean }

/** The 26 cells round one, in a fixed order. */
const AROUND: ReadonlyArray<readonly [number, number, number]> = (() => {
  const out: Array<[number, number, number]> = []
  for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (dx || dy || dz) out.push([dx, dy, dz])
  return out
})()

/**
 * One strike on the cell `hit` (DESIGN §1.3): `read` gives a cell's block, `solid` whether a block may be picked by
 * the die, `resists` whether a cell's block resists (decision 1: someone else's placed block, or someone else's home).
 * - The struck block resists: a burst, nothing changes.
 * - Top face: the struck cell alone, loose.
 * - Otherwise: the struck cell and `roll` more picked at random among its solid neighbours that do not resist (fewer
 *   when fewer stand there). The struck block comes loose by salvage (SALVAGE_SHARE); a rare one always does, and a
 *   rare one the die picks too (decision 5).
 */
export function planStrike(hit: Cell, read: (x: number, y: number, z: number) => number, solid: (id: number) => boolean, resists: (c: Cell) => boolean, rand: () => number, opts: { sides?: number; salvage?: number } = {}): StrikePlan {
  const sides = opts.sides ?? MISSILE_DIE
  const salvage = opts.salvage ?? SALVAGE_SHARE
  const roll = rollDie(rand, sides)
  const id = read(hit[0], hit[1], hit[2])
  if (id <= 0 || resists(hit)) return { roll, cells: [], burst: true }
  const at: [number, number, number] = [hit[0], hit[1], hit[2]]
  if (roll === sides) return { roll, cells: [{ at, loose: true }], burst: false }
  const cells: StruckCell[] = [{ at, loose: alwaysLoose(id) || rand() < salvage }]
  const pool: Array<[number, number, number]> = []
  for (const d of AROUND) {
    const c: [number, number, number] = [hit[0] + d[0], hit[1] + d[1], hit[2] + d[2]]
    if (solid(read(c[0], c[1], c[2])) && !resists(c)) pool.push(c)
  }
  for (let n = 0; n < roll && pool.length > 0; n++) {
    const k = Math.floor(rand() * pool.length)
    const c = pool[k]
    pool[k] = pool[pool.length - 1]
    pool.pop()
    cells.push({ at: c, loose: alwaysLoose(read(c[0], c[1], c[2])) })
  }
  return { roll, cells, burst: false }
}
