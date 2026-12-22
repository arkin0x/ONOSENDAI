/**
 * savedActs.ts - SAVED's actions, one meaning each wherever they stand (owner,
 * 2026-12-03: "Only chunks has TARGET, VIEW, PLOT in that order. Saved
 * Coordinates should have VIEW and PLOT in that order. The icons should be
 * consistent"; then, 2026-12-06, PLOT gone: "the target marker that the plot
 * button sets seems to be different from the actual target button marker and
 * that's not good. So let's just do away with plot. Pressing the view button
 * is what I wanted anyway and all you have to do is hold hop to get there"),
 * on a chunk's row, on a place's row and on a chunk's view
 * (terrain/SavedChunks.tsx, SavedPlaces.tsx):
 *
 *   - TARGET (the reticle, chunks only): the marker on screen with the
 *     distance (store/starredChunks.ts setHudTarget), on and off.
 *   - VIEW (the eye): VIEW there, the cursor on it and HOP HERE ready
 *     (store/viewToggle.ts openViewAt). From MAIN, VIEW opens as the bottom
 *     row's VIEW does, so VIEW again comes back. Hold HOP HERE to go there.
 *   - near block X (a chunk's view): the HYPERSPACE chip open on that block,
 *     where SET DESTINATION, BOARD and the rides are (hud/LineScrubber.tsx).
 *
 * None ever puts the pad in one of the old modes (HOP, WALK, BUILD): MAIN
 * stays MAIN unless VIEW is asked for, and VIEW stays VIEW.
 *
 * Where you are, and whether it is saved, is terrain/savedHere.ts.
 */

import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { leaveModals } from '../hud/modalStack'
import { openScrubberAt } from '../hud/LineScrubber'
import { revealHud } from '../hud/noHud'
import { scrubberRoom } from '../hud/scrubberRoom'
import { noHud } from '../store/hudSwitches'
import { openViewAt } from '../store/viewToggle'
import { walkMenuCovering } from '../store/walkInput'
import { setMenuOpen } from '../hooks/useMenuOpen'
import { closeAndRecapture } from '../hooks/useMouseLock'
import { modalCount } from '../hooks/useEscape'
import { useTerrain } from '../store/useTerrain'
import { closeSavedChunks, toggleSavedChunks, useSavedChunksUi } from './savedChunksUi'

/** The modes SAVED's actions may leave the pad in: MAIN, VIEW and VIEW's SCAN visor. */
export const NEW_MODES: readonly string[] = ['terrain', 'view', 'scan']

/** VIEW there, the cursor on it and HOP HERE ready; SAVED and every modal close. */
export function viewThere(position: Position, plane: Plane, label: string, scaleExp?: number, named?: boolean): void {
  closeSavedChunks()
  leaveModals()
  openViewAt(position, plane, label, scaleExp, named === undefined ? undefined : { named })
}

/**
 * The HYPERSPACE chip on block `height` (owner, 2026-12-21: "tapping that should open the hyperspace chip to that
 * block"): SAVED and every modal close, and the menu where it covers the chip (a phone). The view stays. Under No HUD
 * the whole HUD comes back for a moment, as by a tap in the menu button's corner (hud/noHud.ts), so the chip is seen.
 * Nothing where the chip is not drawn (hud/scrubberRoom.ts): the line cannot be tapped there.
 */
export function openBlockChip(height: number): void {
  if (!scrubberRoom() || !openScrubberAt(height)) return
  const covered = walkMenuCovering()
  closeSavedChunks()
  leaveModals()
  if (covered) setMenuOpen(false)
  if (noHud.on()) revealHud()
}

/**
 * T, past the tour, in MAIN and VIEW alike (owner, 2026-12-03: "We need a keyboard shortcut for SAVED modal (saved
 * chunks and coords). I suggest T"; hooks/useKeyboard.ts, terrain/TerrainView.tsx terrainKeys): SAVED opens on the tab
 * for where you are, or closes, taking the mouse back as it closes (as G + Space does). Nothing while another sheet or
 * dialog is up, SAVED's own aside: T never stacks SAVED over the bag, and never closes SAVED under a dialog stacked on
 * it (its Esc and ✕ are for that one first).
 */
export function savedByKey(): void {
  const open = useSavedChunksUi.getState().open
  // The modals up besides SAVED (it is one of them while open, hud/modalStack.tsx useModalStack).
  if (modalCount() - (open ? 1 : 0) > 0 || useTerrain.getState().sheet) return
  if (open) closeAndRecapture(closeSavedChunks)
  else toggleSavedChunks()
}
