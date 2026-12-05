/**
 * bagPanels.ts - the BAG's ITEMS and BLUEPRINTS tabs, lent by the modules that draw them (hud/InventoryPanel.tsx
 * BagItems, hud/blueprint/BlueprintsModal.tsx BagBlueprints), so the bag (terrain/TerrainView.tsx) shows them without
 * importing the menu's ITEMS and every store it reads: the light modules that import the bag stay light (the plan's
 * "its makers reach the composers through hooks", as store/placeSession.ts does for the builder). The menu loads both
 * modules at start, so they are lent before the bag can open.
 *
 * Light on purpose (zustand only).
 */

import { create } from 'zustand'

export type LentTab = 'items' | 'blueprints'

export const useBagPanels = create<Partial<Record<LentTab, () => JSX.Element | null>>>(() => ({}))

/** `Panel` draws `tab`'s body in the bag. */
export function lendBagPanel(tab: LentTab, Panel: () => JSX.Element | null): void {
  if (useBagPanels.getState()[tab] !== Panel) useBagPanels.setState({ [tab]: Panel })
}
