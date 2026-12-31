/**
 * ultrasurvey.ts - ULTRASURVEY's rules (owner, 2026-12-28: "10 seconds surveys 27 chunks around you ... then you use the
 * brawler to dig your way out"; RULED: the Brawler's ONLY survey). The store is store/useSeatUtility.ts.
 *
 * - The chunks: the side x side x side block of chunks with the ship's in the middle, nearest first (its own, then
 *   the six faces, the twelve edges, the eight corners), so the queue fills round you from the inside out.
 * - Each is surveyed through SURVEY's own path (store/useTerrain.ts survey), at the ground revision any survey takes.
 *   One surveyed already, or that SURVEY would not offer, is skipped (useTerrain.ts surveyOpenKey), with one exception:
 *   the reach rule (DECK-0009 §6.2) does not apply, so all 27 are surveyed, not only the 8 within 16 gibsons of their walls
 *   (owner, 2026-12-29: "we honestly can't enforce that; it's just a recommendation, and I think it's ok to break that in
 *   this case").
 * - They QUEUE: one at a time, a short gap between, and none while the walk is too far ahead of the chain.
 *
 * THE WAY OUT (coordinator's call, 2026-12-29, the simplest safe option of the two offered): a ship sealed in (all six
 * gibsons round it solid) with no side its gatling can loosen (someone else's block, a chunk you cannot change, or not
 * rounds enough for any side) flies through the field's blocks until it is out: in an open gibson with an open side.
 * No teleport: nothing is moved for you, and nothing new is published.
 */

/** The six sides of a gibson. */
export const SIDES: ReadonlyArray<readonly [number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]

/** The chunk offsets of a side x side x side block round the middle, nearest first (by how many axes differ, then order). */
export function ultraOffsets(side = 3): Array<[number, number, number]> {
  const r = Math.floor(side / 2)
  const out: Array<[number, number, number]> = []
  for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) out.push([x, y, z])
  const far = (o: readonly number[]): number => Math.abs(o[0]) + Math.abs(o[1]) + Math.abs(o[2])
  return out.sort((a, b) => far(a) - far(b))
}

/**
 * The chunk keys to survey round the cell `at`: each offset's chunk (32 gibsons a side) as `keyAt` names it, in order,
 * each once, those `open` says SURVEY would take. `keyAt` gives null where no chunk is loaded.
 */
export function ultraTargets(at: readonly number[], keyAt: (x: number, y: number, z: number) => string | null, open: (key: string) => boolean, side = 3): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const o of ultraOffsets(side)) {
    const k = keyAt(at[0] + o[0] * 32, at[1] + o[1] * 32, at[2] + o[2] * 32)
    if (!k || seen.has(k)) continue
    seen.add(k)
    if (open(k)) out.push(k)
  }
  return out
}

/** How far a hold of `ms` of `holdMs` has charged, 0 to 1. */
export const chargeShare = (ms: number, holdMs: number): number => (holdMs > 0 ? Math.max(0, Math.min(1, ms / holdMs)) : 1)

/** Whether a cell is sealed in: every one of its six sides solid. */
export function sealedIn(at: readonly number[], solidAt: (x: number, y: number, z: number) => boolean): boolean {
  return SIDES.every((d) => solidAt(at[0] + d[0], at[1] + d[1], at[2] + d[2]))
}

/** Whether a cell is free: open itself and with at least one open side. */
export function freeAt(at: readonly number[], solidAt: (x: number, y: number, z: number) => boolean): boolean {
  return !solidAt(at[0], at[1], at[2]) && !sealedIn(at, solidAt)
}

/**
 * THE WAY OUT, one look: whether the ship flies through blocks now. `was` is the answer last time. It comes on when the
 * ship is sealed in and `diggable` refuses every side; once on, it stays on until the ship is free (freeAt).
 */
export function escapeThrough(was: boolean, at: readonly number[], solidAt: (x: number, y: number, z: number) => boolean, diggable: (x: number, y: number, z: number) => boolean): boolean {
  if (was) return !freeAt(at, solidAt)
  if (solidAt(at[0], at[1], at[2])) return true
  if (!sealedIn(at, solidAt)) return false
  return !SIDES.some((d) => diggable(at[0] + d[0], at[1] + d[1], at[2] + d[2]))
}

/** THE WAY OUT now: whether the ship you sit in flies through the field's blocks (store/useSeatUtility.ts seatTick writes it; WALK's walls read it). */
export const escapeState = { on: false }
