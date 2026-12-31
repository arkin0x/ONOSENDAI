/**
 * orbit.ts - parking a ship round a gravity well (owner, RULED 2026-12-31; onosendai/orbits-2026-12-31/RULES.md, whose
 * "OWNER RULINGS" override its body). Plain numbers: gibsons, seconds, radians, vectors in one frame that does not move.
 * Wired into fluid WALK by store/shipOrbit.ts, behind `?orbits=1` (orbitSwitch.ts). Nothing here is protocol: an orbit
 * is WALK's moves, as any flight is.
 *
 * | What | Rule |
 * |---|---|
 * | ring radius | the top of the most build layers that size can ever hold (DECK-0014 without its one-shell cut) + ORBIT_CLEAR, rounded up (ruling 1) |
 * | the tube | half-width an eighth of the ring, 3 to 16; one triangle every tube-width round it, at least 24 |
 * | when it shows | lowest gear, within tubeShowAt of the centre (R + the larger of 3R and ORBIT_SEEN_MIN), kept until tubeHideAt (a quarter further); one tube, the ring you are nearest |
 * | its plane | through the core's centre and your velocity, eased; within ORBIT_ALIGN of dead centre it stays as it was |
 * | held | inside the tube with the nose within ORBIT_NOSE of the lane: eased onto the exact circle over ORBIT_SETTLE_S |
 * | pace | at most ORBIT_TURN_MAX (3 degrees a second, a lap of 2 minutes or more), never faster than the lowest gear (ruling 2) |
 * | the circle | fixed steps of ORBIT_STEP_S, the point worked out from the angle: no drift over any number of laps, whatever the frame rate |
 * | the ship's turn | belly to the core, nose along the lane; the player may turn it and it stays turned; ORBIT_IDLE_S with no turn and it goes back home over ORBIT_HOME_S (ruling 3) |
 */

import { Matrix4, Quaternion, Vector3 } from 'three'

/** Three numbers written in place: x, y, z. */
export type V3 = Float64Array

/**
 * EVERY TUNABLE NUMBER, in one table. Speeds in gibsons a second, times in seconds.
 *
 * | Name | Value | What it changes |
 * |---|---|---|
 * | ORBIT_CLEAR | 12 | how far the ring is above the tallest build: the longest ship's length (the Brawler's) |
 * | ORBIT_TURN_MAX | 3 degrees a second | the calm pace's limit |
 * | ORBIT_ALIGN | 5 degrees | aimed this close to dead centre, the plane stays as it was |
 * | ORBIT_NOSE | 35 degrees | how far off the lane the nose may be and still be held |
 * | ORBIT_SETTLE_S | 1.5 | the ease onto the exact circle (at least), the nose onto the lane and the belly to the core |
 * | ORBIT_SETTLE_MOST | 4 gibsons a second | the fastest the ease onto the circle moves the ship across the tube: caught at a wide tube's edge, it takes longer |
 * | ORBIT_PACE_S | 2 | the ease from the speed you came in at to the pace |
 * | ORBIT_PLANE_TAU_S | 0.35 | how quickly the plane follows your heading before you are held |
 * | ORBIT_FADE_S | 0.5 | how fast a held tube's flash and an old fade run (kept for the lock) |
 * | ORBIT_FADE_IN_S, ORBIT_FADE_OUT_S | 1, 1.5 | the tube's fade in and out (drawn eased: never a pop) |
 * | ORBIT_SEEN_MIN | 64 gibsons | the least the tube shows beyond its ring, so a small well's is seen from well out |
 * | ORBIT_HIDE_MUL | 1.25 | it hides only this much further out than it shows (no flicker at the edge) |
 * | ORBIT_BEEP_SLOW_S, ORBIT_BEEP_FAST_S | 1.6, 0.2 | the guidance beep's gap: slowest where the tube first shows, fastest at the tube's edge and inside it |
 * | ORBIT_IDLE_S | 300 | a ship turned by the player stays turned this long after the last turn (ruling 3) |
 * | ORBIT_HOME_S | 600 | then goes back to belly down, nose along the lane over this long, a straight lerp (ruling 3) |
 * | ORBIT_STEP_S | 1/120 | the circle's fixed step |
 * | ORBIT_ROLL_S | 1 | leaving, the ship rolls level about its nose over this long |
 * | ORBIT_RECATCH_S | 1 | pushed out across the tube on the thrusters, held again this long after, the moment it is back in the tube (no need to fly away first) |
 * | ORBIT_SLIP | 1 gibson | a wall that holds the ship this far off its circle ends the orbit there |
 * | ORBIT_CATCH | 4 | how much faster than the pace a ship held back a moment (a crossing waiting) may catch up |
 * | PARK_BRAKE | 1 gibson/s/s | how gently a parked ship pulled by a well settles into the tube or onto the surface (ruling 6) |
 */
export const ORBIT_CLEAR = 12
export const ORBIT_TURN_MAX = (3 * Math.PI) / 180
export const ORBIT_ALIGN = (5 * Math.PI) / 180
export const ORBIT_NOSE = (35 * Math.PI) / 180
export const ORBIT_SETTLE_S = 1.5
export const ORBIT_SETTLE_MOST = 4
export const ORBIT_PACE_S = 2
export const ORBIT_PLANE_TAU_S = 0.35
export const ORBIT_FADE_S = 0.5
export const ORBIT_FADE_IN_S = 1
export const ORBIT_FADE_OUT_S = 1.5
export const ORBIT_SEEN_MIN = 64
export const ORBIT_HIDE_MUL = 1.25
export const ORBIT_BEEP_SLOW_S = 1.6
export const ORBIT_BEEP_FAST_S = 0.2
export const ORBIT_IDLE_S = 300
export const ORBIT_HOME_S = 600
export const ORBIT_STEP_S = 1 / 120
export const ORBIT_ROLL_S = 1
/** Pushed out across the tube on the thrusters, a ship is held again this many seconds after, as soon as it is back in it. */
export const ORBIT_RECATCH_S = 1
export const ORBIT_SLIP = 1
export const ORBIT_CATCH = 4
export const PARK_BRAKE = 1

// ---------------------------------------------------------------------------
// Sizes (DECK-0014 §3.2, without the one-shell cut of 32 layers: a second shell can never cut the orbit later).

/** The most build layers a well of core radius `r` can ever hold: min(max(8, floor(r / 4)), 2r). */
export function layersEver(r: number): number {
  return Math.min(Math.max(8, Math.floor(r / 4)), 2 * r)
}

/** A build cell's height on a well of core radius `r`, gibsons (DECK-0014 §3.2 h = r x Δ, Δ = (π / 2) / N). */
export function cellHeight(r: number): number {
  const N = r < 16 ? 2 * r : 32 * Math.max(1, Math.floor((3 * r + 32) / 64))
  return r * (Math.PI / 2 / N)
}

/** The top of the most layers it can ever hold, gibsons from the centre. */
export function buildTop(r: number): number {
  return r + layersEver(r) * cellHeight(r)
}

/** The ring's radius for a well of core radius `r`, a whole gibson (ruling 1): 15 for 1 core, 93 for 64, 336 for 256. */
export function ringRadius(r: number): number {
  return Math.ceil(buildTop(r) + ORBIT_CLEAR - 1e-9)
}

/** The tube's half-width round a ring of radius `R`. */
export function tubeHalfWidth(R: number): number {
  return Math.min(16, Math.max(3, R / 8))
}

/** How many triangles stand round a ring of radius `R`: one every tube-width, at least 24. */
export function triangleCount(R: number): number {
  return Math.max(24, Math.round((2 * Math.PI * R) / (2 * tubeHalfWidth(R))))
}

/**
 * How far from the centre of a well of core radius `r` its tube starts to show: its ring and then the larger of three
 * ring radii and ORBIT_SEEN_MIN (owner, 2026-12-31: "we need a wider area where it's visible"). 1 core: 79; 8: 108;
 * 64: 372; 256: 1344.
 */
export function tubeShowAt(r: number): number {
  const R = ringRadius(r)
  return R + Math.max(3 * R, ORBIT_SEEN_MIN)
}

/** How far out a tube that shows keeps showing: ORBIT_HIDE_MUL times tubeShowAt, so its edge never flickers. */
export const tubeHideAt = (r: number): number => ORBIT_HIDE_MUL * tubeShowAt(r)

/**
 * The guidance beep's gap, seconds, `edge` gibsons outside the tube's edge (0 at it or inside) for a well of core radius
 * `r`: ORBIT_BEEP_SLOW_S where the tube first shows, quickening to ORBIT_BEEP_FAST_S at the edge.
 */
export function beepGap(edge: number, r: number): number {
  const R = ringRadius(r)
  const far = Math.max(1, tubeShowAt(r) - R - tubeHalfWidth(R))
  const near = 1 - Math.min(1, Math.max(0, edge) / far)
  return ORBIT_BEEP_SLOW_S + (ORBIT_BEEP_FAST_S - ORBIT_BEEP_SLOW_S) * near * Math.sqrt(near)
}

/** The pace round a ring of radius `R` for a ship whose lowest gear is `low`: never faster than 3 degrees a second. */
export function orbitPace(R: number, low: number): number {
  return Math.min(low, ORBIT_TURN_MAX * R)
}

/** A lap's length, seconds. */
export function lapSeconds(R: number, low: number): number {
  return (2 * Math.PI * R) / orbitPace(R, low)
}

// ---------------------------------------------------------------------------
// The ring in space.

const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a: ArrayLike<number>): number => Math.sqrt(dot(a, a))
function cross(a: ArrayLike<number>, b: ArrayLike<number>, out: V3): V3 {
  const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0]
  out[0] = x; out[1] = y; out[2] = z
  return out
}
function unit(a: V3): boolean {
  const n = len(a)
  if (!(n > 1e-12)) return false
  a[0] /= n; a[1] /= n; a[2] /= n
  return true
}

/** How far the point `q` (from the core's centre) is from the ring of radius `R` whose plane's normal is the unit `n`. */
export function distanceToRing(q: ArrayLike<number>, n: ArrayLike<number>, R: number): number {
  const h = dot(q, n)
  const rho = Math.sqrt(Math.max(0, dot(q, q) - h * h))
  return Math.hypot(rho - R, h)
}

/**
 * Whether the ring of radius `R` round `c` (a placed well's centre in its room, gibsons from the room's low corner, 0 to
 * 4,096) with normal `n` stays inside the room: a placed well pulls only inside its own room.
 */
export function ringInRoom(c: ArrayLike<number>, n: ArrayLike<number>, R: number, room = 4096): boolean {
  for (let a = 0; a < 3; a++) {
    const e = R * Math.sqrt(Math.max(0, 1 - n[a] * n[a]))
    if (c[a] - e < 0 || c[a] + e > room) return false
  }
  return true
}

const tmp = new Float64Array(3)
/**
 * The plane of the ring for a ship at `rel` (from the core's centre) going `v`: its normal into `out`, the way the path
 * already bends round the core (rel x v, so the ship circles with it). False, and nothing written, aimed within
 * ORBIT_ALIGN of dead centre (or away from it), or with no speed: there the plane stays as it was.
 */
export function planeNormal(rel: ArrayLike<number>, v: ArrayLike<number>, out: V3): boolean {
  const r = len(rel), s = len(v)
  if (!(r > 1e-9) || !(s > 1e-9)) return false
  cross(rel, v, tmp)
  // sin of the angle between the path and the line through the centre.
  if (len(tmp) / (r * s) < Math.sin(ORBIT_ALIGN)) return false
  out.set(tmp)
  return unit(out)
}

/** `n` turned toward the unit `to` by the share an ease of `tau` seconds takes in `dt`, in place (unit). */
export function easeNormal(n: V3, to: ArrayLike<number>, dt: number, tau: number): void {
  const k = tau > 0 ? 1 - Math.exp(-Math.max(0, dt) / tau) : 1
  const c = Math.max(-1, Math.min(1, dot(n, to)))
  if (c > 1 - 1e-12) { n[0] = to[0]; n[1] = to[1]; n[2] = to[2]; return }
  const th = Math.acos(c)
  // Along the great circle; half way round any way square to n.
  let ox = to[0] - n[0] * c, oy = to[1] - n[1] * c, oz = to[2] - n[2] * c
  let ol = Math.hypot(ox, oy, oz)
  if (ol < 1e-9) {
    ox = Math.abs(n[0]) < 0.9 ? 1 : 0; oy = ox === 1 ? 0 : 1; oz = 0
    const d = ox * n[0] + oy * n[1]
    ox -= n[0] * d; oy -= n[1] * d; oz -= n[2] * d
    ol = Math.hypot(ox, oy, oz)
  }
  const a = th * k, cs = Math.cos(a), sn = Math.sin(a) / ol
  n[0] = n[0] * cs + ox * sn; n[1] = n[1] * cs + oy * sn; n[2] = n[2] * cs + oz * sn
  unit(n)
}

/**
 * The ring's frame for normal `n`: `e1` in its plane (kept as near as can be to what it was, so the ring's drawing does
 * not spin as the plane eases) and `e2 = n x e1`, both in place.
 */
export function ringFrame(n: ArrayLike<number>, e1: V3, e2: V3): void {
  let d = dot(e1, n)
  e1[0] -= n[0] * d; e1[1] -= n[1] * d; e1[2] -= n[2] * d
  if (!unit(e1)) {
    e1[0] = Math.abs(n[0]) < 0.9 ? 1 : 0; e1[1] = e1[0] === 1 ? 0 : 1; e1[2] = 0
    d = dot(e1, n)
    e1[0] -= n[0] * d; e1[1] -= n[1] * d; e1[2] -= n[2] * d
    unit(e1)
  }
  cross(n, e1, e2)
}

/** The point `q`'s angle round the ring's frame (e1 toward e2). */
export const angleIn = (q: ArrayLike<number>, e1: ArrayLike<number>, e2: ArrayLike<number>): number => Math.atan2(dot(q, e2), dot(q, e1))

/** The lane's way at angle `th` (the way round, e1 toward e2), into `out`. */
export function laneAt(th: number, e1: ArrayLike<number>, e2: ArrayLike<number>, out: V3): V3 {
  const c = Math.cos(th), s = Math.sin(th)
  out[0] = -s * e1[0] + c * e2[0]; out[1] = -s * e1[1] + c * e2[1]; out[2] = -s * e1[2] + c * e2[2]
  return out
}

/** The angle between the unit `nose` and the lane at the point `q`, radians. */
export function noseOffLane(q: ArrayLike<number>, e1: ArrayLike<number>, e2: ArrayLike<number>, nose: ArrayLike<number>): number {
  laneAt(angleIn(q, e1, e2), e1, e2, tmp)
  return Math.acos(Math.max(-1, Math.min(1, dot(tmp, nose))))
}

/** Whether a ship at `q` (from the centre) with the unit `nose` is held by the tube of `R` and half-width `w` in the frame e1, e2, n. */
export function catches(q: ArrayLike<number>, n: ArrayLike<number>, e1: ArrayLike<number>, e2: ArrayLike<number>, R: number, w: number, nose: ArrayLike<number>): boolean {
  return distanceToRing(q, n, R) <= w && noseOffLane(q, e1, e2, nose) <= ORBIT_NOSE
}

// ---------------------------------------------------------------------------
// Held: the circle, in fixed steps.

const smooth01 = (t: number): number => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u) }

/** An orbit held: all it carries from step to step. */
export interface OrbitHold {
  R: number
  w: number
  /** The pace, and the speed it came in at (eased from one to the other over ORBIT_PACE_S). */
  pace: number
  v0: number
  /** The ring's frame: fixed in the world's axes once held (never turned with a wild well's own orbit). */
  n: V3
  e1: V3
  e2: V3
  /** The angle round it as of the last whole step, and the seconds held as of then. */
  theta: number
  t: number
  /** What is left of a step, seconds. */
  acc: number
  /** How long the ease onto the circle takes: ORBIT_SETTLE_S, longer for a catch far off it (ORBIT_SETTLE_MOST). */
  settleS: number
  /** Where the ship was off the exact circle as it was caught: eased away over settleS. */
  settle: V3
  /** The side and vertical thrusters' push across the tube: out along the ring's radius, and along n, gibsons. */
  offR: number
  offN: number
}

export function newHold(): OrbitHold {
  return { R: 0, w: 0, pace: 0, v0: 0, n: new Float64Array(3), e1: new Float64Array(3), e2: new Float64Array(3), theta: 0, t: 0, acc: 0, settleS: ORBIT_SETTLE_S, settle: new Float64Array(3), offR: 0, offN: 0 }
}

/** Hold a ship at `q` (from the centre) going `v0` round the ring of `R` in the frame `n`, `e1`, at `pace`. */
export function startHold(h: OrbitHold, q: ArrayLike<number>, n: ArrayLike<number>, e1: ArrayLike<number>, R: number, pace: number, v0: number): void {
  h.R = R
  h.w = tubeHalfWidth(R)
  h.pace = pace
  h.v0 = Math.max(0, v0)
  h.n.set(n as Float64Array)
  h.e1.set(e1 as Float64Array)
  ringFrame(h.n, h.e1, h.e2)
  h.theta = angleIn(q, h.e1, h.e2)
  h.t = 0
  h.acc = 0
  h.offR = 0
  h.offN = 0
  const c = Math.cos(h.theta), s = Math.sin(h.theta)
  for (let i = 0; i < 3; i++) h.settle[i] = q[i] - R * (c * h.e1[i] + s * h.e2[i])
  // A smooth step's fastest is 1.5 times its average.
  h.settleS = Math.max(ORBIT_SETTLE_S, (1.5 * Math.hypot(h.settle[0], h.settle[1], h.settle[2])) / ORBIT_SETTLE_MOST)
}

/** The speed along the lane at `t` seconds held. */
export function holdSpeedAt(h: OrbitHold, t: number): number {
  return h.v0 + (h.pace - h.v0) * smooth01(t / ORBIT_PACE_S)
}

/** The speed along the lane now. */
export const holdSpeed = (h: OrbitHold): number => holdSpeedAt(h, h.t + h.acc)

/** `dt` seconds more of the circle, in whole steps of ORBIT_STEP_S; what is left over waits for the next. */
export function advanceHold(h: OrbitHold, dt: number): void {
  if (!(dt > 0) || !(h.R > 0)) return
  h.acc += dt
  while (h.acc >= ORBIT_STEP_S) {
    // The step's middle: the pace's ease is integrated as exactly as the circle needs, the same for every frame rate.
    h.theta += (holdSpeedAt(h, h.t + ORBIT_STEP_S / 2) / h.R) * ORBIT_STEP_S
    h.t += ORBIT_STEP_S
    h.acc -= ORBIT_STEP_S
  }
  // Kept within one turn, so a day of laps loses nothing to the angle's size.
  if (h.theta > Math.PI) h.theta -= 2 * Math.PI * Math.floor((h.theta + Math.PI) / (2 * Math.PI))
}

/** The angle now: the last step's, plus the part of a step since. */
export const holdAngle = (h: OrbitHold): number => h.theta + (holdSpeedAt(h, h.t) / Math.max(1e-9, h.R)) * h.acc

/** Where the ship is now, from the centre, into `out`: the exact circle, the settle left, the thrusters' push. */
export function holdPoint(h: OrbitHold, out: V3): V3 {
  const th = holdAngle(h)
  const c = Math.cos(th), s = Math.sin(th)
  const k = 1 - smooth01((h.t + h.acc) / h.settleS)
  const r = h.R + h.offR
  for (let i = 0; i < 3; i++) out[i] = r * (c * h.e1[i] + s * h.e2[i]) + h.n[i] * h.offN + h.settle[i] * k
  return out
}

/** The lane's way now (unit), into `out`. */
export const holdLane = (h: OrbitHold, out: V3): V3 => laneAt(holdAngle(h), h.e1, h.e2, out)

/** Out from the centre now (unit), into `out`. */
export function holdOut(h: OrbitHold, out: V3): V3 {
  const th = holdAngle(h)
  const c = Math.cos(th), s = Math.sin(th)
  for (let i = 0; i < 3; i++) out[i] = c * h.e1[i] + s * h.e2[i]
  return out
}

/** The thrusters push `v` (gibsons a second, any way) for `dt`: its part across the tube moves the ship off the ring. True once past the tube's edge. */
export function pushAcross(h: OrbitHold, v: ArrayLike<number>, dt: number): boolean {
  if (dt > 0) {
    holdOut(h, tmp)
    h.offR += dot(v, tmp) * dt
    h.offN += dot(v, h.n) * dt
  }
  return Math.hypot(h.offR, h.offN) > h.w
}

// ---------------------------------------------------------------------------
// The ship's turn while held (ruling 3). In the lane's own frame (LVLH): x its right, y out from the core (the ship's
// up, belly to the core), z back along the lane (a camera's axes: it looks along -z). The identity is home: belly down,
// nose along the lane. Turning it is the player's; it stays turned; after ORBIT_IDLE_S with no turn it goes home over
// ORBIT_HOME_S.

export interface Attitude {
  /** The turn from home, in the lane's frame. */
  q: Quaternion
  /** Seconds since the player last turned it. */
  idle: number
  /** Where the lerp home started (taken as it starts), or null. */
  from: Quaternion | null
  /** Being eased home as it is caught (ORBIT_SETTLE_S), from `ease`, `easeT` seconds in; null when not. */
  ease: Quaternion | null
  easeT: number
  /** How long that ease takes, seconds: ORBIT_SETTLE_S as it is caught, RIGHT SHIP's own when that asks it. */
  easeS: number
}

export const newAttitude = (): Attitude => ({ q: new Quaternion(), idle: 0, from: null, ease: null, easeT: 0, easeS: ORBIT_SETTLE_S })

const Y = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0)
const qa = new Quaternion(), qb = new Quaternion()

/** Caught facing `q0` (in the lane's frame): eased home over ORBIT_SETTLE_S. */
export function attitudeCaught(a: Attitude, q0: Quaternion): void {
  a.q.copy(q0)
  a.ease = q0.clone()
  a.easeT = 0
  a.easeS = ORBIT_SETTLE_S
  a.idle = 0
  a.from = null
}

/** RIGHT SHIP while held: home now (belly to the core, nose along the lane, where ORBIT_HOME_S would take it), over `s` seconds. */
export function attitudeRight(a: Attitude, s: number): void {
  a.ease = a.q.clone()
  a.easeT = 0
  a.easeS = Math.max(1e-3, s)
  a.idle = 0
  a.from = null
}

/** How far the turn held is from home, radians. */
export const attitudeOff = (a: Attitude): number => 2 * Math.acos(Math.min(1, Math.abs(a.q.w)))

/** The player turns the ship `yaw` radians right and `pitch` radians down, about its own axes; it stays so. */
export function attitudeTurn(a: Attitude, yaw: number, pitch: number): void {
  if (!(Number.isFinite(yaw) && Number.isFinite(pitch)) || (yaw === 0 && pitch === 0)) return
  a.q.multiply(qa.setFromAxisAngle(Y, -yaw)).multiply(qb.setFromAxisAngle(X, -pitch)).normalize()
  a.idle = 0
  a.from = null
  a.ease = null
}

/** `dt` seconds on: the ease as it was caught, or, ORBIT_IDLE_S after the last turn, the lerp home over ORBIT_HOME_S. */
export function attitudeStep(a: Attitude, dt: number): void {
  if (!(dt > 0)) return
  if (a.ease) {
    a.easeT += dt
    const s = smooth01(a.easeT / a.easeS)
    a.q.slerpQuaternions(a.ease, qa.identity(), s)
    if (s >= 1) { a.ease = null; a.q.identity() }
    return
  }
  a.idle += dt
  if (a.idle <= ORBIT_IDLE_S) return
  if (!a.from) a.from = a.q.clone()
  const u = Math.min(1, (a.idle - ORBIT_IDLE_S) / ORBIT_HOME_S)
  a.q.slerpQuaternions(a.from, qa.identity(), u)
}

const vf = new Vector3(), vu = new Vector3(), vr = new Vector3()
const basis = new Matrix4()
/**
 * The ship's nose and up in the world, from its turn `q` in the lane's frame at a point where the lane is `lane` and out
 * from the core is `out` (both unit): into `nose` and `up`.
 */
export function attitudeWorld(q: Quaternion, lane: ArrayLike<number>, out: ArrayLike<number>, nose: V3, up: V3): void {
  // The frame's right, as the screen has it: cyberspace is LEFT-handed (lib/space.ts flipHandedness), so right is
  // up x forward = out x lane (canonical: +Y x +Z = +X, screen-right), never lane x out, which is the screen's left.
  cross(out, lane, tmp)
  const toWorld = (v: Vector3, o: V3): void => {
    for (let i = 0; i < 3; i++) o[i] = v.x * tmp[i] + v.y * out[i] - v.z * lane[i]
  }
  toWorld(vf.set(0, 0, -1).applyQuaternion(q), nose)
  toWorld(vu.set(0, 1, 0).applyQuaternion(q), up)
}

/**
 * The turn in the lane's frame (lane, out) of a ship whose nose and up in the world are `nose` and `up` (unit, square):
 * into `q`. Where it is as it is caught.
 */
export function attitudeFrom(nose: ArrayLike<number>, up: ArrayLike<number>, lane: ArrayLike<number>, out: ArrayLike<number>, q: Quaternion): Quaternion {
  // Right as in attitudeWorld: out x lane (cyberspace is left-handed).
  cross(out, lane, tmp)
  // Each world vector in the lane frame's axes (x right, y out, z back).
  const f = vf.set(dot(nose, tmp), dot(nose, out), -dot(nose, lane))
  const u = vu.set(dot(up, tmp), dot(up, out), -dot(up, lane))
  f.normalize()
  vr.crossVectors(f, u).normalize()
  u.crossVectors(vr, f).normalize()
  return q.setFromRotationMatrix(basis.makeBasis(vr, u, f.negate())).normalize()
}

// ---------------------------------------------------------------------------
// Ruling 6: a well pulls a seated ship parked at zero throttle. It drifts in and settles into the tube, or onto the
// surface when it is already below it.

/**
 * Where a parked ship `d` gibsons from the centre of a well of core radius `r` settles, gibsons from the centre: the
 * ring from above it; where it is, inside the tube's lower half (above the builds' top); else the core's surface, `hull`
 * above it.
 */
export function settleAt(d: number, r: number, hull: number): number {
  const R = ringRadius(r)
  if (d >= R) return R
  // Never in the builds: on the biggest wells the tube's lower edge reaches below their top.
  if (d >= Math.max(R - tubeHalfWidth(R), buildTop(r))) return d
  return r + hull
}

/** The fastest a parked ship drifts in toward where it settles, `gap` gibsons off: gentle at the end (PARK_BRAKE), never faster than `most`. */
export function driftSpeed(gap: number, most: number): number {
  return Math.min(Math.max(0, most), Math.sqrt(2 * PARK_BRAKE * Math.max(0, gap)))
}
