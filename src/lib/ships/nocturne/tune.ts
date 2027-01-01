/**
 * tune.ts - NOCTURNE's knobs (owner, 2027-01-01: "get all 3 hovercraft live so we can test ... feel out their handling
 * and performance to tune them"). The same knobs as UNDERTOW's (undertow/tune.ts), each written out; a knob UNDERTOW
 * gains later is UNDERTOW's here until it is set. NOCTURNE is the heavy one: slow to climb, coasts longest, the steadiest
 * path, the strongest airbrake bite, the highest float with almost no dip on a landing. First guesses, to tune after the
 * owner's ride. Speeds in gibsons a second, rates in gibsons a second per second, angles in degrees, times in seconds.
 */

import type { HoverTune } from '../hover/profile'
import { UNDERTOW_TUNE } from '../undertow/tune'

export const NOCTURNE_TUNE: HoverTune = {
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
  /** STEERING CAP: the slowest, about 53 deg/s kept at 256: the corners are the airbrakes'. */
  steer: { degS: 80, halfAt: 96, floor: 0.66 },
  /** AIRBRAKES: the strongest bite, the cheapest, a slower panel. */
  airbrakeBiteDeg: 40,
  airbrakeCost: 0.06,
  airbrakeTau: 0.11,
  airbrakeFrom: 0.9,
  fullBrake: 150,
  /** BANK: the least roll. */
  bank: { maxDeg: 2.5, camShare: 0, tau: 0.42 },
  /** FLOAT: the highest, a slow bob, squats little and lands with almost no dip. */
  float: { height: 1.2, squat: 0.25, landDip: 0.15, landS: 0.45, bob: 0.07, bobHz: 0.25 },
  wallRide: { gravity: 0, lipBand: 0, lipCost: 0.9 },
  floatControl: { min: 0.6, max: 1.8, start: 1.2 },
  /** WELL FLING: slow to take, long to keep (weaker at once). */
  wellFling: 0.9,
  /** WELL CORE: an 8 at its heart (the design's proposal, not ruled). */
  wellCore: 8,
  /** SIZE: the design is 16.9 long: about 8.8 g drawn, the biggest. */
  size: 0.52,
  pads: { steerPx: 60, drivePx: 70, dead: 3 },
  seat: { horizon: 1 / 3, crown: 0.62, back: 0, down: 0 },
}
