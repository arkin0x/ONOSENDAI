/**
 * StationLine.tsx - the View panel's STATION (owner, 2026-12-21: "we need to add a "STATION: BLOCK <X>, hX away from
 * here" to the VIEW panel so that when you're viewing a random place in cyberspace it's easy to find out what block you
 * need to travel to and if that trip is possible"): the hyperspace station nearest the place on view, how far it is,
 * and IN REACH or TOO FAR (lib/hyperspace/nearStation.ts stationTrip). A tap makes that block the ride's destination,
 * as SET DESTINATION does (store/destination.ts).
 *
 * One line of one height in every state. While the view moves nothing is looked up: the last answer stays, dim and not
 * to be tapped, until the view has been still for VIEW_SETTLE_MS (hud/routePreview.ts).
 */

import { useEffect, useMemo, useState } from 'react'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { stationTrip, type StationTrip } from '../lib/hyperspace/nearStation'
import { rideCapabilityIssue } from '../lib/proofCapability'
import { useCalibration } from '../lib/calibration'
import { samePosition, useCyberspace } from '../store/useCyberspace'
import { routeCeilings } from '../store/useOffer'
import { setRideDestination } from '../store/destination'
import { useSettled, VIEW_SETTLE_MS } from './routePreview'
import { useNearStation } from './useNearStation'

/** What the line says of the trip, and what it says when held or read out. */
export const TRIP_WORDS: Record<StationTrip, { word: string; title: string }> = {
  walk: { word: 'IN REACH', title: 'You can get here from where you stand, without a ride' },
  ride: { word: 'IN REACH', title: 'From that station, you or HOSAKA can make the hops to here' },
  'no-ride': { word: 'NO RIDES', title: 'This browser cannot ride: use Chrome, Edge or Brave on a computer or an Android phone' },
  asking: { word: 'CHECKING', title: 'Farther than this device can go. Asking HOSAKA how far it can' },
  far: { word: 'TOO FAR', title: 'A boundary between that station and here is higher than you or HOSAKA can cross' },
}

export function StationLine({ position, plane }: { position: Position; plane: Plane }): JSX.Element {
  const live = useMemo(() => ({ position, plane }), [position, plane])
  const at = useSettled(live, VIEW_SETTLE_MS)
  const { near, wait } = useNearStation(at.position, at.plane)
  const moving = at.plane !== plane || !samePosition(at.position, position)

  const here = useCyberspace((s) => s.position)
  const limits = useCyberspace((s) => s.cloud.limits)
  const cloudOff = useCyberspace((s) => s.cloudPrefs.mode === 'off')
  const hop = useCalibration((s) => s.hopHeight)
  const sidestep = useCalibration((s) => s.sidestepHeight)
  // HOSAKA did not say how far it reaches: the answer is this device's alone.
  const [unanswered, setUnanswered] = useState(false)
  const trip = useMemo(() => near === null ? null : stationTrip({
    here, place: at.position, station: near.at,
    ceilings: routeCeilings(hop, sidestep, limits),
    capsKnown: limits !== null || cloudOff || unanswered,
    canRide: () => rideCapabilityIssue() === null,
  }), [near, here, at, hop, sidestep, limits, cloudOff, unanswered])
  const asking = trip === 'asking'
  useEffect(() => {
    if (!asking) return
    let on = true
    void useCyberspace.getState().fetchCloudLimits().finally(() => { if (on) setUnanswered(true) })
    return () => { on = false }
  }, [asking])

  const say = trip === null ? null : TRIP_WORDS[trip]
  return (
    <button
      type="button"
      className={`stationline${moving ? ' is-moving' : ''}`}
      disabled={near === null || moving}
      onClick={() => { if (near !== null) setRideDestination(near.height) }}
      title={near === null || say === null ? undefined : `${say.title}. Tap to set block ${near.height} as your destination`}
    >
      <span className="stationline__words">STATION: {near === null ? wait : `BLOCK ${near.height}, h${near.distance} away from here`}</span>
      {say !== null && <span className={`stationline__trip stationline__trip--${trip}`}>{say.word}</span>}
    </button>
  )
}
