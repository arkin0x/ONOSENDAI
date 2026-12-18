/**
 * groundRevision.ts - which revision of the generated ground a chunk is
 * (DECK-0009 §3.10, §5.4 and §7.5, cyberspace #128).
 *
 * The ground has four revisions: 2, 3 and 4, all frozen (layers on relays
 * name them), 3 changing only the vein rolls (Glowcore from K 8, the cinder
 * vent) and 4 (the owner's rulings of 2026-12-06) only the rare band (the
 * doubling curve, and hardness |K - 8| at either end of K); and 5 (the
 * owner's rulings of 2026-12-16 on the edge bias), which changes only where
 * Glowcore starts and where a rare block lies: a fair draw over every tied
 * cube, the chunk's outer layer at half weight. Each meets the one before
 * without seams. A chunk keeps the revision it
 * was first surveyed at, so the ground never shifts under a build:
 *
 * - every surveyed plane of a layer names its revision (`ground`) and the
 *   date of its first survey (`surveyed`), carried forward unchanged;
 * - a reader's base revision for a plane is the revision of the first
 *   counted survey by the reader's own rank, then the earliest `surveyed`,
 *   then the lower author, builder key and event id (blockLayer.ts
 *   baseRevision);
 * - a writer's first survey of a plane takes the base revision its view
 *   gives, or, where nobody surveyed it, GROUND_WRITE_REVISION.
 *
 * Shipping a revision (§3.10): a client reads it a release before it writes
 * it, so clients not yet updated do not set aside the first chunks surveyed
 * at it. Revision 3 was read from #957 on while revision 2 was still
 * written; GROUND_WRITE_REVISION was 3 from then, so new surveys found
 * Glowcore and Cinderrock. Revision 4 shipped the same way: release 1 (#1172)
 * read it and still wrote 3; this release (release 2) sets
 * GROUND_WRITE_REVISION to 4, so a chunk nobody has surveyed is first
 * surveyed at revision 4. Every chunk surveyed before keeps its revision, for
 * its owner and for every reader. Reverting that one constant goes back to 3
 * for new surveys only: a layer published naming revision 4 stays revision 4.
 * Revision 5 (cyberspace #149, merged at master 65481cc) shipped the same
 * way: release 1 (#1339) read it and still wrote 4; this release (release 2)
 * sets GROUND_WRITE_REVISION to 5, so a chunk nobody has surveyed is first
 * surveyed at revision 5. Chunks surveyed at 2, 3 or 4 keep their revision;
 * reverting the constant to 4 changes new surveys only.
 *
 * Open ground (§3.10a, cyberspace #130): `ground: 0` on a surveyed plane
 * develops it. Its base is every cell empty, and for §7.5 a develop is a
 * survey whose ground is open ground, ranked and dated the same way. It is
 * not a revision: nothing generates it. Release 1 (#985) read it and never
 * wrote it (read before write); this release writes it too, only through
 * DEVELOP, the explicit action on SURVEY's hold (store/useTerrain.ts develop),
 * and a first claim on a plot you see developed (§3.10a rule 2).
 */

import { isGroundRevision, type GroundRevision } from './generate'

export { GROUND_REVISIONS, isGroundRevision, type GroundRevision } from './generate'

/** Open ground (§3.10a): a developed plane's `ground`, every cell of its base empty. */
export const OPEN_GROUND = 0

/** What a claimed plane's base can be (§3.10a): a revision of the ground, or open ground. */
export type BaseGround = GroundRevision | typeof OPEN_GROUND

/** Whether a `ground` value is one this client reads as a base: 2, 3, 4, 5 or open ground. */
export const isBaseGround = (v: unknown): v is BaseGround => v === OPEN_GROUND || isGroundRevision(v)

/**
 * The revision a fresh chunk is surveyed at: one nobody has surveyed in this
 * reader's view. 5 (release 2 of revision 5): the doubling curve, gated by
 * hardness |K - 8|, its rare blocks and Glowcore placed fairly among tied
 * cubes with the chunk's outer layer at half weight. Chunks already surveyed
 * keep their own revision, 2, 3 or 4.
 */
export const GROUND_WRITE_REVISION: GroundRevision = 5

let writeRevision: GroundRevision = GROUND_WRITE_REVISION

/** The revision a fresh survey writes now (GROUND_WRITE_REVISION, unless a test set another). */
export function groundWriteRevision(): GroundRevision {
  return writeRevision
}

/** For tests: write another revision (null puts GROUND_WRITE_REVISION back). */
export function setGroundWriteRevisionForTests(r: GroundRevision | null): void {
  writeRevision = r ?? GROUND_WRITE_REVISION
}

/**
 * A plane's `surveyed` as a reader reads it (§5.4): a non-negative integer no
 * later than the layer's `created_at`; anything else, absent included, reads
 * as the layer's `created_at`. Never a reason to drop a layer.
 */
export function readSurveyed(plane: { surveyed?: unknown }, createdAt: number): number {
  const v = plane.surveyed
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= createdAt ? v : createdAt
}

/**
 * A surveyed row's stored revision as this client reads it (§3.10a, "Shipping
 * it"): 2, 3, 4 or 5 as stored; an old row with none (absent, or null) is 2, the
 * only revision written before 3; and any other stored value is unknown,
 * null: "do not draw, do not write", never read as a revision. Develops are
 * never stored as a surveyed row (lib/terrain/terrainDb.ts keeps them in a
 * place of their own, where earlier builds do not look).
 */
export function storedRevision(v: unknown): GroundRevision | null {
  if (v === undefined || v === null) return 2
  return isGroundRevision(v) ? v : null
}
