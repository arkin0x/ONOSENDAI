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
 * the cursor goes to the goal and the route overlay lists the steps.
 *
 * Only a press leaves views, ends WALK or spectating to line up the walk.
 * What happens later by itself never does, and never moves a cursor you
 * moved: it waits for you to be quiet at your avatar (not walking,
 * spectating, exploring history or in a view), for at most LATER_MS, and is
 * dropped otherwise.
 *   - A plan made while the line was still syncing is made again when the
 *     sync finishes, and set then if you have not moved on since the press.
 *   - A ride to the goal's exit stop (the destination it set still the one
 *     the ride went to) lines up the last mile once you land.
 *
 * The goal goes when its ride destination is cleared (CLEAR DESTINATION) or
 * replaced, when a set is refused, when X recalls the cursor from it, when
 * the identity changes, and (a PLOT from SAVED) the first time you stand in
 * its chunk: the marker has done its work and never comes back.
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
import { customModesApply } from './modeOrder'
import { currentPadMode } from './padMode'
import { lineUpHop } from './viewToggle'
import { useTv } from './useTv'

export interface Goal {
  target: Position
  plane: Plane
  label: string
  plan: GoalPlan
  /** Pressed while the line synced: the cursor as it was then, to set the plan once the sync is done (only if it has not moved). */
  pending?: { cursor: Position; plane: Plane; at: number }
  /** The block this goal made the ride destination. */
  rideSet?: number
  /** A ride to the exit stop landed at this time: the last mile is lined up once you are quiet. */
  arrived?: number
  /** The last mile was lined up: once per goal. */
  landed?: boolean
  /** Set by SAVED's PLOT (terrain/savedActs.ts plotTo): its spot is marked on screen (hooks/useTargets.ts). */
  plotted?: boolean
}

/** Whether you stand in the chunk of a plotted spot (or on the spot itself): its marker has done its work. */
export function plotReached(target: Position, plane: number, here: Position, herePlane: number): boolean {
  return plane === herePlane && target.x >> 5n === here.x >> 5n && target.y >> 5n === here.y >> 5n && target.z >> 5n === here.z >> 5n
}

/** How long something set by itself after a press may wait: the sync, or a quiet moment after landing. */
export const LATER_MS = 3 * 60_000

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

/** At your avatar with nothing else going on: not walking, spectating, exploring, in a view, landing or watching TV. */
function quietAtAvatar(): boolean {
  // Cyberspace TV, tuning or on: VIEW opened on the goal would end it (store/useTv.ts, "any other view taking over").
  if (useTv.getState().on) return false
  const cs = useCyberspace.getState()
  // Past the tour MAIN walks (TERRAIN under WALK) and VIEW is where a goal is aimed: both are quiet at your avatar
  // while nothing is moving you.
  if (customModesApply() && cs.exploreIndex === null && cs.spectate === null && cs.transit === null && !useHyperspace.getState().viewOwned) {
    const mode = currentPadMode()
    if (mode === 'terrain' || mode === 'view' || mode === 'scan' || mode === 'hop') return cs.proof.status !== 'computing' && cs.plan === null
  }
  return cs.atHead() && !cs.walking && !useHyperspace.getState().viewOwned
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
    set({ goal: fresh(spot.position, spot.plane, spot.label) })
    get().aim()
  },

  planTo: (target, plane, label) => {
    set({ goal: fresh(target, plane, label) })
    get().aim()
  },

  aim: () => {
    const goal = get().goal
    if (!goal) return
    aiming = true
    try { aimAt(goal) } finally { aiming = false }
  },

  clear: () => {
    const goal = get().goal
    if (goal?.plan.kind === 'ride' && useHyperspace.getState().destination === goal.plan.exit.height) {
      useHyperspace.getState().setDestination(null)
    }
    set({ goal: null })
  },
}))

/** Whether a press is setting the goal now: what it does to the cursor on the way is not X. */
let aiming = false

/** A press: set the goal's destination, leaving views, WALK and spectating to line up the walk. */
function aimAt(goal: Goal): void {
  const { plan } = goal
  if (plan.kind === 'loading') {
    useToast.getState().show({ label: 'Still finding the nearest stop', meta: 'The line is syncing; stay put and the destination is set when it is done.', mark: 'goal', ms: BRIEF_TOAST_MS })
    return
  }
  if (plan.kind === 'ride' && !atExit(plan)) {
    // The same confirmation the HYPERSPACE panel's SET DESTINATION gives,
    // or its refusal when another destination is set: nothing set, no goal.
    setRide(goal, plan.exit.height, false)
    return
  }
  // The walking leg, from where you stand: leave whatever view is up, then
  // line the cursor up on the goal so the route overlay lists the steps.
  if (useHyperspace.getState().viewOwned) exitHyperspaceView()
  const cs = useCyberspace.getState()
  if (cs.spectate !== null) cs.endSpectate()
  // Past the tour there is no HOP to line it up in: VIEW stays, on the goal, and HOP HERE hops there (owner,
  // 2026-12-03: only MAIN and VIEW). History and a ride own the screen; they end first, as below.
  if (customModesApply() && useCyberspace.getState().exploreIndex === null && useCyberspace.getState().transit === null) {
    if (lineUpHop(goal.target, goal.plane)) return
  }
  if (useCyberspace.getState().focus !== null) useCyberspace.getState().clearFocus()
  // WALK's cursor is its predicted head, never a plan's.
  if (useCyberspace.getState().walking) useWalk.getState().exit()
  if (!useCyberspace.getState().atHead()) {
    useToast.getState().show({ label: 'Back to your avatar first', meta: 'GOAL lines the walk up from where you stand.', mark: 'goal', ms: BRIEF_TOAST_MS })
    return
  }
  useCyberspace.setState({ cursor: { ...goal.target }, plane: goal.plane, anchorPlane: goal.plane })
}

/** A new goal, planned from where you stand; pressed while syncing, it keeps the cursor as it is now. */
function fresh(target: Position, plane: Plane, label: string): Goal {
  const plan = planFor(target, plane)
  const goal: Goal = { target: { ...target }, plane, label, plan }
  if (plan.kind === 'loading') {
    const cs = useCyberspace.getState()
    goal.pending = { cursor: { ...cs.cursor }, plane: cs.plane, at: Date.now() }
  }
  return goal
}

/** Make the exit stop the ride destination for `goal`; refused (another one set), the goal goes. */
function setRide(goal: Goal, height: number, later: boolean): void {
  const ok = setRideDestination(height, { meta: 'Board and RIDE in the HYPERSPACE panel; the last mile lines up when you land.', quiet: later && useHyperspace.getState().destination !== null && useHyperspace.getState().destination !== height })
  if (useGoal.getState().goal !== goal) return
  useGoal.setState({ goal: ok ? { ...goal, rideSet: height } : null })
}

/** The cursor onto the goal, nothing else touched; past the tour, VIEW on the goal with HOP HERE ready (viewToggle lineUpHop). */
function lineUp(goal: Goal): void {
  if (lineUpHop(goal.target, goal.plane)) return
  useCyberspace.setState({ cursor: { ...goal.target }, plane: goal.plane, anchorPlane: goal.plane })
}

// A plan made before the line finished syncing is made again once it has,
// and set if you are still where the press left you: at your avatar, quiet,
// the cursor where it was, within LATER_MS. Otherwise it goes, unset.
useHyperspace.subscribe((s, prev) => {
  if (s.sync.status === prev.sync.status) return
  const goal = useGoal.getState().goal
  if (!goal || goal.plan.kind !== 'loading' || s.sync.status !== 'ready') return
  const plan = planFor(goal.target, goal.plane)
  if (plan.kind === 'loading') return
  const p = goal.pending
  const cs = useCyberspace.getState()
  if (!p || Date.now() - p.at > LATER_MS || !quietAtAvatar() || !samePosition(cs.cursor, p.cursor) || cs.plane !== p.plane) {
    useGoal.setState({ goal: null })
    return
  }
  const next: Goal = { ...goal, plan, pending: undefined }
  useGoal.setState({ goal: next })
  if (plan.kind === 'ride' && !atExit(plan)) setRide(next, plan.exit.height, true)
  else lineUp(next)
})

// The ride destination this goal set, cleared or replaced: the goal goes,
// unless the ride to it just landed (RIDE clears it on arrival).
useHyperspace.subscribe((s, prev) => {
  if (s.destination === prev.destination) return
  const goal = useGoal.getState().goal
  if (!goal || goal.rideSet === undefined || prev.destination !== goal.rideSet) return
  if (s.destination === null && goal.arrived !== undefined) return
  useGoal.setState({ goal: null })
})

/**
 * The last mile, once a ride to the goal's exit stop has landed: lined up
 * when you are quiet at your avatar with the cursor where the landing left
 * it, within LATER_MS; moved off the stop, moved the cursor, or too late,
 * the goal goes.
 */
function tryLastMile(): void {
  const goal = useGoal.getState().goal
  if (!goal || goal.arrived === undefined || goal.landed || goal.plan.kind !== 'ride') return
  if (Date.now() - goal.arrived > LATER_MS || !atExit(goal.plan)) { useGoal.setState({ goal: null }); return }
  // Exploring history, in a view, walking: wait for it to end.
  if (!quietAtAvatar()) return
  const cs = useCyberspace.getState()
  if (!samePosition(cs.cursor, cs.position)) { useGoal.setState({ goal: null }); return }
  const next: Goal = { ...goal, landed: true }
  useGoal.setState({ goal: next })
  lineUp(next)
}

useHyperspace.subscribe((s, prev) => { if (s.viewOwned !== prev.viewOwned) tryLastMile() })

useCyberspace.subscribe((s, prev) => {
  const goal = useGoal.getState().goal
  if (!goal) return
  // Another identity: its goal is not yours.
  if (s.identity.pubkey !== prev.identity.pubkey) { useGoal.setState({ goal: null }); return }
  // A PLOT reached: you stand in its chunk, so the goal goes and its marker with it (walking back out brings neither back).
  if (goal.plotted && plotReached(goal.target, goal.plane, s.position, s.headPlane)) { useGoal.setState({ goal: null }); return }
  const moved = !samePosition(s.position, prev.position) || s.headPlane !== prev.headPlane
  // X: the cursor called home from the goal, you standing where you were.
  if (!moved && !aiming && samePosition(prev.cursor, goal.target) && prev.plane === goal.plane && samePosition(s.cursor, s.position) && !samePosition(goal.target, s.position)) {
    useGoal.setState({ goal: null })
    return
  }
  // A ride to the exit stop landed: the destination this goal set is still
  // the one ridden to (RIDE clears it just after). A WALK step is not a ride.
  if (moved && goal.plan.kind === 'ride' && goal.arrived === undefined && goal.rideSet !== undefined
    && useHyperspace.getState().destination === goal.rideSet && !s.walking && !prev.walking && atExit(goal.plan)) {
    useGoal.setState({ goal: { ...goal, arrived: Date.now() } })
  }
  tryLastMile()
})
