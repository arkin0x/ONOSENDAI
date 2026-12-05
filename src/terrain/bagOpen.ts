/**
 * bagOpen.ts - how the BAG opens, and what its SHARDS tab was showing (owner, 2026-12-05: "tapping an empty hotbar
 * slot should open the bag to pick something to put into it").
 *
 * The BAG button and I open it on RESOURCES, as ever. A tap on an empty hotbar slot chooses that slot and opens the
 * bag for it: on the tab last used to fill a slot (RESOURCES or SHARDS), else RESOURCES, the line over the tiles
 * naming the slot. The open card reads this once, as it opens (terrain/TerrainView.tsx BagCard), and puts it back to
 * the plain way when it closes.
 *
 * A slot that would not take what was tapped (a tool's slot, the hotbar still loading) says why in that same line for
 * a moment (`refusal`): only those words, never the other messages of the line under the cross.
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
  /** The tab last used to fill a slot, or null before any (this page only). */
  lastFill: FillTab | null
  /** SHARDS' search, while the bag is open. */
  query: string
  /** SHARDS' folder (null: all of them), while the bag is open. */
  folder: string | null
  /** Why the last tap did not go in a slot, for a moment; null otherwise. */
  refusal: string | null
}

export const useBagOpen = create<BagOpen>(() => ({ opensOn: 'resources', lastFill: null, query: '', folder: null, refusal: null }))

/** How long a refusal stays in the line. */
export const REFUSAL_MS = 3200
let refusalTimer: ReturnType<typeof setTimeout> | undefined

/** The next opening is for an empty slot (the caller has chosen it): on the tab last used to fill one, else RESOURCES. The caller opens the bag. */
export function aimBagAtEmpty(): void {
  useBagOpen.setState((s) => ({ opensOn: s.lastFill ?? 'resources' }))
}

/** A tap that did not go in a slot: `why` in the line over the tiles for a moment (null or empty: nothing to say). */
export function noteRefused(why: string | null | undefined): void {
  clearTimeout(refusalTimer)
  useBagOpen.setState({ refusal: why || null })
  if (why) refusalTimer = setTimeout(() => useBagOpen.setState({ refusal: null }), REFUSAL_MS)
}

/** A slot was filled from `tab`: the next empty slot tapped opens there. */
export function noteFilled(tab: FillTab): void {
  if (useBagOpen.getState().lastFill !== tab) useBagOpen.setState({ lastFill: tab })
}

/** The bag closed: the next opening is a plain one, and SHARDS' search and folder are cleared. */
export function bagClosed(): void {
  clearTimeout(refusalTimer)
  useBagOpen.setState({ opensOn: 'resources', query: '', folder: null, refusal: null })
}
