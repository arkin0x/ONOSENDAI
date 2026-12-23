/**
 * voidsirenRule.ts: a melody at a chest or a door is played on a Voidsiren of your own, and so is one that is to seal it
 * (owner, 2026-12-23). Without one the card and the LOCK block name it, as they name any key item that is missing. A
 * chest already sealed can still be heard, edited and moved by its maker, and one opened here before stays open. One not
 * opened yet asks for its melody, and so for a Voidsiren, even where a key an earlier playing made is still kept.
 * Your own counts wherever it is, on the bar or in the bag, and from any of your devices; one lent on a preview counts
 * while it is there.
 */

import { VOIDSIREN } from '../lib/inventoryRecord'
import { voidsirenOwned } from '../lib/voidsiren/item'
import { inventoryRecordFor, useInventorySync } from './inventorySync'
import { useCyberspace } from './useCyberspace'
import { useTerrain } from './useTerrain'

/** The one switch: whether the rule holds. On since the Voidsiren can be built (lib/voidsiren/recipe.ts). */
export const MELODY_NEEDS_VOIDSIREN: boolean = true

let forced: boolean | null = null
/** For tests: whether the rule holds; null asks the page again. */
export function forceVoidsirenRule(on: boolean | null): void { forced = on }
export const melodyNeedsVoidsiren = (): boolean => forced ?? MELODY_NEEDS_VOIDSIREN

/** Whether a melody can be played here now. */
export function useMelodyPlayable(): boolean {
  const here = useTerrain((s) => voidsirenOwned(s.inventory))
  // The synced record too: the bag on screen is empty until this identity's field has been read.
  const me = useCyberspace((s) => s.identity.pubkey)
  useInventorySync((s) => s.flips)
  return !melodyNeedsVoidsiren() || here || inventoryRecordFor(me).tools[VOIDSIREN] !== undefined
}
