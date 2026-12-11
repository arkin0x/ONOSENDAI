/**
 * placeToggle.ts - GO and VIEW while the placing cards are up (owner, 2026-12-09: "both GO and VIEW mode should look
 * the same ... put the GO/VIEW toggle button top right-aligned above the hide panel"). The toggle over the cards
 * (hud/DeployBar.tsx PlacingTop) lines the piece in hand up again on the other side, the same way both ways, so either
 * side is the one placing layout, with its hotbar and its toggle back (review of the layout PR: carrying MAIN's
 * placement into VIEW, store/placeSession.ts, left the layout and had no way back):
 *
 *   - GO (MAIN) to VIEW: CANCEL over MAIN, VIEW, looking where MAIN aimed, then the hotbar's PLACE in VIEW.
 *   - VIEW to GO: CANCEL in VIEW (its way home keeps VIEW), MAIN, then PLACE at the crosshair once TERRAIN stands.
 *
 * What the cards were set to (a name, a setting, MOVE's offset) starts over on the other side. Only for the piece in
 * hand on the hotbar, and never while it is being sent: anything else lined up keeps the toggle off.
 */

import { useCyberspace } from './useCyberspace'
import { useShards } from './useShards'
import { useTerrain } from './useTerrain'
import { useBuilder } from './useBuilder'
import { currentPadMode } from './padMode'
import { pressView } from './viewToggle'
import { tourBuildsNothing } from './tourBuilds'
import { mainPlacing } from './mainPlace'
import { linedUpFromHand, placeHeldFromMain, placeHeldFromView, resolveHeld, useHotbarReturn } from './hotbarPlace'
import { heldInHand } from '../lib/terrain/hotbarSlots'

/** Which way the toggle goes now: to VIEW (from MAIN's cards), to GO (from VIEW's hotbar cards), or nowhere. */
export function placeToggleWay(): 'view' | 'go' | null {
  const sh = useShards.getState()
  if (sh.pending === null || sh.deployStatus === 'working' || tourBuildsNothing()) return null
  const e = heldInHand(useTerrain.getState().inventory)
  // The hotbar's own placement of the piece in hand, nothing else lined up (hotbarPlace.ts linedUpFromHand).
  if (!e || resolveHeld(e).missing || !linedUpFromHand(e)) return null
  if (mainPlacing()) return 'view'
  return useHotbarReturn.getState().on && useBuilder.getState().active ? 'go' : null
}

/** Said when the other side never came: nothing is lost, the piece is still on the hotbar. */
export const NOT_ACROSS = "Couldn't switch. It's still in your hotbar."

/** Let what the press set off settle (mode switches finish on the next tasks). */
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** The next frame drawn, or a moment where none are (a test). */
const frame = (): Promise<void> => new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)))

/** Until `ok`, a frame at a time, for `ms` at most: whether it came. */
async function until(ok: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() > end) return false
    await frame()
  }
  return true
}

/** The toggle pressed: across to the other mode with the piece in hand lined up again (see the file's head). */
export async function togglePlacing(): Promise<void> {
  const way = placeToggleWay()
  if (way === 'view') {
    const cs = useCyberspace.getState()
    const aim = cs.placeAim ? { ...cs.placeAim } : null
    const plane = cs.plane
    useShards.getState().cancelDeploy()
    await tick()
    const say = (w: string): void => useTerrain.getState().say(w)
    if (currentPadMode() !== 'terrain') { say(NOT_ACROSS); return }
    pressView()
    if (!(await until(() => useCyberspace.getState().viewing(), 1500))) { say(NOT_ACROSS); return }
    if (aim) useCyberspace.getState().aimView(aim, plane)
    await frame()
    if (useCyberspace.getState().viewing() && useShards.getState().pending === null) placeHeldFromView(say)
    return
  }
  if (way === 'go') {
    useShards.getState().cancelDeploy()
    // CANCEL's way home (store/hotbarPlace.ts backFromPlacing) settles into VIEW first; then MAIN, then PLACE there
    // once TERRAIN stands and its crosshair has looked (two frames), so the aim starts at the cross, not your head.
    await tick()
    if (currentPadMode() === 'view' || currentPadMode() === 'scan') pressView()
    if (!(await until(() => currentPadMode() === 'terrain' && useTerrain.getState().active, 3000))) { useTerrain.getState().say(NOT_ACROSS); return }
    await frame()
    await frame()
    if (currentPadMode() === 'terrain' && useShards.getState().pending === null) placeHeldFromMain()
  }
}
