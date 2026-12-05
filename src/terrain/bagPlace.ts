/**
 * bagPlace.ts - what a tile or a row in the BAG does (unified BAG plan, section 2.2 and decision 1, ruled A).
 *
 * - The bag opened for an empty hotbar slot: a tap EQUIPs the thing into the lit slot (store/useTerrain.ts toSlot,
 *   the very entry the hotbar keeps) and the bag stays open, as RESOURCES' blocks always went.
 * - Opened any other way: a tap picks it, and the line over the list shows its PLACE and EQUIP n side by side
 *   (terrain/BagPick.tsx). A thing that cannot be placed or equipped (found, not made by you; archived; the game's own
 *   blueprint) says why in that line instead.
 *
 * PLACE goes through the same entries a typed hotbar slot's PLACE uses (store/hotbarPlace.ts startHeld: a shard's
 * deploy, an item's copy, a blueprint's card), so it is checked and placed exactly as the thing's own PLACE always
 * was, the tour's "builds nothing" (store/tourBuilds.ts) included. It closes the bag and keeps where it came from, so
 * DONE or CANCEL brings the bag back (hud/stash.ts).
 */

import type { MouseEvent } from 'react'
import { useEffect } from 'react'
import { useTerrain } from '../store/useTerrain'
import { startHeld } from '../store/hotbarPlace'
import { TOUR_BUILDS_NOTHING, tourBuildsNothing } from '../store/tourBuilds'
import { placeCopyOf } from '../store/useShards'
import type { HeldItem } from '../lib/inventory'
import type { HeldEntry } from '../lib/terrain/hotbarSlots'
import { bagView, noteFilled, noteRefused, pickInBag, useBagOpen, type FillTab } from './bagOpen'

/** Why an archived row is neither placed nor equipped. */
export const BAG_ARCHIVED = 'Archived. UNARCHIVE it to place or equip it.'

/**
 * Start a placement from the bag's `tab`: `start` lines it up and says why not (null when it went). On its way the bag
 * closes, so the cards have the screen, and remembers the view for DONE and CANCEL. Returns why not, or null.
 */
export function placeFromBag(tab: FillTab, start: () => string | null): string | null {
  if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
  // Set first: what a deploy lining up sets off reads it.
  useBagOpen.setState({ returnTo: bagView(tab), menuBack: false })
  let why: string | null
  try { why = start() } catch { why = 'That could not be placed.' }
  if (why) { useBagOpen.setState({ returnTo: null }); return why }
  if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
  return null
}

/** PLACE for a thing the hotbar can hold, from the bag's `tab`. */
export function placeEntryFromBag(tab: FillTab, entry: HeldEntry): string | null {
  return placeFromBag(tab, () => startHeld(entry))
}

/** EQUIP into the lit slot (the bag opened for a slot): true when it went in; a refusal is said in the line. */
export function equipFromBag(tab: FillTab, entry: HeldEntry): boolean {
  const st = useTerrain.getState()
  const ok = st.toSlot(entry, st.inventory.slot)
  if (ok) { noteFilled(tab); noteRefused(null) } else noteRefused(useTerrain.getState().message)
  return ok
}

/** What an ITEMS row puts in a slot and places, or why it cannot: only what you made (placeCopyOf), never archived. */
export function itemEntry(item: HeldItem, me: string): { entry: HeldEntry | null; why?: string } {
  if (item.archived) return { entry: null, why: BAG_ARCHIVED }
  const p = placeCopyOf(item, me)
  return typeof p === 'string' ? { entry: null, why: p } : { entry: { kind: 'item', id: item.id, name: item.name } }
}

/** A tap on something in a row that does its own thing (a button, a field, an open card): not the row's tap. */
export function tapIsInside(target: EventTarget | null): boolean {
  const el = target as { closest?: (s: string) => unknown } | null
  return !!el?.closest?.('button, a, input, textarea, select, label, [role="button"], [role="group"], .held__details, .held__contents, audio, video')
}

/**
 * A row's tap in the bag: for a slot, it equips; otherwise it picks the row for PLACE and EQUIP n. `focused` (a menu
 * tile tapped for it) picks it once as it opens. Returns whether it is picked, and the tap for the row.
 */
export function useBagRow(tab: FillTab, key: string, name: string, entry: HeldEntry | null, why: string | undefined, focused = false): { picked: boolean; onClick: (ev: MouseEvent) => void } {
  const picked = useBagOpen((s) => s.pick !== null && s.pick.tab === tab && s.pick.key === key)
  useEffect(() => {
    if (focused && !useBagOpen.getState().forSlot) useBagOpen.setState({ pick: { tab, key, name, entry, why } })
  // Once, as the row a tile was tapped for opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused])
  const onClick = (ev: MouseEvent): void => {
    if (tapIsInside(ev?.target ?? null)) return
    if (useBagOpen.getState().forSlot) {
      if (entry) equipFromBag(tab, entry)
      else noteRefused(why)
      return
    }
    pickInBag({ tab, key, name, entry, why })
  }
  return { picked, onClick }
}
