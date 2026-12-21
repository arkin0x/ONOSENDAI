/**
 * ShipCockpit.tsx - the inside of the ship you sit in, over the scene and
 * under every control: LOOK's cockpit for the kind when it has one
 * (lib/ships/flight.ts shipLook), else a plain frame, four chamfered corners
 * and nothing more. It takes no touch: looking, the throttle and every
 * button work through it.
 */

import { useEffect } from 'react'
import { useShip } from '../store/useShip'
import { shipLook } from '../lib/ships/flight'
import { SHIP_KINDS } from '../lib/ships/shipDef'
import '../lib/ships/looks'

export function ShipCockpit(): JSX.Element | null {
  const kind = useShip((s) => s.seated)
  // TERRAIN gone: every kind's sound lets go.
  useEffect(() => () => { for (const k of SHIP_KINDS) { try { shipLook(k.id).sound?.dispose() } catch { /* nothing held */ } } }, [])
  if (!kind) return null
  const Cockpit = shipLook(kind.id).Cockpit
  return (
    <div className="ship-cockpit" data-ship={kind.id} aria-hidden>
      {Cockpit ? <Cockpit /> : (
        <svg className="ship-cockpit__frame" viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d="M0 0 H100 V100 H0 Z M4 9 L10 4 H90 L96 9 V80 L86 93 H14 L4 80 Z" fillRule="evenodd" />
          <path className="ship-cockpit__line" d="M4 9 L10 4 H90 L96 9 V80 L86 93 H14 L4 80 Z" />
        </svg>
      )}
    </div>
  )
}
