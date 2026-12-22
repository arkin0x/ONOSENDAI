/**
 * nearStation.ts - the hyperspace station of a place that is not where you
 * stand: the stop nearest it, how far that is as a region height, and whether
 * you could get from the stop to the place (owner, 2026-12-21: "when you're
 * viewing a random place in cyberspace it's easy to find out what block you
 * need to travel to and if that trip is possible"). Read by the View panel's
 * STATION line (hud/StationLine.tsx) and a saved chunk's "near block"
 * (terrain/SavedChunks.tsx).
 *
 * The station is findStation's, the one the HYPERSPACE panel names for you:
 * the stop in the smallest aligned cube with the place, ties to the lowest
 * block, in either plane, since a hop may land in the other plane.
 *
 * The trip is possible when the walk that ends it is: the ride itself goes to
 * any block, and boarding needs no proof. The walk is, by the rule HOP HERE's
 * TOO FAR goes by (lib/movePlan.ts routeFeasible): the tallest boundary on the
 * way fits what this machine can hop or sidestep, or what HOSAKA sells. A
 * place you can walk to from where you stand needs no ride.
 */

import { coordToXyz, xyzToCoord, type Plane } from 'cyberspace-core'
import { routeFeasible, type Ceilings, type Position } from '../movePlan'
import { findStation, type StopIndex } from './station'
import { stopCoordExact } from './stops'

export interface NearStation {
  /** The block. */
  height: number
  /** The stop's own place, exact. */
  at: Position
  /** The height of the smallest aligned cube holding the stop and the place: the X of hX. */
  distance: number
}

/** The station nearest a place, or null with no stops to ask. */
export function nearStation(index: StopIndex, place: Position, plane: Plane): NearStation | null {
  const found = findStation(index, xyzToCoord(place.x, place.y, place.z, plane), Number.POSITIVE_INFINITY)
  if (found === null) return null
  const { x, y, z } = coordToXyz(stopCoordExact(found.stop))
  return { height: found.stop.height, at: { x, y, z }, distance: found.distance }
}

/**
 * Whether you could make the trip:
 * | walk | you walk there from where you stand |
 * | ride | the ride, then the walk from the station |
 * | no-ride | the walk from the station could be made, but this browser cannot ride |
 * | asking | farther than this machine reaches, and HOSAKA's reach is not known yet |
 * | far | nobody makes the walk from the station |
 */
export type StationTrip = 'walk' | 'ride' | 'no-ride' | 'asking' | 'far'

export function stationTrip(i: {
  here: Position
  place: Position
  station: Position
  ceilings: Ceilings
  /** HOSAKA's reach is in the ceilings, or it will not be asked. */
  capsKnown: boolean
  /** Asked only when the answer turns on it: the first time, it tries a large number (lib/proofCapability.ts). */
  canRide: () => boolean
}): StationTrip {
  if (routeFeasible(i.here, i.place, i.ceilings)) return 'walk'
  if (routeFeasible(i.station, i.place, i.ceilings)) return i.canRide() ? 'ride' : 'no-ride'
  return i.capsKnown ? 'far' : 'asking'
}
