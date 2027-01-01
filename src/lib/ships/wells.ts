/**
 * wells.ts - what a gravity well does to the ship you fly (owner, RULED 2026-12-22: "yes, slingshots for sure"; 12-26
 * after flying wild wells: a well's pull carries a ship past its top speed for a few seconds, then it eases back).
 * Design: onosendai/ships/WELLS-AND-SHIPS.md. Wired into fluid WALK by store/shipWells.ts, on everywhere since 2.67.0
 * (wellsSwitch.ts).
 *
 * | What | How | Never |
 * |---|---|---|
 * | pull | the wells' own field (lib/gravityWell/wellField.ts pullOf: the walker's falloff and ramps), a share of WALK's g, less in bigger wells | more than PULL_MOST from all wells together |
 * | turn | the pull across the nose swings the nose (and the view with it) toward the well, as a free fall at this speed would bend | faster than TURN_MAX; the nose past PITCH_MOST from level; a nose pointed straight away is never turned, so steering out always works |
 * | slingshot (`lent`) | the pull along the way you fly adds speed on top of the throttle's while you fall in; climbing out takes nothing back | more than SLING_SHARE of the afterburner's speed |
 * | ease back | once nothing feeds it, it is held SLING_HOLD_S, then eased to nothing over SLING_EASE_S (half a cosine) | lingering: SLING_HOLD_S + SLING_EASE_S after the last feed the ship is back at its own speed exactly |
 * | throttle at zero, back thrust | nothing turns or feeds it, and what was lent goes on the ship's own brakes | drift: a parked ship never moves (with parking orbits on, as they are since 2.71.0, a well draws a seated ship parked at zero throttle down to its surface, past the orbit's layer: store/shipWells.ts, ruling 6 of 2026-12-31) |
 * | a core | close to one the swing lets go and the nose turns along its surface (skim), so a dive at the middle goes round it; what still comes at it is braked and kept HULL above its surface | through it; a dead stop |
 *
 * Lent speed is the well's, never thrust's: it is no part of what the ship ASKS for, and asking is all fuel is charged
 * for (lib/ships/fuel.ts burned). Nothing here is protocol: a flight is WALK's moves whatever bent it.
 *
 * Plain numbers in and out: gibsons, seconds, unit vectors in one frame that does not move. Nothing here knows the app,
 * and nothing is allocated in a step.
 */

/** Three numbers written in place: x, y, z. */
export type V3 = Float64Array

/** WALK's 1 g, gibsons a second per second (store/walkGravity.ts WALK_GRAVITY; a test holds them equal). */
export const WELL_G = (8 * 3) / (0.6 * 0.6)

/**
 * EVERY TUNABLE NUMBER, in one table (reported with the PR). Speeds in gibsons a second, times in seconds.
 *
 * | Name | Value | What it changes |
 * |---|---|---|
 * | PULL_SHARE | 0.5 | a one-core well at 1x pulls a ship with half of WALK's g at its core |
 * | PULL_SCALE | 0.5 | bigger wells pull a ship less: times (1 / core radius) to this (four times the cores, half the pull) |
 * | PULL_MOST | 1 g | all the wells together never pull a ship harder |
 * | TURN_MAX | 90 degrees a second | the fastest a well swings the nose |
 * | PITCH_MOST | 80 degrees | a well never lifts or dips the nose past this from level (the view would flip over the top) |
 * | LEND_FEED | 1 | how much of the pull along your way becomes speed: 1 is a true fall |
 * | FEED_MIN | 0.5 gibsons/s/s | a pull along your way weaker than this feeds nothing, so the hold can start at a well's faint edge |
 * | SLING_SHARE | 0.5 | the most a well lends, as a share of the ship's afterburner speed: Skiff +32, Sailfin +18, Brawler +12 |
 * | SLING_HOLD_S | 1.5 | what was lent is held this long after the last feed (the closest pass) |
 * | SLING_EASE_S | 3 | then eased back to the ship's own speed over this long, half a cosine: gentle at both ends |
 * | HULL | 2 gibsons | how far above a core's surface a ship is kept |
 * | SKIM_S | 0.4 | near a core the swing lets go and the nose turns along the surface instead, starting this many seconds of flight out from it |
 * | SKIM_RATE | 180 degrees a second | the fastest a core turns the nose along its surface |
 * | UNTOUCHED_STOP_S | 600 | a flying ship nobody touches stops by itself (owner, RULED 12-22): a forgotten circle would sign moves all night |
 */
export const PULL_SHARE = 0.5
export const PULL_SCALE = 0.5
export const PULL_MOST = WELL_G
export const TURN_MAX = Math.PI / 2
export const PITCH_MOST = (80 * Math.PI) / 180
export const LEND_FEED = 1
export const FEED_MIN = 0.5
export const SLING_SHARE = 0.5
export const SLING_HOLD_S = 1.5
export const SLING_EASE_S = 3
export const HULL = 2
export const SKIM_S = 0.4
export const SKIM_RATE = Math.PI
export const UNTOUCHED_STOP_S = 600

/** What a flight past wells carries from step to step. */
export interface WellRide {
  /** The speed the wells lend now, gibsons a second. */
  lent: number
  /** What was lent when the last feed ended: the hold keeps it, the ease starts from it. */
  peak: number
  /** Seconds since anything last fed it. */
  since: number
}
export const newRide = (): WellRide => ({ lent: 0, peak: 0, since: 0 })
/** Nothing lent: on sitting down, and wherever a flight is cut off. */
export function endRide(r: WellRide): void { r.lent = 0; r.peak = 0; r.since = 0 }

/**
 * A well's pull on a ship, gibsons a second per second, from its pull on a walker at that point in g (`g`, the field's
 * s x f x ramp) and its core's radius `core` (gibsons; a core's radius is its cores).
 */
export function shipPull(g: number, core: number): number {
  if (!(g > 0)) return 0
  return WELL_G * PULL_SHARE * g * Math.pow(1 / Math.max(1, core), PULL_SCALE)
}

/** `G` held to PULL_MOST, in place. */
export function capPull(G: V3): void {
  const n = Math.sqrt(G[0] * G[0] + G[1] * G[1] + G[2] * G[2])
  if (n > PULL_MOST) { const k = PULL_MOST / n; G[0] *= k; G[1] *= k; G[2] *= k }
}

/**
 * The slingshot after `dt` seconds more, into `ride`: `along`, the pull along the way the ship goes (gibsons/s/s,
 * negative climbing out); `share`, how much of its own forward speed it has (0 to 1: a crawl feeds less); `asked`, the
 * forward speed the throttle asks for (0 or less: nothing feeds it, and it goes on the brakes, `decel`); `burn`, the
 * ship's afterburner speed. Returns how fast it rose in this step, gibsons/s/s (0 when it did not).
 */
export function lend(ride: WellRide, along: number, share: number, asked: number, burn: number, decel: number, dt: number): number {
  if (!Number.isFinite(ride.lent) || ride.lent < 0) endRide(ride)
  if (!(dt > 0)) return 0
  if (!(asked > 0)) {
    ride.lent = Math.max(0, ride.lent - decel * dt)
    ride.peak = ride.lent
    ride.since = SLING_HOLD_S
    return 0
  }
  const feed = LEND_FEED * Math.max(0, along) * Math.max(0, Math.min(1, share))
  if (feed > FEED_MIN) {
    const was = ride.lent
    ride.lent = Math.min(SLING_SHARE * burn, ride.lent + feed * dt)
    ride.peak = ride.lent
    ride.since = 0
    return Math.max(0, (ride.lent - was) / dt)
  }
  ride.since += dt
  if (ride.since <= SLING_HOLD_S) ride.lent = ride.peak
  else {
    const u = Math.min(1, (ride.since - SLING_HOLD_S) / SLING_EASE_S)
    ride.lent = u >= 1 ? 0 : ride.peak * 0.5 * (1 + Math.cos(Math.PI * u))
  }
  return 0
}

/**
 * How the pull `G` (gibsons/s/s) swings a ship whose nose is `nose` (a unit vector) going `fwd` forward, its slowest
 * throttle step `low`, in `dt` seconds: added onto `turn`, a turn about its direction by its length in radians. Toward
 * the pull, at most TURN_MAX, as a free fall at that speed would bend (the pull across the nose over the speed).
 */
export function swing(G: V3, nose: V3, fwd: number, low: number, dt: number, turn: V3): void {
  if (!(dt > 0)) return
  // nose x G: its length is the pull across the nose, and a turn about it by a positive angle takes the nose toward G.
  const x = nose[1] * G[2] - nose[2] * G[1]
  const y = nose[2] * G[0] - nose[0] * G[2]
  const z = nose[0] * G[1] - nose[1] * G[0]
  const across = Math.sqrt(x * x + y * y + z * z)
  if (!(across > 1e-9)) return
  const rate = Math.min(TURN_MAX, across / Math.max(fwd, low, 1e-6))
  const k = (rate * dt) / across
  turn[0] += x * k; turn[1] += y * k; turn[2] += z * k
}

/** Turn `a` about `turn` by its length, in place. */
export function turnBy(turn: V3, a: V3): void {
  const th = Math.sqrt(turn[0] * turn[0] + turn[1] * turn[1] + turn[2] * turn[2])
  if (!(th > 1e-12)) return
  const x = turn[0] / th, y = turn[1] / th, z = turn[2] / th
  const cs = Math.cos(th), sn = Math.sin(th)
  const along = (x * a[0] + y * a[1] + z * a[2]) * (1 - cs)
  const ax = a[0], ay = a[1], az = a[2]
  a[0] = ax * cs + (y * az - z * ay) * sn + x * along
  a[1] = ay * cs + (z * ax - x * az) * sn + y * along
  a[2] = az * cs + (x * ay - y * ax) * sn + z * along
}

const probe = new Float64Array(3)
/**
 * A frame's turn `turn` for a nose `nose` with `up` the walk's up (unit vectors): as it is, or, where it would take the
 * nose past PITCH_MOST from level and further than it already is, only its part about `up` (the swing left or right).
 */
export function keepLevel(turn: V3, nose: V3, up: V3): void {
  probe.set(nose)
  turnBy(turn, probe)
  const rise = Math.abs(probe[0] * up[0] + probe[1] * up[1] + probe[2] * up[2])
  const was = Math.abs(nose[0] * up[0] + nose[1] * up[1] + nose[2] * up[2])
  if (rise <= Math.sin(PITCH_MOST) || rise <= was) return
  const k = turn[0] * up[0] + turn[1] * up[1] + turn[2] * up[2]
  turn[0] = up[0] * k; turn[1] = up[1] * k; turn[2] = up[2] * k
}

/**
 * No ship goes into a core of radius `core` centred at `c` (from the ship's frame): the part of `v` toward it slows on
 * the brakes `brake` as it nears, so it is set down and not stopped dead, and the point `p` is held HULL above its
 * surface. Both written in place. True when it held the point.
 */
export function keepOff(p: V3, v: V3, c: V3, core: number, brake: number): boolean {
  const min = core + HULL
  let rx = p[0] - c[0], ry = p[1] - c[1], rz = p[2] - c[2]
  let d = Math.sqrt(rx * rx + ry * ry + rz * rz)
  if (d > 1e-9) { rx /= d; ry /= d; rz /= d } else { rx = 0; ry = 1; rz = 0; d = 0 }
  const inward = -(v[0] * rx + v[1] * ry + v[2] * rz)
  const most = Math.sqrt(2 * Math.max(1, brake) * Math.max(0, d - min))
  if (inward > most) {
    const k = inward - most
    v[0] += rx * k; v[1] += ry * k; v[2] += rz * k
  }
  if (d >= min) return false
  p[0] = c[0] + rx * min; p[1] = c[1] + ry * min; p[2] = c[2] + rz * min
  return true
}

/**
 * Near a core of radius `core` centred at `c`, flying `speed` gibsons a second from `p` with the nose `nose`: the nose
 * turned along its surface, no faster than SKIM_RATE, added onto `turn` for `dt` seconds. Returns how much of the
 * wells' own swing is left there: 1 out of SKIM_S of flight from the surface (HULL above it), 0 at it.
 */
export function skim(p: V3, nose: V3, c: V3, core: number, speed: number, dt: number, turn: V3): number {
  const min = core + HULL
  let rx = p[0] - c[0], ry = p[1] - c[1], rz = p[2] - c[2]
  const d = Math.sqrt(rx * rx + ry * ry + rz * rz)
  const band = Math.max(2, speed * SKIM_S)
  if (d >= min + band) return 1
  const left = Math.max(0, Math.min(1, (d - min) / band))
  if (!(d > 1e-9) || !(dt > 0)) return left
  rx /= d; ry /= d; rz /= d
  const inward = -(nose[0] * rx + nose[1] * ry + nose[2] * rz)
  // Only what it takes for a straight course to clear the core: the nose turned out until it looks past the sphere HULL
  // above its surface. A course that misses it already is left alone.
  const need = d > min ? Math.asin(Math.min(1, min / d)) - Math.acos(Math.max(-1, Math.min(1, inward))) : Math.asin(Math.max(0, Math.min(1, inward)))
  if (inward > 1e-6 && need > 0) {
    // nose x r: a turn about it by a positive angle takes the nose out, toward r, by the angle it dips into the core.
    let x = nose[1] * rz - nose[2] * ry, y = nose[2] * rx - nose[0] * rz, z = nose[0] * ry - nose[1] * rx
    let n = Math.sqrt(x * x + y * y + z * z)
    // Dead at the middle: over the top, any way square to the nose.
    if (n < 1e-6) { x = 1; y = 0; z = 0; if (Math.abs(nose[0]) > 0.9) { x = 0; y = 1 } n = 1 }
    const want = need * (1 - left)
    const k = Math.min(want, SKIM_RATE * dt) / n
    turn[0] += x * k; turn[1] += y * k; turn[2] += z * k
  }
  return left
}
