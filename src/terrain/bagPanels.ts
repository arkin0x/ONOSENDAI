/**
 * bagPanels.ts - the BAG's ITEMS, BLUEPRINTS and MAKE tabs and SHARDS › FEED, lent by the modules that draw them
 * (hud/InventoryPanel.tsx BagItems, hud/blueprint/BlueprintsModal.tsx BagBlueprints, hud/BagMake.tsx BagMake,
 * hud/StashModals.tsx BagFeed), so the bag (terrain/TerrainView.tsx) shows them without importing the menu's ITEMS,
 * the composers and every store they read: the light modules that import the bag stay light (the plan's "its makers
 * reach the composers through hooks", as store/placeSession.ts does for the builder). The menu and the Stash's modals
 * load at start, so they are lent before the bag can open. The pictures a hotbar slot shows for an item or a
 * blueprint are lent the same way (lendSlotArt).
 *
 * Light on purpose (zustand only).
 */

import { create } from 'zustand'

export type LentTab = 'items' | 'blueprints' | 'make' | 'feed'

export const useBagPanels = create<Partial<Record<LentTab, () => JSX.Element | null>>>(() => ({}))

/** `Panel` draws `tab`'s body in the bag. */
export function lendBagPanel(tab: LentTab, Panel: () => JSX.Element | null): void {
  if (useBagPanels.getState()[tab] !== Panel) useBagPanels.setState({ [tab]: Panel })
}

/**
 * The pictures a hotbar slot borrows for an item and a blueprint (owner, 2026-12-05: "key item in hotbar should have
 * proper preview image", "blueprint in the hotbar should have a proper image preview", "sound in hotbar should have the
 * same icon as it has in the modal row"): the very picture its ITEMS or BLUEPRINTS row shows, lent by the module that
 * draws that row (hud/InventoryPanel.tsx, hud/blueprint/BlueprintsModal.tsx), so the hotbar stays light and never
 * loads a renderer of its own. `id` is the slot's entry id; `size` the picture's side in CSS pixels (the stylesheet
 * fits it to the slot); `fallback` is drawn when the thing is not there (gone from where it was kept). Until a picture
 * is lent the slot shows the kind's icon.
 */
export type SlotArtKind = 'item' | 'blueprint'
export type SlotArt = (p: { id: string; size: number; fallback: JSX.Element }) => JSX.Element | null

export const useSlotArt = create<Partial<Record<SlotArtKind, SlotArt>>>(() => ({}))

/** `Art` draws `kind`'s picture in a hotbar slot. */
export function lendSlotArt(kind: SlotArtKind, Art: SlotArt): void {
  if (useSlotArt.getState()[kind] !== Art) useSlotArt.setState({ [kind]: Art })
}
