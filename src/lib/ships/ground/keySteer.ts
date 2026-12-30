/**
 * keySteer.ts - steering from keys (A and D), made analog (owner, 2026-12-31: "WASD left and right (A/D) are a bit too
 * touchy on desktop - I am oversteering with the slightest press. please make this closer to forza ... a warmup curve
 * ... additive if you press it and release it - there's a decay built in too").
 *
 * The filter racing games put on a digital steer (Unity's axis sensitivity and gravity, Assetto Corsa's keyboard steer
 * speed, return rate and gamma, F1's keyboard ramp): a key held winds the steer up over `rise` seconds, let go it comes
 * back to center over `fall`, the other key runs it back through center at `reverse`, and what it gives is eased by
 * `gamma` (slow at first, a warmup), so a tap adds a little and taps add up. The speed's own cut (ride.ts steerShare)
 * comes after, as for every steer. Keys only: a thumb or a stick is analog already.
 *
 * | field | meaning |
 * | rise | seconds from center to full lock, a key held |
 * | fall | seconds from full lock back to center, let go |
 * | reverse | seconds from full lock to center, the other key held |
 * | gamma | the ease: the steer given is the wind-up to this power |
 */

export interface KeySteer { rise: number; fall: number; reverse: number; gamma: number }

/** The wind-up, -1 to 1, and the steer it gives. */
export interface KeySteerState { wind: number }

/** One frame: `held` is -1 (left), 0 or 1 (right). Mutates and returns `s`. */
export function keySteerStep(s: KeySteerState, held: number, dt: number, k: KeySteer): KeySteerState {
  if (!(dt > 0)) return s
  const t = Math.sign(held), w = s.wind
  if (t === 0) {
    const d = dt / Math.max(1e-3, k.fall)
    s.wind = Math.abs(w) <= d ? 0 : w - Math.sign(w) * d
  } else if (w !== 0 && Math.sign(w) !== t) {
    // through center at the reversal rate, then on at the rise from there
    const d = dt / Math.max(1e-3, k.reverse)
    if (Math.abs(w) > d) s.wind = w + t * d
    else s.wind = t * ((d - Math.abs(w)) / d) * (dt / Math.max(1e-3, k.rise))
  } else s.wind = Math.max(-1, Math.min(1, w + (t * dt) / Math.max(1e-3, k.rise)))
  return s
}

/** The steer the wind-up gives, -1 to 1. */
export function keySteerOut(s: KeySteerState, k: KeySteer): number {
  return Math.sign(s.wind) * Math.pow(Math.abs(s.wind), k.gamma)
}
