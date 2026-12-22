/**
 * ShipSpeed.tsx - the ship's speed from behind you in VIEW (store/followView.ts), where the cockpit and its own number are
 * not in sight: a small plate over the hotbar. Written straight onto the page a few times a second, never through React.
 */

import { useEffect, useRef } from 'react'
import { shipFlight } from '../lib/ships/flight'
import { useFollowView } from '../store/followView'
import { useShip } from '../store/useShip'

/** How often the number is written, ms. */
const EVERY_MS = 100

export function ShipSpeed(): JSX.Element | null {
  const shown = useShip((s) => s.seated !== null)
  const behind = useFollowView((s) => s.on && s.outside)
  const n = useRef<HTMLSpanElement>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!shown || !behind) return
    const write = (): void => {
      const t = shipFlight.speed.toFixed(1)
      if (n.current && n.current.textContent !== t) n.current.textContent = t
      box.current?.classList.toggle('is-burn', shipFlight.burn > 0.5)
    }
    write()
    const id = setInterval(write, EVERY_MS)
    return () => clearInterval(id)
  }, [shown, behind])
  if (!shown || !behind) return null
  return <div ref={box} className="ship-speed chamfered" role="status" aria-label="Speed, gibsons a second" aria-live="off"><span ref={n} className="ship-speed__n">0.0</span><span className="ship-speed__u">G/S</span></div>
}
