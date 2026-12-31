/**
 * rightShip.ts - RIGHT SHIP (owner, 2026-12-31: "add a button that appears in the top right underneath the 3D compass
 * that rights your ship to a Y up orientation"): righting a ship is the sailor's word for bringing it upright again.
 *
 * | | |
 * |---|---|
 * | shows | in a ship that flies, its top more than RIGHT_SHIP_TILT (15 degrees) off upright; held in an orbit, turned more than that from the orbit's own upright (belly to the core, nose along the lane) |
 * | a press, or H | flying: upright on the world's up over RIGHT_SHIP_S, the heading kept (store/shipAttitude.ts shipRightStart); held in an orbit: home now, where the 15 minutes' return would take it (store/shipOrbit.ts orbitRight) |
 * | the button | hud/RightShipButton.tsx, under the compass |
 *
 * The store says only whether it shows, written as that changes (rightShipFrame, each frame of the walk).
 */

import { create } from 'zustand'
import type { AxisDirection } from '../lib/space'
import { RIGHT_SHIP_S, RIGHT_SHIP_TILT, shipAtt, shipRightStart, shipRighting, shipTilt } from './shipAttitude'
import { orbitHeld, orbitRight, orbitTilt } from './shipOrbit'

export const useRightShip = create<{ shows: boolean }>(() => ({ shows: false }))

/** The key that rights the ship on a keyboard. */
export const RIGHT_SHIP_KEY = 'H'

/** Each frame of the walk: whether RIGHT SHIP shows, `up` the world's up (the walk's own: lib/walkDown.ts). */
export function rightShipFrame(up: AxisDirection): void {
  let shows = false
  if (shipAtt.on && !shipRighting()) shows = orbitHeld() ? orbitTilt() > RIGHT_SHIP_TILT : shipTilt(up) > RIGHT_SHIP_TILT
  if (useRightShip.getState().shows !== shows) useRightShip.setState({ shows })
}

/** Right the ship (the button, H), `up` the world's up. False when there is no ship to right. */
export function rightShip(up: AxisDirection): boolean {
  if (!shipAtt.on) return false
  if (orbitHeld()) return orbitRight(RIGHT_SHIP_S)
  return shipRightStart(up)
}
