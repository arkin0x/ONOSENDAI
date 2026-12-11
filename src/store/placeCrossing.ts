/**
 * placeCrossing.ts - whether the GO/VIEW toggle over the placing cards (store/placeToggle.ts) is taking what is lined
 * up across right now, and which way. Its own module, with nothing in it but the flag, so TERRAIN (useTerrain.ts), the
 * placing session (placeSession.ts), the hotbar and the cards can read it without importing the toggle.
 */

import { create } from 'zustand'

/** Into VIEW, into GO, or neither. */
export type CrossingWay = 'view' | 'go' | null

let way: CrossingWay = null

/** The same, for a component: drawn again when it starts or ends. */
export const usePlaceCrossing = create<{ on: boolean }>(() => ({ on: false }))

/** The toggle starting (a way) or done (null). */
export function setPlaceCrossing(to: CrossingWay): void {
  way = to
  if (usePlaceCrossing.getState().on !== (to !== null)) usePlaceCrossing.setState({ on: to !== null })
}

/** Whether the toggle is taking the placement across now, either way. */
export function placeCrossing(): boolean {
  return way !== null
}

/** Whether it is taking it into GO: TERRAIN opens under what is lined up then, and only then (useTerrain terrainRefusal). */
export function crossingIntoGo(): boolean {
  return way === 'go'
}
