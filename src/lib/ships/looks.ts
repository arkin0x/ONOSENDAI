/**
 * looks.ts - where each ship kind's LOOK is wired to its flight
 * (lib/ships/flight.ts registerShipLook): its voice, its model, and whether
 * it has a cockpit of its own (drawn in the scene: scene/ShipCockpitLayer.tsx).
 *
 * The look side reads the flight in its own shape
 * (look/shipFlightState.ts); `lookState` is that shape, filled from
 * shipFlight every frame while seated, by the voice's update, which the
 * flight side calls first each frame (store/useShip.ts tickShip). The one
 * difference in meaning: the flight's yawRate is positive to the right, the
 * look's to the left.
 */

import { registerShipLook, shipFlight, type ShipFlight } from './flight'
import { SKIFF } from './shipDef'
import { makeShipFlightState, type ShipFlightState } from './look/shipFlightState'
import { firstShipGeometry } from './look/shipItem'
import firstShipIcon from './look/firstShip.png'
import { shipSound } from './sound/shipSound'

/** The Skiff's flight as its cockpit and its voice read it. */
export const skiffLookState: ShipFlightState = makeShipFlightState(SKIFF.burn)

/** Fill a look's state from the flight. */
export function toLookState(out: ShipFlightState, f: ShipFlight, steps: readonly number[]): ShipFlightState {
  out.seated = f.seated
  out.step = f.step
  out.speed = f.speed
  out.speedAsked = f.asked
  out.topSpeed = f.top > 0 ? f.top : out.topSpeed
  out.burn = f.burn
  out.yawRate = -f.yawRate
  out.pitchRate = f.pitchRate
  out.strafe = f.strafe
  out.lift = f.lift
  out.steps = steps
  return out
}

registerShipLook(SKIFF.id, {
  cockpit: true,
  icon: firstShipIcon,
  geometry: firstShipGeometry,
  sound: {
    enter: () => shipSound.enter(toLookState(skiffLookState, shipFlight, SKIFF.steps)),
    update: (f) => shipSound.update(toLookState(skiffLookState, f, SKIFF.steps)),
    exit: () => { skiffLookState.seated = false; skiffLookState.speed = 0; skiffLookState.burn = 0; shipSound.exit() },
    dispose: () => shipSound.dispose(),
  },
})
