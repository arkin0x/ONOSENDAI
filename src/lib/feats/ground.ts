/**
 * ground.ts - what FEATS reads from a chunk's blocks (lib/feats/feats.ts), pure.
 */

import { RARE_TIERS } from '../sfxFiles'
import { kindId } from '../terrain/blocks'

/** The seven rare blocks' kind ids: the rare band, Voidpearl to Genesis shard (RARE_TIERS without its first, Glowcore). */
export const RARE_BAND: ReadonlySet<number> = new Set(RARE_TIERS.slice(1).map((t) => t.id as number))

/** How many different rare blocks a chunk's generated ground holds. */
export function rareKindsIn(ground: ArrayLike<number> | null | undefined): number {
  if (!ground) return 0
  const found = new Set<number>()
  for (let i = 0; i < ground.length; i++) {
    const id = ground[i]
    // Rare ids are high or the two low ones; most cells are plain rock, passed over at once.
    if (id !== 0 && RARE_BAND.has(kindId(id))) found.add(kindId(id))
  }
  return found.size
}

/** What a chunk is to the sweep's check: its generated ground, the ground's revision, and the player's own blocks. */
export interface SweepSlot {
  generated: ArrayLike<number> | null
  /** 0 is open ground: a developed chunk. */
  revision?: number
  own?: ArrayLike<number> | null
}

/**
 * Whether the dig of `cell` (which held `was`) left the chunk mined out: CLEAN SWEEP.
 *
 * - The chunk is one the player surveyed (`own` is theirs), never a developed one (open ground has nothing to dig).
 * - What was dug is a block of the ground itself, where the ground put it: a block of another kind placed and taken
 *   down again in a chunk emptied long ago does not count. (The ground's own kind put back in its own cell and mined
 *   again does; a chunk still counts once, store/useFeats.ts.)
 * - No block of the ground is left where the ground put it, in the player's own layer, which only their own digging
 *   does. A block the player placed (a step to climb on, a pillar) is not the ground's and does not stand in the way:
 *   the sweep counts when the last ground block goes, whatever else stands there.
 */
export function sweptBy(slot: SweepSlot | null | undefined, cell: number, was: number): boolean {
  if (!slot || !slot.generated || !slot.own || slot.revision === 0) return false
  const ground = slot.generated[cell]
  if (!ground || was !== ground) return false
  const own = slot.own
  const all = slot.generated
  for (let i = 0; i < all.length; i++) if (all[i] !== 0 && own[i] === all[i]) return false
  return true
}
