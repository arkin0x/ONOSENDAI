/**
 * hammerGlow.ts - the Hammer's hotbar slot glows until it is first picked (owner, 2026-12-26: "can you glow around the
 * hammer in the hotbar slot until the user picks it?"). terrain/Hotbar.tsx draws it (styles.css .terrain-slot.is-new).
 *
 * Kept on this device alone, per identity (lib/kvStore.ts, localStorage), never published and never in the inventory
 * record: 'new' from the moment the Hammer is found here (store/useTerrain.ts gainHammer, only when it was not yours
 * before), 'seen' once its slot is first chosen. Only finding it sets 'new', so a player who had the Hammer before this
 * never glows; and 'seen' is never undone, so once picked it never glows again.
 */

import { create } from 'zustand'
import { kvGet, kvSet } from '../lib/kvStore'
import { HAMMER_ID, type Inventory } from '../lib/terrain/terrainDb'

/** Where this device keeps whether an identity's Hammer slot glows. */
export const glowKey = (owner: string): string => `onosendai:hammer-glow:${owner}`

/** Bumped whenever a glow starts or ends, so the bar draws it again. */
export const useHammerGlow = create<{ version: number }>(() => ({ version: 0 }))
const bump = (): void => useHammerGlow.setState((s) => ({ version: s.version + 1 }))

/** The Hammer was just found by `owner` (it was not theirs before): its slot glows until it is first picked. */
export function armHammerGlow(owner: string): void {
  if (kvGet(glowKey(owner)) !== null) return
  kvSet(glowKey(owner), 'new')
  bump()
}

/** Whether `owner`'s Hammer slot glows now: found here and never picked, on the bar, and not the slot chosen. */
export function hammerGlows(owner: string, inv: Pick<Inventory, 'hotbar' | 'slot'>): boolean {
  return inv.hotbar[inv.slot] !== HAMMER_ID && inv.hotbar.includes(HAMMER_ID) && kvGet(glowKey(owner)) === 'new'
}

/** The slot chosen now: the Hammer's, picked for the first time, ends its glow for good. */
export function noteSlotChosen(owner: string, inv: Pick<Inventory, 'hotbar' | 'slot'>): void {
  if (inv.hotbar[inv.slot] !== HAMMER_ID || kvGet(glowKey(owner)) !== 'new') return
  kvSet(glowKey(owner), 'seen')
  bump()
}
