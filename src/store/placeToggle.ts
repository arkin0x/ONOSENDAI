/**
 * placeToggle.ts - GO and VIEW while the placing cards are up (owner, 2026-12-09: "both GO and VIEW mode should look
 * the same ... put the GO/VIEW toggle button top right-aligned above the hide panel"). The toggle over the cards
 * (hud/DeployBar.tsx PlacingTop) takes what is lined up across:
 *
 *   - GO (MAIN) to VIEW: MAIN left with its cards up already carries what is lined up into VIEW
 *     (store/placeSession.ts); VIEW then looks where MAIN was aiming, so the piece stays where it was.
 *   - VIEW to GO: a placement begun from VIEW's hotbar is lined up again over MAIN at its crosshair, the same hotbar
 *     piece (the Builder under VIEW's cards cannot hand its session to MAIN, which has none): CANCEL, MAIN, PLACE.
 *     Anything else lined up in VIEW (the workshop's PLACE IT, MOVE or EDIT of a placed thing) keeps the toggle off.
 *
 * Never while it is being sent.
 */

import { useCyberspace } from './useCyberspace'
import { useShards } from './useShards'
import { useTerrain } from './useTerrain'
import { useBuilder } from './useBuilder'
import { currentPadMode } from './padMode'
import { pressView } from './viewToggle'
import { mainPlacing } from './mainPlace'
import { placeHeldFromMain, resolveHeld, useHotbarReturn } from './hotbarPlace'
import { heldInHand } from '../lib/terrain/hotbarSlots'

/** Which way the toggle goes now: to VIEW (from MAIN's cards), to GO (from VIEW's hotbar cards), or nowhere. */
export function placeToggleWay(): 'view' | 'go' | null {
  const sh = useShards.getState()
  if (sh.pending === null || sh.deployStatus === 'working') return null
  if (mainPlacing()) return 'view'
  if (!useHotbarReturn.getState().on || !useBuilder.getState().active) return null
  const e = heldInHand(useTerrain.getState().inventory)
  return e && !resolveHeld(e).missing ? 'go' : null
}

/** Let what the press set off settle (mode switches finish on the next tasks). */
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** The toggle pressed: across to the other mode with the same thing lined up (see the file's head). */
export async function togglePlacing(): Promise<void> {
  const way = placeToggleWay()
  if (way === 'view') {
    const cs = useCyberspace.getState()
    const aim = cs.placeAim
    const plane = cs.plane
    pressView()
    // placeSession carries the placement into VIEW on the next microtask; then VIEW looks where MAIN aimed.
    await tick()
    const now = useCyberspace.getState()
    if (aim && now.viewing() && useShards.getState().pending !== null) now.aimView(aim, plane)
    return
  }
  if (way === 'go') {
    useShards.getState().cancelDeploy()
    // CANCEL's way home (store/hotbarPlace.ts backFromPlacing) settles into VIEW first; then MAIN, then PLACE there.
    await tick()
    if (currentPadMode() === 'view' || currentPadMode() === 'scan') pressView()
    await tick(50)
    if (currentPadMode() === 'terrain' && useShards.getState().pending === null) placeHeldFromMain()
  }
}
