/**
 * dotDim.ts - how much of the terrain's dots there is left as a ship picks up speed (owner, 2026-12-22: "because of the
 * grid, the dots dont really make flying feel better. i think we should try dimming the dots as you approach 20G/s
 * until they are nearly totally transparent [...] the way the gridlines line up as you move gives the false impression
 * of lateral movement").
 *
 * | The ship's real speed, gibsons a second | The dots |
 * |---|---|
 * | up to 6, and on foot | as they are |
 * | 6 to 15 | less and less, along a smooth curve |
 * | 15 and more | none: not drawn at all (scene/FollowDots.tsx skips the draw) |
 *
 * Owner, flying the second link, 2026-12-22: "still visible at high speeds, but they're just very faint. I think you
 * should make them completely invisible once we pass the 15g per second speed."
 *
 * One number for all of them (scene/FollowDots.tsx uShip). It follows the speed as a weight on a damped spring does,
 * never past where it is going: a step of the throttle or a bump of a few frames hardly moves it, and stopped, or out of
 * the ship, the dots are back in about a second. The curve comes to nothing with no slope, so a speed that hovers
 * about 15 moves them between nothing and next to nothing: no flicker. The same with less motion asked for: it takes motion away.
 */

export const DIM_FROM = 6
export const DIM_TO = 15
export const DIM_LEAST = 0
/** The spring's time, seconds: half way in a third of a second, all but a twentieth in a second. */
export const DIM_S = 0.2

/** How much of the dots is left at `speed`, 1 to DIM_LEAST. */
export function dotsAt(speed: number): number {
  const v = Math.abs(speed)
  // Compared first: what is not a number is standing still.
  if (!(v > DIM_FROM)) return 1
  if (v >= DIM_TO) return DIM_LEAST
  const t = (v - DIM_FROM) / (DIM_TO - DIM_FROM)
  return 1 - (1 - DIM_LEAST) * t * t * (3 - 2 * t)
}

export class DotDim {
  /** How much of the dots is drawn now. */
  value = 1
  private pace = 0
  private last = NaN

  /** One frame at `now` ms: the ship's speed, or null out of one. */
  step(speed: number | null, now: number): number {
    const to = speed === null ? 1 : dotsAt(speed)
    const dt = (now - this.last) / 1000
    this.last = now
    // The first frame, and one after a long while away: there already.
    if (!(dt >= 0 && dt < 5)) { this.value = to; this.pace = 0; return to }
    // The exact answer for a critically damped spring, so any length of frame is as good as many short ones.
    const w = 1 / DIM_S, e = Math.exp(-w * dt), off = this.value - to, k = (this.pace + w * off) * dt
    this.value = to + (off + k) * e
    this.pace = (this.pace - w * k) * e
    if (Math.abs(this.value - to) < 5e-4 && Math.abs(this.pace) < 5e-3) { this.value = to; this.pace = 0 }
    return (this.value = Math.min(1, Math.max(DIM_LEAST, this.value)))
  }
}
