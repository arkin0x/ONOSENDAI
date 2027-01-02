/**
 * state.ts - UNDERTOW as it is this frame, for its look, its voice and its display to read (written by the ride:
 * scene/trackRide.ts and lib/ships/undertow/hover.ts). Plain numbers, no store, no three.
 */

export const undertowLive = {
  /** Each airbrake panel, 0 folded to 1 fully out. */
  brakeL: 0,
  brakeR: 0,
  /** The cushion: 0 at rest, toward 1 squeezed (a landing, a compression, high on a wall), toward -1 light (a crest, the air). */
  squeeze: 0,
  /** The hull's float over its glide path this frame, gibsons at scale 1 (squat, landing dip and bob already in). */
  float: 0.9,
  /** How fast and its top, gibsons a second. */
  speed: 0,
  top: 256,
  /** ACCEL's spool, 0 to 1. */
  accel: 0,
  /** In the air. */
  air: false,
  /** How high up a wall, 0 on the floor to 1 at the lip. */
  wall: 0,
  /** Scraping the lip now, 0 to 1 (sparks, the scrape sound), and which side (-1 left, 1 right). */
  lip: 0,
  lipSide: 0,
  /** The nose drawn ahead of the path, radians, positive to the right (ARC LAG). */
  noseYaw: 0,
  /**
   * The turn this frame, -1 hard left to 1 hard right (the steering and the airbrakes' bite, eased): the antigrav waves
   * stream out on the OUTSIDE of the turn (turn left, they push out to the right; owner, 2026-12-31), the fins swing.
   */
  turn: 0,
  /** The hull's sideways slide before the turn catches it, gibsons at scale 1, positive right (drawn, not ridden). */
  slide: 0,
  /** The ride's clock when it last landed, seconds (the dip, the thump). */
  landedAt: -Infinity,
  /**
   * How hard that landing hit the course, 0 (a gentle touchdown off a small crest) to 1 (a long, crooked fall): the
   * speed it cost as a share (tune.ts land), read by the impact's sparks, flash, squash, jolt and thud.
   */
  impact: 0,
  /**
   * Scraping a wall now, 0 to 1 (any contact with a curled wall, more the harder it is angled in and the higher up it;
   * tune.ts scrape): the sparks along the contact and the scrape sound. `scrapeSide` -1 left, 1 right.
   */
  scrape: 0,
  scrapeSide: 0,
  clock: 0,
}

export type UndertowLive = typeof undertowLive
