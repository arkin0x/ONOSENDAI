/**
 * throttleDrag.ts - a thumb on the ship's throttle (hud/ShipThrottle.tsx),
 * as plain numbers: where the finger landed is where it starts from, as the
 * MOVE stick's centre is (lib/walkStick.ts), so the lever is never hunted for.
 *
 * | The finger | The throttle |
 * |---|---|
 * | up or down by a detent | one step up or down from the step it was on, kept inside the steps |
 * | up past the top step by half a detent | the afterburner, while it stays there |
 * | lifted, or back down, from the afterburner | the step it last rested on: the one the drag began on, or one it stayed on for REST_MS on the way |
 * | down past zero, in a drag that began at zero | back thrust, while it stays there. A drag that began on a step stops at zero: a hard pull back is all stop, never back thrust by accident |
 * | sideways past the dead zone | the side thrusters, as far as it is pushed |
 */

/** One step of the throttle, CSS px of finger travel. */
export const DETENT_PX = 30
/** How far sideways before the side thrusters fire, and where they are full, CSS px. */
export const SIDE_DEAD_PX = 14
export const SIDE_FULL_PX = 52
/** How long the finger stays on a step for it to be the one the afterburner goes back to. */
export const REST_MS = 300

export interface ThrottleAsk { step: number; burn: boolean; reverse: boolean; side: number }

export class ThrottleDrag {
  /** The step the afterburner goes back to. */
  rest: number
  private step: number
  private since: number
  constructor(private readonly start: number, private readonly top: number, now: number) {
    this.rest = start
    this.step = start
    this.since = now
  }

  /** The finger is (dx, dy) CSS px from where it landed (dy up is negative, as the screen's), at `now` ms. */
  move(dx: number, dy: number, now: number): ThrottleAsk {
    const want = this.start - dy / DETENT_PX
    const burn = want >= this.top + 0.5
    const reverse = this.start === 0 && want <= -0.5
    const step = Math.max(0, Math.min(this.top, Math.round(want)))
    if (!burn && !reverse) {
      if (step !== this.step) { this.step = step; this.since = now }
      else if (now - this.since >= REST_MS) this.rest = step
    }
    const reach = Math.abs(dx) - SIDE_DEAD_PX
    const side = reach <= 0 ? 0 : Math.sign(dx) * Math.min(1, reach / (SIDE_FULL_PX - SIDE_DEAD_PX))
    return { step: burn ? this.rest : reverse ? 0 : step, burn, reverse, side }
  }

  /** The finger lifted: the step the throttle stays on. */
  end(last: ThrottleAsk): number {
    if (last.burn) return this.rest
    if (last.reverse) return 0
    return last.step
  }
}
