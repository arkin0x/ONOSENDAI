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

/**
 * The Brawler's sides and back thrust (owner, 2026-12-28: "going sideways or backwards needs to be a smooth
 * movement-joystick-like gradient too. the forward speed should be the same as the sideways speeds as far as the
 * gradient and maximum"): each on the band's own curve, up to the band's top (steps[1]), and sprung back to 0 when let
 * go. One axis's share, -1 to 1, its way the sign; `input` is what is held now, -1 to 1 (a key is 1, a stick its reach).
 */
export interface AnalogAxis { value: number; dir: number; heldAt: number | null; springAt: number | null; springFrom: number }

export const newAxis = (): AnalogAxis => ({ value: 0, dir: 0, heldAt: null, springAt: null, springFrom: 0 })

/** The axis a frame at `now` ms with `input` held: eased up the band's curve while held, sprung back to 0 once let go. */
export function axisFrame(x: AnalogAxis, input: number, now: number, a: AnalogThrottle): number {
  const i = Number.isFinite(input) ? Math.max(-1, Math.min(1, input)) : 0
  if (Math.abs(i) > 0.02) {
    const dir = Math.sign(i)
    if (x.heldAt === null || dir !== x.dir) { x.heldAt = now; x.dir = dir }
    x.springAt = null
    x.value = dir * Math.min(1, bandEase(now - x.heldAt, a) * Math.abs(i))
    return x.value
  }
  x.heldAt = null
  if (x.value === 0) { x.springAt = null; return 0 }
  if (x.springAt === null) { x.springAt = now; x.springFrom = Math.abs(x.value) }
  const left = springEase(x.springFrom, now - x.springAt, a)
  x.value = left > 0 ? Math.sign(x.value) * left : 0
  if (x.value === 0) x.springAt = null
  return x.value
}
