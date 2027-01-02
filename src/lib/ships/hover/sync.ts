/**
 * sync.ts - the hover ride takes the knobs of the craft you get into (hover/profile.ts): UNDERTOW's, APSIS's or
 * NOCTURNE's, from the moment you sit in it. Imported once for this (scene/trackRide.ts).
 */

import { useShip } from '../../../store/useShip'
import { hoverTuneOf, pickHoverTune } from './profile'
import { techniqueReset } from './technique'

pickHoverTune(useShip.getState().seated?.id)
// A new seat starts its technique fresh (APSIS at its starting float height, no drift).
useShip.subscribe((s, was) => {
  if (s.seated === was.seated) return
  pickHoverTune(s.seated?.id)
  const t = hoverTuneOf(s.seated?.id)
  if (t) techniqueReset(t)
})
