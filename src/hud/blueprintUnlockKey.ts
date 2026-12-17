/**
 * blueprintUnlockKey.ts - the offer's key (Y), for what it opens: the shard on offer first, as before; with none, the
 * blueprint on the NEW BLUEPRINT chip (hud/BlueprintUnlockChip.tsx openUnlockByKey).
 *
 * Its own small file so the key handlers (hooks/useKeyboard.ts, terrain/TerrainView.tsx) never load the chip, and with
 * it the bag, the BLUEPRINTS list and the placing code's store watchers (store/hotbarPlace.ts), just to ask. The chip
 * lends its opener when it is loaded (lendUnlockOpener), as terrain/openBag.ts lends reopenBag; until then, and
 * wherever the chip is never loaded, the key is the shard's alone.
 */

import { openOfferByKey } from './ShardOfferChip'

let unlockOpener: ((repeat: boolean) => boolean) | null = null

/** The chip's own answer to the key (openUnlockByKey), lent as its module loads. */
export function lendUnlockOpener(open: (repeat: boolean) => boolean): void {
  unlockOpener = open
}

/**
 * The offer's key, for what it opens (terrain/TerrainView.tsx in MAIN, hooks/useKeyboard.ts in VIEW and WALK, both
 * past the tour): the shard on offer first; with none, the blueprint on the NEW BLUEPRINT chip.
 */
export function openOfferedByKey(repeat: boolean): boolean {
  return openOfferByKey(repeat) || (unlockOpener?.(repeat) ?? false)
}
