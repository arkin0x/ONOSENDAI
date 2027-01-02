/**
 * tune.ts - NOCTURNE's knobs (owner, 2027-01-01: "get all 3 hovercraft live so we can test ... feel out their handling
 * and performance to tune them"). The same knobs as UNDERTOW's (undertow/tune.ts), each written out; a knob UNDERTOW
 * gains later is UNDERTOW's here until it is set. NOCTURNE is the heavy one: slow to climb, coasts longest, the steadiest
 * path, the strongest airbrake bite, the highest float with almost no dip on a landing. First guesses, to tune after the
 * owner's ride. Speeds in gibsons a second, rates in gibsons a second per second, angles in degrees, times in seconds.
 */

import type { HoverTune } from '../hover/profile'
import { UNDERTOW_TUNE } from '../undertow/tune'
import { HANDLING, withHandling } from '../hover/handling'

/** NOCTURNE's first tune, its steering and airbrake at full strength (hover/handling.ts scales them: NOCTURNE_TUNE). */
const NOCTURNE_BASE: HoverTune = {
  ...UNDERTOW_TUNE,
  top: 256,
  steps: [0, 64, 128, 192, 256],
  /** CLIMB: rest to 256 in about 5.9 s, the slowest. */
  climb: { from: 20, to: 54, rampS: 3.6 },
  stageAccel: 32,
  /** COAST: heavy, it coasts longest. */
  coast: { decel: 16, ease: 16 },
  /** ARC LAG: the path follows furthest behind, the tail swinging wide. */
  arcLag: 0.16,
  noseLeadDeg: 11,
  /** STEERING CAP: about 53 deg/s at 256 before the soft ceiling: the corners are the airbrakes'. */
  steer: { degS: 80, halfAt: 96, floor: 0.66 },
  /** AIRBRAKES: the strongest bite, the cheapest, a slower panel. */
  airbrakeBiteDeg: 40,
  airbrakeCost: 0.06,
  airbrakeTau: 0.11,
  airbrakeFrom: 0.9,
  /** AUTO AIRBRAKE: only past full lock, held (undertow/tune.ts autoAirbrake). */
  autoAirbrake: { satAt: 0.995, turnAt: 0.8, holdS: 0.25, easeS: 0.45, overPx: 28 },
  fullBrake: 150,
  /** BANK: the least roll. */
  bank: { maxDeg: 2.5, camShare: 0, tau: 0.42 },
  /** FLOAT: the highest, a slow bob, squats little and lands with almost no dip. */
  float: { height: 1.2, squat: 0.25, landDip: 0.15, landS: 0.45, bob: 0.07, bobHz: 0.25 },
  wallRide: { gravity: 0, lipBand: 0, lipCost: 0.9 },
  floatControl: { min: 0.6, max: 1.8, start: 1.2 },
  /**
   * DRIFT, NOCTURNE's technique (owner, 2027-01-01: the floaty one): the nose turns at once, the path follows it at 4.2
   * of the slip a second (6.2 with both airbrakes out), so the hull slides on along its old way, up to 20 degrees
   * sideways. One airbrake out pivots the nose 35 degrees a second more. The slide costs up to 25% of the speed a second
   * fully sideways. Made calmer after the first ride (grip 2.2, pivot 95, slide 40 were: the path caught up with the nose
   * half a second late and hooked, 88 degrees a second).
   */
  drift: { grip: 4.2, brakeGrip: 2, pivotDeg: 35, maxSlipDeg: 20, slipCost: 0.25, movingAt: 24 },
  /**
   * TURN (hover/profile.ts): held softly under 64 degrees a second and eased in (90% in 0.3 s): a full stick at 256 gives about
   * 55, the slide showing the rest; WRACKLINE's 256 corner asks 57, its line a little less.
   */
  turn: { mostDeg: 64, inS: 0.3, outS: 0.25 },
  /** SOFT FLOAT: a soft, slow spring: it sinks in a dip, lifts over a crest and bobs after. */
  spring: { hz: 0.9, zeta: 0.3, give: 0.006, most: 0.5 },
  jump: false,
  /** AIR: the shared rule (undertow/tune.ts air), a little kinder for the heavy craft's momentum. */
  air: { drag: 0.05, decel: 10 },
  /** LANDING IMPACT: the shared rule; the heavy hull soaks a little more before a full hit, and jolts less. */
  land: { perS: 0.07, freeDeg: 5, perDeg: 0.011, most: 0.4, hardAt: 0.28, joltG: 0.18 },
  /**
   * EDGE SCRAPE: the shared rule (undertow/tune.ts scrape: walls ride free, only a piece's edge costs), a little kinder;
   * `touch` UNDERTOW's 2.7 in proportion to the hull's width as drawn (8.4 across at 0.52 to its 6.9 at 0.6).
   */
  scrape: { touch: 2.8, base: 0.26, decel: 18, angle: 1.1 },
  /** WELL FLING: slow to take, long to keep (weaker at once). */
  wellFling: 0.9,
  /** WELL CORE: an 8 at its heart (the design's proposal, not ruled). */
  wellCore: 8,
  /** SIZE: the design is 16.9 long: about 8.8 g drawn, the biggest. */
  size: 0.52,
  pads: { steerPx: 60, drivePx: 70, dead: 3, lockPx: 16, lockS: 0.6 },
  seat: { horizon: 1 / 3, crown: 0.62, back: 0, down: 0 },
}

/** NOCTURNE's knobs as ridden: its handling line applied (hover/handling.ts). */
export const NOCTURNE_TUNE: HoverTune = withHandling(NOCTURNE_BASE, HANDLING.nocturne)
