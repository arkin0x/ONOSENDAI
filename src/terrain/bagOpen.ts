/**
 * bagOpen.ts - how the BAG opens, which tab it shows, what is picked in it, and where a placement from it comes back
 * to (owner, 2026-12-05: "tapping an empty hotbar slot should open the bag to pick something to put into it"; "I want
 * the Bag modal to replace the BUILD overlay. You should be able to see all of the things you have").
 *
 * The BAG button and I open it on MINING (its id is 'resources'), as ever. A tap on an empty hotbar slot chooses that
 * slot and opens the bag for it (`forSlot`): on the tab last used to fill a slot, else MINING.
 * The menu's ITEMS buttons and tiles open it on ITEMS (a chip, a row) or BLUEPRINTS (terrain/openBag.ts openBagOn).
 *
 * What a tap on a tile does follows why the bag was opened (unified BAG plan, decision 1, ruled A):
 * - opened for an empty slot: a tap EQUIPs into that slot and the bag stays open;
 * - opened any other way: a tap picks the tile (`pick`) and the line over the tiles has its EQUIP and PLACE side by
 *   side (terrain/BagPick.tsx). Blocks only ever EQUIP: they are placed one at a time in MAIN.
 *
 * PLACE from the bag closes it and lines the thing up as its own PLACE always has (terrain/bagPlace.ts); `returnTo`
 * keeps the tab it came from with its search, folder and chips (`BagView`), so DONE or CANCEL brings the bag back as
 * it was (hud/stash.ts). A tab, search and chips are only memory for the page: nothing here is written anywhere, so switching
 * identity never loses or mixes anything (the things themselves are read from their own per-npub stores).
 *
 * A slot that would not take what was tapped (a tool's slot, the hotbar still loading) says why in that same line (on
 * MINING, its heading) for a moment (`refusal`): only those words, never the other messages of the line under the cross.
 *
 * Opened from the menu, closing it by hand (✕, Esc, I, a tap outside) opens the menu again (`menuBack`), as the old
 * ITEMS windows went back to it; a placement or anything else closing it does not.
 *
 * Light on purpose (zustand only), so the hotbar, the dock and the placing code (hud/stash.ts) can import it without
 * pulling in a store: the way back after a placement is lent here by terrain/openBag.ts (reopenBagLater).
 */

import { create } from 'zustand'
import type { HeldEntry } from '../lib/terrain/hotbarSlots'

/**
 * The bag's tabs: the blocks, the shards, the items, the blueprints (owner, 2026-12-03 and 2026-12-05), MAKE (what can
 * be made: unified BAG plan, PR 6), the Crew and the key settings few will need.
 */
export type BagTab = 'resources' | 'shards' | 'items' | 'blueprints' | 'make' | 'crew' | 'advanced'

/** The tabs that fill a slot. */
export type FillTab = Extract<BagTab, 'resources' | 'shards' | 'items' | 'blueprints'>

/** ITEMS' two chips: the key items (first, and where ITEMS opens), and what was taken from chests. */
export type ItemsChip = 'loot' | 'keys'

/** BLUEPRINTS' lists. */
export type BlueprintsList = 'mine' | 'held' | 'built' | 'archived'

/** SHARDS' two chips: your workshop's shards, and everyone's published ones (the feed). */
export type ShardsSource = 'mine' | 'feed'

/** A tab a placement can start from, and so come back to: the tabs that fill a slot, and MAKE. */
export type PlaceTab = FillTab | 'make'

/** A tile or row picked (not for a slot): what PLACE and EQUIP n act on, or why it cannot be placed. */
export interface BagPick {
  tab: FillTab
  /** Its key in the list (a shard's id, an item's id, a blueprint's row key). */
  key: string
  name: string
  /** What EQUIP puts in a slot and PLACE lines up; null when it cannot be either (`why` says so). */
  entry: HeldEntry | null
  why?: string
}

/** What the bag showed when PLACE was pressed (or a MAKE composer's last button), for the way back. */
export interface BagView {
  tab: PlaceTab
  query: string
  folder: string | null
  itemsChip: ItemsChip
  blueprintsList: BlueprintsList | null
  /** SHARDS' chip (absent: MINE). */
  source?: ShardsSource
  /** What was picked, picked again on the way back (absent: nothing). */
  pick?: BagPick | null
  /** Opened from the menu: closing it by hand after the way back still gives the menu back. */
  menuBack?: boolean
  /** How far its list was scrolled (absent: the top). */
  scroll?: number
  /** SHARDS › MINE's order as it was drawn, kept on the way back though a placement made its shard the newest (absent: sorted afresh). */
  order?: readonly string[] | null
}

interface BagOpen {
  /** The tab shown, and the one the next opening shows. */
  tab: BagTab
  /** Opened from an empty hotbar slot: a tap equips into the lit slot and the bag stays open. */
  forSlot: boolean
  /** The tab last used to fill a slot, or null before any (this page only). */
  lastFill: FillTab | null
  /** SHARDS' search, while the bag is open. */
  query: string
  /** SHARDS' folder (null: all of them), while the bag is open. */
  folder: string | null
  /** ITEMS' chip. */
  itemsChip: ItemsChip
  /** BLUEPRINTS' list, or null for the first one with something in it. */
  blueprintsList: BlueprintsList | null
  /** SHARDS' chip: MINE or FEED. */
  source: ShardsSource
  /** A row the menu's tile was tapped for: lit, scrolled to and picked once, then forgotten. */
  focus: string | null
  /** What is picked, for PLACE and EQUIP n; null for nothing. */
  pick: BagPick | null
  /** Why the last tap did not go in a slot, for a moment; null otherwise. */
  refusal: string | null
  /** Opened from the menu: closing it by hand opens the menu again. */
  menuBack: boolean
  /** A placement from the bag is under way, started from this view: DONE or CANCEL comes back to it (hud/stash.ts). */
  returnTo: BagView | null
  /** How far the list shown is scrolled, kept by the bag's body as it scrolls (terrain/TerrainView.tsx), for the way back. */
  scroll: number
  /** SHARDS › MINE held in the order it was left in (the way back from a placement, owner 2026-12-02), or null: sorted afresh. */
  order: readonly string[] | null
}

const PLAIN = { forSlot: false, focus: null, pick: null, refusal: null, menuBack: false } as const

export const useBagOpen = create<BagOpen>(() => ({
  tab: 'resources', lastFill: null, query: '', folder: null, itemsChip: 'keys', blueprintsList: null, source: 'mine', returnTo: null, scroll: 0, order: null, ...PLAIN,
}))

/** How long a refusal stays in the line. */
export const REFUSAL_MS = 3200
let refusalTimer: ReturnType<typeof setTimeout> | undefined

/**
 * While the tour's build step is up (tutorial/buildRoute.ts), an empty slot opens the bag as any opening does, so a
 * shard tapped there is picked for PLACE, as the step asks, never equipped into the slot (review of #1147: the step
 * stalled on a bag opened from an empty slot).
 */
let pickOnly = false

/** The tour's build step holds every opening to picking (true), or lets empty slots fill again (false). */
export function setBagPickOnly(on: boolean): void {
  pickOnly = on
  if (on && useBagOpen.getState().forSlot) useBagOpen.setState({ forSlot: false, pick: null })
}

/** The next opening is for an empty slot (the caller has chosen it): on the tab last used to fill one, else MINING. The caller opens the bag. */
export function aimBagAtEmpty(): void {
  useBagOpen.setState((s) => ({ tab: s.lastFill ?? 'resources', forSlot: !pickOnly, pick: null, focus: null }))
}

/** An empty slot tapped with the bag already open: it is for that slot now, on the tab it shows. */
export function aimOpenBagAtEmpty(): void {
  useBagOpen.setState({ forSlot: !pickOnly, pick: null })
}

/** Show `tab`: what was picked on another tab is let go. */
export function showTab(tab: BagTab): void {
  const s = useBagOpen.getState()
  if (s.tab === tab) return
  useBagOpen.setState({ tab, pick: null, refusal: null, scroll: 0 })
}

/** Pick `p` (null: nothing); the same one again lets it go. */
export function pickInBag(p: BagPick | null): void {
  const was = useBagOpen.getState().pick
  useBagOpen.setState({ pick: p && was && was.tab === p.tab && was.key === p.key ? null : p })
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

/** Whether the bag, closing by hand now, should give the menu back; that is spent. */
export function takeMenuBack(): boolean {
  const back = useBagOpen.getState().menuBack
  if (back) useBagOpen.setState({ menuBack: false })
  return back
}

/** What the bag shows now on a tab a placement can start from, kept for the way back from a placement started there. */
export function bagView(tab: PlaceTab): BagView {
  const s = useBagOpen.getState()
  return { tab, query: s.query, folder: s.folder, itemsChip: s.itemsChip, blueprintsList: s.blueprintsList, source: s.source, pick: s.pick, menuBack: s.menuBack, scroll: s.scroll, order: tab === 'shards' ? s.order ?? drawnShards : null }
}

/** SHARDS › MINE's order as last drawn (terrain/BagShards.tsx), read by `bagView`; not state, so noting it draws nothing. */
let drawnShards: readonly string[] | null = null

/** BagShards notes the order it drew MINE in, for the way back. */
export function noteShardOrder(order: readonly string[] | null): void {
  drawnShards = order
}

/** The next opening shows `view` again (the way back from a placement), its pick and its scroll: the caller opens the bag. */
export function restoreView(view: BagView): void {
  const { pick = null, menuBack = false, scroll = 0, source = 'mine', order = null, ...shown } = view
  useBagOpen.setState({ ...shown, ...PLAIN, pick, menuBack, scroll, source, order })
}

/** SHARDS on `source` (MINE or FEED): what was picked and the folder go, the search stays for the other list. */
export function showSource(source: ShardsSource): void {
  if (useBagOpen.getState().source === source) return
  useBagOpen.setState({ source, pick: null, refusal: null, folder: null, scroll: 0 })
}

/**
 * The bag closed: the next opening is a plain one on MINING, and SHARDS' search and folder and ITEMS' and
 * BLUEPRINTS' chips are cleared. A placement from it under way has its own copy of them (`returnTo`).
 */
export function bagClosed(): void {
  clearTimeout(refusalTimer)
  useBagOpen.setState({ tab: 'resources', query: '', folder: null, itemsChip: 'keys', blueprintsList: null, source: 'mine', scroll: 0, order: null, ...PLAIN })
}

/** How the bag comes back after a placement, lent by terrain/openBag.ts (which has TERRAIN's store); none until it loads. */
let reopener: ((view: BagView, busy: () => boolean) => void) | null = null

/** Lend the way back (terrain/openBag.ts, as it loads). */
export function lendReopen(fn: (view: BagView, busy: () => boolean) => void): void {
  reopener = fn
}

/** The bag again as `view` was once nothing is lined up (`busy`), for hud/stash.ts: nothing when no bag is loaded. */
export function reopenBagLater(view: BagView, busy: () => boolean): void {
  reopener?.(view, busy)
}
