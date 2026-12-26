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

/** What a chunk is to the sweep's check: its generated ground, the ground's revision, the player's own blocks, and what stands. */
export interface SweepSlot {
  generated: ArrayLike<number> | null
  /** 0 is open ground: a developed chunk. */
  revision?: number
  own?: ArrayLike<number> | null
  /** What stands, as drawn: the player's own blocks over everyone else's (store/terrainShare.ts composeView). */
  blocks?: ArrayLike<number> | null
}

/**
 * Which cells of the chunk, as last drawn, show the base ground because no layer changed them (theirs, another device
 * of the player's, or this one's): store/terrainShare.ts baseShown. Null when the chunk has not been drawn.
 */
export type BaseShown = ((cell: number) => boolean) | null | undefined

/**
 * Whether a block of the ground still stands in the chunk for the player to mine.
 *
 * As drawn (`base` given, and what stands known): a cell still holds ground when it shows a block, no layer changed it
 * (`base`), and the player's own blocks there are still the ground's. A hole dug by someone else, or by the player on
 * another device, stands empty and counts as dug; so does a block someone else put over the ground. A block the
 * player placed is not the ground's.
 *
 * Not drawn yet: only the player's own blocks are read, and a cell still holds ground where they still hold the
 * ground's block.
 */
export function groundLeft(slot: SweepSlot, base?: BaseShown): boolean {
  const own = slot.own, all = slot.generated, shown = slot.blocks
  if (!own || !all) return true
  if (base && shown) {
    for (let i = 0; i < all.length; i++) if (shown[i] !== 0 && own[i] === all[i] && base(i)) return true
    return false
  }
  for (let i = 0; i < all.length; i++) if (all[i] !== 0 && own[i] === all[i]) return true
  return false
}

/** Whether the player's own blocks changed any cell of the ground: they mined (or built over) at least one ground block there. */
export function groundChanged(slot: SweepSlot): boolean {
  const own = slot.own, all = slot.generated
  if (!own || !all) return false
  for (let i = 0; i < all.length; i++) if (all[i] !== 0 && own[i] !== all[i]) return true
  return false
}

/** Whether a chunk can be swept at all: one the player surveyed (`own` is theirs), never a developed one (open ground has nothing to dig). */
const sweepable = (slot: SweepSlot | null | undefined): slot is SweepSlot => !!slot && !!slot.generated && !!slot.own && slot.revision !== 0

/**
 * Whether the dig of `cell` (which held `was`) left the chunk mined out: CLEAN SWEEP.
 *
 * - The chunk is one the player surveyed, never a developed one.
 * - What was dug is a block of the ground itself, where the ground put it: a block of another kind placed and taken
 *   down again in a chunk emptied long ago does not count. (The ground's own kind put back in its own cell and mined
 *   again does; a chunk still counts once, store/useFeats.ts.)
 * - No block of the ground is left standing (groundLeft): holes someone else dug, or the player dug on another device,
 *   count as dug. A block the player placed (a step to climb on, a pillar) is not the ground's and does not stand in
 *   the way: the sweep counts when the last ground block goes, whatever else stands there.
 */
export function sweptBy(slot: SweepSlot | null | undefined, cell: number, was: number, base?: BaseShown): boolean {
  if (!sweepable(slot)) return false
  const ground = slot.generated![cell]
  if (!ground || was !== ground) return false
  return !groundLeft(slot, base)
}

/**
 * Whether a chunk drawn now was mined out before the sweep was counted this way (a chunk finished over holes that were
 * not the player's own): one the player surveyed and dug ground in, with no ground block left standing. A chunk
 * still counts once (store/useFeats.ts).
 */
export function sweptAlready(slot: SweepSlot | null | undefined, base?: BaseShown): boolean {
  // The scan for ground left first: it stops at the first block standing, which in an untouched chunk is at once.
  return sweepable(slot) && !groundLeft(slot, base) && groundChanged(slot)
}
