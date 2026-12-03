/**
 * useGoal.ts - GOAL, the trip to a place you are looking at (arkinox,
 * 2026-10-14). One press of GOAL beside the star, or of NAVIGATE on a saved
 * chunk (terrain/SavedChunks.tsx), plans the trip (lib/goalRoute.ts) and sets
 * its destination at once (owner, 2026-12-01: "clicking this button should
 * automatically SET the hop destination, not give us a toast with a SET or
 * X. Get rid of that toast altogether."). The destination on screen is the
 * feedback; there is no GOAL chip. Nothing is signed or paid.
 *
 * Setting it: a ride plan makes its exit stop the HYPERSPACE destination, so
 * the panel's estimate, HOSAKA's quote and RIDE all describe the same trip,
 * with the same confirmation as the panel's SET DESTINATION
 * (store/destination.ts). It never replaces a destination already set: it
 * says to clear it first (CLEAR DESTINATION in the panel). A direct trip, or
 * a ride once you stand on its exit stop, lines up the walk where you stand:
 * the cursor goes to the goal and the route overlay lists the steps (X
 * recalls it). Landing on the exit stop lines up that last mile by itself.
 *
 * A plan made while the line was still syncing is made again, and set, when
 * the sync finishes, so the exit stop it names is never one a later stop
 * would beat.
 */

import { create } from 'zustand'
import { coordToXyz, type Plane } from 'cyberspace-core'
import { planGoal, type GoalPlan } from '../lib/goalRoute'
import type { Position } from '../lib/movePlan'
import { starSpot } from '../lib/starred'
import { samePosition, useCyberspace } from './useCyberspace'
import { exitHyperspaceView, getStopIndex, useHyperspace } from './useHyperspace'
import { BRIEF_TOAST_MS, useToast } from './useToast'
import { setRideDestination } from './destination'
import { useWalk } from './useWalk'

export interface Goal {
  target: Position
  plane: Plane
  label: string
  plan: GoalPlan
  /** The last mile was lined up on landing at the exit stop: once per goal. */
  landed?: boolean
}

interface GoalState {
  goal: Goal | null
  /** Plan the trip to the spot on screen (the star's spot) and set its destination. */
  plan: () => void
  /** Plan the trip to a place named elsewhere (a saved chunk's centre: terrain/SavedChunks.tsx NAVIGATE) and set its destination. */
  planTo: (target: Position, plane: Plane, label: string) => void
  /** Set the goal's destination: the ride's exit stop, or the walking leg from where you stand. */
  aim: () => void
  clear: () => void
}

function planFor(target: Position, plane: Plane): GoalPlan {
  const cs = useCyberspace.getState()
  const hs = useHyperspace.getState()
  return planGoal({
    here: cs.position,
    herePlane: cs.headPlane,
    target,
    targetPlane: plane,
    index: getStopIndex(),
    tip: hs.tipHeight,
    ready: hs.sync.status === 'ready',
  })
}

/** Whether you stand on the stop a ride plan exits at. */
function atExit(plan: GoalPlan): boolean {
  if (plan.kind !== 'ride') return false
  const cs = useCyberspace.getState()
  return (cs.headPlane === (plan.exit.kind === 'port' ? 1 : 0)) && samePosition(cs.position, positionOfCoord(plan.exit.coord))
}

function positionOfCoord(coord: bigint): Position {
  const { x, y, z } = coordToXyz(coord)
  return { x, y, z }
}

export const useGoal = create<GoalState>((set, get) => ({
  goal: null,

  plan: () => {
    const spot = starSpot(useCyberspace.getState())
    if (!spot) return
    const plan = planFor(spot.position, spot.plane)
    set({ goal: { target: { ...spot.position }, plane: spot.plane, label: spot.label, plan } })
    get().aim()
  },

  planTo: (target, plane, label) => {
    set({ goal: { target: { ...target }, plane, label, plan: planFor(target, plane) } })
    get().aim()
  },

  aim: () => {
    const goal = get().goal
    if (!goal) return
    const { plan } = goal
    if (plan.kind === 'loading') {
      useToast.getState().show({ label: 'Still finding the nearest stop', meta: 'The line is syncing; the destination is set when it is done.', mark: 'goal', ms: BRIEF_TOAST_MS })
      return
    }
    if (plan.kind === 'ride' && !atExit(plan)) {
      // The same confirmation the HYPERSPACE panel's SET DESTINATION gives,
      // or its refusal when another destination is set.
      setRideDestination(plan.exit.height, { meta: 'Board and RIDE in the HYPERSPACE panel; the last mile lines up when you land.' })
      return
    }
    // The walking leg, from where you stand: leave whatever view is up, then
    // line the cursor up on the goal so the route overlay lists the steps.
    if (useHyperspace.getState().viewOwned) exitHyperspaceView()
    const cs = useCyberspace.getState()
    if (cs.spectate !== null) cs.endSpectate()
    if (useCyberspace.getState().focus !== null) useCyberspace.getState().clearFocus()
    // WALK's cursor is its predicted head, never a plan's.
    if (useCyberspace.getState().walking) useWalk.getState().exit()
    if (!useCyberspace.getState().atHead()) {
      useToast.getState().show({ label: 'Back to your avatar first', meta: 'GOAL lines the walk up from where you stand.', mark: 'goal', ms: BRIEF_TOAST_MS })
      return
    }
    useCyberspace.setState({ cursor: { ...goal.target }, plane: goal.plane, anchorPlane: goal.plane })
  },

  clear: () => {
    const goal = get().goal
    if (goal?.plan.kind === 'ride' && useHyperspace.getState().destination === goal.plan.exit.height) {
      useHyperspace.getState().setDestination(null)
    }
    set({ goal: null })
  },
}))

// A plan made before the line finished syncing is made again once it has,
// and its destination set: the press that made it asked for that.
useHyperspace.subscribe((s, prev) => {
  if (s.sync.status === prev.sync.status) return
  const goal = useGoal.getState().goal
  if (!goal || goal.plan.kind !== 'loading' || s.sync.status !== 'ready') return
  const plan = planFor(goal.target, goal.plane)
  useGoal.setState({ goal: { ...goal, plan } })
  if (plan.kind !== 'loading') useGoal.getState().aim()
})

// Landing on a ride plan's exit stop lines up the last mile, once, as a
// second press used to: the walk from the stop to the goal.
// Not while a move is still landing or history is being explored: then once it is done.
useCyberspace.subscribe((s, prev) => {
  if (s.position === prev.position && s.headPlane === prev.headPlane && s.transit === prev.transit) return
  if (s.transit !== null || s.exploreIndex !== null) return
  const goal = useGoal.getState().goal
  if (!goal || goal.landed || goal.plan.kind !== 'ride' || !atExit(goal.plan)) return
  useGoal.setState({ goal: { ...goal, landed: true } })
  useGoal.getState().aim()
})
