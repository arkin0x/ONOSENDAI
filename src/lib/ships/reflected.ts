/**
 * reflected.ts - the ship you sit in as a gravity well reflects it, while the camera is in its seat: the light ship, as
 * other people's are drawn, since it is some ten pixels there.
 *
 * Made once a kind, as you sit down in it (scene/Avatar.tsx), where the cockpit is made anyway, and kept for as long as
 * the page is open: a thousand triangles or so. Even the light one takes tens of milliseconds on a phone, which made as a
 * room with a well is entered would be a stall in the middle of a flight.
 */

import type { Object3D } from 'three'
import { shipOutside } from './outside'

const made = new Map<string, Object3D | null>()

export function reflectedShip(id: string): Object3D | null {
  let ship = made.get(id)
  if (ship === undefined) made.set(id, ship = shipOutside(id)?.build(true).object ?? null)
  return ship
}
