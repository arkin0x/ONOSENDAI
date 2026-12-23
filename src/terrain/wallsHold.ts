/**
 * wallsHold.ts - which of the blocks' walls WALK must have at once, and how long the list it was given last still does
 * (store/useTerrain.ts publishWalls), while the field leans ahead (terrain/ahead.ts). All in blocks from the field's
 * origin, seconds, and blocks a second.
 */

/** Blocks this near you, and as far as you go in this many seconds, have their walls as soon as they are there. */
export const WALLS_NEAR = 4
export const WALLS_NEAR_S = 0.2
/** Walls that could wait are given to WALK together, at most this often: each list given is sorted into its index whole. */
export const WALLS_GIVE_MS = 100

/** How near you a chunk's walls cannot wait, at this speed. */
export const wallsNear = (speed: number, seconds = WALLS_NEAR_S): number => WALLS_NEAR + speed * seconds

/** A list given: when, where you were, and how near you every chunk's walls were in it for certain. */
export interface WallsGiven { at: number; cell: readonly number[]; near: number }

/** Whether the walls given last still hold you wherever you could be within the next tenth of a second, at this speed. */
export function wallsStillHold(g: WallsGiven | null, cell: readonly number[], speed: number, now: number): boolean {
  if (!g || now - g.at >= WALLS_GIVE_MS) return false
  let gone = 0
  for (let i = 0; i < 3; i++) gone = Math.max(gone, Math.abs(cell[i] - g.cell[i]))
  return gone + wallsNear(speed, WALLS_NEAR_S / 2) <= g.near
}
