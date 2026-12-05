/**
 * mainHistory.ts - MAIN while you look back along your own chain (owner, 2026-12-05: "Look how the layout completely
 * changes when I go back on the back arrow of my chain panel ... Everything should stay the same as it was").
 *
 * Stepping back in the CHAIN chip takes you off your head, which stops the walk (store/useWalk.ts), and that used to
 * close MAIN, leaving the old HOP pad, a big MENU and a lone star in its place. Now MAIN stays open through it
 * (store/useTerrain.ts lookingBack): the scene goes to the action you stepped back to, and MAIN's controls, hotbar and
 * bottom row stay exactly where they were.
 *
 * Nothing acts from a past position. A press of anything that would move you or change the world (the MOVE stick,
 * W A S D, Space, Z, JUMP, DOWN and GRAVITY, SMASH, SURVEY or CARD, PLACE, Q, E, F and G) returns you to the latest, as
 * RETURN TO LATEST does, and does nothing else: the next press acts, at your head, with the eye back in place. So does
 * a placement asked for from anywhere else while MAIN looks back (the BAG's PLACE, ITEMS', BLUEPRINTS', the workshop's
 * PLACE IT: store/mainPlace.ts beginMainPlacing says BACK_AT_LATEST and lines nothing up). A turn of the LOOK ball
 * comes back too, then turns. A tap on the scene mines nothing and leaves you in history (a drag still looks round
 * it), and the mouse is not captured. The hotbar, BAG, CHAT, MENU and the star work as at the head; VIEW opens VIEW at
 * the action on screen, as VIEW HERE does.
 *
 * Stepping back stands down what was under way at your head: cards up over MAIN (store/mainPlace.ts), a SMASH hold
 * and its confirm, a SURVEY or DEVELOP hold and a CARD press (terrain/TerrainView.tsx), and WALK's queue
 * (store/useWalk.ts). The CHAIN chip opens if it was shut ([ ] Home, a notification, the Chain panel), so RETURN TO
 * LATEST is always on screen in its place; closing the chip returns to the latest, so MAIN is never left in a history
 * nobody can see.
 */

import { useCyberspace } from './useCyberspace'
import { lookingBack, useTerrain } from './useTerrain'
import { useChainUi } from './useChainUi'

/** Whether MAIN is open while you look back along your own chain: MAIN's layout stays, and its presses come back first. */
export function inMainHistory(): boolean {
  const cs = useCyberspace.getState()
  return useTerrain.getState().active && !cs.walking && lookingBack(cs)
}

/** inMainHistory, for a component: true while MAIN looks back. */
export function useMainHistory(): boolean {
  const active = useTerrain((t) => t.active)
  const back = useCyberspace((s) => !s.walking && lookingBack(s))
  return active && back
}

/**
 * A press of one of MAIN's controls: in history, back to the latest first (RETURN TO LATEST), and the press is taken,
 * acting no further. True when it took the press; false at the head, where the press goes on as ever.
 */
export function backToLatest(): boolean {
  if (!inMainHistory()) return false
  useCyberspace.getState().explore(null)
  return true
}

// The CHAIN chip closed (its chevron, Esc, another chip opening) while MAIN looks back: back to the latest with it.
useChainUi.subscribe((u, prev) => {
  if (prev.explorerOpen && !u.explorerOpen) backToLatest()
})

// Into MAIN's history with the CHAIN chip shut ([ ] Home, a notification about your move, the Chain panel's rows):
// the chip opens, so RETURN TO LATEST is on screen in its usual place whenever MAIN looks back. Back at the latest
// in MAIN, a chip opened for this shuts again, so the screen is as it was before the step back.
let lookedBack = false
let openedForHistory = false
let settingChip = false
const setChip = (open: boolean): void => {
  settingChip = true
  try { useChainUi.getState().setExplorerOpen(open) } finally { settingChip = false }
}
useCyberspace.subscribe(() => {
  const now = inMainHistory()
  if (now && !lookedBack && !useChainUi.getState().explorerOpen) {
    openedForHistory = true
    setChip(true)
  } else if (!now && lookedBack && openedForHistory) {
    openedForHistory = false
    const cs = useCyberspace.getState()
    if (cs.exploreIndex === null && cs.walking && useChainUi.getState().explorerOpen) setChip(false)
  }
  lookedBack = now
})
// The chip opened or shut by hand meanwhile: it is the player's now, and stays as they left it.
useChainUi.subscribe((u, prev) => { if (u.explorerOpen !== prev.explorerOpen && !settingChip) openedForHistory = false })
