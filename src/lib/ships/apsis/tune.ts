/**
 * tune.ts - APSIS's knobs (owner, 2027-01-01: "get all 3 hovercraft live so we can test ... feel out their handling and
 * performance to tune them"). The same knobs as UNDERTOW's (undertow/tune.ts), each written out; a knob UNDERTOW gains
 * later is UNDERTOW's here until it is set. APSIS is the light one: low, quick to steer, quick to climb, the lowest float,
 * sheds speed sooner off the throttle. First guesses, to tune after the owner's ride.
 * Speeds in gibsons a second, rates in gibsons a second per second, angles in degrees, times in seconds.
 */

import type { HoverTune } from '../hover/profile'
import { UNDERTOW_TUNE } from '../undertow/tune'
import { HANDLING, withHandling } from '../hover/handling'

/** APSIS's first tune, its steering and airbrake at full strength (hover/handling.ts scales them: APSIS_TUNE). */
const APSIS_BASE: HoverTune = {
  ...UNDERTOW_TUNE,
  top: 256,
  steps: [0, 64, 128, 192, 256],
  /** CLIMB: rest to 256 in about 4.5 s (UNDERTOW about 4.9). */
  climb: { from: 26, to: 70, rampS: 2.8 },
  stageAccel: 46,
  /** COAST: light, it sheds speed a little sooner. */
  coast: { decel: 26, ease: 22 },
  /** ARC LAG: the path follows the nose closest of the three. */
  arcLag: 0.08,
  noseLeadDeg: 8,
  /** STEERING CAP: the quickest at first, about 77 deg/s at 256 (before the handling line: hover/handling.ts). */
  steer: { degS: 100, halfAt: 96, floor: 0.74 },
  /**
   * TURN (hover/profile.ts): held softly under 66 degrees a second and eased in (90% in 0.28 s), so a full stick at 256 gives
   * about 60 (WRACKLINE's 256 corner asks 57) and never hooks late (owner, 2027-01-01: "starts out fine and then a split
   * second later I'm hooking way too hard"; 108 degrees a second it was, the steering's airbrake biting on top).
   */
  turn: { mostDeg: 66, inS: 0.28, outS: 0.22 },
  /** AIRBRAKES: a light bite (28 was: the steering's last tenth opened it and the turn jumped), a little dearer. */
  airbrakeBiteDeg: 14,
  airbrakeCost: 0.09,
  airbrakeTau: 0.08,
  airbrakeFrom: 0.9,
  /** AUTO AIRBRAKE: only past full lock, held (undertow/tune.ts autoAirbrake). */
  autoAirbrake: { satAt: 0.995, turnAt: 0.8, holdS: 0.25, easeS: 0.45, overPx: 28 },
  fullBrake: 160,
  /** BANK: a touch more roll than UNDERTOW, still slight (the owner's rule for floating craft). */
  bank: { maxDeg: 5, camShare: 0, tau: 0.22 },
  /** FLOAT: the lowest, a quicker bob; squats more at speed. */
  float: { height: 0.6, squat: 0.35, landDip: 0.42, landS: 0.28, bob: 0.04, bobHz: 0.45 },
  wallRide: { gravity: 0, lipBand: 0, lipCost: 0.9 },
  /** FLOAT HEIGHT's range, gibsons at scale 1 (the pilot sets it in flight: `height` below). */
  floatControl: { min: 0.3, max: 1.3, start: 0.7 },
  /**
   * FLOAT HEIGHT, APSIS's technique (owner, 2027-01-01): R raises, F lowers (the HEIGHT rocker on a phone), bottom to top
   * in 0.9 s. Low: 15% more steering and the full acceleration, but a dip at speed bottoms it out (a 1024 dip at 256
   * does, at the lowest). High: 15% less steering and 40% less acceleration (owner, 2027-01-02: "instead of a speed cap
   * though, high float should reduce acceleration"; 230 at most was), rides every dip; 256 at every height. Crests (owner, 2027-01-02: "at MINIMUM float he
   * still flew off the track on the bumps"; "not all or nothing ... a critical point near 70% float where grip is lost"):
   * up to 65% the hold is 240, over any crest of THE TIDEWAY at 256 (its dip's crest presses about 210 flat out); from
   * there it falls in a smooth step through the knee at 77% to 25 at 90% and over, so grip goes at about 71%
   * (technique.ts heightHold; lap-sim sweep in floatSweep.test.ts). Under it, the hull rides up over a crest by the height
   * (`crestRise` at the highest), following the bumps less tightly as the float rises. Air costs 6% of the speed a second.
   */
  height: { rateS: 0.9, start: 0.4, steerLow: 1.15, steerHigh: 0.85, accelHigh: 0.6, stiff: 120, bottomCost: 0.6, holdLow: 240, holdHigh: 25, holdKnee: 0.774, holdWidth: 0.126, crestRise: 0.55, launchK: 0.12, launchMost: 24 },
  jump: false,
  /** AIR: the shared rule (undertow/tune.ts air), a little harsher for the light craft: a high float that launches pays. */
  air: { drag: 0.07, decel: 14 },
  /** LANDING IMPACT: the shared rule; the light hull jolts harder and a smaller cost is a full hit. */
  land: { perS: 0.09, freeDeg: 4, perDeg: 0.013, most: 0.45, hardAt: 0.22, joltG: 0.26 },
  /**
   * EDGE SCRAPE: the shared rule (undertow/tune.ts scrape: walls ride free, only a piece's edge costs), a touch harsher;
   * `touch` UNDERTOW's 2.7 in proportion to the hull's width as drawn (6.8 across at 0.48 to its 6.9 at 0.6).
   */
  scrape: { touch: 2.1, base: 0.34, decel: 22, angle: 1.3 },
  /** WELL FLING: the strongest. */
  wellFling: 1.2,
  wellCore: 4,
  /** SIZE: the design is 15.6 long: about 7.5 g drawn (UNDERTOW about 7.8). */
  size: 0.48,
  pads: { steerPx: 52, drivePx: 70, dead: 3, lockPx: 16, lockS: 0.6 },
  seat: { horizon: 1 / 3, crown: 0.62, back: 0, down: 0 },
}

/** APSIS's knobs as ridden: its handling line applied (hover/handling.ts). */
export const APSIS_TUNE: HoverTune = withHandling(APSIS_BASE, HANDLING.apsis)
