/**
 * bagPlace.ts - what a tile or a row in the BAG does (unified BAG plan, section 2.2 and decision 1, ruled A).
 *
 * - The bag opened for an empty hotbar slot: a tap EQUIPs the thing into the lit slot (store/useTerrain.ts toSlot,
 *   the very entry the hotbar keeps) and the bag stays open, as MINING's blocks always went.
 * - SHARDS, opened any way: a tap EQUIPs the shard into the chosen slot, as a block's tap does (owner, 2026-12-10),
 *   and, unless the bag was opened for a slot, picks it for PLACE; its line has NEW and PLACE, no EQUIP
 *   (terrain/BagShards.tsx tapShard).
 * - ITEMS and BLUEPRINTS, opened any other way: a tap picks it, and the line over the list has its EQUIP and PLACE
 *   side by side (terrain/BagPick.tsx). A thing that cannot be placed or equipped (found, not made by you; archived;
 *   the game's own blueprint) is picked all the same, both buttons off with why in their tooltip.
 * - A row's picture held (or dragged with a mouse) and let go over a hotbar slot: EQUIP into that slot (useRowGrab).
 *
 * PLACE goes through the same entries a typed hotbar slot's PLACE uses (store/hotbarPlace.ts startHeld: a shard's
 * deploy, an item's copy, a blueprint's card), so it is checked and placed exactly as the thing's own PLACE always
 * was, the tour's "builds nothing" (store/tourBuilds.ts) included. It closes the bag and keeps where it came from, so
 * DONE or CANCEL brings the bag back (hud/stash.ts).
 */

import { heldDnaOf, listedDnaName } from '../lib/seeds/heldDna'
import type { KeyboardEvent, MouseEvent } from 'react'
import { useEffect } from 'react'
import { useTerrain } from '../store/useTerrain'
import { busy, markLinedUpFromBag, startHeld } from '../store/hotbarPlace'
import { startPlaceBlueprint } from '../lib/blueprint/place'
import type { BlueprintCard } from '../lib/blueprint/blueprintDb'
import { PLACE_ARCHIVED, PLACE_COIN, PLACE_KIND, PLACE_NFT, PLACE_NOT_YOURS, placeCopyOf, useShards } from '../store/useShards'
import { beginMainPlacing, endMainPlacing, mainPlacing } from '../store/mainPlace'
// BUILD retired (store/placeSession.ts buildRetired) is this; placeSession itself is not loaded from here.
import { customModesApply } from '../store/modeOrder'
import { currentPadMode } from '../store/padMode'
import type { HeldItem } from '../lib/inventory'
import { equipTarget, sameEntry, type HeldEntry } from '../lib/terrain/hotbarSlots'
import { useSlotPick } from './SlotStrip'
import { bagView, noteFilled, noteRefused, pickInBag, useBagOpen, type FillTab, type PlaceTab } from './bagOpen'
import { bagDragProps, useLifted } from './bagDrag'

/** Why an archived row is neither placed nor equipped. */
export const BAG_ARCHIVED = 'Archived. Unarchive it first.'

/** Why EQUIP and PLACE are off, in a few plain words, for their tooltip (review of #1145: the long reasons were cut off on a phone). */
const SHORT_WHY: Record<string, string> = {
  [PLACE_NOT_YOURS]: "You didn't make this.",
  [PLACE_COIN]: "A coin can't be copied.",
  [PLACE_NFT]: "A claim link can't be copied.",
  [PLACE_KIND]: "Can't place this kind.",
  [PLACE_ARCHIVED]: BAG_ARCHIVED,
}

/** `why` as the bag's tooltip says it: the short words for a known reason, else as it came. */
export function bagWhy(why: string): string {
  return SHORT_WHY[why] ?? why
}

/**
 * Start a placement from the bag's `tab` (a tile's PLACE, or a MAKE tile that lines its thing up at once: CHEST, DOOR,
 * AGAIN): `start` lines it up and says why not (null when it went). On its way the bag closes, so the cards have the
 * screen, and remembers the view for DONE and CANCEL. Returns why not, or null.
 */
export function placeFromBag(tab: PlaceTab, start: () => string | null): string | null {
  // A placement lined up already, or a hide still sending, is never stood on: refused here, before anything is aimed,
  // as the hotbar's PLACE refuses it (review of #1145: the cleanup below once cancelled it, mid-hide too).
  const held = busy()
  if (held) return held
  // In MAIN the cards open where its crosshair points (store/mainPlace.ts): aimed first, as the hotbar's PLACE is, so
  // a spot your body takes is refused here, in the bag's line, with the bag and what is picked left as they were.
  const inMain = customModesApply() && currentPadMode() === 'terrain'
  const aimedBefore = mainPlacing()
  if (inMain) {
    const close = beginMainPlacing()
    if (close) return close
  }
  // Set first: what a deploy lining up sets off reads it.
  const view = bagView(tab)
  const pendingBefore = useShards.getState().pending
  useBagOpen.setState({ returnTo: view, menuBack: false })
  let why: string | null
  try { why = start() } catch { why = 'That could not be placed.' }
  if (why) {
    // Undone: only what this press started (a deploy it lined up, the aim it took), never what was there before.
    if (inMain) {
      const now = useShards.getState().pending
      if (now !== null && now !== pendingBefore) useShards.getState().cancelDeploy()
      if (!aimedBefore) endMainPlacing()
    }
    useBagOpen.setState({ returnTo: null, menuBack: view.menuBack ?? false })
    return why
  }
  if (useTerrain.getState().sheet) useTerrain.getState().setSheet(false)
  return null
}

/**
 * BLUEPRINTS' PUT IN A CHEST: a new chest lined up with the card inside, from the bag as PLACE is. Marked as the hand's,
 * as the bag's PLACE marks a shard (store/hotbarPlace.ts startHeld), so a slot chosen over it swaps it, as it always
 * did over MAIN (review of #1348). Why not, or null.
 */
export function putBlueprintInChestFromBag(card: BlueprintCard, name?: string): string | null {
  return placeFromBag('blueprints', () => {
    const why: unknown = startPlaceBlueprint(card, 'chest')
    if (typeof why === 'string' && why) return why
    markLinedUpFromBag({ kind: 'blueprint', id: card.rowKey, ...(name ? { name } : {}) })
    return null
  })
}

/** PLACE for a thing the hotbar can hold, from the bag's `tab`. */
export function placeEntryFromBag(tab: FillTab, entry: HeldEntry): string | null {
  return placeFromBag(tab, () => startHeld(entry))
}

/**
 * EQUIP into the lit slot (the bag opened for a slot): true when it went in; a refusal is said in the line. `slot`:
 * the hotbar slot a tile was dropped on (terrain/bagDrag.ts), always taken; else a slot tapped while the bag is open,
 * else the chosen one, never pushing a tool off the bar by surprise (lib/terrain/hotbarSlots.ts equipTarget).
 */
export function equipFromBag(tab: FillTab, entry: HeldEntry, slot?: number): boolean {
  const st = useTerrain.getState()
  const ok = st.toSlot(entry, slot ?? equipTarget(st.inventory, entry, useSlotPick.getState().slot))
  if (ok) { noteFilled(tab); noteRefused(null) } else noteRefused(useTerrain.getState().message)
  return ok
}

/**
 * What an ITEMS row puts in a slot and places, or why it cannot: only what you made (placeCopyOf), never archived. A
 * DNA is a seed's DNA, whoever wrote it: a seed slot, whose PLACE opens SEED on it (lib/seeds/heldDna.ts; owner,
 * 2026-12-09: "how do i use my moon blossom dna?").
 */
export function itemEntry(item: HeldItem, me: string): { entry: HeldEntry | null; why?: string } {
  if (item.archived) return { entry: null, why: BAG_ARCHIVED }
  if (item.type === 'dna') {
    const dna = heldDnaOf(item)
    if (!dna) return { entry: null, why: "This DNA can't grow yet." }
    // A copy of a DNA SEED lists is that one, by its name: one slot for it, and SEED opens on it.
    const listed = listedDnaName(dna.id)
    return { entry: listed ? { kind: 'seed', id: listed } : { kind: 'seed', id: dna.id, name: dna.name } }
  }
  const p = placeCopyOf(item, me)
  return typeof p === 'string' ? { entry: null, why: bagWhy(p) } : { entry: { kind: 'item', id: item.id, name: item.name } }
}

/** A tap on something in a row that does its own thing (a button, a field, an open card): not the row's tap. */
export function tapIsInside(target: EventTarget | null, row: EventTarget | null = null): boolean {
  const el = target as { closest?: (s: string) => unknown } | null
  const hit = el?.closest?.('button, a, input, textarea, select, label, [role="button"], [role="group"], .held__details, .held__contents, audio, video')
  // The row is a button itself (role="button", for the keyboard): reaching it is the row's own tap.
  return !!hit && hit !== row
}

/**
 * Whether a click that reached a row came from outside the row's own elements: a confirmation the row opened (DELETE,
 * PUBLISH, INFO) is drawn in a portal on the page's body, but React still hands its clicks to the row it was opened
 * from (review of #1145). Such a click is never the row's tap.
 */
export function tapFromElsewhere(ev: { target: EventTarget | null; currentTarget: EventTarget | null }): boolean {
  const row = ev.currentTarget as { contains?: (n: unknown) => boolean } | null
  return !!row?.contains && !!ev.target && !row.contains(ev.target)
}

/**
 * A row's tap in the bag: for a slot, it equips; otherwise it picks the row for EQUIP and PLACE. `focused` (a menu
 * tile tapped for it) picks it once as it opens. Returns whether it is picked, the row's click and key, and `tap`, what
 * a tap does (for a slow tap on its picture: useRowGrab).
 */
export function useBagRow(tab: FillTab, key: string, name: string, entry: HeldEntry | null, why: string | undefined, focused = false): { picked: boolean; onClick: (ev: MouseEvent) => void; onKeyDown: (ev: KeyboardEvent) => void; tap: () => void } {
  const picked = useBagOpen((s) => s.pick !== null && s.pick.tab === tab && s.pick.key === key)
  useEffect(() => {
    if (focused && !useBagOpen.getState().forSlot) useBagOpen.setState({ pick: { tab, key, name, entry, why } })
  // Once, as the row a tile was tapped for opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused])
  const act = (): void => {
    // For a slot, it goes straight in. Something that cannot go in is picked instead, so EQUIP and PLACE show off with
    // the reason in their tooltip (terrain/BagPick.tsx), never a line of words saying it.
    // Whatever an earlier tap picked (one that could not go in) lets go, so no row stays marked.
    if (useBagOpen.getState().forSlot && entry) { useBagOpen.setState({ pick: null }); equipFromBag(tab, entry); return }
    pickInBag({ tab, key, name, entry, why })
  }
  const onClick = (ev: MouseEvent): void => {
    if (ev && tapFromElsewhere(ev)) return
    if (tapIsInside(ev?.target ?? null, ev?.currentTarget ?? null)) return
    act()
  }
  // From the keyboard: the row takes focus (Tab), and Enter or Space on the row itself does what a tap does.
  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return
    if (ev.target !== ev.currentTarget) return
    ev.preventDefault()
    act()
  }
  return { picked, onClick, onKeyDown, tap: act }
}

/**
 * A row's picture as its drag handle (owner, 2026-12-05: "can we drag and drop other items/key items into the
 * hotbar?"): held still on it (a finger) or dragged (a mouse), the picture is picked up and let go over a hotbar slot
 * EQUIPs the row's thing there, by the row's own EQUIP (equipFromBag: the store's TO SLOT, every guard it has). Only
 * the picture: the row's buttons and words do what they always did, and a tap on the picture is the row's tap (`tap`,
 * for a slow one; a quick one reaches the row's click as before).
 *
 * `entry` null (a found item, archived, the game's own blueprint: the row's EQUIP would refuse it) and the picture is
 * never picked up at all, rather than picked up and refused on the drop: nothing follows the finger that could not go
 * anywhere, the list scrolls under it as under any picture, and no line is needed to say why after the fact (the row
 * already names who made it). Returns the props for the picture's frame, and its classes: `held__grab` while it can
 * be picked up (styles.css: the grab cursor, no callout), `is-lifted` while it is the one up (dimmed in place).
 */
export function useRowGrab(tab: FillTab, entry: HeldEntry | null, tap: () => void): { props: Partial<ReturnType<typeof bagDragProps>>; className: string } {
  const lifted = useLifted((l) => l.kind === 'held' && sameEntry(l.entry, entry))
  // Nothing at all on a picture that cannot be picked up: it stays the plain picture it was.
  if (!entry) return { props: {}, className: '' }
  const props = bagDragProps({ kind: 'held', entry }, (slot) => equipFromBag(tab, entry, slot), tap)
  return { props, className: `held__grab${lifted ? ' is-lifted' : ''}` }
}
