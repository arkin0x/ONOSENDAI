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

/**
 * Where a ground vehicle's plate stands (owner, 2026-12-30: "i dont like that the G/S overlay in 3rd person is right on
 * top of the back tire ... maybe align right with the hotbar right edge"): its right edge on the hotbar's, read off the
 * page as the number is written, so it follows the bar wherever the layout puts it. A ship's stays centred.
 */
function alignRight(box: HTMLDivElement): void {
  const bar = document.querySelector('.terrain-hotbar')
  if (!bar) return
  const right = Math.round(window.innerWidth - bar.getBoundingClientRect().right)
  const was = box.style.getPropertyValue('--speed-right')
  if (was !== `${right}px`) box.style.setProperty('--speed-right', `${right}px`)
  box.classList.add('is-placed')
}

export function ShipSpeed(): JSX.Element | null {
  const shown = useShip((s) => s.seated !== null)
  const edge = useShip((s) => !!s.seated?.ground)
  const behind = useFollowView((s) => s.on && s.outside)
  const n = useRef<HTMLSpanElement>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!shown || !behind) return
    const write = (): void => {
      const t = shipFlight.speed.toFixed(1)
      if (n.current && n.current.textContent !== t) n.current.textContent = t
      box.current?.classList.toggle('is-burn', shipFlight.burn > 0.5)
      if (edge && box.current) alignRight(box.current)
    }
    write()
    const id = setInterval(write, EVERY_MS)
    return () => clearInterval(id)
  }, [shown, behind, edge])
  if (!shown || !behind) return null
  return <div ref={box} className={`ship-speed chamfered${edge ? ' ship-speed--edge' : ''}`} role="status" aria-label="Speed, gibsons a second" aria-live="off"><span ref={n} className="ship-speed__n">0.0</span><span className="ship-speed__u">G/S</span></div>
}
