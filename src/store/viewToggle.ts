/**
 * viewToggle.ts - VIEW, one button at the bottom right of MAIN (owner,
 * 2026-12-01 and the decluttered layout of 2026-12-03: "TAB, or a VIEW button
 * at the bottom right that toggles on and off"). MAIN is TERRAIN: the VIEW
 * button there takes the place of TERRAIN's mode block on the pad
 * (terrain/TerrainDock.tsx), and pressing it opens VIEW at your avatar. In a
 * VIEW opened that way the pad's mode button is VIEW, lit, and pressing it
 * goes back to MAIN (hud/TouchControls.tsx), so VIEW toggles on and off.
 *
 * VIEW opened from MAIN by its key (V) counts the same (notePadMode). A VIEW
 * opened any other way (the ring, the menu, from another mode) keeps today's
 * ring.
 * Leaving VIEW for anything but MAIN forgets where it was opened from, so a
 * later VIEW from the ring never claims to go back to MAIN.
 */

import { create } from 'zustand'
import { currentPadMode, enterTerrainMode, switchMode } from './padMode'

interface ViewToggle {
  /** True while the VIEW on screen was opened from MAIN's VIEW button. */
  fromMain: boolean
}

export const useViewToggle = create<ViewToggle>(() => ({ fromMain: false }))

/**
 * The VIEW button: from MAIN into VIEW (remembering MAIN), from a VIEW opened
 * that way back to MAIN. Returns the mode the pad is in afterwards.
 */
export function pressView(): string {
  const cur = currentPadMode()
  if (cur === 'terrain') {
    switchMode('view')
    if (currentPadMode() === 'view') useViewToggle.setState({ fromMain: true })
    return currentPadMode()
  }
  if (cur === 'view' && useViewToggle.getState().fromMain) {
    if (enterTerrainMode()) useViewToggle.setState({ fromMain: false })
    return currentPadMode()
  }
  return cur
}

/**
 * The pad went from `was` to `mode`: straight from MAIN into VIEW (the button
 * or V) remembers MAIN; anything but VIEW or MAIN forgets it.
 */
export function notePadMode(was: string | null, mode: string): void {
  if (was === 'terrain' && mode === 'view') { if (!useViewToggle.getState().fromMain) useViewToggle.setState({ fromMain: true }); return }
  if (mode !== 'view' && mode !== 'terrain' && useViewToggle.getState().fromMain) useViewToggle.setState({ fromMain: false })
}
