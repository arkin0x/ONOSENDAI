/**
 * surveyCamState.ts - what the rest of the scene reads of the Region Marker's size survey camera (scene/surveyCam.ts),
 * on its own so followCam.ts can read the eye without loading the survey's stores.
 */

import { Vector3 } from 'three'
import type { Box } from '../lib/coverBand'

export const surveyCam = {
  /** The survey holds the camera: from its first frame until it is home. */
  engaged: false,
  /** The picture was taken this frame (restored first thing next frame). */
  applied: false,
  /** Your eye as the rig left it this frame (followCam.ts eyePoint): what is held round you is held round it, not round the camera out here. */
  eye: new Vector3(),
  /** How far the camera stands from the point it looks at, gibsons. */
  gibsons: 0,
  /** The lens shift's band while the survey frames the region (LensShift in scene/Scene.tsx), or null. */
  band: null as Box | null,
}
