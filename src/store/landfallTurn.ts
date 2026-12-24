/**
 * landfallTurn.ts: the one view turn a stop link makes for a landfall on
 * Earth's southern side (owner's queue item 44, review of 2026-12-17).
 *
 * The camera's up is the screen's, so a landfall whose radial points down the
 * screen can only be seen from above with the sky up after the view turns
 * (lib/hyperspace/landfallCamera.ts skyTurns). A stop link (/C/<root>, which
 * opens the view itself) turns it once, by the arrow keys' 90 degree steps,
 * just before it frames the landfall, as one entry in the view history. Then:
 *
 * - BACK, SUN or an arrow key (anything that changes the view) makes the view
 *   the player's again: the turn is forgotten and never made again.
 * - Leaving the landfall (RETURN, another place, another link) while the view
 *   is still the turned one puts back the view from before the turn and takes
 *   its history entry off, when that entry is still the last.
 * - Watching someone (spectate) counts as neither: when watching ends and the
 *   turned view comes back, the rules above apply to it again.
 *
 * Nothing else turns the view: not the rig's reframe, not Cyberspace TV, not
 * a block picked in the scene, not a /demo step.
 */

import type { Quaternion } from 'three'
import type { Plane } from 'cyberspace-core'
import { skyTurns, surfaceUp } from '../lib/hyperspace/landfallCamera'
import { rotateView, type Position } from '../lib/space'
import { useCyberspace } from './useCyberspace'

interface Held {
  /** The player's view before the turn. */
  before: Quaternion
  /** The turned view; any other view means the player has turned it. */
  turned: Quaternion
  /** The view history's length before the turn added its entry. */
  historyLength: number
  /** The landfall view's focus label, once it is up (armLandfallTurn); null until then. */
  label: string | null
  unsub: () => void
}

let held: Held | null = null

/** Forget the turn without touching the view. */
function forget(): void {
  const h = held
  held = null
  h?.unsub()
}

/** Put back the view from before the turn, and take the turn's history entry off if it is still the last. */
function restore(): void {
  const h = held
  if (!h) return
  forget()
  const { viewHistory } = useCyberspace.getState()
  const popped = viewHistory.length === h.historyLength + 1 ? viewHistory.slice(0, -1) : viewHistory
  useCyberspace.setState({ view: h.before, viewHistory: popped })
}

/**
 * Before a stop link frames the landfall at `position`: turn the view so its
 * radial points up the screen, when it points down it. Returns whether it
 * turned; a turn still held from an earlier link is put back first.
 */
export function turnForLandfall(position: Position, plane: Plane): boolean {
  if (held) restore()
  const up = surfaceUp({ position, plane })
  if (up === null) return false
  const cs = useCyberspace.getState()
  const turns = skyTurns(up, cs.view)
  if (turns.length === 0) return false
  let turned = cs.view
  for (const d of turns) turned = rotateView(turned, d)
  const before = cs.view
  const historyLength = cs.viewHistory.length
  useCyberspace.setState({ view: turned, viewHistory: [...cs.viewHistory, before.clone()] })
  const h: Held = { before, turned, historyLength, label: null, unsub: () => {} }
  held = h
  h.unsub = useCyberspace.subscribe((s, prev) => {
    if (held !== h) return
    // Watching someone is neither the player turning the view nor leaving
    // the landfall for good: beginSpectate shows the black sun's view and
    // endSpectate puts the turned one back, and only then is it judged.
    if (s.spectate !== null) return
    if (prev.spectate !== null) {
      if (!s.view.equals(h.turned)) { forget(); return }
      h.turned = s.view
    }
    // BACK, SUN, an arrow key: the view is the player's now.
    if (s.view !== h.turned) { forget(); return }
    if (h.label !== null && s.focus?.label !== h.label) restore()
  })
  return true
}

/** The landfall's view is up under `label`: leaving it from here on puts the view back. */
export function armLandfallTurn(label: string): void {
  if (!held) return
  if (useCyberspace.getState().focus?.label !== label) { restore(); return }
  held.label = label
}

/** Whether a stop link's turn is held now (tests). */
export function landfallTurnHeld(): boolean {
  return held !== null
}
