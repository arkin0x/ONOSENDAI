/**
 * openBag.ts - opening and closing the BAG from outside it (terrain/bagOpen.ts has what it shows).
 *
 * - openBagOn: the menu's ITEMS buttons, grids and RESOURCES open the bag on that tab (ITEMS on a chip, with a row
 *   picked when a tile was tapped for it). The menu closes, so the bag is what is seen, and comes back when the bag is
 *   closed by hand (`menuBack`), as the old ITEMS windows went back to it.
 * - closeBagByHand: ✕, Esc, I or a tap outside. The menu comes back when the bag was opened from it.
 * - reopenBag: the way back from a placement started in the bag (hud/stash.ts): once the placing session has stood
 *   down and MAIN (or VIEW) is back, the bag opens again as it was.
 *
 * The bag draws in MAIN (terrain/TerrainView.tsx), in a VIEW opened from MAIN (terrain/Hotbar.tsx), or anywhere else in
 * a room of its own (App.tsx), so opening it never needs a mode change.
 */

import { useTerrain } from '../store/useTerrain'
import { setMenuOpen, useMenuIsOpen } from '../hooks/useMenuOpen'
import { lendReopen, restoreView, takeMenuBack, useBagOpen, type BagTab, type BagView, type ItemsChip } from './bagOpen'

/** Open the bag on `tab` (from the menu, or anywhere not a hotbar slot): `chip` for ITEMS, `focus` a row to light and pick. */
export function openBagOn(tab: BagTab, opts: { chip?: ItemsChip; focus?: string | null } = {}): void {
  const menu = useMenuIsOpen.getState().open
  useBagOpen.setState({
    tab, forSlot: false, pick: null, refusal: null, focus: opts.focus ?? null, menuBack: menu,
    ...(opts.chip ? { itemsChip: opts.chip } : {}),
    ...(tab === 'blueprints' ? { blueprintsList: null } : {}),
  })
  if (menu) setMenuOpen(false)
  useTerrain.getState().setSheet(true)
}

/** The bag closed by hand: the menu again when it was opened from there. */
export function closeBagByHand(): void {
  const back = takeMenuBack()
  useTerrain.getState().setSheet(false)
  if (back) setMenuOpen(true)
}

/** Whether something keeps the bag from coming back yet (a placement still lined up, or one sending). */
type Busy = () => boolean

/**
 * The bag again as `view` was, once the placing session is over: after the moment it takes VIEW to give MAIN back
 * (store/placeSession.ts goes home in a microtask; entering MAIN shuts the bag), so a later task. Nothing when
 * something is lined up again by then.
 */
export function reopenBag(view: BagView, busy: Busy): void {
  setTimeout(() => {
    if (busy() || useTerrain.getState().sheet) return
    restoreView(view)
    useTerrain.getState().setSheet(true)
  }, 0)
}

// hud/stash.ts asks for it through bagOpen.ts, so the placing code never loads TERRAIN's store.
lendReopen(reopenBag)
