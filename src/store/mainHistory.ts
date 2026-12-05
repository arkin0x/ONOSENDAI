/**
 * mainHistory.ts - MAIN while you look back along your own chain (owner, 2026-12-05: "Look how the layout completely
 * changes when I go back on the back arrow of my chain panel ... Everything should stay the same as it was").
 *
 * Stepping back in the CHAIN chip takes you off your head, which stops the walk (store/useWalk.ts), and that used to
 * close MAIN, leaving the old HOP pad, a big MENU and a lone star in its place. Now MAIN stays open through it
 * (store/useTerrain.ts lookingBack): the scene goes to the action you stepped back to, and MAIN's controls, hotbar and
 * bottom row stay exactly where they were.
 *
 * Nothing acts from a past position. A press of anything that would move you or change the blocks (the MOVE stick,
 * W A S D, JUMP, DOWN and GRAVITY, SMASH, SURVEY or CARD, PLACE, Q and E) returns you to the latest, as RETURN TO
 * LATEST does, and does nothing else: the next press acts, at your head, with the eye back in place. A tap on the
 * scene mines nothing there and leaves you in history (a drag still looks round it). The hotbar, BAG, CHAT, MENU and
 * the star work as at the head; VIEW opens VIEW at the action on screen, as VIEW HERE does.
 *
 * Closing the CHAIN chip while looking back from MAIN returns to the latest too, so MAIN is never left in a history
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
