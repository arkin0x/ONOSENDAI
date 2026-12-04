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
 * Where you are, and whether it is saved, is terrain/savedHere.ts.
 */

import { coordToXyz, type Plane } from 'cyberspace-core'
import { planGoal, type GoalPlan } from '../lib/goalRoute'
import type { Position } from '../lib/space'
import { leaveModals } from '../hud/modalStack'
import { samePosition, useCyberspace } from '../store/useCyberspace'
import { useGoal } from '../store/useGoal'
import { getStopIndex, useHyperspace } from '../store/useHyperspace'
import { setRideDestination } from '../store/destination'
import { currentPadMode } from '../store/padMode'
import { openViewAt } from '../store/viewToggle'
import { BRIEF_TOAST_MS, useToast } from '../store/useToast'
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
 *   - A trip with no ride in it: in VIEW the cursor goes onto it, HOP HERE ready; in MAIN, MAIN stays (the old GOAL
 *     left WALK for HOP here, which is how GO landed in the old HOP mode) and the spot gets a marker on screen with its
 *     distance (hooks/useTargets.ts, the plotted goal), so PLOT visibly does something.
 *   - A spot in the other plane that no stop crosses to: nothing to plot, and the line says so. HOP HERE does not
 *     cross planes, so it is not offered.
 *   - The line still syncing: a line says to plot again in a moment.
 * The goal is kept, marked as plotted (store/useGoal.ts), so GOAL in VIEW shows lit on it and a ride's last mile
 * lines up after landing.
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
    useGoal.setState({ goal: ok ? { target: { ...target }, plane, label, plan, rideSet: height, plotted: true } : null })
    return
  }
  const mode = currentPadMode()
  const viewing = mode === 'view' || mode === 'scan'
  // planGoal calls a spot in the other plane "direct" when no stop is there to ride to: there is no way there yet.
  if (plane !== cs.headPlane && plan.kind === 'direct') {
    if (viewing) openViewAt({ ...target }, plane, label)
    say(`${label} is in ${plane === 1 ? 'ideaspace' : 'dataspace'}`, 'No stop crosses there yet, so there is no way to plot. VIEW it to look.')
    return
  }
  useGoal.setState({ goal: { target: { ...target }, plane, label, plan, plotted: true } })
  if (viewing) { openViewAt({ ...target }, plane, label); return }
  say(`${label}: marked, no ride needed`, 'Follow the marker, or VIEW it and hold HOP HERE or Enter to hop there.')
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
