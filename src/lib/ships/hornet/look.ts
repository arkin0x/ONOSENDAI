/**
 * look.ts - the Cyber Hornet's sizes and places, light enough for anything to import (the model itself is in body.ts,
 * a chunk of its own). Bike space: nose -Z, up +Y, ground y = 0, a unit a gibson at scale 1.
 */

import { MARKER_EYE } from '../../avatarEye'
import type { GlowLight } from '../shipGlow'
import { hornetColourNow } from './colour'
import type { HornetColour } from './palette'

/** The rider's eye in the bike (the study's crucible: 1.78 over the body, which stands 0.27 up on its hoops). */
export const HORNET_EYE = [0, 2.05, 0.05] as const
/**
 * The highest edge of its front seen from the saddle, from the eye, at scale 1: the cowl's top edge as it is seen
 * (model.ts, the cowl's loft; measured off the slice 2 pictures at both screens), 1.8 ahead and level with the eye.
 * The saddle's view lowers the bike under the look by it (lib/ships/ground/ride.ts saddleDrop), never more than `most`
 * (60% of the eye's height: on a tall phone screen, whose view is near 97 degrees high, the crown then sits a little
 * higher than asked rather than the bike sinking out of sight round you).
 */
export const HORNET_FRONT = { ahead: 1.8, under: -0.02, most: 1.05 } as const
/** Drawn so its rider's eye is where a walker's is: its glass hoops stand on the ground you ride on. */
export const HORNET_SCALE = MARKER_EYE / HORNET_EYE[1]
/** Nose to tail from the eye, at scale 1: the front hoop 3.2 ahead, the tail 2.5 behind. */
export const HORNET_REACH = 3.6
/** Its fans' tips, open, and how far behind the eye they are. */
export const HORNET_SPAN = 5.2
export const HORNET_TIPS = 1.45
/** Its tyres' radius at scale 1 (model.ts hoop R), and the turns a second over which they smear round (strobing past it). */
export const HORNET_WHEEL_R = 0.9
export const HORNET_WHEEL_SMEAR = [3, 6] as const
/** The trail it leaves (owner's design, 2026-12-29): 128 gibsons long. */
export const HORNET_TRAIL_G = 128

const rgb = (hex: string): readonly [number, number, number] => {
  const n = parseInt(hex.replace('#', ''), 16)
  const lin = (v: number): number => Math.pow(v / 255, 2.2)
  return [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)]
}

/** Its hoops' light on the ground under them, in its colour, from the eye at scale 1. */
export function hornetGlows(c: HornetColour = hornetColourNow()): readonly GlowLight[] {
  const color = c.chrome ? ([0.75, 0.78, 0.85] as const) : rgb(c.main)
  return [
    { at: [0, -1.75, -2.35], color, strength: 0.7, radius: 5 },
    { at: [0, -1.75, 2.15], color, strength: 0.7, radius: 5 },
  ]
}
