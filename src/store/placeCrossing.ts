/**
 * placeCrossing.ts - whether the GO/VIEW toggle over the placing cards (store/placeToggle.ts) is taking what is lined up
 * across now, and which way. Its own module, so the hotbar (store/hotbarPlace.ts), TERRAIN's refusal (useTerrain.ts)
 * and the bar can read it without importing the toggle, which imports them.
 */

import { create } from 'zustand'

/** The way the toggle is taking the cards now: into VIEW, into GO (MAIN), or neither. */
export type CrossingWay = 'view' | 'go' | null

let way: CrossingWay = null

/** The same, for a component to read (hud/DeployBar.tsx, terrain/Hotbar.tsx): drawn again when it changes. */
export const usePlaceCrossing = create<{ on: boolean }>(() => ({ on: false }))

/** The toggle starting (a way) or done (null). */
export function setPlaceCrossing(to: CrossingWay): void {
  way = to
  const on = to !== null
  if (usePlaceCrossing.getState().on !== on) usePlaceCrossing.setState({ on })
}

/** Whether the toggle is taking the cards across now, either way. */
export function placeCrossing(): boolean {
  return way !== null
}

/** Whether it is taking them into GO: TERRAIN opens under the placement then, and only then (useTerrain terrainRefusal). */
export function crossingIntoGo(): boolean {
  return way === 'go'
}
