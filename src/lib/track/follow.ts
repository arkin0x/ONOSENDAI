/**
 * follow.ts - a rider on a laid course (TRACK-KIT.md section 7, "two numbers along and across"), as plain numbers: no
 * store, no three, nothing published. Each step moves how far along and how far across on the piece you are on and
 * reads the point and its up from the piece, so a step is never a search and never steps through the road, at any speed.
 *
 * | Part | What |
 * |---|---|
 * | moving | along and across in the piece's own two numbers, by your speed and heading, in substeps of at most 1 g |
 * | your heading | kept against the road's way, carried along the surface as you go (a flat curve drifts you outward unless you steer or the lane holds you), turned by the steering |
 * | the lane | LANE's pull (lib/track/lane.ts) on the top face only: the underside is not the lane's side |
 * | joints | past a piece's end you are on the next one, the same distance across: a hand-over, not a search |
 * | edges | over a thick edge (2 g) you wrap round it onto the underside and ride on, upside down; where a tunnel closes overhead you come out at the other edge |
 * | open ends | off a kicker's lip, a landing's mouth or a blade edge you are in the air: you keep your speed and fall at the walk's gravity until a deck catches you |
 * | JUMP | off the surface, along your up, at the walk's jump speed |
 * | nothing catches you | after a long fall the ride ends (the ride's failsafe: lib/track/ride.ts) |
 * | the speed | toward the throttle's, at the vehicle's own rates; no physics on slopes, as the bike's glide has none |
 */

import type { Course, Placed } from './course'
import { lanePull, laneStrength, railStep, type Rail } from './lane'
import { laneEdges } from './laneData'
import { CourseIndex, edgesMeet, freshSurf, surfAt, type Face, type Over, type V3 } from './surface'
import { edgeL, edgeR } from './pieces'

/** Thinner than this an edge is a blade: you fly off it, never wrap round it (TRACK-KIT section 5). */
export const BLADE_TH = 1.5
/** The walk's gravity, gibsons a second per second (store/walkGravity.ts WALK_GRAVITY). */
export const TRACK_GRAVITY = (8 * 3) / (0.6 * 0.6)
/** The longest substep, gibsons travelled. */
const SUB_G = 1
const SUB_DT = 1 / 120
const railEdges: [number, number] = [0, 0]
/** How quickly the lane turns you toward it at full pull, seconds. */
const LANE_TAU = 0.12

export interface Rider {
  mode: 'road' | 'air'
  piece: number
  s: number
  /** Across: u on the top and the underside, the angle round an edge on a cap. */
  w: number
  face: Face
  /** Your heading off the road's way, radians, positive toward your right. */
  psi: number
  /** How fast, gibsons a second. */
  v: number
  /** In the air: where, how fast which way, and how long. */
  pos: V3
  vel: V3
  airS: number
  /** The piece you left the road from: not caught by it again in your first quarter second in the air (a kicker's own lip). */
  left: number
  /** Where you are drawn: the contact point, your up and your nose (course space). */
  at: V3
  up: V3
  fwd: V3
  /**
   * The chase camera's frame: on the road your up and nose; in the air the up you took off with and your way across it
   * (the flight laid flat on that up), so a jump straight up or a fall never swings the camera under you (owner,
   * 2026-12-30: "jumping in 3rd person puts my camera under the track").
   */
  camUp: V3
  camFwd: V3
  /** How firmly the lane held you at the last step, 0 to 1 (the HUD's lane mark). */
  lane: number
}

export function freshRider(piece = 0, s = 0): Rider {
  return { mode: 'road', piece, s, w: 0, face: 'top', psi: 0, v: 0, pos: [0, 0, 0], vel: [0, 0, 0], airS: 0, left: -1, at: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1], camUp: [0, 1, 0], camFwd: [0, 0, -1], lane: 0 }
}

export interface RideInput {
  /** The speed asked (the throttle, or ACCEL), and how fast to reach it. */
  target: number
  accel: number
  decel: number
  /** The turn asked, radians a second, positive to the right (lib/ships/ground/ride.ts steerRate), and the push it came from (-1 to 1). */
  yawRate: number
  push: number
  /** LANE: whether the vehicle reads lanes (and the player has it on), and the vehicle's strength. */
  laneOn: boolean
  laneStrength: number
  /** The vehicle's top speed, gibsons a second: LANE's speed curve is shares of it (lib/track/lane.ts laneSpeedShare); 128 if not given. */
  top?: number
  /** The vehicle's guard rail on a piece with no lane strength of its own (lib/track/lane.ts railStep); none: no rail. */
  rail?: Rail
  /** JUMP pressed this frame: the launch speed off the surface. */
  jump: number
}

/** What a step met: a lap line crossed (forward or back), a landing, a launch, a fall with nothing under it. */
export type RideEvent =
  | { kind: 'line'; piece: number; line: 'start' | 'check'; forward: boolean; at: number }
  | { kind: 'land'; piece: number; at: number }
  | { kind: 'air'; at: number }
  | { kind: 'lost'; at: number }

const S1 = freshSurf(), S2 = freshSurf(), S3 = freshSurf(), S4 = freshSurf(), S5 = freshSurf()
const v3 = (): V3 => [0, 0, 0]
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
function cross(a: V3, b: V3, o: V3): V3 { const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0]; o[0] = x; o[1] = y; o[2] = z; return o }
function unit(a: V3): V3 { const l = Math.hypot(a[0], a[1], a[2]) || 1; a[0] /= l; a[1] /= l; a[2] /= l; return a }
const Sv = v3(), Wv = v3(), ts = v3(), rs = v3(), hd = v3(), tmp = v3()

/** The rider's frame on the road now: the point and up into `at`/`up`, the way along (unit) and your right into ts, rs. Returns |dP/ds|. */
function basis(pl: Placed, r: Rider): number {
  const h = 0.25
  const s0 = Math.max(0, Math.min(pl.L, r.s))
  const a = Math.max(0, s0 - h), b = Math.min(pl.L, s0 + h)
  surfAt(pl, r.face, s0, r.w, S1)
  surfAt(pl, r.face, a, r.w, S2)
  surfAt(pl, r.face, b, r.w, S3)
  for (let k = 0; k < 3; k++) { r.at[k] = S1.p[k]; r.up[k] = S1.n[k]; Sv[k] = (S3.p[k] - S2.p[k]) / (b - a) }
  const gs = Math.hypot(Sv[0], Sv[1], Sv[2]) || 1
  // The way along, laid in the surface; your right is along x up.
  const along = dot(Sv, r.up)
  for (let k = 0; k < 3; k++) ts[k] = Sv[k] - r.up[k] * along
  unit(ts)
  cross(ts, r.up, rs)
  unit(rs)
  return gs
}

/** The across derivative of the surface at the rider (dP/dw). */
function acrossDerivative(pl: Placed, r: Rider): void {
  const h = r.face === 'capL' || r.face === 'capR' ? 0.05 : 0.25
  surfAt(pl, r.face, r.s, r.w - h, S4)
  surfAt(pl, r.face, r.s, r.w + h, S5)
  for (let k = 0; k < 3; k++) Wv[k] = (S5.p[k] - S4.p[k]) / (2 * h)
}

/** The heading as a direction in the world from psi and the frame (into hd). */
function headingVec(r: Rider): V3 {
  const c = Math.cos(r.psi), s = Math.sin(r.psi)
  for (let k = 0; k < 3; k++) hd[k] = ts[k] * c + rs[k] * s
  return unit(hd)
}

/** Into the air from where you are, at your heading and speed, plus `launch` along your up. */
function takeOff(r: Rider, launch: number): void {
  headingVec(r)
  for (let k = 0; k < 3; k++) { r.camUp[k] = r.up[k]; r.camFwd[k] = hd[k] }
  for (let k = 0; k < 3; k++) { r.pos[k] = r.at[k]; r.vel[k] = hd[k] * r.v + r.up[k] * launch }
  r.mode = 'air'
  r.airS = 0
  r.left = r.piece
  r.lane = 0
}

/**
 * Over an edge or along the section: the face you are on after a move across, or 'air' at a blade. Mutates r.face, r.w.
 */
function settleFace(pl: Placed, r: Rider): 'ok' | 'air' {
  for (let guard = 0; guard < 4; guard++) {
    surfAt(pl, 'top', Math.max(0, Math.min(pl.L, r.s)), 0, S4)
    const sec = S4.sec, eL = edgeL(sec), eR = edgeR(sec), rad = sec.th / 2
    if (r.face === 'top' || r.face === 'under') {
      const over = r.w > eR ? r.w - eR : r.w < eL ? eL - r.w : 0
      if (over <= 0) return 'ok'
      if (edgesMeet(pl, r.s)) { r.w = r.w > eR ? eL + over : eR - over; continue }
      if (sec.th < BLADE_TH) return 'air'
      const right = r.w > eR
      r.w = r.face === 'top' ? over / rad : Math.PI - over / rad
      r.face = right ? 'capR' : 'capL'
      continue
    }
    const right = r.face === 'capR'
    if (r.w < 0) { r.face = 'top'; r.w = right ? eR + r.w * rad : eL - r.w * rad; continue }
    if (r.w > Math.PI) { const o = (r.w - Math.PI) * rad; r.face = 'under'; r.w = right ? eR - o : eL + o; continue }
    return 'ok'
  }
  return 'ok'
}

const over: Over = { piece: 0, s: 0, u: 0, h: 0 }

/**
 * One frame of `dt` seconds. `t` is the ride's clock at the frame's start, so events say when they happened. Returns
 * the events met, in order.
 */
export function stepRider(course: Course, index: CourseIndex, r: Rider, dt: number, input: RideInput, t = 0): RideEvent[] {
  const events: RideEvent[] = []
  const d = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0))
  if (d <= 0) { pose(course, r); return events }
  // The speed first, once a frame, at the vehicle's rates.
  const want = Math.max(0, input.target)
  r.v += Math.max(-input.decel * d, Math.min(input.accel * d, want - r.v))
  if (r.mode === 'road' && input.jump > 0) { pose(course, r); takeOff(r, input.jump); events.push({ kind: 'air', at: t }) }
  const n = Math.max(1, Math.ceil(Math.max(d / SUB_DT, (r.v * d) / SUB_G)))
  const h = d / n
  for (let i = 0; i < n; i++) {
    const at = t + h * (i + 1)
    if (r.mode === 'road') roadStep(course, r, h, input, at, events)
    else airStep(course, index, r, h, at, events)
    if (events.length && events[events.length - 1].kind === 'lost') break
  }
  pose(course, r)
  return events
}

function roadStep(course: Course, r: Rider, h: number, input: RideInput, at: number, events: RideEvent[]): void {
  let pl = course.placed[r.piece]
  const gs = basis(pl, r)
  acrossDerivative(pl, r)
  headingVec(r)
  // Solve [dP/ds dP/dw] (ds, dw) = heading * distance, in the least squares sense (an S-bend's frame is skewed).
  const dist = r.v * h
  const a11 = dot(Sv, Sv), a12 = dot(Sv, Wv), a22 = dot(Wv, Wv)
  const b1 = dot(Sv, hd) * dist, b2 = dot(Wv, hd) * dist
  const det = a11 * a22 - a12 * a12
  const ds = det > 1e-9 ? (a22 * b1 - a12 * b2) / det : dist / gs
  const dw = det > 1e-9 ? (a11 * b2 - a12 * b1) / det : 0
  // The heading as it was, in the world: carried onto the surface where the move ends.
  for (let k = 0; k < 3; k++) tmp[k] = hd[k]
  const s0 = r.s
  r.s += ds
  r.w += dw
  // Lap lines on this piece, crossed this substep.
  if (pl.line) {
    const ls = pl.line.s
    if (s0 < ls && r.s >= ls) events.push({ kind: 'line', piece: pl.index, line: pl.line.kind, forward: true, at })
    else if (s0 >= ls && r.s < ls) events.push({ kind: 'line', piece: pl.index, line: pl.line.kind, forward: false, at })
  }
  // Joints: a hand-over to the next piece, or off an open end into the air.
  if (r.s > pl.L) {
    if (pl.next === null) { r.s = pl.L; basis(pl, r); takeOff(r, 0); events.push({ kind: 'air', at }); return }
    r.s -= pl.L
    r.piece = pl.next
    pl = course.placed[r.piece]
  } else if (r.s < 0) {
    if (pl.prev === null) { r.s = 0; basis(pl, r); takeOff(r, 0); events.push({ kind: 'air', at }); return }
    const prev = course.placed[pl.prev]
    r.s += prev.L
    r.piece = prev.index
    pl = prev
  }
  if (settleFace(pl, r) === 'air') {
    r.w = Math.max(-40, Math.min(40, r.w))
    basis(pl, r)
    takeOff(r, 0)
    events.push({ kind: 'air', at })
    return
  }
  basis(pl, r)
  // The old heading laid on the new surface.
  const nUp = dot(tmp, r.up)
  for (let k = 0; k < 3; k++) tmp[k] -= r.up[k] * nUp
  unit(tmp)
  r.psi = Math.atan2(dot(tmp, rs), dot(tmp, ts))
  // Steering, then the lane (the top face only, near its line down the deck's middle).
  r.psi += input.yawRate * h
  r.lane = 0
  if (input.laneOn && r.face === 'top') {
    const own = pl.lane.strength
    if (own !== undefined || !input.rail) {
      // A lane with its own strength (a rollercoaster piece), or a vehicle with no rail: held to the line.
      const pull = lanePull(r.w, r.v, input.push, laneStrength(input.laneStrength, own), undefined, input.top)
      if (pull.share > 0) {
        const k = (1 - Math.exp(-h / LANE_TAU)) * pull.share
        r.psi += (pull.heading - r.psi) * k
        r.lane = pull.share
      }
    } else if (!edgesMeet(pl, r.s)) {
      // The guard rail: only near a lip, and it costs speed. The lips are the lane's own declared edges
      // (lib/track/laneData.ts), at the point of the lane you are at: one way for kit pieces and any shard's lane.
      const x = Math.max(0, Math.min(pl.n - 1, r.s / pl.step)), i = Math.min(pl.n - 2, Math.floor(x))
      laneEdges(pl.lane, i, x - i, railEdges)
      const toR = railEdges[1] - r.w, toL = r.w - railEdges[0]
      const right = toR < toL
      const rail = railStep(right ? toR : toL, right, r.psi, h, input.rail, input.laneStrength, input.push, r.v)
      if (rail.scrub > 0 || rail.dw !== 0) { r.psi = rail.psi; r.w += rail.dw; r.v *= 1 - rail.scrub; r.lane = 1 }
    }
  }
  if (r.psi > Math.PI) r.psi -= 2 * Math.PI
  else if (r.psi < -Math.PI) r.psi += 2 * Math.PI
}

/** The fall's limit under the course's lowest road, gibsons: its ground (lib/track/ride.ts sets the course 64 up). */
export const FALL_LIMIT = 64
/** The longest time in the air before the ride gives up on a catch, seconds. */
export const AIR_LIMIT_S = 6

const p0 = v3()

function airStep(course: Course, index: CourseIndex, r: Rider, h: number, at: number, events: RideEvent[]): void {
  for (let k = 0; k < 3; k++) p0[k] = r.pos[k]
  r.vel[1] -= TRACK_GRAVITY * h
  for (let k = 0; k < 3; k++) r.pos[k] += r.vel[k] * h
  r.airS += h
  // A deck under you, crossed from above this substep: you are on it.
  if (index.over(r.pos, over)) {
    const pl = course.placed[over.piece]
    const sNow = over.s, uNow = over.u, hNow = over.h
    surfAt(pl, 'top', Math.max(0, Math.min(pl.L, sNow)), 0, S4)
    const sec = S4.sec
    const fresh = pl.index === r.left && r.airS < 0.25
    const onDeck = !fresh && sNow >= 0 && sNow <= pl.L && uNow >= -sec.aL - 0.5 && uNow <= sec.aR + 0.5
    if (onDeck && hNow <= 0.05 && hNow > -2.5 && dot(r.vel, S4.n) < 0) {
      // Where it was a substep ago, against the same frame: above the deck.
      const was = (p0[0] - S4.p[0]) * S4.n[0] + (p0[1] - S4.p[1]) * S4.n[1] + (p0[2] - S4.p[2]) * S4.n[2]
      if (was > -0.05) {
        r.mode = 'road'
        r.piece = pl.index
        r.s = sNow
        r.w = Math.max(-sec.aL, Math.min(sec.aR, uNow))
        r.face = 'top'
        basis(pl, r)
        // The speed along the deck is kept; what was into it is lost.
        const into = dot(r.vel, r.up)
        for (let k = 0; k < 3; k++) tmp[k] = r.vel[k] - r.up[k] * into
        r.v = Math.hypot(tmp[0], tmp[1], tmp[2])
        unit(tmp)
        r.psi = Math.atan2(dot(tmp, rs), dot(tmp, ts))
        events.push({ kind: 'land', piece: pl.index, at })
        return
      }
    }
  }
  if (r.pos[1] < course.minY - FALL_LIMIT || r.airS > AIR_LIMIT_S) events.push({ kind: 'lost', at })
}

/** In the air: the share of the flight's climb or fall the nose follows at speed, and the speed across (g/s) it takes all of. */
const AIR_PITCH = 0.5, AIR_PITCH_FULL_AT = 32

/** Where you are drawn: on the road, the contact point, its up and your heading; in the air, along your flight. */
function pose(course: Course, r: Rider): void {
  if (r.mode === 'road') {
    const pl = course.placed[r.piece]
    basis(pl, r)
    headingVec(r)
    for (let k = 0; k < 3; k++) { r.fwd[k] = hd[k]; r.camUp[k] = r.up[k]; r.camFwd[k] = hd[k] }
    return
  }
  // The camera's way: the flight laid flat on the up it took off with; with almost none across it (straight up or
  // down), the way it had.
  const vUp = dot(r.vel, r.camUp)
  for (let k = 0; k < 3; k++) tmp[k] = r.vel[k] - r.camUp[k] * vUp
  const across = Math.hypot(tmp[0], tmp[1], tmp[2])
  if (across > 0.5) { unit(tmp); for (let k = 0; k < 3; k++) r.camFwd[k] = tmp[k] }
  // The nose keeps its heading, upright, never along the flight (owner, 2026-12-31: a jump at 0 g/s turned the bike to
  // face straight up, then straight down): a little pitch with the arc at speed, fading to none as the speed across goes.
  const arc = AIR_PITCH * Math.min(1, across / AIR_PITCH_FULL_AT)
  for (let k = 0; k < 3; k++) { r.at[k] = r.pos[k]; r.fwd[k] = r.camFwd[k] * Math.max(across, 1e-6) + r.camUp[k] * vUp * arc }
  unit(r.fwd)
  // The up you left with, square to the way you fly; flying straight along it (a jump with no speed across), the
  // camera's up laid square instead, so the bike never flips about a nose that has no way across.
  const along = dot(r.up, r.fwd)
  for (let k = 0; k < 3; k++) tmp[k] = r.up[k] - r.fwd[k] * along
  if (Math.hypot(tmp[0], tmp[1], tmp[2]) < 0.2) {
    const c = dot(r.camFwd, r.fwd)
    for (let k = 0; k < 3; k++) tmp[k] = r.camFwd[k] - r.fwd[k] * c
    if (dot(tmp, r.camUp) < 0) for (let k = 0; k < 3; k++) tmp[k] = -tmp[k]
    if (Math.hypot(tmp[0], tmp[1], tmp[2]) < 1e-6) return
  }
  unit(tmp)
  for (let k = 0; k < 3; k++) r.up[k] = tmp[k]
}

/** Put a rider on a piece of a course, `s` along, on the middle of the deck, heading along it, still. */
export function placeRider(course: Course, r: Rider, piece: number, s: number): void {
  r.mode = 'road'; r.piece = piece; r.s = s; r.w = 0; r.face = 'top'; r.psi = 0; r.v = 0; r.airS = 0; r.lane = 0
  pose(course, r)
}
