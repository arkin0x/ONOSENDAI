/**
 * ShipScreenHud.tsx - a ship's own display drawn on the screen from the seat (lib/ships/flight.ts ShipLook screenHud;
 * the Cyber Hornet's Chevron, lib/ships/hornet/hud.ts), over the scene and under the controls. Only from the seat:
 * from behind in VIEW the speed plate shows the speed (ShipSpeed.tsx). Written straight onto the page a few times a
 * second, and only when what it shows has changed, never through React. Display only: it takes no touch.
 */

import { useCallback, useEffect, useRef } from 'react'
import { shipFlight, shipLook } from '../lib/ships/flight'
import { useCyberspace } from '../store/useCyberspace'
import { useFollowView } from '../store/followView'
import { useShip } from '../store/useShip'
import { seatHudRoll } from '../lib/ships/rideLook'
import { speedSpan } from '../lib/ships/undertow/hud'
import { undertowLive } from '../lib/ships/undertow/state'
import { useCover } from '../hooks/useCover'

/** How often it is drawn, ms. */
const EVERY_MS = 50

/**
 * The highest top of a racer's pad standing under the speed's digits (hud/RacerPads.tsx, hud/HoverPads.tsx; a narrow
 * phone's JUMP over LOOK), px: only one the digits' own width crosses (a hovercraft's dash number where its HUD draws it:
 * lib/ships/undertow/hud.ts speedSpan), so the lever, DRIVE and STEER beside them never lift them.
 */
function middleControlTop(w: number, h: number): number | undefined {
  const half = Math.min(110, w * 0.2)
  const [left, right] = useShip.getState().seated?.ground?.hover ? speedSpan(w, h) : [w / 2 - half, w / 2 + half]
  let top: number | undefined
  // A vehicle's lever and EXIT too (hud/VehicleHud.tsx): the lever on a narrow phone reaches under the digits.
  for (const el of document.querySelectorAll('.racerpad, .hoverpad, .walkside--racer .touchpad__key, .racer-speed .ship-throttle, .vslot-steer, .vslot-lever, .vslot-under, .vslot-look, .vslot-middle, .vehicle-view')) {
    const r = el.getBoundingClientRect()
    // Only one in the lower part of the screen: LOOK at the top right of a vehicle's HUD is over nothing of it.
    if (r.width > 0 && r.top > window.innerHeight * 0.4 && r.left < right && r.right > left) top = Math.min(top ?? Infinity, r.top)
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
  // What it draws, as a box on the page (hud/VehicleHud.tsx): the lap timer keeps clear of it, a target marker stops short
  // of it and a scene label gives way to it (hooks/useCover.ts), whichever craft's display it is.
  const drawn = useRef<HTMLDivElement | null>(null)
  const cover = useCover('bottom', true, { guard: true })
  const holdDrawn = useCallback((el: HTMLDivElement | null) => { drawn.current = el; cover(el) }, [cover])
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
      try {
        const b = el.getBBox()
        if (b.width > 0) el.style.transformOrigin = `${Math.round(b.x + b.width / 2)}px ${Math.round(b.y + b.height / 2)}px`
        const d = drawn.current
        if (d) { d.style.left = `${Math.floor(b.x)}px`; d.style.top = `${Math.floor(b.y)}px`; d.style.width = `${Math.ceil(b.width)}px`; d.style.height = `${Math.ceil(b.height)}px` }
      } catch { /* upright */ }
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
  return <><svg ref={svg} className="ship-screen-hud" aria-hidden="true" /><div ref={holdDrawn} className="ship-screen-hud__box" aria-hidden="true" /></>
}
