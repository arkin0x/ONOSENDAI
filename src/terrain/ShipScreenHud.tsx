/**
 * ShipScreenHud.tsx - a ship's own display drawn on the screen from the seat (lib/ships/flight.ts ShipLook screenHud;
 * the Cyber Hornet's Chevron, lib/ships/hornet/hud.ts), over the scene and under the controls. Only from the seat:
 * from behind in VIEW the speed plate shows the speed (ShipSpeed.tsx). Written straight onto the page a few times a
 * second, and only when what it shows has changed, never through React. Display only: it takes no touch.
 */

import { useEffect, useRef } from 'react'
import { shipFlight, shipLook } from '../lib/ships/flight'
import { useCyberspace } from '../store/useCyberspace'
import { useFollowView } from '../store/followView'
import { useShip } from '../store/useShip'

/** How often it is drawn, ms. */
const EVERY_MS = 50

function bottomShare(): number {
  const bar = document.querySelector('.terrain-hotbar')
  const h = window.innerHeight
  if (!bar || !(h > 0)) return 0
  const top = bar.getBoundingClientRect().top
  return top > 0 && top < h ? (h - top) / h : 0
}

export function ShipScreenHud(): JSX.Element | null {
  const kind = useShip((s) => s.seated?.id ?? null)
  const inside = useCyberspace((s) => s.walking && s.atHead())
  const outside = useFollowView((s) => s.outside)
  const draw = kind ? shipLook(kind).screenHud : undefined
  const svg = useRef<SVGSVGElement>(null)
  const on = !!draw && inside && !outside
  useEffect(() => {
    if (!on || !draw) return
    let was = ''
    const write = (): void => {
      const el = svg.current
      if (!el) return
      const w = window.innerWidth, h = window.innerHeight
      const speed = Math.round(Math.abs(shipFlight.speed) * 2) / 2
      const key = `${w}x${h}:${speed}:${shipFlight.top}`
      if (key === was) return
      was = key
      el.setAttribute('viewBox', `0 0 ${w} ${h}`)
      el.innerHTML = draw({ w, h, speed, top: shipFlight.top, clearBottom: bottomShare() })
    }
    write()
    const id = setInterval(write, EVERY_MS)
    return () => clearInterval(id)
  }, [on, draw])
  if (!on) return null
  return <svg ref={svg} className="ship-screen-hud" aria-hidden="true" />
}
