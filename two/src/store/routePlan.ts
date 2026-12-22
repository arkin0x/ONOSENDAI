/**
 * routePlan.ts - ROUTE on VIEW's top bar (owner, 2026-12-07, items 11 and 18): a toggle. On, the route plan
 * (hud/RouteOverlay.tsx, the list the cursor used to bring up by itself before VIEW took over) stands over the bar,
 * every hop and sidestep it takes to reach the cursor, changing as the cursor moves. Off, nothing. It stays as it was
 * left for the rest of the visit, VIEW to VIEW, and starts off on a load.
 *
 * It replaced GOAL in that slot. GOAL planned the trip to the spot on screen and, where riding hyperspace was the
 * shorter way, made that ride's exit stop the HYPERSPACE destination; for a walk it only lined up what HOP HERE already
 * hops to. The ride is ROUTE's now: where riding is quicker the plan shows a RIDE line naming the stop nearest the
 * cursor, and a press on it sets that destination exactly as GOAL's press did, for the spot the line names
 * (store/useGoal.ts planTo). G presses ROUTE
 * (hooks/useKeyboard.ts).
 */

import { create } from 'zustand'

export const useRoutePlan = create<{ on: boolean }>(() => ({ on: false }))

/** ROUTE pressed: the route plan on, or off. */
export function toggleRoutePlan(): void {
  useRoutePlan.setState((s) => ({ on: !s.on }))
}
