/**
 * ShipCockpit.tsx - the plain cockpit, for a ship kind with none of its own:
 * four chamfered corners over the scene, under every control, taking no
 * touch. A kind's own cockpit is drawn in the scene instead
 * (scene/ShipCockpitLayer.tsx, lib/ships/looks.ts), and then this draws
 * nothing. It is mounted for as long as TERRAIN is active, and lets the
 * ships' voices go when TERRAIN closes with nobody in a seat.
 */

import { useEffect } from 'react'
import { useShip } from '../store/useShip'
import { shipLook } from '../lib/ships/flight'
import { SHIP_KINDS } from '../lib/ships/shipDef'
import '../lib/ships/looks'

/** TERRAIN's controls are gone: every kind's sound lets go, unless somebody is still in a seat (then getting out does it). */
export function letShipVoicesGo(): void {
  if (useShip.getState().seated) return
  for (const k of SHIP_KINDS) { try { shipLook(k.id).sound?.dispose() } catch { /* nothing held */ } }
}

export function ShipCockpit(): JSX.Element | null {
  const kind = useShip((s) => s.seated)
  // TERRAIN gone with nobody seated: every kind's sound lets go. With somebody still seated the controls have only
  // stepped aside (a drag in VIEW opens the free VIEW and TERRAIN is not active under it, but the pilot is parked in
  // the seat: store/useShip.ts settleSeat), and the voice lives as long as the seat does: it is let go when they get
  // out (exitShip), never here. (Owner's bug, 2026-12-22: this took the voice away and nothing brought it back.)
  useEffect(() => letShipVoicesGo, [])
  if (!kind) return null
  // Its own cockpit is in the scene (scene/ShipCockpitLayer.tsx): nothing over it here.
  if (shipLook(kind.id).cockpit) return null
  return (
    <div className="ship-cockpit" data-ship={kind.id} aria-hidden>
      <svg className="ship-cockpit__frame" viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d="M0 0 H100 V100 H0 Z M4 9 L10 4 H90 L96 9 V80 L86 93 H14 L4 80 Z" fillRule="evenodd" />
        <path className="ship-cockpit__line" d="M4 9 L10 4 H90 L96 9 V80 L86 93 H14 L4 80 Z" />
      </svg>
    </div>
  )
}
