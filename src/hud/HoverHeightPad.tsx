/**
 * HoverHeightPad.tsx - APSIS's FLOAT rocker (owner, 2027-01-01: the pilot adjusts the hover height in flight, "a thumb
 * control that fits the cluster"). It is APSIS's middle control, over LOOK in the racer cluster (hud/HoverPads.tsx
 * RACER_MIDDLE), in the pads' color: held on its upper half the float rises, on its lower half it sinks, slid across it follows the thumb; let go it
 * stays. The float's place shows as a fill up the rocker's spine (lib/ships/hover/technique.ts hoverExtra.height),
 * the same as on APSIS's dash. R and F on a keyboard. Chamfered, in the seat's own color; no hint text.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { heightIn, hoverExtra } from '../lib/ships/hover/technique'
import { noCallout } from '../hooks/useRepeatable'
import './hoverHeightPad.css'

export function HoverHeightPad() {
  const held = useRef<number | null>(null)
  const [side, setSide] = useState(0)
  const [x, setX] = useState(hoverExtra.height)
  // The float's place, read a few times a second (a fill, not a number: nothing jumps).
  useEffect(() => {
    let raf = 0, was = -1
    const tick = (): void => {
      const v = Math.round(hoverExtra.height * 40) / 40
      if (v !== was) { was = v; setX(v) }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  useEffect(() => {
    const up = (e: PointerEvent): void => { if (held.current === e.pointerId) { held.current = null; heightIn.pad = 0; setSide(0) } }
    const away = (): void => { held.current = null; heightIn.pad = 0; setSide(0) }
    const opts = { capture: true, passive: true }
    window.addEventListener('pointerup', up, opts)
    window.addEventListener('pointercancel', up, opts)
    window.addEventListener('blur', away)
    return () => { window.removeEventListener('pointerup', up, opts); window.removeEventListener('pointercancel', up, opts); window.removeEventListener('blur', away); away() }
  }, [])
  const at = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const r = e.currentTarget.getBoundingClientRect()
    const s = e.clientY < r.top + r.height / 2 ? 1 : -1
    heightIn.pad = s
    setSide(s)
  }
  return (
    <div
      className={`hoverheight${side > 0 ? ' is-up' : side < 0 ? ' is-down' : ''}`}
      role="group"
      aria-label="Float height: hold the top to rise, the bottom to sink"
      {...noCallout}
      onPointerDown={(e) => {
        if (held.current !== null) return
        e.preventDefault(); e.stopPropagation()
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* the window hears the lift */ }
        held.current = e.pointerId
        at(e)
      }}
      onPointerMove={(e) => { if (held.current === e.pointerId) at(e) }}
    >
      <svg className="hoverheight__plate" viewBox="0 0 100 112" preserveAspectRatio="none" aria-hidden><polygon points="14,1 99,1 99,98 86,111 1,111 1,14" vectorEffect="non-scaling-stroke" /></svg>
      <span className="hoverheight__half hoverheight__half--up" aria-hidden><ChevronUp size={22} strokeWidth={2} /></span>
      <span className="hoverheight__spine" aria-hidden><span className="hoverheight__fill" style={{ height: `${Math.round(x * 100)}%` }} /></span>
      <span className="hoverheight__half hoverheight__half--down" aria-hidden><ChevronDown size={22} strokeWidth={2} /></span>
      <span className="hoverheight__word" aria-hidden>FLOAT</span>
    </div>
  )
}
