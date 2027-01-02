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
 * | open ends | off a kicker's lip, a landing's mouth or a blade edge you are in the air: you keep your speed and fall at the walk's gravity until a deck catches you (its top or its underside, flat or curled: whichever face you come down on) |
 * | several parts | where a piece's parts part (the Braid's barrel into three tubes, the Island's two roads) you go on to the one under you (lib/track/course.ts handOver) |
 * | air righting | in the air for longer than the vehicle's `airRight.afterS`, the bike rolls about the way it flies toward the surface below it (the first track surface along gravity), at most `degS` a second, eased; it never turns your heading, so it never fights the steering (coordinator's call, 2026-12-31, for leaving the Drop from its underside) |
 * | JUMP | off the surface, along your up, at the walk's jump speed |
 * | nothing catches you | after a long fall the ride ends (the ride's failsafe: lib/track/ride.ts) |
 * | the speed | toward the throttle's, at the vehicle's own rates; no physics on slopes, as the bike's glide has none |
 */

import { handOver, type Placed } from './course'
import { lanePull, laneStrength, railStep, type Rail } from './lane'
import { laneEdgeSlopes, laneEdges, type HalfWidth, type Lane } from './laneData'
import { CourseIndex, edgesMeet, freshNear, freshSurf, surfAt, type Face, type V3 } from './surface'
import { edgeL, edgeR } from './pieces'

/** What a rider rides: every laid piece (one course's, or several stacked: lib/track/stack.ts), and the lowest road. */
export interface Ridden { placed: readonly Placed[]; minY: number }

/** Thinner than this an edge is a blade: you fly off it, never wrap round it (TRACK-KIT section 5). */
export const BLADE_TH = 1.5
/** The walk's gravity, gibsons a second per second (store/walkGravity.ts WALK_GRAVITY). */
export const TRACK_GRAVITY = (8 * 3) / (0.6 * 0.6)
/** The longest substep, gibsons travelled. */
const SUB_G = 1
const SUB_DT = 1 / 120
const railEdges: [HalfWidth, HalfWidth] = [0, 0]
const railSlopes: [number, number] = [0, 0]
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
  /** In the air: the up of the surface below you that the bike rights itself to, and when it was last looked for (airS). */
  airTarget: V3 | null
  airLook: number
}

export function freshRider(piece = 0, s = 0): Rider {
  return { mode: 'road', piece, s, w: 0, face: 'top', psi: 0, v: 0, pos: [0, 0, 0], vel: [0, 0, 0], airS: 0, left: -1, at: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1], camUp: [0, 1, 0], camFwd: [0, 0, -1], lane: 0, airTarget: null, airLook: -1 }
}

export interface RideInput {
  /** The speed asked (the throttle, or ACCEL), and how fast to reach it. */
  target: number
  accel: number
  decel: number
  /** The turn asked, radians a second, positive to the right (lib/ships/ground/ride.ts steerRate), and the push it came from (-1 to 1). */
  yawRate: number
  push: number
  /**
   * In the air, the turn the path still takes, radians a second, positive to the right: a hovercraft's airbrakes only
   * (owner, 2027-01-02: the grip turn never turns you airborne; the airbrakes still do). Left out: none, as ever.
   */
  airYaw?: number
  /** LANE: whether the vehicle reads lanes (and the player has it on), and the vehicle's strength. */
  laneOn: boolean
  laneStrength: number
  /** The vehicle's top speed, gibsons a second: LANE's speed curve is shares of it (lib/track/lane.ts laneSpeedShare); 128 if not given. */
  top?: number
  /** The vehicle's guard rail on a piece with no lane strength of its own (lib/track/lane.ts railStep); none: no rail. */
  rail?: Rail
  /** JUMP pressed this frame: the launch speed off the surface. */
  jump: number
  /** Air righting (lib/ships/ground/ride.ts GroundRide airRight): after `afterS` in the air, roll toward the surface below at most `degS` a second, settling over about `tauS`. None: the bike keeps the up it left with. */
  airRight?: { afterS: number; degS: number; tauS: number }
  /**
   * An anti-gravity hovercraft (UNDERTOW, lib/ships/undertow/hover.ts): it follows the surface through smooth curvature
   * (banks, dips, crests, the corkscrew, a floor curling up into a wall) but never wraps over an edge (owner, 2026-12-31:
   * "riding over the edge [is] a property unique to cyber bikes"): past one it flies off and falls. On a curled wall
   * gravity pulls it back down (`wallGravity`, a share of the walk's, only where the road's line is upright within
   * about 45 degrees), so a corner's speed climbs the wall and the straight after lets it down; `lipBand` short of a
   * wall's top the cushion skims the lip and is set back inside, costing `lipCost` of the speed a second (hoverHit).
   */
  hover?: {
    wallGravity: number; lipBand: number; lipCost: number
    /**
     * In the air (owner, 2027-01-01: "punish air time"): no thrust and no grip, and the air's drag takes `drag` of the
     * level speed a second and `decel` g/s more.
     */
    air?: { drag: number; decel: number }
    /**
     * A landing is an impact: it costs `perS` of the speed for each second in the air, and `perDeg` more for each degree
     * the flight came down into the surface past `freeDeg`, `most` at the most. A short flat hop off a crest costs next
     * to nothing; a long, crooked fall costs a lot. The cost is the landing event's `impact`.
     */
    land?: { perS: number; freeDeg: number; perDeg: number; most: number }
    /**
     * A piece's EDGE scrapes, never its walls (owner, 2027-01-01: "I only want punishment for touching the edge of the
     * track piece, not going off the main course. Riding on walls is a very effective strategy, and it should be
     * encouraged in an antigravity context"): a floor, a bank, a curled wall and a half-pipe ride free; the hull within
     * `touch` gibsons of the surface's edge (a wall's rim, a slab's side, a declared lip) costs `base` of the speed a
     * second and `decel` g/s, `angle` more at a heading straight into it (by the sine of the heading into the edge).
     */
    scrape?: { touch: number; base: number; decel: number; angle: number }
  }
}

/** What the hover hold met last (lib/track/follow.ts hover): the ride's clock at the last lip scrape, and its side (-1 left, 1 right). */
export const hoverHit = { lipAt: -Infinity, side: 0, scrape: 0, scrapeSide: 0 }

/** What a step met: a lap line crossed (forward or back), a landing, a launch, a fall with nothing under it. */
export type RideEvent =
  | { kind: 'line'; piece: number; line: 'start' | 'check'; forward: boolean; at: number }
  | { kind: 'land'; piece: number; at: number; impact?: number }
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
  r.airTarget = null
  r.airLook = -1
  r.left = r.piece
  r.lane = 0
}

/**
 * Over an edge or along the section: the face you are on after a move across, or 'air' at a blade. Mutates r.face, r.w.
 */
let tipDw = 0
function settleFace(pl: Placed, r: Rider, ds = 0, dw = 0, noWrap = false): 'ok' | 'air' {
  tipDw = 0
  for (let guard = 0; guard < 4; guard++) {
    surfAt(pl, 'top', Math.max(0, Math.min(pl.L, r.s)), 0, S4)
    const sec = S4.sec, eL = edgeL(sec), eR = edgeR(sec), rad = sec.th / 2
    if (r.face === 'top' || r.face === 'under') {
      const over = r.w > eR ? r.w - eR : r.w < eL ? eL - r.w : 0
      if (over <= 0) return 'ok'
      // A tube piece (its curls rise into a glass tube: the Barrel, its Bend, the Bore, the Braids, the Drop) is one
      // surface: across its weld you go on round on the face you are on; where its curls have not met, off a tip you
      // leave the surface, never round the edge onto the other face (inside the Bore, that was the outside of the pipe).
      const tube = !!pl.def.open || !!pl.def.glassAll
      if (edgesMeet(pl, r.s)) { r.w = r.w > eR ? eL + over : eR - over; continue }
      // Where a tube opens out under you (its tip drawing back across faster than you are going out across), you ride
      // the tip as it unwinds; steered off it, you leave.
      if (tube) {
        surfAt(pl, 'top', Math.max(0, Math.min(pl.L, r.s - ds)), 0, S5)
        const back = r.w > eR ? edgeR(S5.sec) - eR : eL - edgeL(S5.sec)
        if (back > 0 && back >= (r.w > eR ? dw : -dw)) { tipDw = r.w > eR ? -back : back; r.w = r.w > eR ? eR : eL; return 'ok' }
      }
      if (tube || sec.th < BLADE_TH || noWrap) return 'air'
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


/**
 * One frame of `dt` seconds. `t` is the ride's clock at the frame's start, so events say when they happened. Returns
 * the events met, in order.
 */
export function stepRider(course: Ridden, index: CourseIndex, r: Rider, dt: number, input: RideInput, t = 0): RideEvent[] {
  const events: RideEvent[] = []
  const d = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0))
  if (d <= 0) { pose(course, r); return events }
  hoverHit.scrape = 0
  // The speed first, once a frame, at the vehicle's rates.
  const want = Math.max(0, input.target)
  r.v += Math.max(-input.decel * d, Math.min(input.accel * d, want - r.v))
  if (r.mode === 'road' && input.jump > 0) { pose(course, r); takeOff(r, input.jump); events.push({ kind: 'air', at: t }) }
  const n = Math.max(1, Math.ceil(Math.max(d / SUB_DT, (r.v * d) / SUB_G)))
  const h = d / n
  for (let i = 0; i < n; i++) {
    const at = t + h * (i + 1)
    if (r.mode === 'road') roadStep(course, r, h, input, at, events)
    else airStep(course, index, r, h, at, events, input)
    if (events.length && events[events.length - 1].kind === 'lost') break
  }
  pose(course, r)
  return events
}

function roadStep(course: Ridden, r: Rider, h: number, input: RideInput, at: number, events: RideEvent[]): void {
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
    const to = handOver(course, pl, true, r.w)
    if (!to) { r.s = pl.L; basis(pl, r); takeOff(r, 0); events.push({ kind: 'air', at }); return }
    r.s -= pl.L
    r.piece = to.piece
    r.w = to.w
    pl = course.placed[r.piece]
  } else if (r.s < 0) {
    const to = handOver(course, pl, false, r.w)
    if (!to) { r.s = 0; basis(pl, r); takeOff(r, 0); events.push({ kind: 'air', at }); return }
    const prev = course.placed[to.piece]
    r.s += prev.L
    r.piece = prev.index
    r.w = to.w
    pl = prev
  }
  if (settleFace(pl, r, ds, dw, !!input.hover) === 'air') {
    // Off from the tip you went over, not from somewhere back across the face.
    surfAt(pl, 'top', Math.max(0, Math.min(pl.L, r.s)), 0, S4)
    r.w = Math.max(edgeL(S4.sec), Math.min(edgeR(S4.sec), r.w))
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
  // Carried on a tube's tip as it opens: it turns you along with it, as a wall would (what was out past it is lost).
  if (tipDw !== 0) r.psi = Math.atan2(tipDw, ds)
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
    } else guardRail(pl, r, h, input, pl.lane, 1)
  } else if (input.laneOn && input.rail && r.face === 'under' && pl.laneUnder && pl.laneUnder.strength === undefined) {
    // A sheet with two faces (the Pane): the rider's up picks the face's own lane (DECK-0003 §1.22).
    guardRail(pl, r, h, input, pl.laneUnder, -1)
  }
  if (input.hover && r.face === 'top') hoverWall(pl, r, h, input.hover, at)
  if (r.psi > Math.PI) r.psi -= 2 * Math.PI
  else if (r.psi < -Math.PI) r.psi += 2 * Math.PI
}

/** The share of the speed a hovercraft's landing costs: `airS` seconds in the air, coming down `deg` degrees into the surface. */
export function landingCost(airS: number, deg: number, land: NonNullable<NonNullable<RideInput['hover']>['land']>): number {
  const t = Math.max(0, Number.isFinite(airS) ? airS : 0), a = Math.max(0, Number.isFinite(deg) ? deg : 0)
  return Math.min(land.most, land.perS * t + land.perDeg * Math.max(0, a - land.freeDeg))
}

/**
 * The share of the speed a second an edge's scrape costs, and the g/s a second besides: `into` the sine of the heading
 * into the edge (0 along it, 1 straight in; negative, away from it, counts as along).
 */
export function scrapeCost(into: number, sc: NonNullable<NonNullable<RideInput['hover']>['scrape']>): { share: number; decel: number; strength: number } {
  const i = Math.max(0, Math.min(1, Number.isFinite(into) ? into : 0))
  const share = sc.base + sc.angle * i
  // How hard it scrapes, 0 to 1, for the sparks and the sound: light along it, full angled in hard.
  const strength = Math.min(1, 0.4 + 0.6 * Math.sqrt(i))
  return { share, decel: sc.decel, strength }
}

/**
 * How far the rider is from the surface's edge on its nearer side here, gibsons, and which side (1 right, -1 left): the
 * section's own edge (a wall's rim, a slab's side) or the lane's declared lip, whichever is nearer; Infinity where the
 * edges meet (a tube) and no lip is declared.
 */
export function edgeGap(pl: Placed, s: number, w: number): { gap: number; side: 1 | -1 } {
  surfAt(pl, 'top', Math.max(0, Math.min(pl.L, s)), 0, S4)
  const closed = edgesMeet(pl, s)
  let eL = closed ? -Infinity : edgeL(S4.sec), eR = closed ? Infinity : edgeR(S4.sec)
  const x = Math.max(0, Math.min(pl.n - 1, s / pl.step)), i = Math.min(pl.n - 2, Math.floor(x))
  laneEdges(pl.lane, i, x - i, railEdges)
  if (railEdges[0] !== null) eL = Math.max(eL, railEdges[0])
  if (railEdges[1] !== null) eR = Math.min(eR, railEdges[1])
  const toR = eR - w, toL = w - eL
  return toR <= toL ? { gap: toR, side: 1 } : { gap: toL, side: -1 }
}

/** A hovercraft touching a piece's edge (RideInput hover.scrape): the scrape's cost, its strength and side for the sparks. */
function hoverEdge(pl: Placed, r: Rider, h: number, sc: NonNullable<NonNullable<RideInput['hover']>['scrape']>): void {
  const e = edgeGap(pl, r.s, r.w)
  if (!(e.gap < sc.touch)) return
  const c = scrapeCost(Math.sin(r.psi) * e.side, sc)
  r.v = Math.max(0, r.v * (1 - c.share * h) - c.decel * h)
  if (c.strength >= hoverHit.scrape) { hoverHit.scrape = c.strength; hoverHit.scrapeSide = e.side }
}

/** The hover hold on a curled wall (RideInput hover): gravity down the curl, and the lip at its top; riding it is free. After basis(). */
function hoverWall(pl: Placed, r: Rider, h: number, hv: NonNullable<RideInput['hover']>, at: number): void {
  // The edge's scrape first, wherever the rider is across (a flat slab's side as much as a wall's rim).
  if (hv.scrape) hoverEdge(pl, r, h, hv.scrape)
  surfAt(pl, 'top', Math.max(0, Math.min(pl.L, r.s)), 0, S4)
  const sec = S4.sec
  const onCurl = r.w > sec.aR || r.w < -sec.aL
  if (!onCurl) return
  // Gravity across the curl, only where the road's line is upright (not in the corkscrew's roll or a loop).
  const i = Math.max(0, Math.min(pl.n - 1, Math.round(r.s / pl.step)))
  if (pl.U[i * 3 + 1] > Math.SQRT1_2 && hv.wallGravity > 0) {
    const ga = -TRACK_GRAVITY * hv.wallGravity * rs[1]
    const lat = Math.sin(r.psi) * r.v + ga * h, al = Math.cos(r.psi) * r.v
    if (Math.abs(lat) + Math.abs(al) > 1e-6) r.psi = Math.atan2(lat, al)
  }
  // The lip: a band short of a wall's top (only a side that curls up: lL or lR), the cushion skims and is set back.
  const eR = edgeR(sec), eL = edgeL(sec)
  const right = r.w > 0
  const lim = right ? eR - hv.lipBand : eL + hv.lipBand
  if (hv.lipBand > 0 && (right ? sec.lR : sec.lL) > 0 && (right ? r.w > lim : r.w < lim)) {
    r.w = lim
    const out = Math.sin(r.psi) * (right ? 1 : -1)
    // Heading on over the lip: turned back along the wall, a little down it.
    if (out > 0) r.psi = Math.atan2(-(right ? 1 : -1) * 0.25 * out, Math.cos(r.psi))
    r.v *= Math.max(0, 1 - hv.lipCost * h)
    hoverHit.lipAt = at
    hoverHit.side = right ? 1 : -1
  }
}

/**
 * The guard rail on `lane` (the face's own: the top's, or a two-faced sheet's underside's, `sg` -1, whose across runs
 * the other way from the top's u): only near a declared lip, and it costs speed. The lips are the lane's own edges
 * (lib/track/laneData.ts) at the point of the lane you are at: one way for kit pieces and any shard's lane. A side with
 * no edge (null: a tube, the Brink's roll, the Pane's faces) has no rail. A lip that closes in on you (a road that
 * narrows, the Drop's catch funnelling to the road) counts as you sliding toward it.
 */
function guardRail(pl: Placed, r: Rider, h: number, input: RideInput, lane: Lane, sg: 1 | -1): void {
  if (!input.rail) return
  const x = Math.max(0, Math.min(pl.n - 1, r.s / pl.step)), i = Math.min(pl.n - 2, Math.floor(x))
  laneEdges(lane, i, x - i, railEdges)
  const eL = railEdges[0], eR = railEdges[1]
  if (eL === null && eR === null) return
  // Its edges against your heading along the lane: a lip moving in toward the line closes on you at your speed along.
  laneEdgeSlopes(lane, i, railSlopes)
  const along = Math.cos(r.psi) * r.v
  const across = sg * r.w
  const toR = eR === null ? Infinity : eR - across, toL = eL === null ? Infinity : across - eL
  const right = toR < toL
  const closing = -along * (right ? railSlopes[1] : railSlopes[0])
  const rail = railStep(right ? toR : toL, right, r.psi, h, input.rail, input.laneStrength, input.push, r.v, closing)
  if (rail.scrub > 0 || rail.dw !== 0) { r.psi = rail.psi; r.w += sg * rail.dw; r.v *= 1 - rail.scrub; r.lane = 1 }
}

/** The fall's limit under the course's lowest road, gibsons: its ground (lib/track/ride.ts sets the course 64 up). */
export const FALL_LIMIT = 64
/** The longest time in the air before the ride gives up on a catch, seconds. */
export const AIR_LIMIT_S = 6

const p0 = v3()
const nearT = freshNear(), nearR = freshNear()
const rq = v3(), ax = v3(), ua = v3(), ta = v3()

/** The up of the first track surface along gravity under `p` (course -Y), the face that looks at `p`, or null within `reach`. */
export function surfaceBelow(index: CourseIndex, p: V3, out: V3, reach = 256): V3 | null {
  const STEP = 4
  for (let d = 0; d <= reach; d += STEP) {
    rq[0] = p[0]; rq[1] = p[1] - d; rq[2] = p[2]
    const n = index.near(rq, nearR)
    if (!n || n.d > STEP / 2 + 0.1) continue
    const side = (p[0] - n.p[0]) * n.n[0] + (p[1] - n.p[1]) * n.n[1] + (p[2] - n.p[2]) * n.n[2]
    const sg = side >= 0 ? 1 : -1
    for (let k = 0; k < 3; k++) out[k] = n.n[k] * sg
    return out
  }
  return null
}

/** Roll `v` about the unit `axis` by `a` radians, in place. */
function rollAbout(v: V3, axis: V3, a: number): void {
  const c = Math.cos(a), s = Math.sin(a), d = dot(axis, v)
  cross(axis, v, tmp)
  for (let k = 0; k < 3; k++) v[k] = v[k] * c + tmp[k] * s + axis[k] * d * (1 - c)
}

/** Air righting: the bike's up (and the chase camera's) rolled about the way it flies toward the surface below. */
function rightInAir(index: CourseIndex, r: Rider, h: number, ar: NonNullable<RideInput['airRight']>): void {
  if (r.airS < ar.afterS) return
  if (r.airS - r.airLook >= 0.05 || r.airLook < 0) {
    r.airLook = r.airS
    r.airTarget = surfaceBelow(index, r.pos, r.airTarget ?? [0, 1, 0])
  }
  if (!r.airTarget) return
  for (let k = 0; k < 3; k++) ax[k] = r.vel[k]
  if (Math.hypot(ax[0], ax[1], ax[2]) < 1e-6) return
  unit(ax)
  // The two ups laid square to the way you fly; the roll from one to the other about it.
  const a1 = dot(r.up, ax), a2 = dot(r.airTarget, ax)
  for (let k = 0; k < 3; k++) { ua[k] = r.up[k] - ax[k] * a1; ta[k] = r.airTarget[k] - ax[k] * a2 }
  if (Math.hypot(ua[0], ua[1], ua[2]) < 1e-4 || Math.hypot(ta[0], ta[1], ta[2]) < 1e-4) return
  unit(ua); unit(ta)
  const ang = Math.atan2(dot(cross(ua, ta, tmp), ax), dot(ua, ta))
  // At most degS a second; easing in over its first tenth of a second in the air and settling as it nears.
  const most = (ar.degS * Math.PI) / 180, ease = Math.min(1, (r.airS - ar.afterS) / 0.1)
  const rate = Math.min(most, Math.abs(ang) / Math.max(1e-3, ar.tauS)) * ease
  const step = Math.sign(ang) * Math.min(Math.abs(ang), rate * h)
  if (step === 0) return
  rollAbout(r.up, ax, step)
  rollAbout(r.camUp, ax, step)
}

function airStep(course: Ridden, index: CourseIndex, r: Rider, h: number, at: number, events: RideEvent[], input: RideInput): void {
  for (let k = 0; k < 3; k++) p0[k] = r.pos[k]
  r.vel[1] -= TRACK_GRAVITY * h
  // A hovercraft in the air: no thrust, no grip, the air's drag on the level speed (RideInput hover.air).
  const drag = input.hover?.air
  if (drag) {
    const lv = Math.hypot(r.vel[0], r.vel[2])
    if (lv > 1e-6) {
      const k = Math.max(0, lv * (1 - drag.drag * h) - drag.decel * h) / lv
      r.vel[0] *= k; r.vel[2] *= k
    }
  }
  // The airbrakes' turn in the air: the level speed turned about the course's up (RideInput airYaw).
  const ay = input.airYaw ? input.airYaw * h : 0
  if (ay !== 0 && Number.isFinite(ay)) {
    const c = Math.cos(ay), s = Math.sin(ay), x = r.vel[0], z = r.vel[2]
    r.vel[0] = x * c - z * s
    r.vel[2] = x * s + z * c
  }
  for (let k = 0; k < 3; k++) r.pos[k] += r.vel[k] * h
  r.airS += h
  if (input.airRight) rightInAir(index, r, h, input.airRight)
  // A face crossed this substep, coming down onto it (its top, or its underside where it faces you): you are on it.
  const nr = index.near(r.pos, nearT)
  if (nr) {
    const pl = course.placed[nr.piece]
    surfAt(pl, 'top', Math.max(0, Math.min(pl.L, nr.s)), 0, S4)
    const th = S4.sec.th
    const fresh = pl.index === r.left && r.airS < 0.25
    const eL = edgeL(S4.sec), eR = edgeR(S4.sec)
    // Over the face, not beside it: off it along its normal, never more than half a gibson past an edge.
    const inside = edgesMeet(pl, nr.s) || nr.d - Math.abs(nr.h) < 0.5
    if (!fresh && inside && nr.s >= 0 && nr.s <= pl.L) {
      const under = nr.h < -th / 2
      const sg = under ? -1 : 1
      const hNow = under ? -(nr.h + th) : nr.h
      const was = ((p0[0] - nr.p[0]) * nr.n[0] + (p0[1] - nr.p[1]) * nr.n[1] + (p0[2] - nr.p[2]) * nr.n[2])
      const hWas = under ? -(was + th) : was
      const into = (r.vel[0] * nr.n[0] + r.vel[1] * nr.n[1] + r.vel[2] * nr.n[2]) * sg
      if (hNow <= 0.05 && hNow > -2.5 && hWas > -0.05 && into < 0) {
        r.mode = 'road'
        r.piece = pl.index
        r.s = nr.s
        r.w = Math.max(eL, Math.min(eR, nr.u))
        r.face = under ? 'under' : 'top'
        r.airTarget = null
        r.airLook = -1
        basis(pl, r)
        // The speed along the face is kept; what was into it is lost.
        const intoUp = dot(r.vel, r.up)
        for (let k = 0; k < 3; k++) tmp[k] = r.vel[k] - r.up[k] * intoUp
        r.v = Math.hypot(tmp[0], tmp[1], tmp[2])
        unit(tmp)
        r.psi = Math.atan2(dot(tmp, rs), dot(tmp, ts))
        // A hovercraft hits the course (RideInput hover.land): the time in the air and the angle it came down at cost speed.
        const land = input.hover?.land
        let impact: number | undefined
        if (land) {
          const deg = (Math.atan2(Math.abs(intoUp), Math.max(1e-6, r.v)) * 180) / Math.PI
          impact = landingCost(r.airS, deg, land)
          r.v *= 1 - impact
        }
        events.push({ kind: 'land', piece: pl.index, at, impact })
        return
      }
    }
  }
  if (r.pos[1] < course.minY - FALL_LIMIT || r.airS > AIR_LIMIT_S) events.push({ kind: 'lost', at })
}

/** In the air: the share of the flight's climb or fall the nose follows at speed, and the speed across (g/s) it takes all of. */
const AIR_PITCH = 0.5, AIR_PITCH_FULL_AT = 32

/** Where you are drawn: on the road, the contact point, its up and your heading; in the air, along your flight. */
function pose(course: Ridden, r: Rider): void {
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
export function placeRider(course: Ridden, r: Rider, piece: number, s: number): void {
  r.mode = 'road'; r.piece = piece; r.s = s; r.w = 0; r.face = 'top'; r.psi = 0; r.v = 0; r.airS = 0; r.lane = 0; r.airTarget = null; r.airLook = -1
  pose(course, r)
}
