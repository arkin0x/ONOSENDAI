/**
 * technique.ts - what makes APSIS and NOCTURNE each a craft of its own to master, on the one hover ride (owner,
 * 2027-01-01: "I would like to have a different feel and a different technique to master with the next ships"). Each
 * behavior is a knob group on the craft's profile (hover/profile.ts HoverExtras); UNDERTOW has none, so it rides as it
 * did. Plain numbers, one frame at a time.
 *
 * | Technique | Whose | What |
 * |---|---|---|
 * | DRIFT | NOCTURNE | the nose turns and the path follows it only as the cushion grips (`grip`, a second's share): the hull slides on along its old way, sideways, and the slide costs speed. One airbrake out pivots the nose hard (`pivotDeg`): a tap swings the tail. Set the drift up early, catch it with the other airbrake |
 * | FLOAT HEIGHT | APSIS | the pilot raises and lowers the float in flight (SPACE and C; on a phone STEER slid up or down). Low: quicker steering and its full top speed, but a dip's squeeze bottoms it out (sparks, a scrape, speed lost). High: floaty, rides the dips, but a crest or a ramp lifts it off, and air costs speed |
 * | SOFT FLOAT | NOCTURNE | the hull on a soft spring over the surface's curve: it sinks in a dip, lifts over a crest and bobs after |
 * | NO JUMP | both | no JUMP: air comes only off the track's own shape |
 */

import { HOVER, type HoverTune } from './profile'
import { undertowLive as live } from '../undertow/state'

/** What the techniques hold between frames, for the ride, the look, the voice and the display to read. */
export const hoverExtra = {
  /** FLOAT HEIGHT: the float asked, 0 lowest to 1 highest, and the float it gives, gibsons at scale 1. */
  height: 0.5,
  float: 0.9,
  /** Bottomed out now, 0 to 1 (sparks, the scrape). */
  bottom: 0,
  /** DRIFT: the nose against the path, radians, positive right. */
  slip: 0,
  /** SOFT FLOAT: the spring's give, gibsons at scale 1 (positive up), and its rate. */
  give: 0,
  giveV: 0,
  /** The surface's curve under the craft, 1/gibsons: positive in a dip, negative over a crest. */
  curve: 0,
  /** TURN: the turn the path took last frame, radians a second, positive right, and how fast it was changing. */
  yaw: 0,
  yawV: 0,
}

/** A crest's lift to launch with on the ride's next step, gibsons a second (scene/trackRide.ts, from hoverAfter). */
export const hoverLaunch = { next: 0 }

/**
 * FLOAT HEIGHT's inputs: SPACE and C held (hooks/useKeyboard.ts), raising and lowering it at its rate; and the float
 * STEER's thumb asks, 0 to 1 (hud/HoverPads.tsx: APSIS's STEER slid up or down), or null with no thumb on it.
 */
export const heightIn = { up: false, down: false, to: null as number | null }

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, Number.isFinite(x) ? x : 0))
const D = Math.PI / 180
const v0 = (v: number): number => (Number.isFinite(v) ? Math.max(0, v) : 0)

/** Whether the seated profile has JUMP (UNDERTOW does; APSIS and NOCTURNE do not). */
export const hoverJumps = (t: HoverTune = HOVER): boolean => t.jump !== false

/**
 * FLOAT HEIGHT's hold on a crest at height share `x`, gibsons a second per second: a crest pressing past it launches the
 * craft. With a knee (apsis/tune.ts): all of `holdLow` up to the knee's foot, a smooth step down to `holdHigh` past it.
 */
export function heightHold(x: number, t: HoverTune = HOVER): number {
  const h = t.height
  if (!h) return Infinity
  const k = clamp(x, 0, 1)
  if (h.holdKnee === undefined) return h.holdLow + (h.holdHigh - h.holdLow) * k
  const w = Math.max(1e-3, h.holdWidth ?? 0.1)
  const u = clamp((k - (h.holdKnee - w)) / (2 * w), 0, 1)
  return h.holdLow + (h.holdHigh - h.holdLow) * u * u * (3 - 2 * u)
}

/** FLOAT HEIGHT's float for a height share `x`, gibsons at scale 1. */
export function heightFloat(x: number, t: HoverTune = HOVER): number {
  const c = t.floatControl
  return c.min + (c.max - c.min) * clamp(x, 0, 1)
}

/**
 * FLOAT HEIGHT's share of the acceleration at height share `x`: all of it at the lowest, `accelHigh` at the highest,
 * by the square of the height (so the low half loses little). 1 for a craft with no FLOAT HEIGHT.
 */
export function heightAccel(x: number, t: HoverTune = HOVER): number {
  const h = t.height
  if (!h) return 1
  const k = clamp(x, 0, 1)
  return 1 - (1 - h.accelHigh) * k * k
}

/** The seated craft's acceleration share now (its FLOAT HEIGHT where it stands; 1 with none). */
export const hoverAccelShare = (): number => heightAccel(hoverExtra.height)

/** FLOAT HEIGHT's share of the steering at height share `x`. */
export function heightSteer(x: number, t: HoverTune = HOVER): number {
  const h = t.height
  return h ? h.steerLow + (h.steerHigh - h.steerLow) * clamp(x, 0, 1) : 1
}

/**
 * The hover frame's turn through the seated craft's technique (undertow/hover.ts hoverFrame calls this last): `out`
 * as UNDERTOW's ride has it, `steerYaw` the steering's turn (radians a second, positive right), `brakeDiff` the right
 * airbrake less the left (0 to 1 each). DRIFT takes the turn over; FLOAT HEIGHT scales the steering. UNDERTOW: as it was.
 */
export function hoverTechnique<O extends { yaw: number; full: number; scrub: number }>(dt: number, out: O, steerYaw: number, brakeDiff: number, open: boolean): O {
  const t = HOVER
  const d = clamp(dt, 0, 0.25)
  if (t.height) {
    // FLOAT HEIGHT: raised and lowered at its rate, held where it is let go.
    const rate = d / Math.max(0.05, t.height.rateS)
    const to = heightIn.to
    if (open && to !== null && Number.isFinite(to)) {
      // The thumb's float, followed at twice the keys' rate: it moves as the thumb does, never snaps.
      hoverExtra.height = clamp(hoverExtra.height + clamp(clamp(to, 0, 1) - hoverExtra.height, -2 * rate, 2 * rate), 0, 1)
    } else {
      const want = open ? (heightIn.up ? 1 : 0) - (heightIn.down ? 1 : 0) : 0
      hoverExtra.height = clamp(hoverExtra.height + want * rate, 0, 1)
    }
    out.yaw *= heightSteer(hoverExtra.height, t)
  }
  const dr = t.drift
  if (dr) drift(d, out, steerYaw, brakeDiff, dr)
  return turnEased(d, out, t)
}

/**
 * TURN (profile.ts): the turn asked held softly under its most, then followed on a critically damped spring (no
 * overshoot, no corner at either end: an S-curve in and out), 90% of the way in `inS` seconds, back toward straight in
 * `outS`. UNDERTOW's (none) as asked.
 */
function turnEased<O extends { yaw: number }>(d: number, out: O, t: HoverTune): O {
  const tn = t.turn
  if (!tn) return out
  const most = Math.max(1, tn.mostDeg) * D
  const want = most * Math.tanh(clamp(out.yaw, -20, 20) / most)
  const was = hoverExtra.yaw
  const growing = Math.abs(want) > Math.abs(was) && want * was >= 0
  // 90% of a step in 3.9 / w seconds, critically damped.
  const w = 3.9 / Math.max(0.05, growing ? tn.inS : tn.outS)
  // Sub-stepped so a long frame stays steady.
  const n = Math.max(1, Math.ceil((d * w) / 0.2))
  const h = d / n
  let y = was, v = hoverExtra.yawV
  for (let i = 0; i < n; i++) {
    v += (w * w * (want - y) - 2 * w * v) * h
    y += v * h
  }
  hoverExtra.yaw = Number.isFinite(y) ? y : 0
  hoverExtra.yawV = Number.isFinite(v) ? v : 0
  out.yaw = hoverExtra.yaw
  return out
}

function drift(d: number, out: { yaw: number; full: number; scrub: number }, steerYaw: number, brakeDiff: number, dr: NonNullable<HoverTune['drift']>): void {
  // DRIFT: the nose turns by the steering and the airbrakes' pivot; the path turns toward the nose as the cushion grips.
  const nose = (Number.isFinite(steerYaw) ? steerYaw : 0) + clamp(brakeDiff, -1, 1) * dr.pivotDeg * D
  const grip = Math.max(0.05, dr.grip + dr.brakeGrip * clamp(out.full, 0, 1))
  const movingAt = Math.max(1, dr.movingAt)
  let slip = (hoverExtra.slip + nose * d) / (1 + grip * d)
  const most = dr.maxSlipDeg * D
  slip = clamp(slip, -most, most)
  hoverExtra.slip = slip
  // The path follows only while the craft is moving (the speed the float last saw): at rest the slide settles back onto
  // the path and never turns the craft in place.
  out.yaw = grip * slip * clamp(live.speed / movingAt, 0, 1)
  // Drawn: the nose ahead of the path by the slip, the hull slid to the outside, the waves out on the outside.
  live.noseYaw = slip
  live.slide = clamp(-slip * 1.2, -1.2, 1.2)
  live.turn = clamp(slip / Math.max(1e-3, most * 0.6), -1, 1)
  // Sliding sideways costs speed, the more the further round.
  out.scrub = clamp(out.scrub + dr.slipCost * Math.abs(Math.sin(slip)) * d, 0, 1)
}

/** What the ride gives the techniques after its step (scene/trackRide.ts): the rider as the ride left it. */
export interface RiderNow {
  mode: string
  v: number
  up: readonly number[]
  fwd: readonly number[]
  /** The heading off the road's own way, radians, positive right (lib/track/follow.ts Rider psi); 0 if not given. */
  psi?: number
}

const upWas = [0, 1, 0]
let had = false
/** A crest launches only with the surface's up at least this near the course's (45 degrees). */
const UPRIGHT = Math.SQRT1_2
/** How far the drawn float is lifted on a wall's curl, gibsons at scale 1 (the rear's sag on a 16 g curl, and some). */
const CURL_CLEAR = 0.35

/**
 * After the ride's step and the float (scene/trackRide.ts, after hoverLook): the surface's curve, FLOAT HEIGHT's
 * bottoming out, its top speed and the float it gives, and SOFT FLOAT's spring (the air's cost and the landing's are the ride's own, undertow/tune.ts air and land). Writes the float the
 * look reads (undertow/state.ts). Returns the speed the craft keeps this frame (a share of `r.v`, 1 none lost) and the
 * lift off a crest to launch with next frame (gibsons a second along the up, 0 none).
 */
export function hoverAfter(dt: number, r: RiderNow): { keep: number; launch: number } {
  const t = HOVER
  const d = clamp(dt, 0, 0.25)
  let keep = 1, launch = 0
  const road = r.mode === 'road'
  // The surface's curve: how far its up turned against the road's own way, over the distance gone along it. Only the
  // track's dips and crests: a wall's curl (the up turning across, as you ride onto it or off it) and a roll (the
  // corkscrew's twist) turn the up about the road's way and are never a squeeze (owner, 2027-01-02, APSIS: "when I go
  // off the main road (but still on the track, should be just fine), my full throttle is disengaged automatically": the
  // curl crossed at an angle was read along the heading as a dip, and bottomed it out at 60% of the speed a second).
  let curve = 0
  if (road && had && d > 0 && v0(r.v) > 1) {
    const psi = Number.isFinite(r.psi) ? (r.psi as number) : 0
    const c = Math.cos(psi), sn = Math.sin(psi)
    // The heading's right (the heading across the up), and the road's way: the heading turned back by psi.
    const rx = r.fwd[1] * r.up[2] - r.fwd[2] * r.up[1], ry = r.fwd[2] * r.up[0] - r.fwd[0] * r.up[2], rz = r.fwd[0] * r.up[1] - r.fwd[1] * r.up[0]
    const ax = r.fwd[0] * c - rx * sn, ay = r.fwd[1] * c - ry * sn, az = r.fwd[2] * c - rz * sn
    const du = (r.up[0] - upWas[0]) * ax + (r.up[1] - upWas[1]) * ay + (r.up[2] - upWas[2]) * az
    // Along the road's way: the speed's share along it (never under a tenth: a craft sideways gains no squeeze by it).
    const along = v0(r.v) * Math.max(0.1, Math.abs(c)) * d
    curve = clamp(-du / along, -0.05, 0.05)
  }
  for (let k = 0; k < 3; k++) upWas[k] = Number.isFinite(r.up[k]) ? r.up[k] : upWas[k]
  had = road
  hoverExtra.curve = curve
  // The squeeze of the curve on the cushion, gibsons a second per second: down in a dip, up over a crest.
  const v = Math.max(0, Number.isFinite(r.v) ? r.v : 0)
  const press = v * v * curve
  const h = t.height
  if (h) {
    const x = hoverExtra.height
    const travel = heightFloat(x, t)
    // Low, a dip's squeeze takes the whole cushion: it bottoms out.
    const squat = press > 0 ? press / Math.max(1, h.stiff) : 0
    hoverExtra.bottom = road ? clamp((squat - travel) / Math.max(0.05, travel), 0, 1) : 0
    if (hoverExtra.bottom > 0) keep *= 1 - clamp(h.bottomCost * hoverExtra.bottom * d, 0, 1)
    // High, a crest's lift beats the cushion's hold: off it goes.
    const hold = heightHold(x, t)
    // Only off a crest under you the right way up, on the floor: rolled (the corkscrew), upside down or on a wall's curl
    // a launch along your up would throw you off the track's underside (owner, 2027-01-01: "when the APSIS float is too
    // low, I fall through the underside of the corkscrew").
    const upright = Number.isFinite(r.up[1]) && r.up[1] > UPRIGHT && !(live.wall > 0)
    if (road && upright && press < 0 && -press > hold) launch = Math.min(h.launchMost, (-press - hold) * h.launchK)
    hoverExtra.float = travel
    // Drawn never under the lowest float there is (a dip's squat and the speed's sink show as the sparks and the scrape,
    // never as the hull in the track), and lifted on a wall's curl, where the hull's wide rear would cut into the curve.
    const floor = t.floatControl.min + CURL_CLEAR * clamp(live.wall * 4, 0, 1)
    // Over a crest the hull rides up off its float by the height, before the hold lets go (the bumps followed less tightly).
    const rise = road && press < 0 ? (h.crestRise ?? 0) * x * clamp(-press / Math.max(1, hold), 0, 1) : 0
    live.float = road ? Math.max(floor, travel - Math.min(travel, squat) * 0.8 - t.float.squat * clamp(v / t.top, 0, 1) * (1 - x) + rise) : travel + 0.15
    if (hoverExtra.bottom > 0) { live.lip = Math.max(live.lip, hoverExtra.bottom); live.lipSide = 0; live.squeeze = 1 }
  }
  const sp = t.spring
  if (sp) {
    // SOFT FLOAT: the hull on a spring toward the give the curve asks, under-damped, so it bobs after a dip or a crest.
    const target = road ? clamp(-press * sp.give, -sp.most, sp.most) : 0
    const w = 2 * Math.PI * sp.hz
    const a = w * w * (target - hoverExtra.give) - 2 * sp.zeta * w * hoverExtra.giveV
    hoverExtra.giveV = clamp(hoverExtra.giveV + a * d, -20, 20)
    hoverExtra.give = clamp(hoverExtra.give + hoverExtra.giveV * d, -sp.most, sp.most)
    live.float = Math.max(0.05, live.float + hoverExtra.give)
  }
  return { keep, launch }
}

/** Everything at rest (getting out, a respawn). The height stays where the pilot left it, once back at its start. */
export function techniqueReset(t: HoverTune = HOVER): void {
  hoverExtra.slip = 0; hoverExtra.yaw = 0; hoverExtra.yawV = 0; hoverExtra.bottom = 0; hoverExtra.give = 0; hoverExtra.giveV = 0; hoverExtra.curve = 0
  hoverExtra.height = t.height ? t.height.start : 0.5
  hoverExtra.float = heightFloat(hoverExtra.height, t)
  heightIn.up = false; heightIn.down = false; heightIn.to = null
  hoverLaunch.next = 0
  had = false
}
