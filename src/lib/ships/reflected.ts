/**
 * reflected.ts - the ship you sit in seen from outside: the whole one from behind you in VIEW, and the light one as a
 * gravity well reflects it while the camera is in its seat, as other people's are drawn, since it is some ten pixels there.
 *
 * Each is made once a kind, while you sit in it (scene/ships/useShipsMade.ts), and kept for as long as the page is open:
 * made as you first look, or as a room with a well is entered, it would be a stall in the middle of a flight.
 */

import type { Object3D } from 'three'
import { shipOutside } from './outside'

const made = { whole: new Map<string, Object3D | null>(), light: new Map<string, Object3D | null>() }

function once(id: string, lite: boolean): Object3D | null {
  const of = lite ? made.light : made.whole
  let ship = of.get(id)
  if (ship === undefined) of.set(id, ship = shipOutside(id)?.build(lite).object ?? null)
  return ship
}

/** The light ship. */
export const reflectedShip = (id: string): Object3D | null => once(id, true)
/** The whole ship. */
export const outsideShip = (id: string): Object3D | null => once(id, false)
/** The light ship if it is made already: what stands in for the whole one until that is ready. */
export const lightShipMade = (id: string): Object3D | null => made.light.get(id) ?? null
