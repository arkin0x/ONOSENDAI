/**
 * viewToggle.ts - VIEW, one button at the bottom right of MAIN (owner,
 * 2026-12-01 and the decluttered layout of 2026-12-03: "TAB, or a VIEW button
 * at the bottom right that toggles on and off"). MAIN is TERRAIN: the VIEW
 * button there takes the place of TERRAIN's mode block on the pad
 * (terrain/TerrainDock.tsx), and pressing it opens VIEW at your avatar.
 *
 * In a VIEW opened that way the lit VIEW button goes back to MAIN, one press,
 * every time, on touch and with V (owner, 2026-12-03: "pressing the view
 * button doesn't go back to main mode. But it should"; pressView). Beside it,
 * where MAIN's HOP stood, the mode button names the next mode in the list
 * after VIEW, passing over TERRAIN (onwardFromView, pressViewOnward), so every
 * mode in the player's list is a tap or two from MAIN on a phone with no
 * keyboard (hud/TouchControls.tsx). No TERRAIN button stands there any more:
 * the lit VIEW is the way back.
 *
 * VIEW opened from MAIN by its key (V) counts the same (viewKey). A VIEW
 * opened any other way (the ring, the menu, from another mode) is the ring's:
 * its lit VIEW goes on round the ring as everywhere else.
 * Leaving VIEW for anything but MAIN forgets where it was opened from, so a
 * later VIEW from the ring never claims to go back to MAIN. Going back to
 * MAIN keeps the mode TERRAIN was entered from (useTerrain `from`): a VIEW in
 * between is not where TERRAIN came from.
 */

import { create } from 'zustand'
import { currentPadMode, enterTerrainMode, switchMode, type PadMode } from './padMode'
import { effectiveModes, nextInRing, type ModeId, type ModeSettings } from './modeOrder'
import { useTerrain } from './useTerrain'

interface ViewToggle {
  /** True while the VIEW on screen was opened from MAIN's VIEW button (or V there). */
  fromMain: boolean
  /** The mode TERRAIN had been entered from when VIEW opened from it, kept for the way back. */
  terrainFrom: PadMode | null
}

export const useViewToggle = create<ViewToggle>(() => ({ fromMain: false, terrainFrom: null }))

/** Into a VIEW opened from MAIN: remembered, with where TERRAIN came from. */
function rememberMain(): void {
  useViewToggle.setState({ fromMain: true, terrainFrom: useTerrain.getState().from })
}

/** Back in MAIN from a VIEW opened there: TERRAIN's own way back as it was, the VIEW forgotten. */
function backInMain(): void {
  const { terrainFrom } = useViewToggle.getState()
  if (terrainFrom && terrainFrom !== 'view') useTerrain.setState({ from: terrainFrom })
  useViewToggle.setState({ fromMain: false, terrainFrom: null })
}

/**
 * The VIEW button, MAIN's and the lit one in VIEW, and V: from MAIN into VIEW
 * (remembering MAIN), from a VIEW opened that way back to MAIN. Returns the mode the pad is in
 * afterwards. Where TERRAIN will not open again (the teaching list off a
 * blocks step), the VIEW is just a VIEW: its BACK goes.
 */
export function pressView(): string {
  const cur = currentPadMode()
  if (cur === 'terrain') {
    const from = useTerrain.getState().from
    switchMode('view')
    if (currentPadMode() === 'view') useViewToggle.setState({ fromMain: true, terrainFrom: from })
    return currentPadMode()
  }
  if (cur === 'view' && useViewToggle.getState().fromMain) {
    if (enterTerrainMode()) backInMain()
    else if (currentPadMode() === 'view') useViewToggle.setState({ fromMain: false, terrainFrom: null })
    return currentPadMode()
  }
  return cur
}

/**
 * Where the mode button goes from a VIEW opened from MAIN: the next mode
 * in the ring after VIEW, passing over TERRAIN, which is the lit VIEW's. With VIEW
 * off in the list (the owner's: TERRAIN, HOP) that is the ring mode after
 * TERRAIN, so HOP is one tap away. TERRAIN only when the ring holds nothing
 * else. Pure.
 */
export function onwardFromView(s: ModeSettings): ModeId {
  let next = nextInRing(s, 'view')
  for (let i = 0; i < s.order.length && next === 'terrain'; i++) next = nextInRing(s, next)
  return next
}

/**
 * The mode button in a VIEW opened from MAIN: on to onwardFromView. A
 * mode that will not open here is passed over for the one after it, as the
 * ring does (padMode cycleMode), so the button never sticks.
 */
export function pressViewOnward(): void {
  if (currentPadMode() !== 'view') return
  const s = effectiveModes()
  const tried = new Set<ModeId>()
  for (let next = onwardFromView(s); !tried.has(next); next = nextInRing(s, next)) {
    tried.add(next)
    // Round to VIEW or MAIN again: MAIN, the way the lit VIEW goes.
    if (next === 'terrain' || next === 'view') { pressView(); return }
    switchMode(next)
    if (currentPadMode() !== 'view') { useViewToggle.setState({ fromMain: false, terrainFrom: null }); return }
  }
}

/**
 * The pad went from `was` to `mode`: straight from MAIN into VIEW (the button
 * or V) remembers MAIN; back into MAIN by another way (T) keeps TERRAIN's way
 * back; anything but VIEW or MAIN forgets it.
 */
export function notePadMode(was: string | null, mode: string): void {
  const { fromMain } = useViewToggle.getState()
  if (was === 'terrain' && mode === 'view') { if (!fromMain) rememberMain(); return }
  if (was === 'view' && mode === 'terrain' && fromMain) { backInMain(); return }
  if (mode !== 'view' && mode !== 'terrain' && fromMain) useViewToggle.setState({ fromMain: false, terrainFrom: null })
}

/**
 * V, VIEW's key (hooks/useKeyboard.ts): in a VIEW opened from MAIN, back to
 * MAIN, as the lit VIEW goes; from MAIN, into VIEW as any mode's key goes
 * (padMode hotkeyMode, its guards and all), remembered as opened from MAIN
 * whether or not the pad is mounted to see it. Elsewhere, the key as it was.
 */
export function viewKey(hotkey: (to: ModeId) => boolean): void {
  const cur = currentPadMode()
  if (cur === 'view' && useViewToggle.getState().fromMain) { pressView(); return }
  hotkey('view')
  if (cur === 'terrain' && currentPadMode() === 'view') notePadMode('terrain', 'view')
}
