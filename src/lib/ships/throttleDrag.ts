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

/**
 * A vehicle's own sideways curve for a thumb on its throttle (lib/ships/ground/ride.ts steer.thumb; owner, 2026-12-31:
 * "once I've already touched and dragged and we know that my finger is on the throttle, I'd like it to be more
 * responsive"): the drag takes hold once the finger has moved `take` px any way, and from then the side is measured
 * from where the finger was at that moment, not where it landed; nothing within `dead` px of there, full at `full` px,
 * on a curve of `power` between (fine near the middle, never a jump at the edge of the dead zone).
 */
/**
 * A thumb's sideways steer once its drag has taken hold: `take` px before the drag counts, `dead` px against jitter,
 * full lock at `full` px, the offset raised to `power`, then `expo` of it bent cubic ((1 - e) x + e x^3: a touch finer
 * near the middle, never a dead zone).
 */
export interface SideCurve { take: number; dead: number; full: number; power: number; expo?: number }

/** The side push, -1 to 1, of a finger `dx` px from where its drag took hold, on curve `c`. */
export function curvedSide(dx: number, c: SideCurve): number {
  const reach = Math.abs(dx) - c.dead
  if (!(reach > 0)) return 0
  const x = Math.pow(Math.min(1, reach / Math.max(1, c.full - c.dead)), c.power)
  const e = Math.max(0, Math.min(1, c.expo ?? 0))
  return Math.sign(dx) * ((1 - e) * x + e * x * x * x)
}

/**
 * The thumb's curve as this page asks it (owner, 2026-12-31, to feel both): `&steer=linear` drops the expo for an even
 * response across the sweep; `&steer=curve`, or nothing, keeps the kind's own.
 */
export function thumbCurve(c: SideCurve | undefined, search: string = typeof location !== 'undefined' ? location.search : ''): SideCurve | undefined {
  if (!c) return c
  let mode: string | null = null
  try { mode = new URLSearchParams(search).get('steer') } catch { /* the kind's own */ }
  return mode === 'linear' ? { ...c, expo: 0 } : c
}

/** The side, for a drag with or without a curve of its own: `took` is where the drag took hold, null before. */
function sideOf(dx: number, dy: number, curve: SideCurve | undefined, held: { x: number | null }): number {
  if (!curve) {
    const reach = Math.abs(dx) - SIDE_DEAD_PX
    return reach <= 0 ? 0 : Math.sign(dx) * Math.min(1, reach / (SIDE_FULL_PX - SIDE_DEAD_PX))
  }
  if (held.x === null) { if (Math.hypot(dx, dy) < curve.take) return 0; held.x = dx }
  return curvedSide(dx - held.x, curve)
}

export class ThrottleDrag {
  /** The step the afterburner goes back to. */
  rest: number
  private step: number
  private since: number
  private readonly held = { x: null as number | null }
  constructor(private readonly start: number, private readonly top: number, now: number, private readonly curve?: SideCurve) {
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
    const side = sideOf(dx, dy, this.curve, this.held)
    return { step: burn ? this.rest : reverse ? 0 : step, burn, reverse, side }
  }

  /** The finger lifted: the step the throttle stays on. */
  end(last: ThrottleAsk): number {
    if (last.burn) return this.rest
    if (last.reverse) return 0
    return last.step
  }
}

/** How many detents of finger travel the analog band takes (ShipKind analog): room for a fine touch. */
export const BAND_DETENTS = 2
/** How close to the band's top the finger comes for the first step to lock. */
const BAND_LOCK = 0.25

export interface AnalogAsk extends ThrottleAsk { ease: number }

/**
 * A thumb on an analog throttle (lib/ships/analogThrottle.ts): the band from 0 up to the first step follows the finger
 * and springs back once it lifts; the first step and up are detents that hold, as ThrottleDrag's; past the top by half
 * a detent the afterburner. Positions are in detents from the foot: the band 0 to BAND_DETENTS, then a detent a step.
 */
export class AnalogDrag {
  /** The step the afterburner goes back to. */
  rest: number
  private readonly start: number
  private readonly held = { x: null as number | null }
  constructor(step: number, ease: number, private readonly top: number, private readonly curve?: SideCurve) {
    this.start = step > 0 ? BAND_DETENTS + step - 1 : Math.max(0, Math.min(1, ease)) * BAND_DETENTS
    this.rest = step
  }

  /** The finger (dx, dy) CSS px from where it landed (dy up is negative). */
  move(dx: number, dy: number): AnalogAsk {
    const at = this.start - dy / DETENT_PX
    const burn = at >= BAND_DETENTS + this.top - 1 + 0.5
    const reverse = this.start === 0 && at <= -0.5
    let step = 0, ease = 0
    if (at >= BAND_DETENTS - BAND_LOCK) step = Math.max(1, Math.min(this.top, 1 + Math.round(at - BAND_DETENTS)))
    else ease = Math.max(0, Math.min(1, at / (BAND_DETENTS - BAND_LOCK)))
    if (!burn && !reverse) this.rest = step
    const side = sideOf(dx, dy, this.curve, this.held)
    return { step: burn ? this.rest : reverse ? 0 : step, ease: burn || reverse ? 0 : ease, burn, reverse, side }
  }

  /** The finger lifted: the step that holds (0 below the first: the band springs back). */
  end(last: AnalogAsk): number {
    if (last.burn) return this.rest
    if (last.reverse) return 0
    return last.step
  }
}
