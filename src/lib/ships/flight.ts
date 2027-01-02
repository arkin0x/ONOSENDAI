/**
 * flight.ts - a ship's flight as LOOK reads it (the contract between the two
 * builders, onosendai/ships/DESIGN.md): one plain object, written every frame
 * while you sit in a ship and once more as you get out. The cockpit and the
 * sound read it in their own frames; nothing here re-renders anything.
 *
 * Every speed is gibsons a second. Turn rates are radians a second.
 */

import type { Cockpit } from './look/cockpit'
import type { ShipFlightState } from './look/shipFlightState'

export interface ShipFlight {
  /** In the ship now. */
  seated: boolean
  /** The ship kind's id (lib/ships/shipDef.ts), '' when not seated. */
  kind: string
  /** The throttle's step, 0 stationary. */
  step: number
  /** How fast it goes now: the length of its velocity. */
  speed: number
  /** How fast it goes along its nose now, negative backing (lib/ships/rearView.ts reads it). */
  forward?: number
  /** How fast it is asked to go forward: the step's speed, or the top speed while the afterburner is held. */
  asked: number
  /** A kind with an analog band (shipDef.ts ShipKind analog): the lever's share of the band at step 0, 0 to 1; else 0. */
  ease?: number
  /** The afterburner's top speed. */
  top: number
  /** The afterburner, 0 off to 1 fully on, eased. */
  burn: number
  /** Turning: positive to the right. */
  yawRate: number
  /** Positive nose up. */
  pitchRate: number
  /** Side thrust, -1 left to 1 right. */
  strafe: number
  /** Vertical thrust, -1 down to 1 up. */
  lift: number
  /** Back thrust held. */
  reverse: boolean
  /** Seated, but away from the controls in a free VIEW, the throttle at zero (store/useShip.ts shipParked). */
  parked?: boolean
  /** Held in a parking orbit (store/shipOrbit.ts): the orbit carries it, the engine falls silent. */
  docked?: boolean
  /** What is left in the tank, 0 to 1 (store/shipFuel.ts): always 1 in a ship that never runs out. */
  fuel: number
  /** The tank is low: a fifth or less. */
  fuelLow: boolean
  /** The tank is empty. */
  fuelEmpty: boolean
  /** How much of its power the ship has, 0 to 1: under 1 only with an empty tank. */
  thrustShare: number
  /** The look's pitch against the walker's up, radians, positive nose up. */
  pitch?: number
  /** A ground vehicle (lib/ships/ground/ride.ts): ACCEL held, 0 to 1, eased. */
  accel?: number
  /** A ground vehicle: its lean into the turn, radians, positive leaning right (only how it looks). */
  lean?: number
  /** A ground vehicle: how open its fans are, 0 folded to 1 open. */
  fans?: number
  /** A ground vehicle: where the speed puts its fans, which they move toward (lib/ships/ground/ride.ts fansStep): its sounds go by it, so they start as the fans start to move. */
  fansTo?: number
  /** A ground vehicle: how far the chase camera rolls with the lean, radians (scene/Scene.tsx). */
  camRoll?: number
  /** A ground vehicle: the chase camera's distance, a share of VIEW's own, and how many degrees wider its view is (lib/ships/ground/ride.ts chaseStep). */
  chase?: number
  chaseFov?: number
  /** A ground vehicle: off the ground (a jump, or off a ledge), and whether that began as a jump. */
  air?: boolean
  leapt?: boolean
}

/**
 * Whether a ground vehicle is off the ground, when something other than the walk's own fall carries it (the test
 * course, scene/trackRide.ts: the bike leaps off the course while the walker hops in place under it). While `on`, its
 * `air` and `leapt` are the vehicle's, so one takeoff is one jump sound and one landing one thump (owner, 2026-12-31:
 * "if I hold the jump button ... I hear the jump sound again mid-air").
 */
export const airCarrier = { on: false, air: false, leapt: false }

/** The vehicle's air: the carrier's while it is on, else the walk's fall (`rose`: it began as a jump). */
export function groundAir(fall: { rose?: boolean; v0: number } | null, carrier: { on: boolean; air: boolean; leapt: boolean } = airCarrier): { air: boolean; leapt: boolean } {
  if (carrier.on) return { air: carrier.air, leapt: carrier.air && carrier.leapt }
  return { air: fall !== null, leapt: fall !== null && (fall.rose ?? fall.v0 > 0) }
}

export const shipFlight: ShipFlight = { seated: false, kind: '', step: 0, speed: 0, asked: 0, top: 0, burn: 0, yawRate: 0, pitchRate: 0, strafe: 0, lift: 0, reverse: false, fuel: 1, fuelLow: false, fuelEmpty: false, thrustShare: 1 }

/** The sound a kind of ship makes (LOOK's): FLIGHT calls these, never the other way round. */
export interface ShipSound {
  /** You sat down. */
  enter(): void
  /** Every frame while seated, `dt` seconds since the last. */
  update(f: ShipFlight, dt: number): void
  /** You got out. */
  exit(): void
  /** TERRAIN is gone: let go of everything. */
  dispose(): void
}

/** What LOOK gives a kind of ship: all optional, so a ship flies with none of it (a plain frame, no sound). */
export interface ShipLook {
  /** It has a cockpit of its own, drawn in the scene (scene/ShipCockpitLayer.tsx): no plain frame over it. */
  cockpit?: boolean
  /** That cockpit's builder, with its display and its lights, and the flight as it reads it (lib/ships/looks.ts fills it every frame while seated). */
  buildCockpit?: () => Cockpit
  state?: ShipFlightState
  sound?: ShipSound
  /** The ship as a model made in code, in render axes, the nose toward -Z: its prize toy and its cards' pictures. */
  geometry?: () => { positions: Float32Array; colors: Float32Array; index: number[] }
  /** The hotbar's picture (an image URL). */
  icon?: string
  /**
   * A model that comes in a chunk of its own (brawler/data.ts): `load` fetches it (once), `loaded` says whether it has
   * come. Until then nothing of the ship is drawn (ready.ts) and its geometry is empty. Left out, the model is in the page.
   */
  model?: { load: () => Promise<unknown>; loaded: () => boolean }
  /**
   * A display of its own drawn on the screen from the seat, over the scene (terrain/ShipScreenHud.tsx): an SVG picture's
   * inside for a screen `w` by `h` CSS pixels at `speed` of `top` gibsons a second, kept above the bottom `clearBottom`
   * share where the controls are. Left out, none.
   */
  screenHud?: (o: { w: number; h: number; speed: number; top: number; clearBottom?: number; keepAbove?: number; outside?: boolean }) => string
  /**
   * What else that display shows, as a short text: it is drawn again when this changes, as when the speed does (TRIARCH's
   * throttle step, its weapons and its laser's focus: triarch/hud.ts). Left out, only the speed and the screen redraw it.
   */
  screenHudKey?: () => string
  /**
   * That display is the whole screen's (TRIARCH's: gauges at the edges, a reticle in the middle): it is drawn from behind
   * in VIEW as from the seat (`outside` true there), the plain speed plate is not, and it claims no box of the page
   * (terrain/ShipScreenHud.tsx), so markers and labels are not pushed off the whole screen.
   */
  screenHudWhole?: boolean
  /**
   * Where a missile fired from the seat (its WEAPON's LAUNCH, store/useSwarm.ts) leaves from, in the world: from the eye
   * `eye` along the frame's F, its right R and up V; `side` 1 right, -1 left; `shot` the barrage's count. Written into
   * `out`, and the way it leaves (unit) into `dir`. `lead`: how far it first flies that way, cells, or 'sweep', the
   * swarm pod's own sweep out of the pack (lib/swarm/swarmFlight.ts planFlight). `scatter`: its volley's spread round
   * the aim against the pod's (1 the same; lib/swarm/swarmRules.ts scatterOffset). `side` 1 is the launcher drawn on
   * the screen's right. Left out, the pod's own launchers.
   *
   * `near`: the seat's near pass (scene/SwarmFx.tsx bodyNear), a missile drawn through the cockpit over its first few
   * ship units: `scale` the ship's drawn size (its cockpit's units to the field's cells), `order` the render order to draw
   * it at (null: just over the cockpit), `hand` told every frame whether the field is drawn mirrored. Left out, no near pass.
   * `held`: LAUNCH held (true) or let go (false) at `now`, ms (whatever the ship's launchers do while held); `reset`, for tests.
   */
  launchFrom?: {
    at: (eye: readonly number[], f: { F: readonly number[]; R: readonly number[]; V: readonly number[] }, side: 1 | -1, shot: number, out: number[], dir: number[]) => number[]
    lead: number | 'sweep'
    scatter?: number
    fired?: (side: 1 | -1, shot: number) => void
    near?: { scale: number; order: () => number | null; hand: (h: 1 | -1) => void }
    held?: (on: boolean, now: number) => void
    reset?: () => void
  }
}

const looks = new Map<string, ShipLook>()

/** LOOK's parts for the ship kind `id` (wired in lib/ships/looks.ts). */
export function registerShipLook(id: string, look: ShipLook): void {
  looks.set(id, { ...(looks.get(id) ?? {}), ...look })
}

export function shipLook(id: string): ShipLook {
  return looks.get(id) ?? {}
}

/** Every kind's LOOK, for what is told to all of them at once (a launch held or let go, store/useSwarm.ts). */
export function shipLooks(): Iterable<ShipLook> {
  return looks.values()
}
