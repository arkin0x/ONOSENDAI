/**
 * StationLine.tsx - the View panel's STATION (owner, 2026-12-21: "we need to add a "STATION: BLOCK <X>, hX away from
 * here" to the VIEW panel so that when you're viewing a random place in cyberspace it's easy to find out what block you
 * need to travel to and if that trip is possible"): the hyperspace station nearest the place on view, how far it is,
 * and IN REACH or TOO FAR (lib/hyperspace/nearStation.ts stationTrip). A tap makes that block the ride's destination,
 * as SET DESTINATION does (store/destination.ts).
 *
 * HOSAKA not saying how far it reaches is never TOO FAR: the line says NO ANSWER, and asks again each time the view
 * settles. One line of one height in every state. While the view moves nothing is looked up: the last answer stays, dim and not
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
export const TRIP_WORDS: Record<StationTrip | 'no-answer', { word: string; title: string }> = {
  walk: { word: 'IN REACH', title: 'You can get here from where you stand, without a ride' },
  ride: { word: 'IN REACH', title: 'From that station, you or HOSAKA can make the hops to here' },
  'no-ride': { word: 'NO RIDES', title: 'This browser cannot ride, because WebAssembly is off (Lockdown Mode turns it off): use Chrome, Edge or Brave on a computer or an Android phone' },
  asking: { word: 'CHECKING', title: 'Farther than this device can go. Asking HOSAKA how far it can' },
  'no-answer': { word: 'NO ANSWER', title: 'Farther than this device can go, and HOSAKA did not say how far it can. It is asked again when the view moves' },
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
  // Where the view stood when HOSAKA last did not say how far it reaches: the next place asks again.
  const [unanswered, setUnanswered] = useState<typeof at | null>(null)
  const trip = useMemo(() => near === null ? null : stationTrip({
    here, place: at.position, station: near.at,
    ceilings: routeCeilings(hop, sidestep, limits),
    capsKnown: limits !== null || cloudOff,
    canRide: () => rideCapabilityIssue() === null,
  }), [near, here, at, hop, sidestep, limits, cloudOff])
  const asking = trip === 'asking'
  useEffect(() => {
    if (!asking) return
    let on = true
    void useCyberspace.getState().fetchCloudLimits().finally(() => { if (on) setUnanswered(at) })
    return () => { on = false }
  }, [asking, at])

  const said = asking && unanswered === at ? 'no-answer' : trip
  const say = said === null ? null : TRIP_WORDS[said]
  return (
    <button
      type="button"
      className={`stationline${moving ? ' is-moving' : ''}`}
      disabled={near === null || moving}
      onClick={() => { if (near !== null) setRideDestination(near.height) }}
      title={near === null || say === null ? undefined : `${say.title}. Tap to set block ${near.height} as your destination`}
    >
      <span className="stationline__words">STATION: {near === null ? wait : <>{`BLOCK ${near.height}, h${near.distance} away`}<span className="stationline__here"> from here</span></>}</span>
      {say !== null && <span className={`stationline__trip stationline__trip--${said}`}>{say.word}</span>}
    </button>
  )
}
