/**
 * look.ts - APSIS's sizes and places, light enough for anything to import (the model itself is its own chunk: body.ts).
 * Craft space: nose -Z, up +Y, the track surface y = 0 (the hull floats over it), a unit a gibson at scale 1.
 * Measured off the model (model.ts).
 */

import type { HoverLook } from '../hover/craft'
import { APSIS_TUNE } from './tune'

/** The pilot's eye in the craft, at scale 1: in the high cab. */
export const APSIS_EYE = [0, 2.9, 1.2] as const
export const APSIS_SCALE = APSIS_TUNE.size
/** The eye over the track surface, gibsons, as drawn. */
export const APSIS_EYE_G = APSIS_EYE[1] * APSIS_SCALE

export const APSIS_LOOK: HoverLook = {
  eye: APSIS_EYE,
  scale: APSIS_SCALE,
  reach: 8.5,
  span: 7.6,
  tips: 4.5,
  front: { ahead: 0.6, under: 0.35, most: 1.2 },
  engine: [0, -1.2, 6],
  glows: [
    { at: [0, -2.6, -3.5], color: [0.36, 0.08, 1], strength: 0.9, radius: 7 },
    { at: [0, -2.6, 3.5], color: [0.36, 0.08, 1], strength: 0.9, radius: 7 },
  ],
}
