/**
 * gatling.ts - the Brawler's gatling as plain numbers (owner, 2026-12-28, onosendai/ships/SHIP-CAPABILITIES.md §1:
 * "it loosens blocks, an alternative to normal mining ... 100% of the blocks it breaks free, none destroyed"; "very
 * tight, so loosening a whole chunk takes a lot of work"; "rounds per block: set by the chunk's hardness plus the K value
 * of that block's gibson"). The firing itself is store/seatGun.ts; what it shows is scene/GatlingFx.tsx and the HUD.
 *
 * | Number | Value | Whose call |
 * |---|---|---|
 * | rounds to loosen a block | ceil((3 + hardness) x weight / 10), at least 1: hardness the terrain's own of the gibson's K (generate.ts hardness, abs(K - 8), 0 to 8), weight the block's (BLOCK_WEIGHT, 2 for common rock). A common block 1 to 3 (1 at K 8), Genesis 15 to 53. Round 2's halved (owner: "the blocks seem too resilient"), then five times as effective (owner, round 9) | coordinator, 2026-12-28; owner, 2026-12-29 |
 * | range | 64 gibsons | coordinator, 2026-12-28 |
 * | rounds a ship starts with | 9,999 | owner, 2026-12-28 |
 * | rate | 20 rounds a second once the barrels are up to speed | coordinator, 2026-12-28 |
 * | spread | 0.003 radians round the aim: under a quarter of a block at the range's end | coordinator, 2026-12-28 |
 * | the coil | the six barrels fire in turn, each round turned off the aim toward its barrel's corner of a hexagon half a gibson across at the aimed range (at 32 gibsons with nothing aimed; 2 across in round 8, owner round 9: 0.5), so the rounds trace a turning hexagon, a coil of tracers, and strike its corners round the aim (GATLING_COIL, coilDir) | owner's experiment, 2026-12-29 |
 */

import { B, hardness } from '../terrain/generate'

/** How far a round reaches, gibsons (coordinator's call, 2026-12-28). */
export const GATLING_RANGE = 64
/**
 * Where the rounds leave from, from the pilot's eye, gibsons: ahead along the aim, down, and to the right. The Brawler's
 * own (the barrels under its nose: brawler/model.ts), and any kind's that names none (shipDef.ts ShipKind gunMuzzle).
 */
export const GATLING_MUZZLE: Readonly<{ ahead: number; down: number; right: number }> = { ahead: 2.6, down: 1.35, right: 0 }
/** The muzzle of a kind's chain gun: its own (gunMuzzle), else the Brawler's. */
export function muzzleOf(kind: { gunMuzzle?: { ahead: number; down: number; right?: number } } | null | undefined): { ahead: number; down: number; right: number } {
  const m = kind?.gunMuzzle
  return m ? { ahead: m.ahead, down: m.down, right: m.right ?? 0 } : GATLING_MUZZLE
}
/** Rounds a second at full speed. */
export const GATLING_RATE = 20
/**
 * How long a round's tracer takes to reach where it went, s, whatever the distance: 0.08 to round 8, four times as fast
 * in round 9 (owner, 2026-12-29: "increase the speed of the chain gun shots by 4x"). What it strikes shows when it
 * gets there (scene/GatlingFx.tsx, the sparks; store/seatGun.ts, the burst).
 */
export const GATLING_TRACER_S = 0.02
/** The spread round the aim, radians: very tight. */
export const GATLING_SPREAD = 0.003
/** The hardness every block starts from, so even the softest takes a few rounds. */
export const ROUNDS_BASE = 3
/**
 * The share of round 2's count a block takes: halved in round 3 (owner, 2026-12-28: "the blocks seem too resilient"; the
 * coordinator's call), then five times as effective in round 9 (owner, 2026-12-29): a fifth of that, 0.1.
 */
export const ROUNDS_SHARE = 0.1

/**
 * How much a block holds together, by kind: common rock 2; the veins and Prismite 3; the made materials 3; Glowcore 6;
 * and the rare band by how rare it is, Gibsonite 12 up to the Genesis shard 48.
 */
export const BLOCK_WEIGHT: Readonly<Record<number, number>> = {
  [B.PRISMITE]: 3, 40: 3, 41: 3, 42: 6, [B.GIBSONITE]: 12,
  [B.VOIDPEARL]: 16, [B.AURORIC]: 20, [B.CHRONITE]: 24, [B.SINGULARITY]: 32, [B.RELIC]: 40, [B.GENESIS]: 48,
}
const weightOf = (id: number): number => BLOCK_WEIGHT[id] ?? (id >= 64 && id <= 191 ? 3 : 2)

/** Rounds it takes to loosen a block of kind `id` on a gibson of terrain K `k` (0 to 16). */
export function roundsFor(id: number, k: number): number {
  const h = Number.isFinite(k) ? Math.max(0, Math.min(8, hardness(Math.round(k)))) : 0
  // Divided by a whole number (10), never multiplied by 0.1: 30 x 0.1 is 3.0000000000000004, and its ceil 4.
  return Math.max(1, Math.ceil(((ROUNDS_BASE + h) * weightOf(id)) / Math.round(1 / ROUNDS_SHARE)))
}

/**
 * The direction of one round: the look `look` (a unit vector) turned by up to GATLING_SPREAD toward a point drawn by
 * `rand` (0 to 1, twice), in the plane square to it. Written into `out`.
 */
export function spreadDir(look: readonly number[], rand: () => number, out: number[]): number[] {
  const [lx, ly, lz] = look
  // Two axes square to the look.
  let ax = Math.abs(ly) < 0.9 ? 0 : 1, ay = Math.abs(ly) < 0.9 ? 1 : 0, az = 0
  let rx = ly * az - lz * ay, ry = lz * ax - lx * az, rz = lx * ay - ly * ax
  const rl = Math.hypot(rx, ry, rz) || 1
  rx /= rl; ry /= rl; rz /= rl
  ax = ry * lz - rz * ly; ay = rz * lx - rx * lz; az = rx * ly - ry * lx
  const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * GATLING_SPREAD
  const u = Math.cos(a) * r, v = Math.sin(a) * r
  out[0] = lx + u * rx + v * ax; out[1] = ly + u * ry + v * ay; out[2] = lz + u * rz + v * az
  const l = Math.hypot(out[0], out[1], out[2]) || 1
  out[0] /= l; out[1] /= l; out[2] /= l
  return out
}

/** Rounds taken so far by each block being shot at, by its cell: what loosens it once enough. */
export class HitTally {
  private readonly hits = new Map<string, { n: number; need: number }>()
  /**
   * One round into `key` needing `need` in all: whether this one loosens it (and then it is forgotten). `by`: what it
   * counts for, a round's 1 unless given (a PRISM ray counts for its damage: lib/ships/triarch/prism.ts).
   */
  hit(key: string, need: number, by = 1): boolean {
    const h = this.hits.get(key) ?? { n: 0, need }
    h.n += by
    if (h.n >= h.need) { this.hits.delete(key); return true }
    this.hits.set(key, h)
    // Never more than a few hundred blocks remembered: the oldest go first.
    if (this.hits.size > 512) { const first = this.hits.keys().next().value; if (first !== undefined) this.hits.delete(first) }
    return false
  }
  /** How far a block is, 0 to 1, toward loosening. */
  share(key: string): number { const h = this.hits.get(key); return h ? h.n / h.need : 0 }
  clear(): void { this.hits.clear() }
}

/**
 * The coil (owner, 2026-12-29, his experiment: "widening the jitter on the chain gun so that it actually fires in a
 * wider pattern instead of just a single straight laser beam... maybe a two Gibson wide hexagon pattern that fires each
 * barrel in succession. So you sort of see a coil of bullets coming out"): `across` the hexagon's width at the aimed
 * range, gibsons (2 in round 8; owner, round 9: "the spread becomes 0.5 gibsons across"), and the range it is measured
 * at with nothing aimed. Tune these to experiment.
 */
export const GATLING_COIL = { across: 0.5, unaimed: 32 } as const
/** Barrels on the gatling: the hexagon's corners, one a round in turn. */
export const GATLING_BARRELS = 6

/** The coil's half-angle, radians: the turn off the aim to a corner of the hexagon, at `range` gibsons (null: none aimed). */
export function coilHalfAngle(range: number | null): number {
  const d = range !== null && Number.isFinite(range) && range > 0 ? range : GATLING_COIL.unaimed
  return Math.atan(GATLING_COIL.across / 2 / Math.max(1e-3, d))
}

/**
 * One round's direction in the coil: the look `look` (unit), its tight spread (spreadDir), turned by `half` (coilHalfAngle)
 * toward barrel `barrel`'s corner of the hexagon, the corners every 60 degrees from the screen's right, upright on the
 * screen (world up, as the reticle's ticks stand). Written into `out`, unit.
 */
export function coilDir(look: readonly number[], barrel: number, half: number, rand: () => number, out: number[]): number[] {
  spreadDir(look, rand, out)
  const [lx, ly, lz] = look
  // The screen's right (look x up) and up (right x look); straight up or down, the world's X stands in for the right.
  let rx = -lz, ry = 0, rz = lx
  let rl = Math.hypot(rx, ry, rz)
  if (rl < 1e-3) { rx = 1; ry = 0; rz = 0; rl = 1 }
  rx /= rl; ry /= rl; rz /= rl
  const ux = ry * lz - rz * ly, uy = rz * lx - rx * lz, uz = rx * ly - ry * lx
  const b = ((Math.floor(Number.isFinite(barrel) ? barrel : 0) % GATLING_BARRELS) + GATLING_BARRELS) % GATLING_BARRELS
  const th = (b * 2 * Math.PI) / GATLING_BARRELS, k = Math.tan(Number.isFinite(half) ? Math.max(0, half) : 0)
  out[0] += k * (Math.cos(th) * rx + Math.sin(th) * ux)
  out[1] += k * (Math.cos(th) * ry + Math.sin(th) * uy)
  out[2] += k * (Math.cos(th) * rz + Math.sin(th) * uz)
  const l = Math.hypot(out[0], out[1], out[2]) || 1
  out[0] /= l; out[1] /= l; out[2] /= l
  return out
}
