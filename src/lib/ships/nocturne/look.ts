/**
 * look.ts - NOCTURNE's sizes and places, light enough for anything to import (the model itself is its own chunk: body.ts).
 * Craft space: nose -Z, up +Y, the track surface y = 0 (the hull floats over it), a unit a gibson at scale 1.
 * Measured off the model (model.ts, its body stood 0.7 up: LIFT): the nose's chisel edge 8.6 ahead of the craft's origin
 * and 0.92 over the track, the cape's tail points 8.3 behind it and 3.8 out each side, the cab's roof at 4.0.
 */

import type { HoverLook } from '../hover/craft'
import { NOCTURNE_TUNE } from './tune'

/** The pilot's eye in the craft, at scale 1: high in the cab (the study's seat, 2.9, and the body's lift), over a long hood, the cape wide on both sides. */
export const NOCTURNE_EYE = [0, 3.6, 0.6] as const
export const NOCTURNE_SCALE = NOCTURNE_TUNE.size
/** The eye over the track surface, gibsons, as drawn. */
export const NOCTURNE_EYE_G = NOCTURNE_EYE[1] * NOCTURNE_SCALE

export const NOCTURNE_LOOK: HoverLook = {
  eye: NOCTURNE_EYE,
  scale: NOCTURNE_SCALE,
  /** Nose to tail from the eye: the nose 9.2 ahead, the cape's tail points 7.7 behind. */
  reach: 9.2,
  /** Across the cape's tail points, and how far behind the eye they are. */
  span: 7.7,
  tips: 6.2,
  /** The highest edge of its front seen from the seat: the dash's brow (model.ts DASH), 0.68 ahead and 0.36 under the eye. */
  front: { ahead: 0.68, under: 0.36, most: 0.2 },
  /** No engines: the Well Core's lozenge in the deck behind the cab. */
  engine: [0, -0.8, 4.4],
  /** The Singularity violet under the hull, on the deck round it: under the core and under the hood. */
  glows: [
    { at: [0, -3.3, 2], color: [0.36, 0.08, 1], strength: 0.9, radius: 7.5 },
    { at: [0, -3.3, -5.6], color: [0.36, 0.08, 1], strength: 0.7, radius: 6 },
  ],
}
