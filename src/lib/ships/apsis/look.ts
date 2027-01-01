/**
 * look.ts - APSIS's sizes and places, light enough for anything to import (the model itself is its own chunk: body.ts).
 * Craft space: nose -Z, up +Y, the track surface y = 0 (the hull floats over it), a unit a gibson at scale 1.
 * Measured off the model (model.ts, its body stood 0.33 up: LIFT): the horns' tips 8.7 ahead of the craft's origin and
 * 0.45 over the track, the stern 7.1 behind it, the haunches 3.4 out each side at 4.2 behind it, the cab's roof at 3.69.
 */

import type { HoverLook } from '../hover/craft'
import { APSIS_TUNE } from './tune'

/** The pilot's eye in the craft, at scale 1: high in the round cab (the study's seat, 2.94, and the body's lift), the neck and both horns ahead. */
export const APSIS_EYE = [0, 3.27, 1.3] as const
export const APSIS_SCALE = APSIS_TUNE.size
/** The eye over the track surface, gibsons, as drawn. */
export const APSIS_EYE_G = APSIS_EYE[1] * APSIS_SCALE

export const APSIS_LOOK: HoverLook = {
  eye: APSIS_EYE,
  scale: APSIS_SCALE,
  /** Nose to tail from the eye: the horns' tips 10 ahead, the stern 5.8 behind. */
  reach: 10,
  /** Across the haunches, and how far behind the eye their widest is. */
  span: 6.8,
  tips: 2.9,
  /** The highest edge of its front seen from the seat: the dash's brow (model.ts DASH), 0.68 ahead and 0.36 under the eye. */
  front: { ahead: 0.68, under: 0.36, most: 0.2 },
  /** No engines: the Well Core in its orbit ring on the rear deck. */
  engine: [0, -0.9, 3.55],
  /** The Singularity violet under the hull, on the deck round it: under the core and under the prow. */
  glows: [
    { at: [0, -2.95, 1.3], color: [0.36, 0.08, 1], strength: 0.9, radius: 7 },
    { at: [0, -2.95, -7.6], color: [0.36, 0.08, 1], strength: 0.7, radius: 6 },
  ],
}
