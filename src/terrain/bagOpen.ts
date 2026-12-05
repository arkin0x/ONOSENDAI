/**
 * bagOpen.ts - how the BAG opens, and what its SHARDS tab was showing (owner, 2026-12-05: "tapping an empty hotbar
 * slot should open the bag to pick something to put into it").
 *
 * The BAG button and I open it on RESOURCES, as ever. A tap on an empty hotbar slot opens it for that slot: on the tab
 * last used to fill a slot (RESOURCES or SHARDS), else RESOURCES, its title line saying which slot. The open card
 * reads this once, as it opens (terrain/TerrainView.tsx BagCard), and puts it back to the plain way when it closes.
 *
 * SHARDS' search and folder live here while the bag is open, so going to CREW and back keeps them; closing the bag
 * clears them. Only memory: nothing here is written anywhere.
 *
 * Light on purpose (zustand only), so the hotbar and the dock can import it without pulling in a store.
 */

import { create } from 'zustand'

/** The bag's tabs (owner, 2026-12-03 and 2026-12-05): the blocks, the shards, the Crew, and the key settings few will need. */
export type BagTab = 'resources' | 'shards' | 'crew' | 'advanced'

/** The two tabs that fill a slot. */
export type FillTab = Extract<BagTab, 'resources' | 'shards'>

interface BagOpen {
  /** The tab the next opening shows. */
  opensOn: BagTab
  /** The slot the next opening is for (an empty slot tapped), or null for a plain opening. */
  forSlot: number | null
  /** The tab last used to fill a slot, or null before any (this page only). */
  lastFill: FillTab | null
  /** SHARDS' search, while the bag is open. */
  query: string
  /** SHARDS' folder (null: all of them), while the bag is open. */
  folder: string | null
}

export const useBagOpen = create<BagOpen>(() => ({ opensOn: 'resources', forSlot: null, lastFill: null, query: '', folder: null }))

/** The next opening is for empty slot `i`: on the tab last used to fill one, else RESOURCES. The caller opens the bag. */
export function aimBagAt(i: number): void {
  useBagOpen.setState((s) => ({ opensOn: s.lastFill ?? 'resources', forSlot: i }))
}

/** A slot was filled from `tab`: the next empty slot tapped opens there. */
export function noteFilled(tab: FillTab): void {
  if (useBagOpen.getState().lastFill !== tab) useBagOpen.setState({ lastFill: tab })
}

/** The bag closed: the next opening is a plain one, and SHARDS' search and folder are cleared. */
export function bagClosed(): void {
  useBagOpen.setState({ opensOn: 'resources', forSlot: null, query: '', folder: null })
}
