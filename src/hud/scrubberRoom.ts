/**
 * scrubberRoom.ts - whether the HYPERSPACE chip (hud/LineScrubber.tsx) is drawn at all where you are. BUILD, a thing
 * being lined up in VIEW (store/placeSession.ts) and region mode keep the stack to what they need, and the tutorial and
 * the /demo tour to what they name. App.tsx draws the chip by the same four (scrubberRoom.test.ts holds them together), and what opens the chip from elsewhere asks it
 * first (terrain/savedActs.ts openBlockChip), so nothing offers a chip that would not show.
 */

import { useBuilder } from '../store/useBuilder'
import { useDemo } from '../store/useDemo'
import { useRegion } from '../store/useRegion'
import { useTutorial } from '../store/useTutorial'

/** Whether there is room for the chip now. */
export function scrubberRoom(): boolean {
  return !useBuilder.getState().active && !useDemo.getState().active && !useRegion.getState().active && !useTutorial.getState().active
}

/** scrubberRoom, for React. */
export function useScrubberRoom(): boolean {
  const building = useBuilder((s) => s.active)
  const touring = useDemo((s) => s.active)
  const region = useRegion((s) => s.active)
  const tutorial = useTutorial((s) => s.active)
  return !building && !touring && !region && !tutorial
}
