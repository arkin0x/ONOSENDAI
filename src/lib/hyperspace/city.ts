/**
 * city.ts: the Cyber City at block 500,000 (owner, 2026-12-10: "the cyber city is an incredible sight to behold"), and
 * how a view of it is framed: 497 shards XOR placed at the port of block 500,000, the middle of hyperspace. A port is
 * its block's merkle root read as a coordinate, so the city's place is fixed and needs no stops synced.
 *
 * Pure: the view itself is store/cityView.ts viewCity, for the tutorial's card, the line scrubber, the View box and a
 * /C/ link alike.
 */

import { coordToXyz, hexToCoord, type Plane } from 'cyberspace-core'
import type { Position } from '../space'

export const CITY_HEIGHT = 500_000
/** Block 500,000's merkle root: its port, in ideaspace (the root's plane bit, its last, is 1). */
export const CITY_COORD = '31951c69428a95a46b517ffb0de12fec1bd0b2392aec07b64573e03ded31621f'
/** The view's zoom: one cell is 8 gibsons, so the city's 176 gibsons are 22 cells across. */
export const CITY_SCALE_EXP = 3
/** Where the camera stands from the city (cyberspace axes): out along the avenue that runs into the plaza, raised as the rig raises a side (about 29 degrees). */
export const CITY_FROM = { x: 0, y: 0, z: -1 } as const
/** The label the city's view carries, as any block's view does; a BUILD started from it keeps it. */
export const CITY_LABEL = `BLOCK ${CITY_HEIGHT} · PORT`

/**
 * How much room the framing gives the city, in cells each way from the
 * screen's middle: across (its 176 gibsons seen corner to corner from 29
 * degrees up) and up (the towers, under the tutorial's card). Tuned on
 * screenshots at 390 by 844 and 1440 by 900.
 */
const CITY_HALF_ACROSS = 18
const CITY_HALF_UP = 20

/**
 * How far out the camera stands, in cells, so the whole city is in view: on
 * a wide screen its height decides, on a phone held upright (a wide angle
 * across, CITY_HALF_ACROSS) its width does.
 */
export function cityFrameDistance(fovDeg: number, aspect: number): number {
  const up = Math.tan((fovDeg * Math.PI) / 360)
  const across = up * (aspect > 0 ? aspect : 1)
  return Math.max(CITY_HALF_ACROSS / across, CITY_HALF_UP / up)
}

/**
 * How far above the port the view looks, in gibsons: about the middle of the
 * towers (they stand up to 96 above the street), so the skyline sits in the
 * middle of the screen rather than above it. Inside the city's height-11
 * region, so the scan there opens the city's bag as one at the port does.
 */
export const CITY_LOOK_UP = 32n

/** The port of block 500,000, where a ride there lands (the arrival dais). */
export function cityPort(): { position: Position; plane: Plane } {
  const { x, y, z, plane } = coordToXyz(hexToCoord(CITY_COORD))
  return { position: { x, y, z }, plane }
}

/** Where the city's view looks: CITY_LOOK_UP above the port. */
export function cityPlace(): { position: Position; plane: Plane } {
  const { position, plane } = cityPort()
  return { position: { ...position, y: position.y + CITY_LOOK_UP }, plane }
}

/** Whether a place is the city's port itself, as a coordinate typed or kept names it. */
export function isCityPort(position: Position, plane: Plane): boolean {
  const port = cityPort()
  return plane === port.plane && position.x === port.position.x && position.y === port.position.y && position.z === port.position.z
}

/** Whether a place is the spot the city's view looks at (cityPlace): what is copied off that view names the city too. */
export function isCityLook(position: Position, plane: Plane): boolean {
  return isCityPort({ ...position, y: position.y - CITY_LOOK_UP }, plane)
}
