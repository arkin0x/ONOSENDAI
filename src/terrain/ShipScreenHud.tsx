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
import { seatHudRoll } from '../lib/ships/rideLook'
import { speedSpan } from '../lib/ships/undertow/hud'
import { undertowLive } from '../lib/ships/undertow/state'

/** How often it is drawn, ms. */
const EVERY_MS = 50

/**
 * The highest top of a control standing under the number (a narrow phone's LOOK: hud/HoverPads.tsx), px: only one the
 * number's own width crosses, so DRIVE beside it never lifts it off the dash.
 */
function middleControlTop(w: number, h: number): number | undefined {
  const [left, right] = speedSpan(w, h)
  let top: number | undefined
  for (const el of document.querySelectorAll('.hoverpad')) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.left < right && r.right > left) top = Math.min(top ?? Infinity, r.top)
  }
  return top
}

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
      const keepAbove = middleControlTop(w, h)
      // A hovercraft's airbrakes, each side's share out (lib/ships/undertow/state.ts; 0 on any other ship), in tenths.
      const hover = !!useShip.getState().seated?.ground?.hover
      const airL = hover ? Math.round(undertowLive.brakeL * 10) / 10 : 0, airR = hover ? Math.round(undertowLive.brakeR * 10) / 10 : 0
      const key = `${w}x${h}:${speed}:${shipFlight.top}:${keepAbove ?? ''}:${airL}:${airR}`
      if (key === was) return
      was = key
      el.setAttribute('viewBox', `0 0 ${w} ${h}`)
      el.innerHTML = draw({ w, h, speed, top: shipFlight.top, clearBottom: bottomShare(), keepAbove, airL, airR })
      // It turns about its own middle (what it draws), as if mounted there.
      try { const b = el.getBBox(); if (b.width > 0) el.style.transformOrigin = `${Math.round(b.x + b.width / 2)}px ${Math.round(b.y + b.height / 2)}px` } catch { /* upright */ }
    }
    write()
    const id = setInterval(write, EVERY_MS)
    // Leaned with the bike each frame (lib/ships/rideLook.ts seatHudRoll), never only a few times a second.
    let frame = 0, rolled = 0
    const lean = (): void => {
      const el = svg.current
      const deg = Math.round(((seatHudRoll(useShip.getState().seated?.ground?.seat) * 180) / Math.PI) * 20) / 20
      if (el && deg !== rolled) { rolled = deg; el.style.transform = deg ? `rotate(${deg}deg)` : '' }
      frame = requestAnimationFrame(lean)
    }
    frame = requestAnimationFrame(lean)
    return () => { clearInterval(id); cancelAnimationFrame(frame) }
  }, [on, draw])
  if (!on) return null
  return <svg ref={svg} className="ship-screen-hud" aria-hidden="true" />
}
