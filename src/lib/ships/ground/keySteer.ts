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

/** The lap rate round a well's core, radians a second, above which the keys wind up faster (wellKeySteer). */
export const WELL_KEY_RATE = 4

const wellKeys: KeySteer = { rise: 0, fall: 0, reverse: 0, gamma: 1 }

/**
 * `k` on a gravity well's core of radius `coreRadius` at `speed` (store/groundWell.ts): lapping it faster than
 * WELL_KEY_RATE, the wind-up's times shorten in proportion, so a wind-up spans no more of the lap than it does at that
 * rate. Held the usual 0.28 s lapping an 8-core well at 128 g/s (16 radians a second) the bike had gone most of a lap
 * on a looser turn before full lock, and the circle it then held came to 61 degrees off the one it rode, not over its
 * pole. The same object each call (live: read it at once).
 */
export function wellKeySteer(k: KeySteer, speed: number, coreRadius: number): KeySteer {
  const lap = coreRadius > 0 ? Math.abs(speed) / coreRadius : 0
  const f = lap > WELL_KEY_RATE ? WELL_KEY_RATE / lap : 1
  wellKeys.rise = k.rise * f; wellKeys.fall = k.fall * f; wellKeys.reverse = k.reverse * f; wellKeys.gamma = k.gamma
  return wellKeys
}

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
