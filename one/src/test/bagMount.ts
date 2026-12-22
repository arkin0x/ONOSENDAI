/**
 * bagMount.ts - the menu's ITEMS panel with the BAG beside it, as the app has them: a button or a tile in the panel
 * opens the bag (terrain/openBag.ts), which draws its ITEMS and BLUEPRINTS tabs (unified BAG plan, PR 5). For the
 * tests that used to open the KEY ITEMS, OTHER LOOT and BLUEPRINTS windows.
 */

import { createElement } from 'react'
import { mount } from './elementRoot'
import { InventoryPanel } from '../hud/InventoryPanel'
import { InventorySheet } from '../terrain/TerrainView'
import { useTerrain } from '../store/useTerrain'
import { bagClosed, useBagOpen, type ItemsChip } from '../terrain/bagOpen'
import { openBagOn } from '../terrain/openBag'
import { useMenuOpen } from '../hooks/useMenuOpen'

/** A menu as the app mounts one: it lends its open state out (hooks/useMenuOpen.ts), open to begin with. */
function MenuHost(): null {
  useMenuOpen(true)
  return null
}

/**
 * The menu's ITEMS panel and the bag, mounted together; the bag shut, or already open on ITEMS at that chip (`open`
 * 'loot' or 'keys', `focus` a row as a tile would) or on BLUEPRINTS. `menu`: a menu mounted too, open.
 */
export async function mountItemsAndBag(opts: { menu?: boolean; open?: ItemsChip | 'blueprints'; focus?: string | null } = {}): Promise<Awaited<ReturnType<typeof mount>>> {
  shutBag()
  if (opts.open) openBagAt(opts.open, opts.focus ?? null)
  return mount(createElement('div', null, opts.menu ? createElement(MenuHost) : null, createElement(InventoryPanel), createElement(InventorySheet)))
}

/** The bag open on ITEMS at `chip`, or on BLUEPRINTS, as the menu's buttons open it (`focus`: a tile's row). */
export function openBagAt(where: ItemsChip | 'blueprints', focus: string | null = null): void {
  if (where === 'blueprints') openBagOn('blueprints', { focus })
  else openBagOn('items', { chip: where, focus })
}

/** The bag's ITEMS chip shown, or null with the bag shut or on another tab. */
export function itemsShown(): ItemsChip | null {
  return useTerrain.getState().sheet && useBagOpen.getState().tab === 'items' ? useBagOpen.getState().itemsChip : null
}

/** The bag shut and plain again, as between tests. */
export function shutBag(): void {
  useTerrain.setState({ sheet: false })
  bagClosed()
  useBagOpen.setState({ returnTo: null, lastFill: null })
}

/** The rows' part of the bag: what was a window's content. */
export const BAG_DIALOG = (h: { props: Record<string, unknown> }): boolean => h.props.role === 'dialog' && h.props['aria-label'] === 'Bag'

/** Tap a row in the bag (not one of its buttons), as a finger or a click on its words does; then let React settle. */
export async function tapRow(row: { props: Record<string, unknown> }): Promise<void> {
  ;(row.props.onClick as (ev: { target: null }) => void)({ target: null })
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 1))
}
