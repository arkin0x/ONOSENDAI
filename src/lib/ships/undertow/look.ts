/**
 * look.ts - UNDERTOW's sizes and places, light enough for anything to import (the model itself is its own chunk).
 * Craft space: nose -Z, up +Y, the track surface y = 0 (the hull floats over it), a unit a gibson at scale 1.
 * Measured off the model (model.ts): the nose's point 7.4 ahead of the craft's middle, the rear pads' points 6.45
 * behind it and 3.44 out each side.
 */

import type { GlowLight } from '../shipGlow'
import { UNDERTOW_TUNE } from './tune'

/** The pilot's eye in the craft, at scale 1: at the front of the cab, close behind the low dash (the study's seat). */
export const UNDERTOW_EYE = [0, 1.95, -0.35] as const
/** Drawn at this share of the design's units. */
export const UNDERTOW_SCALE = UNDERTOW_TUNE.size
/** The eye over the track surface, gibsons, as drawn. */
export const UNDERTOW_EYE_G = UNDERTOW_EYE[1] * UNDERTOW_SCALE
/** Nose to tail from the eye, at scale 1: the nose's point 7.05 ahead, the rear pads' points 6.8 behind. */
export const UNDERTOW_REACH = 7.4
/** Across the rear pads, and how far behind the eye their widest is. */
export const UNDERTOW_SPAN = 6.9
export const UNDERTOW_TIPS = 4.85
/**
 * The highest edge of its front seen from the seat, from the eye, at scale 1 (lib/ships/ground/ride.ts saddleDrop): the
 * dash's brow, 0.58 ahead and 0.34 under the eye. It sits under the horizon as it is on every screen, so nothing is lowered.
 */
export const UNDERTOW_FRONT = { ahead: 0.58, under: 0.34, most: 1.2 } as const
/** Where the engines glow, from the eye at scale 1. */
export const UNDERTOW_ENGINE = [0, -0.8, 5.95] as const

/** The Singularity violet under the hull, on the deck round it, from the eye at scale 1: under the nose pads and under the rear pads. */
export const UNDERTOW_GLOWS: readonly GlowLight[] = [
  { at: [0, -1.75, -4.05], color: [0.36, 0.08, 1], strength: 0.9, radius: 7 },
  { at: [0, -1.75, 3.95], color: [0.36, 0.08, 1], strength: 0.9, radius: 7 },
]
