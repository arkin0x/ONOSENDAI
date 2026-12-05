/**
 * bagPanels.ts - the BAG's ITEMS, BLUEPRINTS and MAKE tabs and SHARDS › FEED, lent by the modules that draw them
 * (hud/InventoryPanel.tsx BagItems, hud/blueprint/BlueprintsModal.tsx BagBlueprints, hud/BagMake.tsx BagMake,
 * hud/StashModals.tsx BagFeed), so the bag (terrain/TerrainView.tsx) shows them without importing the menu's ITEMS,
 * the composers and every store they read: the light modules that import the bag stay light (the plan's "its makers
 * reach the composers through hooks", as store/placeSession.ts does for the builder). The menu and the Stash's modals
 * load at start, so they are lent before the bag can open.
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
