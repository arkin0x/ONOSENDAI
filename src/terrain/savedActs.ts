/**
 * savedActs.ts - SAVED's actions, one meaning each wherever they stand (owner,
 * 2026-12-03: "Only chunks has TARGET, VIEW, PLOT in that order. Saved
 * Coordinates should have VIEW and PLOT in that order. The icons should be
 * consistent"), on a chunk's row, on a place's row and on a chunk's view
 * (terrain/SavedChunks.tsx, SavedPlaces.tsx):
 *
 *   - TARGET (the reticle, chunks only): the marker on screen with the
 *     distance (store/starredChunks.ts setHudTarget), on and off.
 *   - VIEW (the eye): VIEW there, the cursor on it and HOP HERE ready
 *     (store/viewToggle.ts openViewAt). From MAIN, VIEW opens as the bottom
 *     row's VIEW does, so VIEW again comes back.
 *   - PLOT (the arrow): the destination there, without leaving MAIN or VIEW
 *     (owner, 2026-12-03: "when I tap GO from the saved chunks screen, it
 *     takes me to the old HOP mode"; plotTo).
 *
 * None of them ever puts the pad in one of the old modes (HOP, WALK, BUILD):
 * MAIN stays MAIN unless VIEW is asked for, and VIEW stays VIEW.
 *
 * WHERE YOU ARE (hereOf): what SAVE THIS CHUNK and SAVE THIS COORD save, what
 * MAIN's star lights for and what SAVED outlines. The spot at the center of the
 * screen while it is off your avatar (VIEW's cursor, the view's focus), else
 * the gibson you stand on.
 */

import { coordToXyz, type Plane } from 'cyberspace-core'
import { planGoal, type GoalPlan } from '../lib/goalRoute'
import type { Position } from '../lib/space'
import { isStarred, placeSpot, starSpot, type StarSource, type StarSpot, type StarredPlace } from '../lib/starred'
import { chunkKey, chunkOf } from '../lib/terrain/coords'
import { leaveModals } from '../hud/modalStack'
import { samePosition, useCyberspace } from '../store/useCyberspace'
import { useGoal } from '../store/useGoal'
import { getStopIndex, useHyperspace } from '../store/useHyperspace'
import { setRideDestination } from '../store/destination'
import { currentPadMode } from '../store/padMode'
import { openViewAt } from '../store/viewToggle'
import { BRIEF_TOAST_MS, useToast } from '../store/useToast'
import { closeAndRecapture } from '../hooks/useMouseLock'
import { modalUp } from '../hooks/useEscape'
import { useTerrain } from '../store/useTerrain'
import { closeSavedChunks, toggleSavedChunks, useSavedChunksUi, type SavedTab } from './savedChunksUi'

/** Where you are, for SAVED: the coordinate as a spot to star, and the chunk it is in. */
export interface Here {
  spot: StarSpot
  /** The chunk's key (lib/terrain/coords.ts chunkKey). */
  chunk: string
}

type HereSource = StarSource & { walking: boolean }

/**
 * The spot at the center of the screen while it is off your avatar, else the gibson you stand on (WALK's while
 * walking). Cheap enough for a store selector: its text is made once per place (lib/starred.ts).
 */
export function hereSpot(s: HereSource = useCyberspace.getState()): StarSpot {
  return starSpot(s) ?? placeSpot(s.walking ? s.cursor : s.position, s.headPlane)
}

/** hereSpot, and the chunk it is in. */
export function hereOf(s: HereSource = useCyberspace.getState()): Here {
  const spot = hereSpot(s)
  const p = spot.position
  return { spot, chunk: chunkKey(chunkOf(p.x, p.y, p.z, spot.plane)) }
}

/** The tab SAVED opens on by itself: PLACES when where you are is a saved place, else CHUNKS (owner, 2026-12-03). */
export function tabHere(places: readonly StarredPlace[], here: Here = hereOf()): SavedTab {
  return isStarred(places as StarredPlace[], here.spot) ? 'places' : 'chunks'
}

/** The modes SAVED's actions may leave the pad in: MAIN, VIEW and VIEW's SCAN visor. */
export const NEW_MODES: readonly string[] = ['terrain', 'view', 'scan']

/** VIEW there, the cursor on it and HOP HERE ready; SAVED and every modal close. */
export function viewThere(position: Position, plane: Plane, label: string, scaleExp?: number, named?: boolean): void {
  closeSavedChunks()
  leaveModals()
  openViewAt(position, plane, label, scaleExp, named === undefined ? undefined : { named })
}

/** Whether you stand on the stop a ride plan leaves the line at (store/useGoal.ts atExit's rule). */
function onExit(plan: Extract<GoalPlan, { kind: 'ride' }>): boolean {
  const cs = useCyberspace.getState()
  const { x, y, z } = coordToXyz(plan.exit.coord)
  return cs.headPlane === (plan.exit.kind === 'port' ? 1 : 0) && samePosition(cs.position, { x, y, z })
}

/**
 * PLOT: the destination there, signing nothing, MAIN staying MAIN and VIEW staying VIEW; SAVED and every modal close.
 *   - A trip that needs the line: its exit stop is the HYPERSPACE destination, with the panel's own confirmation (or
 *     its refusal when another destination is set), as GOAL sets it.
 *   - A trip with no ride in it: in VIEW the cursor goes onto it, HOP HERE ready; in MAIN a line says so, and MAIN
 *     stays (the old GOAL left WALK for HOP here, which is how GO landed in the old HOP mode).
 *   - The line still syncing: a line says to plot again in a moment.
 * The goal is kept (store/useGoal.ts), so GOAL in VIEW shows lit on it and a ride's last mile lines up after landing.
 */
export function plotTo(target: Position, plane: Plane, label: string): void {
  closeSavedChunks()
  leaveModals()
  const cs = useCyberspace.getState()
  const hs = useHyperspace.getState()
  const plan = planGoal({ here: cs.position, herePlane: cs.headPlane, target, targetPlane: plane, index: getStopIndex(), tip: hs.tipHeight, ready: hs.sync.status === 'ready' })
  const say = (line: string, meta: string): void => { useToast.getState().show({ label: line, meta, mark: 'goal', ms: BRIEF_TOAST_MS }) }
  if (plan.kind === 'loading') { say('Still finding the nearest stop', 'The line is syncing. PLOT again in a moment.'); return }
  if (plan.kind === 'ride' && !onExit(plan)) {
    const height = plan.exit.height
    const ok = setRideDestination(height, { meta: 'Board and RIDE in the HYPERSPACE panel; the last mile lines up when you land.' })
    useGoal.setState({ goal: ok ? { target: { ...target }, plane, label, plan, rideSet: height } : null })
    return
  }
  useGoal.setState({ goal: { target: { ...target }, plane, label, plan } })
  const mode = currentPadMode()
  if (mode === 'view' || mode === 'scan') { openViewAt({ ...target }, plane, label); return }
  say(`${label}: no ride needed`, 'VIEW it and hold HOP HERE to hop there.')
}

/**
 * T, past the tour, in MAIN and VIEW alike (owner, 2026-12-03: "We need a keyboard shortcut for SAVED modal (saved
 * chunks and coords). I suggest T"; hooks/useKeyboard.ts, terrain/TerrainView.tsx terrainKeys): SAVED opens on the tab
 * for where you are, or closes, taking the mouse back as it closes (as G + Space does). Nothing while another sheet or
 * dialog is up: T never stacks SAVED over the bag.
 */
export function savedByKey(): void {
  if (useSavedChunksUi.getState().open) { closeAndRecapture(closeSavedChunks); return }
  if (modalUp() || useTerrain.getState().sheet) return
  toggleSavedChunks()
}
