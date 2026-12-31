/**
 * shipFlightState.ts - what a ship's look and sound are told about its flight: one plain object, written by the
 * flight side every frame and only read here (ships/BRIEF.md, the contract between the two halves of the ships work).
 *
 * Nothing in it is a fixed number of gibsons: the cockpit's instruments and the engine's voice follow the speed as a
 * SHARE of the ship's top speed (speedShare), so a ship's throttle steps can be whatever its definition says.
 *
 * Signs: yawRate above zero turns left (counter-clockwise seen from above, three.js's turn about +Y), pitchRate above
 * zero lifts the nose, strafe above zero slides right, lift above zero rises.
 */

export interface ShipFlightState {
  /** The throttle step chosen, 0 for stopped. */
  step: number
  /** The speed now, gibsons a second. */
  speed: number
  /** The speed asked for (the chosen step's, or the top speed on the afterburner), gibsons a second. */
  speedAsked: number
  /** The most this ship does, on the afterburner, gibsons a second. */
  topSpeed: number
  /** The afterburner, 0 (off) to 1 (full). */
  burn: number
  /** The turn, radians a second; above zero turns left. */
  yawRate: number
  /** The nose's rise, radians a second; above zero lifts it. */
  pitchRate: number
  /** The slide sideways, -1 (left) to 1 (right). */
  strafe: number
  /** The slide up or down, -1 (down) to 1 (up). Left out by a ship that has none. */
  lift?: number
  /** The ship's throttle steps, gibsons a second, slowest first (0 included): the rails mark each. Left out, no marks. */
  steps?: readonly number[]
  /** Someone is in the seat. */
  seated: boolean
  // What every ship's display, lights and voice may read besides (owner, 2026-12-22: each ship has its own of those;
  // only what goes in is shared). All optional: a ship flies with none of them given.
  /** How hard the speed is coming down, 0 (holding or gaining) to 1. */
  brake?: number
  /** Which way the nose points, degrees 0 to 360, 0 toward the Black Sun, growing to the right. */
  heading?: number
  /** The way to the nearest marked thing from the nose, degrees, above zero to the right; null with nothing marked. */
  target?: number | null
  /** How far above the nose that thing stands, degrees, below zero under it, in the ship's own frame as it is tilted (look/senses.ts aboveOf); null with nothing marked. */
  targetAbove?: number | null
  /** Gibsons to the nearest terrain below the hull; null when none is near, or not known (always null for now: nothing measures it yet). */
  ground?: number | null
  /** How far the ship leans into a slide or a turn, -1 (left) to 1 (right): for its look from outside. */
  lean?: number
  /** What it runs on has this much left, 0 to 1: always 1 for a ship that never runs out. Low at a fifth; empty at nothing. */
  fuel?: number
  fuelLow?: boolean
  fuelEmpty?: boolean
  /** Seated, but the camera is away in a free VIEW and the throttle is at zero: the ship idles, quietly. */
  parked?: boolean
  /** Held in a parking orbit: the engine falls silent while the orbit carries the ship. */
  docked?: boolean
}

/** A ship at rest with nobody in it. */
export function makeShipFlightState(topSpeed = 1): ShipFlightState {
  return { step: 0, speed: 0, speedAsked: 0, topSpeed, burn: 0, yawRate: 0, pitchRate: 0, strafe: 0, lift: 0, seated: false, brake: 0, heading: 0, target: null, targetAbove: null, ground: null, lean: 0, fuel: 1, fuelLow: false, fuelEmpty: false }
}

const share = (v: number, top: number): number => (top > 0 && Number.isFinite(v) ? Math.min(1, Math.max(0, v / top)) : 0)

/** The speed now as a share of the top speed, 0 to 1. */
export function speedShare(s: Pick<ShipFlightState, 'speed' | 'topSpeed'>): number {
  return share(Math.abs(s.speed), s.topSpeed)
}

/** The speed asked for as a share of the top speed, 0 to 1. */
export function askedShare(s: Pick<ShipFlightState, 'speedAsked' | 'topSpeed'>): number {
  return share(Math.abs(s.speedAsked), s.topSpeed)
}

/** A number held to a range; 0 for one that is not a number. */
export function clampTo(v: number | undefined, lo: number, hi: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0
}
