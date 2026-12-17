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
 * - A strike rolls the die (MISSILE_DIE) and smashes that many blocks of a 3D
 *   plus (owner, 2026-12-17): the struck cell is the plus's middle, and of its
 *   six face neighbours the one in front, on the face the missile hit (between
 *   the missile and the middle), is always taken as missing, so the plus is
 *   six cells. The roll is how many go in all: the middle always, and roll - 1
 *   of the five others (the back and the four sides) picked at random; a 6
 *   takes all six. 3.5 cells a missile on average. Salvage (SALVAGE_SHARE,
 *   tier I) brings the struck block back as a drop. Nothing is ever carried or
 *   counted as mined.
 * - The open decisions, each one constant so a ruling changes one line:
 *   GRIEF_RULE (decision 1, default C) and RARE_ALWAYS_LOOSE (decision 5,
 *   default B).
 *
 * Pure: nothing here reads a store, the DOM or three.
 */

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
/** The die a strike rolls: its sides (RULED 12-14: a tunable, D6 to start). */
export const MISSILE_DIE = 6
/** How far from the reticle's block a missile may aim, in cells (owner, 2026-12-16 after his preview test: halved, 4, or 8 at most). */
export const MISSILE_SCATTER = 4
/** Salvage tier I (RULED 12-14): the share of strikes that bring the struck block back as a drop. */
export const SALVAGE_SHARE = 0.25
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

/** One cell a strike empties: `loose` when its block floats free as a drop (salvage, or a rare block). */
export interface StruckCell { at: [number, number, number]; loose: boolean }

/** What one strike does: the die's roll, and the cells it empties; `burst` when the struck block resists (nothing written). */
export interface StrikePlan { roll: number; cells: StruckCell[]; burst: boolean }

/** The six faces of a cell, in a fixed order: +X, -X, +Y, -Y, +Z, -Z (each the outward direction, one axis). */
export const FACES: ReadonlyArray<readonly [number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]

/** The salt on a missile's seed for its strike's dice (store/useSwarm.ts): strikeRoll and planStrike read the same. */
export const STRIKE_SALT = 0x27d4eb2f

/** The die a missile's strike will roll, known at launch (the impact flash's size, scene/SwarmFx.tsx). */
export function strikeRoll(seed: number, sides: number = MISSILE_DIE): number {
  return rollDie(seeded(seed ^ STRIKE_SALT), sides)
}

/** A face (one axis, outward) for a direction of travel: the axis nearest to its reverse, the face a missile flying so meets. */
export function faceAgainst(dir: readonly number[]): [number, number, number] {
  const ax = Math.abs(dir[0]), ay = Math.abs(dir[1]), az = Math.abs(dir[2])
  if (ax >= ay && ax >= az && ax > 0) return [dir[0] > 0 ? -1 : 1, 0, 0]
  if (az >= ay && az > 0) return [0, 0, dir[2] > 0 ? -1 : 1]
  return [0, dir[1] > 0 ? -1 : 1, 0]
}

/** Whether a face is one of the six (one axis, unit). */
const isFace = (f: readonly number[] | null | undefined): f is readonly [number, number, number] =>
  !!f && Math.abs(f[0]) + Math.abs(f[1]) + Math.abs(f[2]) === 1 && f.every((v) => v === 0 || v === 1 || v === -1)

/** The plus's five cells round the middle for a hit on `face`: every face neighbour but the one in front, in FACES order. */
export function plusAround(hit: Cell, face: readonly number[]): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  for (const d of FACES) {
    if (d[0] === face[0] && d[1] === face[1] && d[2] === face[2]) continue
    out.push([hit[0] + d[0], hit[1] + d[1], hit[2] + d[2]])
  }
  return out
}

/**
 * One strike on the cell `hit`, the missile having met its `face` (DESIGN §1.3; owner, 2026-12-17): `read` gives a
 * cell's block, `solid` whether a block may be smashed, `resists` whether a cell's block resists (decision 1: someone
 * else's placed block, or someone else's home).
 * - The struck block resists, or is gone: a burst, nothing changes.
 * - Otherwise the die's roll N is how many cells of the plus go: the struck cell always, and N - 1 of the five round it
 *   (plusAround: not the one in front, on `face`) picked at random. A picked cell that is empty or resists is passed
 *   over, never picked again: fewer go. Chunks the strike may not write (locked, not surveyed, out of the drawn ring)
 *   and the preview's wall are store/useTerrain.ts strike's to skip, per cell.
 * - The struck block comes loose by salvage (SALVAGE_SHARE); a rare one always does, and a rare one picked too
 *   (decision 5). The rest are destroyed.
 * `face` not one of the six (unknown): the top, +Y. The die is the first draw of `rand`, so strikeRoll(seed) is this
 * plan's roll for `seeded(seed ^ STRIKE_SALT)`.
 */
export function planStrike(hit: Cell, face: readonly number[] | null, read: (x: number, y: number, z: number) => number, solid: (id: number) => boolean, resists: (c: Cell) => boolean, rand: () => number, opts: { sides?: number; salvage?: number } = {}): StrikePlan {
  const sides = opts.sides ?? MISSILE_DIE
  const salvage = opts.salvage ?? SALVAGE_SHARE
  const roll = rollDie(rand, sides)
  const id = read(hit[0], hit[1], hit[2])
  if (id <= 0 || resists(hit)) return { roll, cells: [], burst: true }
  const at: [number, number, number] = [hit[0], hit[1], hit[2]]
  const cells: StruckCell[] = [{ at, loose: alwaysLoose(id) || rand() < salvage }]
  const pool = plusAround(hit, isFace(face) ? face : [0, 1, 0])
  for (let n = 1; n < roll && pool.length > 0; n++) {
    const k = Math.floor(rand() * pool.length)
    const c = pool[k]
    pool[k] = pool[pool.length - 1]
    pool.pop()
    const b = read(c[0], c[1], c[2])
    if (!solid(b) || resists(c)) continue
    cells.push({ at: c, loose: alwaysLoose(b) })
  }
  return { roll, cells, burst: false }
}
