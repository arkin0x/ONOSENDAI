/**
 * sync.ts - the hover ride takes the knobs of the craft you get into (hover/profile.ts): UNDERTOW's, APSIS's or
 * NOCTURNE's, from the moment you sit in it. Imported once for this (scene/trackRide.ts).
 */

import { useShip } from '../../../store/useShip'
import { pickHoverTune } from './profile'

pickHoverTune(useShip.getState().seated?.id)
useShip.subscribe((s, was) => { if (s.seated !== was.seated) pickHoverTune(s.seated?.id) })
