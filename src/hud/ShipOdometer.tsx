/**
 * ShipOdometer.tsx - TRIP and ODO, two small numbers tucked into a corner of the ship's display (owner, 2026-12-28:
 * "a small count for gibsons traveled this trip and all time ... one could say TRIP and the other ODO").
 *
 * TRIP is what you have flown since you got in; ODO what this kind of ship has flown, ever, on every device
 * (store/shipOdometer.ts, lib/ships/odometer.ts). Shown with the cockpit, from the seat only: from behind the ship
 * the cockpit's display is out of sight, and so are these.
 *
 * ONE PIECE FOR EVERY SHIP. Each kind places and colours it in styles.css under `.ship-odo--<kind id>`, as its own
 * display is drawn and laid out (owner, 2026-12-22: every ship its own HUD and layout): the kind's own numbers'
 * colour, its labels' colour, its corner. A kind with no rules of its own gets the plain amber, top right under the map.
 *
 * Never moves as it grows: each number is always ODO_WIDTH characters (lib/ships/odometer.ts odoText) in a fixed
 * width figure, right aligned, and the text is written straight into the page four times a second, never a render.
 */

import { useEffect, useRef } from 'react'
import { useShip } from '../store/useShip'
import { useCyberspace } from '../store/useCyberspace'
import { useFollowView } from '../store/followView'
import { shipOdometer } from '../store/shipOdometer'
import { odoText } from '../lib/ships/odometer'
import { hudFont } from '../lib/ships/skiff/hud'

/** How often the numbers are written, ms. */
const EVERY_MS = 250

export function ShipOdometer(): JSX.Element | null {
  const kind = useShip((s) => s.seated?.id ?? null)
  const inside = useCyberspace((s) => s.walking && s.atHead())
  const outside = useFollowView((s) => s.outside)
  const trip = useRef<HTMLSpanElement>(null)
  const odo = useRef<HTMLSpanElement>(null)
  const shown = !!kind && inside && !outside
  useEffect(() => {
    if (!shown) return
    // The display's own light cut of Krypton, the one every ship writes its numbers in (skiff/hud.ts).
    void hudFont(300)
    const write = (): void => {
      const t = odoText(shipOdometer.trip), o = odoText(shipOdometer.odo)
      if (trip.current && trip.current.textContent !== t) trip.current.textContent = t
      if (odo.current && odo.current.textContent !== o) odo.current.textContent = o
    }
    write()
    const id = setInterval(write, EVERY_MS)
    return () => clearInterval(id)
  }, [shown])
  if (!shown) return null
  return (
    <div className={`ship-odo ship-odo--${kind}`} data-ship={kind} aria-hidden>
      <span className="ship-odo__row"><span className="ship-odo__label">TRIP</span><span ref={trip} className="ship-odo__n">{odoText(0)}</span></span>
      <span className="ship-odo__row"><span className="ship-odo__label">ODO</span><span ref={odo} className="ship-odo__n">{odoText(0)}</span></span>
    </div>
  )
}
