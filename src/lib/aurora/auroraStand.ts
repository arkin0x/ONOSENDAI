/**
 * auroraStand.ts - how a placed Aurora stands in its gibson (scene/AuroraSky.tsx AuroraStones): the Sky Projector's
 * scale and lift, and its lamp, the small cut light in the Aurora's own colour.
 *
 * With the model read, the lamp is small, over the dish. Until it is read, or when it cannot be (offline after a
 * deploy, its file not fetched), the lamp stands in for the machine: the cut stone an Aurora was before the model,
 * the same size at the middle of its gibson, so a placed Aurora is never a speck (review of #1350; as a Quarry
 * Charge shows a full-size box while its model is missing).
 */

import { AURORA_BOX } from './auroraModel'

/** How tall the machine stands in its gibson, its ribbons of light rising above that (as a Quarry Charge stands in its cell: scene/QuarryFx.tsx). */
export const AURORA_STANDS = 0.92
/** The model's scale in the gibson, and how far up its feet are lifted so they stand on the gibson's floor. */
export const AURORA_SCALE = AURORA_STANDS / (AURORA_BOX.max[1] - AURORA_BOX.min[1])
export const AURORA_LIFT = -AURORA_BOX.min[1] * AURORA_SCALE

/** The lamp's own radius (its geometry's), over the dish. */
export const LAMP_RADIUS = 0.07
/** The stone an Aurora was before the model: its radius, and how much taller than wide it is cut. */
export const STONE_RADIUS = 0.22
export const STONE_TALL = 1.6

/** Where the lamp is in its gibson and how large it is drawn (a scale on LAMP_RADIUS), with the model read or not. */
export function lampLook(hasModel: boolean): { at: [number, number, number]; scale: [number, number, number] } {
  if (hasModel) return { at: [0.5, AURORA_STANDS + 0.12, 0.5], scale: [1, STONE_TALL, 1] }
  const k = STONE_RADIUS / LAMP_RADIUS
  return { at: [0.5, 0.5, 0.5], scale: [k, k * STONE_TALL, k] }
}
