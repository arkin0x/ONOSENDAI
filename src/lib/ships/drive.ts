/**
 * drive.ts - the seam between a ship and fluid WALK (owner, RULED 2026-12-21:
 * "ship movement should be exactly the same as walk movement mechanically
 * speaking and protocol wise. just faster with automove settings").
 *
 * A ship moves nothing itself. Seated, it tells fluid WALK (store/walkFluid.ts)
 * what to hold and how fast, and the walk does the rest as it always does:
 * the smooth position, the walls, the crossings, the open segment, the
 * anchors, the proofs. This file is that message, with no imports, so the
 * walk's modules can read it without loading the ship's.
 *
 * | Field | Read by | What it changes while `seated` |
 * |---|---|---|
 * | cruise, burn | walkFluid wishNow | forward along the whole look at this many gibsons a second, with nothing held |
 * | thrust | walkFluid wishNow | the side and vertical thrusters' speed: WALK's own strafe and JUMP / DOWN holds, and the throttle's side push |
 * | side | walkFluid wishNow | the throttle's side push, -1 to 1 (a phone's thumb) |
 * | accel, decel | walkFluid substep | how fast the speed picks up and drops, gibsons a second per second |
 * | seated | fluidSwitch fluidOn | the walk is fluid, whatever the Settings switch says (a ship has no step WALK) |
 * | cap | walkFluid shipWish | the most all of it together may ask for: an empty tank's crawl (store/shipFuel.ts); no limit otherwise |
 * | ahead | walkFluid shipWish | a ground vehicle's most, while ground along its way is still loading (store/groundAhead.ts); no limit otherwise |
 * | asking | nothing in WALK | what shipWish asked for this frame, gibsons a second: what the fuel is worked out from |
 * | wall | walkFluid substep | a grid line this machine cannot cross: met as a wall, before the step is taken |
 * | onStop | useWalk stop | the walk stopped (a step that did not land, STOP): the throttle goes to zero |
 * | frozen | walkFluid wishNow | its WORK PAD is set down (store/workPadStore.ts): nothing it asks moves it, until the pad is stowed |
 * | gear | store/shipOrbit.ts | the throttle's step, -1 on the afterburner or back thrust: an orbit holds only the lowest gear, 1 |
 *
 * Not seated, nothing here is read and WALK is exactly what it was.
 */

import type { GroundRide } from './ground/ride'

export interface DrivePoint { x: bigint; y: bigint; z: bigint }

export const shipDrive = {
  /** In a ship now. */
  seated: false,
  /** Forward speed asked, gibsons a second: the throttle step's, the afterburner's top while held, negative for back thrust. */
  cruise: 0,
  /** The side and vertical thrusters' speed, gibsons a second. */
  thrust: 0,
  /** The throttle's own side push, -1 (left) to 1 (right). */
  side: 0,
  /** A kind with an analog band (the Brawler's): its sides already eased, -1 to 1, in place of the holds and the push; null for every other. */
  analogSide: null as number | null,
  /** What a full side push is then, gibsons a second (the band's top). */
  sideTop: 0,
  /** The seat's weapons aim from the ship seen from outside (VIEW behind you): its launchers at their own place, no seat dip. */
  outsideAim: false,
  /**
   * A ground vehicle's turn asked this frame, radians a second, positive to the right (store/useShip.ts groundFrame). On
   * a gravity well's core the walk turns its speed by it too (store/walkFluid.ts wellWalk), so the path curves with the
   * heading (store/groundWell.ts). 0 for every other seat.
   */
  turn: 0,
  /** Gibsons a second per second. */
  accel: 0,
  decel: 0,
  /** The most the ship may ask for, every direction together, gibsons a second. */
  cap: Infinity,
  /** A ground vehicle's most while the ground along its way is still loading (store/groundAhead.ts), gibsons a second. */
  ahead: Infinity,
  /** What it asked for this frame, gibsons a second (written by walkFluid). */
  asking: 0,
  /** Whether the one-gibson step from `from` to `to` crosses a line this machine cannot cross (store/useShip.ts). */
  wall: null as ((from: DrivePoint, to: DrivePoint) => boolean) | null,
  /** A step met such a line. */
  onWall: null as (() => void) | null,
  /** The walk stopped. */
  onStop: null as (() => void) | null,
  /** GRAVITY switched while seated (it is held off in a ship): the choice to go back to on getting out. */
  onGravity: null as ((on: boolean) => void) | null,
  /** Its WORK PAD is set down (store/workPadStore.ts): it cannot fly or thrust until the pad is stowed. */
  frozen: false,
  /** The throttle's step (0 stationary), or -1 while the afterburner or back thrust is held (store/useShip.ts apply). */
  gear: 0,
  /**
   * A vehicle that rides surfaces (lib/ships/ground/ride.ts; the Cyber Hornet): GRAVITY on in its seat, its forward laid
   * along the surface under it, no side or vertical thrust, and every solid block holding it to its face
   * (store/mossCaught.ts). Null for a ship that flies.
   */
  ground: null as GroundRide | null,
}

/**
 * A ground vehicle's way of facing, kept from the last frame the scene told it (lib/walkEye.ts walkFacing) and turned
 * with every wrap over an edge or up a wall (store/groundGrip.ts): what its forward goes by in a frame the scene has not
 * yet read the new view in (store/walkFluid.ts shipWish). Cyberspace axes.
 */
export const groundFacing = { valid: false, x: 0, y: 0, z: -1 }

/** Everything back to "no ship": for getting out, and for tests. */
export function resetShipDrive(): void {
  shipDrive.seated = false
  shipDrive.cruise = 0
  shipDrive.thrust = 0
  shipDrive.side = 0
  shipDrive.analogSide = null
  shipDrive.sideTop = 0
  shipDrive.outsideAim = false
  shipDrive.accel = 0
  shipDrive.decel = 0
  shipDrive.turn = 0
  shipDrive.cap = Infinity
  shipDrive.ahead = Infinity
  shipDrive.asking = 0
  shipDrive.frozen = false
  shipDrive.gear = 0
  shipDrive.ground = null
}
