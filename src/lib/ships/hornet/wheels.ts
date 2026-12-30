/**
 * wheels.ts - the Hornet's tyres turning with the ground (owner, 2026-12-31: "the wheels don't spin ... make them
 * relative to the speed"): turns = distance / the tyre's round, from the speed along the nose (on a course, the
 * course's own speed: store/useShip.ts f.forward); in the air they coast down slowly. Past HORNET_WHEEL_SMEAR turns a
 * second they smear round (body.ts wheels), as a wheel too fast to see does. One per drawn bike: the saddle's and the
 * one seen from behind keep their own.
 */
import { shipFlight } from '../flight'
import { HORNET_SCALE, HORNET_WHEEL_R, HORNET_WHEEL_SMEAR } from './look'

/** Steps a bike's tyres by the time since its last call; `turn(turns, smear)` is body.wheels. */
export function wheelStepper(turn: (turns: number, smear: number) => void): () => void {
  let turns = 0, spin = 0, last = -1
  const round = 2 * Math.PI * HORNET_WHEEL_R * HORNET_SCALE
  return () => {
    const now = performance.now(), dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, (now - last) / 1000))
    last = now
    const v = shipFlight.forward ?? shipFlight.speed ?? 0
    spin = shipFlight.air ? spin * Math.exp(-dt / 2.5) : Math.abs(v) / round
    turns += spin * dt * (v < 0 ? -1 : 1)
    turn(turns, (spin - HORNET_WHEEL_SMEAR[0]) / (HORNET_WHEEL_SMEAR[1] - HORNET_WHEEL_SMEAR[0]))
  }
}
