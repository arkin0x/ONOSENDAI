/**
 * analogThrottle.ts - a ship's analog band below its first step (shipDef.ts ShipKind analog; owner, 2026-12-28, the
 * Brawler's: "you'll be able to ease upward on the throttle from zero to a smooth gradient of speeds until the first
 * stage ... Letting go of the throttle below stage 1 just resets to zero"), as plain numbers. The lever's share of the
 * band, 0 to 1, is `ease`: the ship asks ease × steps[1].
 *
 * | Input | Below the first step | At the first step or above |
 * |---|---|---|
 * | W tapped | a nudge up the band (`tap`), sprung back to 0 once let go: a short push forward | one step up |
 * | W held | eases on up the band, and locks the first step after `lockMs` held | (nothing more) |
 * | W let go | the lever springs back to 0 over `springMs` | the step holds |
 * | S | back thrust from 0, as every ship | one step down; from the first step, back into the band at 0 |
 * | a thumb (lib/ships/throttleDrag.ts AnalogDrag) | the band follows it; lifted, it springs back to 0 | detents that hold |
 * | Shift | the afterburner while held, as every ship |
 */

import type { AnalogThrottle } from './shipDef'

/** The lever's share of the band `heldMs` into a W held from the bottom of the band (before the lock). */
export function bandEase(heldMs: number, a: AnalogThrottle): number {
  const t = Number.isFinite(heldMs) && heldMs > 0 ? Math.min(1, heldMs / a.lockMs) : 0
  return a.tap + (1 - a.tap) * t
}

/** Whether a W held `heldMs` locks the first step. */
export const bandLocks = (heldMs: number, a: AnalogThrottle): boolean => Number.isFinite(heldMs) && heldMs >= a.lockMs

/** The lever `sinceMs` after it was let go at `from`: back to 0 in a straight line over `springMs`. */
export function springEase(from: number, sinceMs: number, a: AnalogThrottle): number {
  if (!(from > 0)) return 0
  const t = Number.isFinite(sinceMs) && sinceMs > 0 ? sinceMs / a.springMs : 0
  return Math.max(0, from * (1 - t))
}

/** The speed asked, gibsons a second, for a step and the lever's share of the band. */
export function askedSpeed(steps: readonly number[], step: number, ease: number, analog: boolean): number {
  if (step > 0) return steps[step] ?? 0
  return analog ? Math.max(0, Math.min(1, ease)) * (steps[1] ?? 0) : 0
}
