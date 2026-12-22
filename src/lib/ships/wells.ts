/**
 * wells.ts - what a gravity well does to a ship (owner, RULED 2026-12-22:
 * "yes, slingshots for sure"; onosendai/ships/WELLS-AND-SHIPS.md).
 *
 * The rule, in one line: a well TURNS the ship, and LENDS it speed as it falls in.
 *
 * | What | How | Never |
 * |---|---|---|
 * | turn (swing) | the pull across the nose swings the nose, the view and the way the ship goes, together, toward the well | more than TURN_MAX; a nose pointed straight away is not turned, so steering out always works |
 * | lend (lend) | the pull along the nose adds speed on top of the throttle's while falling in; it fades by itself (LENT_FADE_S) | below what the throttle asks: climbing out takes nothing back; more than LENT_SHARE of the afterburner's speed |
 * | skim (swing) | a course that would meet a core is bent round it, begun early enough to be one smooth curve | a stop: the ship keeps its speed |
 * | come round (swing) | past the core, the swerve is paid back and more: the closer the pass, the more it bends round the core and comes out turned toward the well (`ride.round`) | sharper than the circle it is on, so never back into the core; against your hands (`steered`) |
 * | land (land) | whatever still comes at a core (thrusters, a nose held into it) is slowed as it nears and held at HULL above it | through the surface |
 *
 * On the AFTERBURNER no well keeps a ship, hands off too: the pull never turns it as sharply as the circle it is on
 * (BURN_HOLD), so any circle opens into a spiral out. At a throttle step a large well may keep one, until it is steered.
 *
 * With the throttle at zero, edging on the side thrusters, or backing up, a well does nothing: a parked ship never
 * drifts. (Only `land` still holds: sat down in on a core itself, or with a core placed over it, it is set HULL above
 * the surface, once.) An empty tank (lib/ships/fuel.ts) has the same rule, gentler: it crawls, a fall lends it speed for nothing,
 * and so a small well carries it round and out. A large one may keep it circling with hands off, as it may any slow
 * ship; the turn is so weak at a crawl that even a slow hand always steers it out.
 *
 * Lent speed is the well's, never thrust's: `lent` is no part of what the ship ASKS for, and asking is all fuel is
 * charged for (lib/ships/fuel.ts burned).
 *
 * How hard: half of WALK's own pull in a well of one core, and less in bigger ones (four times the cores, half the
 * pull), times the well's strength and its ordinary falloff (lib/gravityWell/wellField.ts gravityAt). At WALK's whole
 * pull a large well's circles at throttle speeds would be inside its core.
 *
 * Plain numbers in and out: gibsons and seconds, in any frame that does not move. Nothing here knows the app, and
 * nothing is allocated in a step. It is ONOSENDAI's own flying, as the ships are, so nothing here is protocol: a
 * flight is WALK's moves whatever bent it.
 */

/** Three numbers written in place: x, y, z (lib/gravityWell/wellField.ts V3). */
export type V3 = Float64Array

/** WALK's 1 g, gibsons a second per second (store/walkGravity.ts WALK_GRAVITY; a test holds them equal). */
export const WELL_G = (8 * 3) / (0.6 * 0.6)
/** The share of it a well of one core pulls a ship with. */
export const PULL_SHARE = 0.5
/** How the pull drops with size: times (1 / cores) to this. */
export const PULL_SCALE = 0.5
/** All the wells together never pull a ship harder than this. */
export const PULL_MOST = WELL_G

/** The fastest a well turns a ship, radians a second. */
export const TURN_MAX = Math.PI / 2
/** On the afterburner, the most of the circle it is on that a ship is turned by, the pull and what is left of a pass together: under 1, so it always winds outward. */
export const BURN_HOLD = 0.75
/** How long lent speed takes to fade: two thirds of it gone in this many seconds. */
export const LENT_FADE_S = 3
/** How many times the pull along the nose feeds it. */
export const LENT_FEED = 2
/** The most a well lends, as a share of the ship's afterburner speed. */
export const LENT_SHARE = 0.5

/** How far above a core's surface a ship is held, gibsons. */
export const HULL = 2
/** Rounding a core: the bend begins to come in when missing it would take a turn this fast, and has wholly taken over at SKIM_FULL, radians a second. */
export const SKIM_FROM = Math.PI / 18
export const SKIM_FULL = Math.PI / 6
/** The pull lets go of a course as it closes on a core, from this share of its radius outside it. */
export const GRAZE = 0.6
/** The fastest a core turns a ship held at it: past that, `land` holds it. */
export const SKIM_MAX = (2 * Math.PI) / 3

/** How fast the side a bend goes round by may change, radians a second: steered across the middle, it sweeps over the top and never flips. */
export const SKIM_SIDE = 2 * Math.PI

/** Every turn comes in and goes out over about this long, seconds, so the view is never jerked. Only a bend round a core comes in faster, over TURN_IN_S: it begins gently by itself, and a late one would brush the core. */
export const TURN_EASE_S = 0.14
export const TURN_IN_S = 0.02

/** Coming round after a close pass: how near, as a share of the well's reach past its core, a pass begins to be close. */
export const ROUND_SPAN = 0.36
/** How much a pass right over the core bends besides, radians: this over the speed squared, times the strength, the same in every size of well, and the most. */
export const ROUND_FEED = 1700
export const ROUND_MOST = Math.PI / 3
/** The most it ever still has to come, what it swerved included. */
export const ROUND_OWED = (2 * Math.PI) / 3
/** How quickly it comes round, seconds, and how much of the circle it is on it may use of it. */
export const ROUND_EASE_S = 0.25
export const ROUND_HOLD = 0.8
/** Steering this far, radians, lets go of two thirds of what is left of it. */
export const ROUND_YIELD = 0.15

/** A well as a ship feels it: its centre in the ship's frame, how far it reaches, its solid core's radius, and its strength (its ramp counted in). */
export interface ShipWell { x: number; y: number; z: number; reach: number; core: number; strength: number }

/** What a flight past wells carries from step to step. */
export interface WellRide {
  /** The speed the wells have lent, gibsons a second. */
  lent: number
  /** The turn still to come from a close pass: about this, by its length in radians. */
  round: V3
  /** What the bend round a core turns about now, a unit vector: zero with none. */
  bend: V3
  /** How fast it is being turned now, radians a second about each axis. */
  rate: V3
}
export const newRide = (): WellRide => ({ lent: 0, round: new Float64Array(3), bend: new Float64Array(3), rate: new Float64Array(3) })
/** Nothing lent and nothing to come: on sitting down, and wherever a flight is cut off. */
export function endRide(r: WellRide): void { r.lent = 0; r.round.fill(0); r.bend.fill(0); r.rate.fill(0) }

/** What the ship is and asks for. */
export interface WellAsk {
  /** The way the nose points, and the ship's up: unit vectors, square to each other. */
  nose: V3
  up: V3
  /** The forward speed the throttle asks for, gibsons a second: 0 or less, and the wells do nothing. */
  asked: number
  /** Its slowest throttle step, its afterburner's speed, and how fast it brakes. */
  low: number
  burn: number
  decel: number
  /** How far the pilot turned the nose since the last step, radians. */
  steered?: number
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a: V3): number => Math.sqrt(dot(a, a))
/** `out` = a x b. Never one of its own arguments. */
function cross(a: V3, b: V3, out: V3): void {
  out[0] = a[1] * b[2] - a[2] * b[1]
  out[1] = a[2] * b[0] - a[0] * b[2]
  out[2] = a[0] * b[1] - a[1] * b[0]
}

/** The pull of one well `d` from its centre, gibsons a second per second: WALK's falloff, the ship's strength. */
export function pullOf(w: Pick<ShipWell, 'reach' | 'core' | 'strength'>, d: number): number {
  if (!(d < w.reach) || !(w.core > 0)) return 0
  const fall = d <= w.core ? 1 : (w.reach - d) / (w.reach - w.core)
  return WELL_G * PULL_SHARE * Math.pow(1 / Math.max(1, w.core), PULL_SCALE) * Math.max(0, w.strength) * fall
}

/** All the wells' pull on a ship at `p`, written into `out`. */
export function pullAt(p: V3, wells: readonly ShipWell[], out: V3): void {
  let x = 0, y = 0, z = 0
  for (let i = 0; i < wells.length; i++) {
    const w = wells[i]
    const vx = w.x - p[0], vy = w.y - p[1], vz = w.z - p[2]
    const d = Math.sqrt(vx * vx + vy * vy + vz * vz)
    if (!(d > 1e-9)) continue
    const a = pullOf(w, d) / d
    x += vx * a; y += vy * a; z += vz * a
  }
  const n = Math.sqrt(x * x + y * y + z * z)
  const k = n > PULL_MOST ? PULL_MOST / n : 1
  out[0] = x * k; out[1] = y * k; out[2] = z * k
}

/** How far off what pulls a ship at `p` is: the wells' distances, each counted by how hard it pulls. Infinity with none. */
function pullFrom(p: V3, wells: readonly ShipWell[]): number {
  let sum = 0, at = 0
  for (let i = 0; i < wells.length; i++) {
    const w = wells[i]
    const vx = w.x - p[0], vy = w.y - p[1], vz = w.z - p[2]
    const d = Math.sqrt(vx * vx + vy * vy + vz * vz), a = pullOf(w, d)
    sum += a; at += a * d
  }
  return sum > 0 ? at / sum : Infinity
}

const g = new Float64Array(3)
const axis = new Float64Array(3)
const way = new Float64Array(3)
const off = new Float64Array(3)
/** The second core in the way, from the ship. */
const also = new Float64Array(3)
const skim = new Float64Array(3)
const toward = new Float64Array(3)
const turned = new Float64Array(3)
/** How close a pass is: 1 at the core, 0 from the span out. */
const close = (t: number): number => (t <= 0 ? 1 : t >= 1 ? 0 : (1 - t) * (1 - t))
const smooth = (t: number): number => { const c = t < 0 ? 0 : t > 1 ? 1 : t; return c * c * (3 - 2 * c) }

/** The turn from `way` to straight away from `off`'s foot, as a unit axis into `axis`; dead straight at it any way is as short, and the nose goes up. */
function awayFrom(up: V3): void {
  cross(way, off, axis)
  let n = len(axis)
  if (n < 1e-6 * (len(off) + 1)) { cross(way, up, axis); n = len(axis) }
  const k = n > 1e-9 ? 1 / n : 0
  for (let c = 0; c < 3; c++) axis[c] *= k
}

/** `turn`, what the step asks, taken up and let go over TURN_EASE_S, the share of it that is a bend `round` a core taken up over TURN_IN_S; which it was: the exact share of a steady turn in `dt`, whatever the frames. */
function ease(rate: V3, turn: V3, dt: number, round = 0): number {
  if (!(dt > 0)) return TURN_EASE_S
  if (!Number.isFinite(rate[0] + rate[1] + rate[2])) rate.fill(0)
  const tau = len(turn) / dt > len(rate) ? TURN_EASE_S + (TURN_IN_S - TURN_EASE_S) * round : TURN_EASE_S
  const k = Math.exp(-dt / tau), run = tau * (1 - k)
  for (let c = 0; c < 3; c++) {
    const want = turn[c] / dt
    turn[c] = want * dt + (rate[c] - want) * run
    rate[c] = want + (rate[c] - want) * k
  }
  return tau
}

/** `axis` from the bend's last one, `was`, by SKIM_SIDE at most, round the way the ship goes; kept in `was`. */
function sideways(was: V3, up: V3, dt: number): void {
  // As it was, square to the way now.
  const along = dot(was, way)
  for (let c = 0; c < 3; c++) was[c] -= way[c] * along
  const n = len(was)
  if (n > 1e-3 && len(axis) > 0.5) {
    for (let c = 0; c < 3; c++) was[c] /= n
    cross(was, axis, turned)
    const by = Math.atan2(dot(turned, way), dot(was, axis))
    const most = SKIM_SIDE * dt
    if (Math.abs(by) > most) {
      // From one side right to the other: over the top.
      cross(way, up, turned)
      const over = Math.abs(by) > 2.6 && len(turned) > 1e-3
      cross(was, turned, axis)
      const s = over ? Math.sign(dot(axis, way)) || 1 : Math.sign(by)
      for (let c = 0; c < 3; c++) turned[c] = way[c] * most * s
      axis.set(was)
      turnBy(turned, axis)
    }
  }
  was.set(axis)
}

/**
 * How the wells turn the ship in `dt` seconds, at `p` and going `v`: a turn about `turn`, by its length in radians
 * (turnBy), for the nose, the up and `v` alike. Zero when nothing turns it. What is still to come is kept in `ride`.
 */
export function swing(ride: WellRide, p: V3, v: V3, wells: readonly ShipWell[], ask: WellAsk, dt: number, turn: V3): void {
  turn[0] = turn[1] = turn[2] = 0
  const fwd = dot(v, ask.nose)
  if (!(ask.asked > 0) || !(fwd > 0)) { ride.round.fill(0); ride.bend.fill(0); ease(ride.rate, turn, dt); return }
  if (!(dt > 0)) return
  if (ask.steered) { const k = Math.exp(-Math.abs(ask.steered) / ROUND_YIELD); for (let c = 0; c < 3; c++) ride.round[c] *= k }
  // The pull across the nose, as a free fall at this speed would bend. Under the slowest throttle step, less and less.
  pullAt(p, wells, g)
  cross(ask.nose, g, toward)
  const across = len(toward)
  const slow = Math.max(fwd, ask.low)
  // An empty tank's crawl, under the slowest step, is turned and comes round less: a slow hand always wins, so there is
  // always a way out.
  const full = Math.min(1, ask.asked / ask.low) ** 2
  const speed = len(v)
  const burning = ask.asked >= ask.burn
  // Infinitely far: nothing pulls it here, and only what is left of a pass still turns it.
  const from = burning ? pullFrom(p, wells) : Infinity
  const bend = from < Infinity ? Math.min(TURN_MAX, (BURN_HOLD * speed) / Math.max(1e-9, from)) : TURN_MAX
  const fall = across > 1e-9 ? (full * Math.min(bend, (across * fwd) / (slow * slow))) / across : 0
  // Rounding a core: the one that needs the sharpest turn.
  let need = 0
  let next = 0
  // Past every core near it, and how sharply it may come round.
  let past = 1
  let hold = bend
  for (let c = 0; c < 3; c++) way[c] = v[c] / speed
  for (let i = 0; i < wells.length; i++) {
    const w = wells[i]
    const rx = p[0] - w.x, ry = p[1] - w.y, rz = p[2] - w.z
    const d = Math.sqrt(rx * rx + ry * ry + rz * rz)
    if (!(d < w.reach) || !(w.strength > 0)) continue
    const out = d > 1e-9 ? (way[0] * rx + way[1] * ry + way[2] * rz) / d : 0
    const min = w.core + HULL
    const span = ROUND_SPAN * (w.reach - w.core)
    if (d < min + span) {
      past = Math.min(past, smooth(out / 0.3))
      hold = Math.min(hold, (ROUND_HOLD * speed) / Math.max(d, min))
    }
    if (out >= 0) continue
    // Falling closer: the nearer, the more it will come round. Only ever by how much nearer, so a circle gathers none.
    const closer = -out * speed * dt
    const was = close((d - min) / span), now = close((d - closer - min) / span)
    if (now > was) {
      const most = full * Math.min(ROUND_MOST, (ROUND_FEED * w.strength) / (Math.max(speed, ask.low) ** 2))
      off[0] = rx; off[1] = ry; off[2] = rz
      awayFrom(ask.up)
      for (let c = 0; c < 3; c++) ride.round[c] -= axis[c] * most * (now - was)
    }
  }
  let clear = 1
  let hair = 1
  off[0] = off[1] = off[2] = 0
  for (let i = 0; i < wells.length; i++) {
    const w = wells[i]
    const rx = p[0] - w.x, ry = p[1] - w.y, rz = p[2] - w.z
    const d = Math.sqrt(rx * rx + ry * ry + rz * rz)
    if (!(d < w.reach) || !(w.strength > 0)) continue
    const out = d > 1e-9 ? (way[0] * rx + way[1] * ry + way[2] * rz) / d : 0
    if (out >= 0) continue
    const min = w.core + HULL
    // How near the centre a straight course would pass. The circle that leaves this course and just touches the
    // sphere `min` has the radius (d^2 - min^2) / (2 (min - miss)): held from here, it is one smooth bend.
    const miss = d * Math.sqrt(Math.max(0, 1 - out * out))
    // A course that only just clears it is let go by the pull, or it would be drawn in and then thrown aside.
    clear = Math.min(clear, smooth((miss - min) / (GRAZE * min)))
    if (miss >= min) continue
    const bend = d > min ? (2 * speed * (min - miss)) / (d * d - min * min) : Infinity
    if (bend > need) {
      next = need; also.set(off)
      need = bend
      // Begun as near the core as dead centre would be, however little it would clip it: left late, a hair takes a wrench.
      hair = Math.max(1e-6, 1 - (miss / min) ** 2)
      off[0] = rx; off[1] = ry; off[2] = rz
    } else if (bend > next) {
      next = bend
      also[0] = rx; also[1] = ry; also[2] = rz
    }
  }
  const share = smooth((need / hair - SKIM_FROM) / (SKIM_FULL - SKIM_FROM))
  skim[0] = skim[1] = skim[2] = 0
  if (share > 0) {
    // Two cores in the way at once (they overlap, or nearly): each would turn it into the other, so it goes over the
    // crease between them, square to the line from one to the other, on the side it is on already.
    if (next > SKIM_FROM) {
      for (let c = 0; c < 3; c++) also[c] -= off[c]
      cross(way, also, axis)
      const m = len(axis)
      if (m > 1e-6) {
        const side = dot(axis, off)
        const s = (Math.abs(side) > 1e-6 * m ? side : dot(axis, ask.up)) < 0 ? -1 : 1
        for (let c = 0; c < 3; c++) off[c] = (axis[c] / m) * s
      }
    }
    awayFrom(ask.up)
    sideways(ride.bend, ask.up, dt)
    const k = share * Math.min(SKIM_MAX, need) * dt
    for (let c = 0; c < 3; c++) skim[c] = axis[c] * k
  }
  else ride.bend.fill(0)
  // What it swerved is turned back too, once past.
  const left0 = ride.round
  for (let c = 0; c < 3; c++) left0[c] -= skim[c] * full
  const left = len(left0)
  // On the afterburner less, or many wells on one spot would turn it back once it is out.
  const owed = burning ? ROUND_MOST : ROUND_OWED
  if (left > owed) for (let c = 0; c < 3; c++) left0[c] *= owed / left
  // With the pull's own turn, never sharper than the circle it is on.
  const come = left > 1e-9 && past > 0 ? (past * Math.min(Math.max(0, hold - across * fall) * dt, left * (1 - Math.exp(-dt / ROUND_EASE_S)))) / left : 0
  for (let c = 0; c < 3; c++) {
    turn[c] = toward[c] * fall * Math.min(clear, 1 - share) * dt + skim[c] + left0[c] * come
    left0[c] -= left0[c] * come
  }
  if (!Number.isFinite(turn[0] + turn[1] + turn[2])) { turn[0] = turn[1] = turn[2] = 0; left0.fill(0) }
  // Let go slower than it is taken up, a bend runs on a little: that is paid back as the rest of the swerve is.
  way.set(ride.rate)
  const early = TURN_EASE_S - ease(ride.rate, turn, dt, share)
  for (let c = 0; c < 3; c++) left0[c] -= (ride.rate[c] - way[c]) * early * full
}

/** Turn `a` about `turn` by its length, in place. */
export function turnBy(turn: V3, a: V3): void {
  const th = len(turn)
  if (!(th > 1e-12)) return
  const x = turn[0] / th, y = turn[1] / th, z = turn[2] / th
  const cs = Math.cos(th), sn = Math.sin(th)
  const along = (x * a[0] + y * a[1] + z * a[2]) * (1 - cs)
  const ax = a[0], ay = a[1], az = a[2]
  a[0] = ax * cs + (y * az - z * ay) * sn + x * along
  a[1] = ay * cs + (z * ax - x * az) * sn + y * along
  a[2] = az * cs + (x * ay - y * ax) * sn + z * along
}

/**
 * What the wells have lent after `dt` seconds more, into `ride.lent`: asked before the step's turn, or a steady circle
 * would read as a slight fall. The ship's speed forward is then what the throttle asks plus this, reached by its own
 * engine's push and brakes as any change of throttle is, so nothing jumps.
 */
export function lend(ride: WellRide, p: V3, v: V3, wells: readonly ShipWell[], ask: WellAsk, dt: number): void {
  if (!Number.isFinite(ride.lent) || ride.lent < 0) ride.lent = 0
  if (!(dt > 0)) return
  if (!(ask.asked > 0)) { ride.lent = Math.max(0, ride.lent - ask.decel * dt); return }
  pullAt(p, wells, g)
  const fwd = dot(v, ask.nose)
  const fall = Math.max(0, dot(g, ask.nose)) * Math.min(1, Math.max(0, fwd) / ask.low)
  const keep = Math.exp(-dt / LENT_FADE_S)
  ride.lent = Math.min(LENT_SHARE * ask.burn, ride.lent * keep + LENT_FEED * fall * LENT_FADE_S * (1 - keep))
}

/**
 * No ship goes into a core: the point `p` is held HULL above every one, and the part of `v` toward it slows as it
 * nears, so it is set down and not stopped. True when it is at one. A course `swing` is bending round a core is
 * inside this and never slowed.
 */
export function land(p: V3, v: V3, wells: readonly ShipWell[], ask: Pick<WellAsk, 'decel'>): boolean {
  let held = 0
  const speed = len(v)
  // Out of one core can be into another: round again until it is in none, or a few times (a pocket between many).
  for (let i = 0, left = wells.length * 8; i < wells.length && left > 0; i++, left--) {
    const w = wells[i]
    if (!(w.strength > 0)) continue
    const min = w.core + HULL
    let rx = p[0] - w.x, ry = p[1] - w.y, rz = p[2] - w.z
    let d = Math.sqrt(rx * rx + ry * ry + rz * rz)
    if (d > w.reach) continue
    if (d > 1e-9) { rx /= d; ry /= d; rz /= d } else { rx = 0; ry = 1; rz = 0; d = 0 }
    const inward = -(v[0] * rx + v[1] * ry + v[2] * rz)
    // The brakes, or what the bend itself needs at this speed where that is more.
    const brake = Math.max(ask.decel, 1.25 * speed * (SKIM_MAX + speed / min))
    const most = Math.sqrt(2 * brake * Math.max(0, d - min))
    if (inward > most) {
      const k = inward - most
      v[0] += rx * k; v[1] += ry * k; v[2] += rz * k
    }
    if (d >= min - 1e-9) continue
    p[0] = w.x + rx * min; p[1] = w.y + ry * min; p[2] = w.z + rz * min
    held++
    if (wells.length > 1) i = -1
  }
  return held > 0
}

/** A ship nobody has touched for this long stops by itself (owner, RULED 2026-12-22): a forgotten circle would sign moves all night. */
export const UNTOUCHED_STOP_S = 600
