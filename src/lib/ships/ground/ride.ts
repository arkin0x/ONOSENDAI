/**
 * ride.ts - a vehicle that rides surfaces instead of flying (owner, 2026-12-29, the Cyber Hornet: "not a ship but a
 * cyberbike - itll act like a ship but you'll primarily drive it on collision surfaces"), as plain numbers: no store,
 * no three.
 *
 * A kind with a `ground` entry (lib/ships/shipDef.ts ShipKind ground) is still WALK with a throttle, as every ship is
 * (lib/ships/drive.ts): the walk moves it, collides it, anchors it and publishes it, with the existing hop standard.
 * What `ground` changes, and only for such a kind:
 *
 * | | A ship | A ground vehicle |
 * |---|---|---|
 * | GRAVITY | held off in the seat | held ON in the seat: it rides whatever is under it |
 * | forward | along the whole look, pitch and all | along the look laid flat on the surface under it |
 * | A and D, the throttle's side push | the side thrusters | steering: they turn the heading, softened at speed (steerRate) |
 * | DOWN's place | DOWN | ACCEL: held, the speed climbs faster and faster to the top; let go, it eases back to the next lower stage (accelFrame) |
 * | JUMP | the up thruster | the walk's own jump |
 * | the blocks | walls | every solid block holds it as Mossweave holds a walker: over an edge it wraps onto the face round it, into a wall it rides up it (store/mossCaught.ts) |
 * | nothing under it | flies on | the walk's failsafe turns GRAVITY off, and that takes you out of the seat (store/useShip.ts) |
 *
 * The lean into a turn is only how it looks (leanTarget): the path is the walk's.
 */

import type { KeySteer } from './keySteer'
import type { SideCurve } from '../throttleDrag'

/** What a ground vehicle's kind says of its ride (lib/ships/shipDef.ts ShipKind ground). Every speed in gibsons a second. */
export interface GroundRide {
  /**
   * ACCEL held: how fast the speed climbs, gibsons a second per second, at the first moment and once it has been held
   * `rampS` seconds (faster and faster: owner, 2026-12-29, "accelerate gradually goes faster and faster").
   */
  accel: { from: number; to: number; rampS: number }
  /** ACCEL let go: how fast the speed eases back down to the next lower stage, gibsons a second per second. */
  ease: number
  /**
   * Steering at a full push: degrees a second at a standstill; at `halfAt` gibsons a second the turn has lost half of
   * what it can lose; it never falls under `floor` of its full rate (owner: "at high speeds we need to attenuate subtly
   * how sharply the left and right steering responds").
   */
  /** `thumb`: a thumb's sideways curve on the throttle (lib/ships/throttleDrag.ts SideCurve), else the ships' own. */
  steer: { degS: number; halfAt: number; floor: number; power?: number; thumb?: SideCurve; keys?: KeySteer }
  /** The lean into a turn: at most `maxDeg`, worked out against `g` (gibsons a second per second), eased over `tau` seconds. */
  lean: { maxDeg: number; g: number; tau: number }
  /** How much of the lean the chase camera rolls with: about a third (owner, 2026-12-29). */
  camRoll: number
  /**
   * The chase camera (VIEW behind you, scene/followCam.ts): the point it looks at stands `rise` cells over the rider's
   * eye, in place of VIEW's own (FOLLOW_RISE), so the camera stands higher and the vehicle sits lower on the screen, the
   * road ahead open over it up to the horizon (the coordinator, 2026-12-30: "the chase view still hides the road").
   * Left out, VIEW's own.
   *
   * Speed-sensitive, as racing games are (owner, 2026-12-30: "the 3rd person view of the bike seems really far away. I
   * want to appreciate the bike up closer" and "maybe the camera gets farther when you get faster"), each part eased:
   *   riseOpen  `rise` with the fans fully open (they stand over the bike), mixed by how open they are
   *   level  how far over level the camera looks, radians (0: the horizon at the screen's middle, owner 2026-12-30)
   *   near   the camera's distance at rest, a share of VIEW's own for a body this size (1 VIEW's own)
   *   nearest  the nearest it may come, cells from the rider's eye (VIEW keeps the body's reach and more)
   *   far    how much farther at the top speed, a share of `near` (0.25: a quarter farther at 128)
   *   fov    degrees the view widens at the top speed (most of the feeling of speed, the bike staying big)
   *   surge  how much farther still while gaining speed at ACCEL's rate (the bike pulls ahead, the camera catches up),
   *          and nearer while braking
   *   ease   how quickly all of it follows, seconds
   *   cut    between the seat and behind at once, never a glide back through the body (owner, 2026-12-31)
   */
  /**
   * `glide`: between the seat and behind over `ms`, eased in and out, lifted `arc` cells over the straight way at its
   * middle (up and over the tail, never through the canopy or the seat), the cockpit fading and the bike seen from
   * outside from where the camera leaves the canopy, `cross` cells from the eye (scene/followCam.ts glide).
   */
  chase?: { rise: number; riseOpen?: number; level?: number; near?: number; nearest?: number; far?: number; fov?: number; surge?: number; ease?: number; glide?: { ms: number; arc: number; cross: number } }
  /** The heat sink fans: folded below `fansFrom`, fully open at `fansFull`. */
  fansFrom: number
  fansFull: number
  /**
   * How the fans move toward where the speed puts them (owner, 2026-12-30: "the heat sink fins fold out stiffly. I'd
   * like them to deploy and retract gracefully and smoothly"): a spring of `hz` turns a second, damped by `zeta` (under
   * 1: a soft settle a little past the end). Left out, they are where the speed puts them at once.
   */
  fansEase?: { hz: number; zeta: number }
  /**
   * Which blocks hold it to their faces: 'solid', every solid block, as if all of them were Mossweave (owner, 2026-12-29:
   * "as if all shards and blocks are mossveil to the cyber hornet"). An edge is wrapped only when the face round it is
   * at least `wrapDepth` blocks deep: a thinner sheet is a ledge (the coordinator's plan, 2026-12-29: "it wraps only over
   * edges at least 2 blocks thick").
   */
  grip: 'solid'
  wrapDepth: number
  /**
   * LANE (owner's rulings, 2026-12-29; onosendai/cyber-hornet-2026-12-29/TRACK-KIT-BRIEF.md): whether this vehicle reads
   * lanes, and its strength by default (1 the kit's, lib/track/lane.ts). A lane may carry its own strength, which wins.
   * Left out, it reads none (the Brawler's way). `rail`: where a lane has no strength of its own, a guard rail near the
   * lips instead of a pull to the line (lib/track/lane.ts railStep: its band in gibsons, its sideways push at the lip in
   * gibsons a second, the most it turns you in degrees a second, and the share of your speed a second it costs at full
   * push), so riding the rail is safe and slow and never turns you round (owner, 2026-12-30).
   */
  lane?: { strength: number; rail?: { band: number; push: number; turnDeg: number; scrub: number; outMin: number } }
  /**
   * AIR RIGHTING (coordinator's call, 2026-12-31, for leaving the Drop from its underside; the owner feels it): in the
   * air for longer than `afterS` seconds, the vehicle rolls about the way it flies toward the surface below it (the
   * first track surface along gravity, lib/track/follow.ts surfaceBelow), at most `degS` degrees a second, settling over
   * about `tauS`. It never turns the heading, so it never fights the steering. Left out, it keeps the up it left with.
   */
  airRight?: { afterS: number; degS: number; tauS: number }
  /**
   * The rider's view (owner, 2026-12-30: "the horizon is obscured by the bike's front. Need to lower that so I can see
   * ahead of me"): on taking the seat the look tips down so the horizon sits `horizon` of the way down the screen (a
   * third), the ride's forward being the look laid flat whatever its pitch; and the vehicle's own front, drawn from the
   * saddle, has its crown no higher than `crown` of the way down the screen, so the road ahead is open between the two.
   * Left out, the look is kept.
   */
  view?: { horizon: number; crown: number }
  /**
   * The saddle's own eye and feel (owner, 2026-12-31: "in the split second cockpit view I see 'CYBER HORNET' and more of
   * the bike's body"; "if we are riding first person, we should feel the bike under us"), all of it subtle:
   *   back, down  the eye moved back over the tank and down from the model's eye, in bike units at scale 1
   *   roll        the camera's share of the bike's lean (the rest the drawn bike keeps), eased over `rollTau` s
   *   buzz        a tiny high-frequency shake, `deg` at the top speed, none at rest, at about `hz`
   *   land        a nod down and back on landing: `degPerS` for each second in the air, at most `most` degrees,
   *               reaching its depth at `tau` s and settling
   *   accelDeg, brakeDeg  the look tipped back on ACCEL and forward braking, degrees, eased over `pitchTau` s
   * Off under the reduced-motion setting, save the eye. Left out, the model's eye and no feel.
   */
  seat?: { back: number; down: number; roll: number; rollTau: number; buzz: { deg: number; hz: number }; land: { degPerS: number; most: number; tau: number }; accelDeg: number; brakeDeg: number; pitchTau: number }
  /**
   * The ground ahead (owner's slice 2, item 1: terrain loading ahead at 128 g/s): the chunks along the way it rides are
   * asked for `seconds` of its speed ahead (store/useTerrain.ts), and while any of them is still on its way (surveyed or
   * someone's, not yet built or its walls not yet made) it is held to a speed it can stop in `margin` gibsons short of
   * it (aheadCap), so it never rides off ground that has not come yet. Left out, nothing is asked ahead or held.
   */
  ahead?: { seconds: number; margin: number }
  /**
   * The rider's eye over the surface it rides, gibsons, where the camera and the drawn vehicle stand on the test course
   * (scene/trackRide.ts). Left out, a walker's eye (MARKER_EYE): the Hornet's. UNDERTOW's is its cab's, high on a big craft.
   */
  eye?: number
  /**
   * An anti-gravity hovercraft (UNDERTOW, lib/ships/undertow/hover.ts): airbrakes, the path lagging the nose, gravity
   * on a curled wall and a lip at its top. Left out, none of it (the Hornet's glued ride).
   */
  hover?: boolean
}

/**
 * The most a ground vehicle may ask for with ground still on its way `clear` gibsons ahead (null: none within reach):
 * the speed it brakes to a stop from at `decel` in that much less `margin`. Infinity with nothing on its way.
 */
export function aheadCap(clear: number | null, decel: number, margin: number): number {
  if (clear === null || !Number.isFinite(clear)) return Infinity
  const room = Math.max(0, clear - Math.max(0, finite(margin)))
  return Math.sqrt(2 * Math.max(0, finite(decel)) * room)
}

/** ACCEL as it stands between frames: the speed it asks, and how long it has been held (null: not held). */
export interface AccelState {
  /** The speed ACCEL asks now, gibsons a second; null when it asks nothing (the throttle's step is the speed). */
  asked: number | null
  /** Seconds held; null when let go. */
  heldS: number | null
}

export const freshAccel = (): AccelState => ({ asked: null, heldS: null })

const finite = (n: number, or = 0): number => (Number.isFinite(n) ? n : or)

/** The highest throttle stage at or under `speed` (the stage it eases back to), from the kind's `steps` (0 first). */
export function stageUnder(steps: readonly number[], speed: number): number {
  let at = 0
  for (let i = 0; i < steps.length; i++) if (steps[i] <= speed + 1e-6) at = i
  return at
}

/**
 * One frame of ACCEL (`dt` seconds), `held` or not, from the speed the vehicle has now (`speed`) and the throttle's own
 * (`stepSpeed`). Returns the stage the throttle should sit on once ACCEL has let go, or null while it still asks.
 *
 * - Pressed: it asks from whichever is higher, the speed now or the step's, and climbs at `accel.from`, rising to
 *   `accel.to` over `rampS` held; never past the top stage.
 * - Let go: it eases down at `ease` to the highest stage under the speed it had reached ("letting go returns you to
 *   the next lowest throttle stage gradually"); there it lets go of the speed and says that stage.
 */
export function accelFrame(s: AccelState, held: boolean, dt: number, speed: number, stepSpeed: number, steps: readonly number[], ride: GroundRide): number | null {
  const d = Math.max(0, finite(dt))
  const top = steps.length ? Math.max(...steps) : 0
  if (held) {
    if (s.heldS === null || s.asked === null) { s.heldS = 0; s.asked = Math.max(finite(speed), finite(stepSpeed)) }
    s.heldS += d
    const k = ride.accel.rampS > 0 ? Math.min(1, s.heldS / ride.accel.rampS) : 1
    const rate = ride.accel.from + (ride.accel.to - ride.accel.from) * k
    s.asked = Math.min(top, s.asked + rate * d)
    return null
  }
  s.heldS = null
  if (s.asked === null) return null
  const stage = stageUnder(steps, s.asked)
  // At a stage already (the top, or let go just as it reached one): it stays there.
  const to = steps[stage] ?? 0
  s.asked = Math.max(to, s.asked - ride.ease * d)
  if (s.asked > to + 1e-6) return null
  s.asked = null
  return stage
}

/** How much of its full turn the steering keeps at `speed`, 0 to 1: 1 at a standstill, easing toward `floor` as it speeds up. */
export function steerShare(speed: number, ride: GroundRide): number {
  const v = Math.abs(finite(speed))
  const h = ride.steer.halfAt > 0 ? v / ride.steer.halfAt : 0
  return ride.steer.floor + (1 - ride.steer.floor) / (1 + h * h)
}

/**
 * The turn asked, radians a second, positive to the right, for a push of -1 (left) to 1 (right) at `speed`. The push
 * is raised to `steer.power` (its sign kept): 2 if not given, as the stick's turn in VIEW is (scene/Scene.tsx), so a
 * small push turns finely; 1, even all the way (the Hornet; owner, 2026-12-31: "the steering should be very
 * responsive evenly across my finger's sweep").
 */
export function steerRate(push: number, speed: number, ride: GroundRide): number {
  const p = Math.max(-1, Math.min(1, finite(push)))
  return Math.sign(p) * Math.pow(Math.abs(p), ride.steer.power ?? 2) * ((ride.steer.degS * Math.PI) / 180) * steerShare(speed, ride)
}

/** Below this speed, gibsons a second, a ground vehicle's full turn on a well eases over from the flat one (wellSteerRate). */
export const WELL_SLOW = 16

/**
 * steerRate on a gravity well's core of radius `coreRadius` gibsons (store/groundWell.ts; owner, 2027-01-01, on riding
 * round a well at speed: "no matter how much I turn left or right I am unable to leave that axis"). The flat turn at
 * speed has a radius of tens to hundreds of gibsons, and on a ball of 8 or 32 that only tilts the circle you ride a
 * few degrees. Here full lock turns as tight as the core itself (a radius of `coreRadius`: the circle that passes over
 * the pole from the equator), at any speed, and a part of full lock that part of it (half: a radius twice the core's,
 * over half way to the pole). Slower than WELL_SLOW the flat turn still stands, eased out by it, so the ride can turn
 * on the spot. The push is shaped as steerRate's.
 */
export function wellSteerRate(push: number, speed: number, ride: GroundRide, coreRadius: number): number {
  if (!(coreRadius > 0)) return steerRate(push, speed, ride)
  const p = Math.max(-1, Math.min(1, finite(push)))
  const v = Math.abs(finite(speed))
  const flat = ((ride.steer.degS * Math.PI) / 180) * steerShare(v, ride) * Math.max(0, 1 - v / WELL_SLOW)
  return Math.sign(p) * Math.pow(Math.abs(p), ride.steer.power ?? 2) * Math.max(v / coreRadius, flat)
}

/**
 * The lean a turn asks, radians, positive leaning right: a real bike's atan(v^2 / (r g)) = atan(v w / g) for a speed
 * `speed` and a turn `yawRate` (radians a second, positive to the right), held to `maxDeg` either way.
 */
export function leanTarget(speed: number, yawRate: number, ride: GroundRide): number {
  const most = (ride.lean.maxDeg * Math.PI) / 180
  const a = Math.atan2(Math.abs(finite(speed)) * finite(yawRate), ride.lean.g > 0 ? ride.lean.g : 1)
  return Math.max(-most, Math.min(most, a))
}

/** The lean eased one frame of `dt` seconds toward `target`, smoothly in and out. */
export function leanStep(now: number, target: number, dt: number, ride: GroundRide): number {
  const k = ride.lean.tau > 0 ? 1 - Math.exp(-Math.max(0, finite(dt)) / ride.lean.tau) : 1
  return finite(now) + (finite(target) - finite(now)) * k
}

/** How far the chase camera rolls for a lean, radians: a share of it (camRoll), the same way. */
export const camRollFor = (lean: number, ride: GroundRide): number => finite(lean) * ride.camRoll

/**
 * How far the look tips down, radians, for the horizon to sit `horizon` of the way down a screen whose vertical half
 * angle has tangent `tanHalfFov` (a third: the horizon a sixth of the screen above its middle). 0 for a half or lower.
 */
export function ridePitch(tanHalfFov: number, horizon: number): number {
  const t = finite(tanHalfFov)
  if (!(t > 0)) return 0
  return Math.atan(t * Math.max(0, 1 - 2 * finite(horizon, 0.5)))
}

/** The vertical half angle's tangent of a screen `aspect` wide over high, for a camera of vertical angle `fovDeg` that widens on an upright screen (lib/tv/broadcast.ts portraitFov). */
export function tanHalfFor(fovDeg: number, aspect: number): number {
  const t = Math.tan((finite(fovDeg) * Math.PI) / 360)
  return aspect > 0 && aspect < 1 ? t / aspect : t
}

/**
 * How far a vehicle drawn from the saddle is lowered under the eye, in its own units, so that its highest front point
 * (`ahead` in front of the eye and `under` below it) lands `crown` of the way down the screen under a look tipped by
 * ridePitch: the road ahead and the horizon open over it. Never raised, and never lowered more than `most`.
 */
export function saddleDrop(tanHalfFov: number, view: { horizon: number; crown: number }, front: { ahead: number; under: number; most?: number }): number {
  const t = finite(tanHalfFov)
  if (!(t > 0)) return 0
  const a = ridePitch(t, view.horizon) + Math.atan(Math.max(0, 2 * finite(view.crown, 0.5) - 1) * t)
  return Math.min(front.most ?? Infinity, Math.max(0, front.ahead * Math.tan(Math.min(a, 1.2)) - front.under))
}

/** How open the heat sink fans are at `speed`, 0 (folded) to 1 (open), eased in and out between the two speeds. */
export function fanOpen(speed: number, ride: GroundRide): number {
  const span = ride.fansFull - ride.fansFrom
  const t = span > 0 ? Math.min(1, Math.max(0, (Math.abs(finite(speed)) - ride.fansFrom) / span)) : Math.abs(finite(speed)) >= ride.fansFrom ? 1 : 0
  return t * t * (3 - 2 * t)
}

/**
 * The fans one frame on (`dt` seconds): `open` and its rate `rate` moved toward `target` by the ride's spring (fansEase),
 * in steps of at most 1/120 s, so a long frame moves them as many short ones do. Folded is folded: they never go past it,
 * and a hair from it with nothing more asked they are there. Without a spring, the target at once.
 */
export function fansStep(open: number, rate: number, target: number, dt: number, ride: GroundRide): { open: number; rate: number } {
  const e = ride.fansEase
  if (!e || !(e.hz > 0) || !(dt > 0)) return { open: target, rate: 0 }
  const w = 2 * Math.PI * e.hz
  let x = finite(open), v = finite(rate)
  let left = Math.min(dt, 0.5)
  while (left > 1e-9) {
    const h = Math.min(left, 1 / 120)
    v += (w * w * (target - x) - 2 * e.zeta * w * v) * h
    x += v * h
    left -= h
  }
  if (x <= 0) { x = 0; v = Math.max(0, v) }
  if (target === 0 && x < 1e-3 && Math.abs(v) < 0.02) { x = 0; v = 0 }
  return { open: x, rate: v }
}

/** The chase camera's rise over the eye (GroundRide chase), the fans `fans` open (0 folded to 1). */
export function chaseRise(ride: GroundRide, fans: number): number | undefined {
  const ch = ride.chase
  if (!ch) return undefined
  if (ch.riseOpen === undefined) return ch.rise
  const k = Math.min(1, Math.max(0, finite(fans)))
  return ch.rise + (ch.riseOpen - ch.rise) * k
}

/** The chase camera's state one frame on (chaseStep): its distance share and its widening, degrees, and the speed it last saw. */
export interface ChaseState { share: number; fov: number; was: number }
export const freshChase = (): ChaseState => ({ share: NaN, fov: 0, was: NaN })

/**
 * The chase camera one frame on (`dt` seconds) at `speed` of `top` gibsons a second (GroundRide chase): its distance as
 * a share of VIEW's own and how many degrees wider the view is, eased toward where the speed puts them; gaining speed
 * at ACCEL's top rate (accel.to gibsons a second each second) puts it `surge` farther still, braking as much nearer. The
 * first frame is where it belongs, with no ease. Without `chase`, 1 and 0.
 */
export function chaseStep(c: ChaseState, speed: number, top: number, dt: number, ride: GroundRide): ChaseState {
  const ch = ride.chase
  if (!ch || ch.near === undefined) return { share: 1, fov: 0, was: speed }
  const x = top > 0 ? Math.min(1, Math.max(0, Math.abs(finite(speed)) / top)) : 0
  const gain = c.was === c.was && dt > 0 ? (Math.abs(finite(speed)) - Math.abs(c.was)) / dt : 0
  const surge = (ch.surge ?? 0) * Math.max(-1, Math.min(1, ride.accel.to > 0 ? gain / ride.accel.to : 0))
  const share = ch.near * (1 + (ch.far ?? 0) * x + surge)
  const fov = (ch.fov ?? 0) * x
  if (!(c.share === c.share) || !(dt > 0)) return { share, fov, was: speed }
  const k = 1 - Math.exp(-dt / Math.max(0.01, ch.ease ?? 0.4))
  return { share: c.share + (share - c.share) * k, fov: c.fov + (fov - c.fov) * k, was: speed }
}

/**
 * Whether a ride this fast is safe from going through a thin surface: the walk takes every gibson it crosses as a step
 * of its own, checked against the walls before it is taken, and a frame is walked in substeps of `subDt` seconds with
 * at most `crossings` such steps in each (store/walkFluid.ts FLUID_SUB_DT, FLUID_CROSSINGS_MAX). It is safe while a
 * substep at `speed` crosses fewer than that, with one to spare for a diagonal's second step.
 */
export function noTunnel(speed: number, subDt: number, crossings: number): boolean {
  return Math.ceil(Math.abs(finite(speed)) * subDt) <= crossings - 1
}
