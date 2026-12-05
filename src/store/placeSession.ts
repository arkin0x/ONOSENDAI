/**
 * placeSession.ts - placing without a BUILD mode (owner, 2026-12-03: "There is only MAIN and VIEW and every mode
 * folds into these"; PROPOSAL-v2.md phase 5: BUILD retired as a mode, its entries open the cards at the VIEW cursor or
 * the crosshair).
 *
 * Past the tour (store/modeOrder.ts customModesApply) every way to place something opens the deploy cards:
 *   - a placement from anywhere (the workshop's PLACE IT and PLACE from the inventory, chest AIM, the hotbar's PLACE):
 *     in VIEW, at VIEW's cursor; in MAIN, over MAIN at the spot its crosshair points at, with no VIEW and no session
 *     (store/mainPlace.ts; owner, 2026-12-05: "view mode is for VIEWING");
 *   - CREATE's PLACE (in place of BUILD): the same VIEW, with the PLACE chooser (OBJECT, MESSAGE, AUDIO, ITEM, CHEST,
 *     DOOR, SEED, BLUEPRINT and AGAIN) where the BUILD bar stood (hud/BuildBar.tsx);
 *   - MOVE, EDIT and ADD on a thing you placed: VIEW on that thing.
 * The Builder (store/useBuilder.ts) still does the work under the cards, as a quiet session: the build cursor is
 * VIEW's cursor, STEP, rooms and AGAIN work as they did, but the pad is VIEW's, nothing says BUILD, and the session
 * ends when what it placed is done (hidden, canceled, DONE). VIEW stays standing where it was; a VIEW opened for the
 * placement from MAIN goes back to MAIN.
 *
 * The newcomer view and a tour run keep BUILD as a mode on the teaching list, as before.
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import { setPlacingHooks, useBuilder } from './useBuilder'
import { useShards } from './useShards'
import { useCyberspace, VIEW_FOCUS_LABEL } from './useCyberspace'
import { headNow, terrainSession, useTerrain } from './useTerrain'
import { currentPadMode } from './padMode'
import { customModesApply } from './modeOrder'
import { openViewAt, pressView } from './viewToggle'
import { crosshairSpot } from '../lib/terrain/terrainCursor'
import { onTourStandDown } from './tourBuilds'
import { beginMainPlacing, endMainPlacing } from './mainPlace'
import type { Position } from '../lib/space'

interface PlacingState {
  /** The VIEW on screen was opened for a placement from MAIN: MAIN comes back when the placing session ends. */
  fromMain: boolean
  /** The PLACE chooser was asked for (CREATE's PLACE), for the session about to begin. */
  chooser: boolean
}

export const usePlacing = create<PlacingState>(() => ({ fromMain: false, chooser: false }))

// The tour starting or ending (store/tourBuilds.ts): the BUILD or placing session under a deploy it stood down ends,
// and nothing is kept to go back to.
onTourStandDown(() => {
  const on = useBuilder.getState().active
  if (on) useBuilder.getState().exit()
  if (usePlacing.getState().fromMain || usePlacing.getState().chooser) usePlacing.setState({ fromMain: false, chooser: false })
  return on
})

/** Whether BUILD is retired as a mode now: past the tour. */
export function buildRetired(): boolean {
  return customModesApply()
}

/** Where a placement from MAIN starts: the spot the crosshair points at, else your avatar, in the plane you are in. */
export function mainPlaceSpot(): { at: Position; plane: Plane } {
  const cs = useCyberspace.getState()
  const at = crosshairSpot(terrainSession?.world.origin ?? null) ?? headNow()
  return { at: { ...at }, plane: cs.plane }
}

/**
 * VIEW for a placement: from MAIN, VIEW opens on `at` (MAIN's crosshair when not given) and MAIN is remembered;
 * in VIEW already, VIEW goes to `at` when given and stays where it is when not. Returns whether VIEW is up.
 */
export function openPlacingView(at?: Position, plane?: Plane, label: string = VIEW_FOCUS_LABEL, scaleExp?: number): boolean {
  const cs = useCyberspace.getState()
  if (currentPadMode() === 'terrain') {
    const spot = at && plane !== undefined ? { at, plane } : mainPlaceSpot()
    openViewAt(spot.at, spot.plane, label, scaleExp)
    if (useCyberspace.getState().viewing()) usePlacing.setState({ fromMain: true })
    return useCyberspace.getState().viewing()
  }
  if (at && plane !== undefined) cs.viewAt(at, plane, label, scaleExp)
  // Neither MAIN nor VIEW (the old HOP, a plain look): VIEW at your head, where the session's cursor starts. Spectating
  // keeps its own view, which the session rides (useBuilder enter).
  else if (!cs.viewing() && cs.spectate === null && !cs.walking && cs.transit === null) cs.viewHere()
  return useCyberspace.getState().viewing()
}

/**
 * CREATE's PLACE: VIEW (at MAIN's crosshair from MAIN) and the PLACE chooser over it, or the chooser away again when
 * a placing session with nothing lined up is on. Returns whether a session is on afterwards.
 */
export function togglePlacing(): boolean {
  const b = useBuilder.getState()
  if (b.active) {
    if (useShards.getState().pending === null) b.exit()
    return useBuilder.getState().active
  }
  openPlacingView()
  usePlacing.setState({ chooser: true })
  useBuilder.getState().enter('build')
  return useBuilder.getState().active
}

// A placement lined up past the tour with no session on: in MAIN, the cards over MAIN at its crosshair
// (store/mainPlace.ts); anywhere else VIEW, then the session at VIEW's cursor. useBuilder's own subscription stands
// aside for this (buildRetired there).
useShards.subscribe((s, prev) => {
  if (s.pending === null || s.pending === prev.pending || useBuilder.getState().active || !buildRetired()) return
  if (currentPadMode() === 'terrain') { beginOrRefuse(); return }
  openPlacingView()
  useBuilder.getState().enter('deploy')
})

/** The cards over MAIN at its crosshair; when the only spot is one your body takes, nothing is lined up, and MAIN says why. */
function beginOrRefuse(): void {
  const close = beginMainPlacing()
  if (!close) return
  useShards.getState().cancelDeploy()
  useTerrain.getState().say(close)
}

// MAIN left while its cards are up (VIEW, the menu's places, a ride): the aim goes with MAIN. What is still lined up
// goes on in VIEW, at its cursor, as a placement begun there would, or comes back over MAIN if MAIN is on again.
useTerrain.subscribe((s, prev) => {
  if (s.active || !prev.active || useCyberspace.getState().placeAim === null) return
  const sending = useShards.getState().deployStatus === 'working'
  endMainPlacing()
  if (sending) return
  queueMicrotask(() => {
    if (useShards.getState().pending === null || useBuilder.getState().active || !buildRetired()) return
    if (currentPadMode() === 'terrain') { beginOrRefuse(); return }
    openPlacingView()
    useBuilder.getState().enter('deploy')
  })
})

// A placing session ends with what it placed (hidden, canceled, or DONE on a copy lined up again): there is no mode to
// stay in. The PLACE chooser keeps it, for the next thing or AGAIN, until it is closed; so does a door just sealed, for
// what goes into the door's room next (useShards `deployInto`).
useShards.subscribe((s, prev) => {
  const b = useBuilder.getState()
  if (s.pending !== null || prev.pending === null || !b.active || !b.quiet || s.deployStatus === 'working') return
  if (usePlacing.getState().chooser || s.deployInto !== null) return
  b.exit()
})

// The session ended: the chooser goes with it; a VIEW opened for it from MAIN goes back to MAIN, after whatever else
// the end set off (a hotbar placement's own way home, store/hotbarPlace.ts).
useBuilder.subscribe((b, prev) => {
  if (b.active || !prev.active) return
  if (usePlacing.getState().chooser) usePlacing.setState({ chooser: false })
  if (!usePlacing.getState().fromMain) return
  usePlacing.setState({ fromMain: false })
  queueMicrotask(() => {
    const mode = currentPadMode()
    if ((mode === 'view' || mode === 'scan') && useShards.getState().pending === null) pressView()
  })
})

// VIEW left another way meanwhile: nothing to go back from.
useCyberspace.subscribe((s, prev) => {
  if (prev.focus !== null && s.focus === null && usePlacing.getState().fromMain && !useBuilder.getState().active) usePlacing.setState({ fromMain: false })
})

setPlacingHooks({
  retired: buildRetired,
  openView: (at, plane, label, scaleExp) => { openPlacingView(at, plane, label, scaleExp) },
  // A quiet session's end leaves VIEW standing; on your avatar it stays a VIEW of your avatar.
  ended: () => {},
})
