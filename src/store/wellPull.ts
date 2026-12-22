/**
 * wellPull.ts - which gravity wells are pulling you, for the room chip and its list (owner, 2026-12-20: "I want a pulsing
 * red warning on the gravity well chip when you are being pulled toward a gravity well. if you open the chip, the warning
 * will be next to the well you're being affected by (or multiple if applicable)").
 *
 * Nothing is worked out here. The walker's own step leaves how hard each well pulled it in the field
 * (lib/gravityWell/wellField.ts `pulls`), and the walk says so once a frame (store/walkFluid.ts): the store changes only
 * when a well starts or stops pulling, so a frame that changes nothing costs a few comparisons and draws no HUD.
 */

import { create } from 'zustand'
import { wellField } from './wellHold'

interface WellPull {
  /** The wells pulling you now, each by its key in the field (its placement and strength: useGravityWells.ts wellKey). */
  wells: ReadonlySet<string>
}

const NONE: ReadonlySet<string> = new Set()

export const useWellPull = create<WellPull>(() => ({ wells: NONE }))

/** The wells hold you and have just moved you: tell the HUD, when it is not the same wells as last told. */
export function tellPull(): void {
  const told = useWellPull.getState().wells
  let n = 0
  let same = true
  for (let i = 0; i < wellField.n; i++) {
    if (wellField.pulls[i] <= 0) continue
    n++
    if (!told.has(wellField.keyOf(i))) same = false
  }
  if (same && n === told.size) return
  const wells = new Set<string>()
  for (let i = 0; i < wellField.n; i++) if (wellField.pulls[i] > 0) wells.add(wellField.keyOf(i))
  useWellPull.setState({ wells })
}

/** No well holds you. */
export function noPull(): void {
  if (useWellPull.getState().wells !== NONE) useWellPull.setState({ wells: NONE })
}
