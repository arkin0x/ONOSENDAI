/**
 * TrackLapHud.tsx - the test course's lap timer (scene/trackRide.ts, lib/track/lap.ts), while you ride it: the running
 * lap large, the last and the best under it, in the Hornet's own HUD style (Monaspace, white over the scene, its yellow
 * for a new best). No instruction text: the gate's lit line starts and ends a lap. Written straight onto the page a few
 * times a second, never through React. Display only: it takes no touch.
 */

import { useEffect, useRef, useState } from 'react'
import { History, Timer, Trophy } from 'lucide-react'
import { lapText } from '../lib/track/lap'
import { trackOn } from '../lib/track/switch'
import { trackLapNow } from '../scene/trackRide'
import { useShip } from '../store/useShip'
import './trackLapHud.css'

/** How often it is written, ms. */
const EVERY_MS = 50
/** How long a lap just finished shows lit, ms. */
const NEW_MS = 2500

/** What it must never sit over (owner, 2026-12-31: no overlaps): the chips, the map, the throttle, LOOK, the pad, the
 *  speed, the bar. */
const KEEP_CLEAR = ['.instruments', '.compassdock', '.ship-throttle', '.orbsquare.walklook', '.walkside', '.touchpad', '.ship-speed', '.terrain-hotbar', '.chatdock__chip', '.hamburger-menu']
const GAP = 8

type Box = { l: number; t: number; r: number; b: number }
const hits = (a: Box, b: Box): boolean => a.l < b.r + GAP && a.r > b.l - GAP && a.t < b.b + GAP && a.b > b.t - GAP

/**
 * Where it goes: top centre if that is clear (a wide screen), else under the map at the right, else centred under the
 * chips, else the first clear spot down the middle. Measured from the page, so it holds at every size and in either
 * view.
 */
export function placeLap(w: number, h: number, vw: number, vh: number, clear: Box[], top = 12): { left: number; top: number } {
  const map = clear.find((b) => b.r > vw * 0.6 && b.t < vh * 0.25)
  const chips = clear.filter((b) => b.r < vw * 0.6 && b.t < vh * 0.25)
  // Centred in the gap between what is down the left and what is down the right at that height.
  const mid = (y: number): number => {
    const band = clear.filter((b) => b.t < y + h + GAP && b.b > y - GAP)
    const L = Math.max(0, ...band.filter((b) => b.l < vw / 2).map((b) => b.r + GAP))
    const R = Math.min(vw, ...band.filter((b) => b.r > vw / 2).map((b) => b.l - GAP))
    return R > L ? (L + R - w) / 2 : (vw - w) / 2
  }
  const tries: Array<{ left: number; top: number }> = [{ left: (vw - w) / 2, top }]
  if (map) tries.push({ left: map.r - w, top: map.b + 10 })
  if (chips.length) { const y = Math.max(...chips.map((b) => b.b)) + 10; tries.push({ left: mid(y), top: y }) }
  for (let y = top; y + h < vh; y += 6) tries.push({ left: mid(y), top: y })
  for (const t of tries) {
    const me = { l: t.left, t: t.top, r: t.left + w, b: t.top + h }
    if (me.l >= 0 && me.r <= vw && !clear.some((b) => hits(me, b))) return t
  }
  return tries[0]
}

export function TrackLapHud(): JSX.Element | null {
  const seated = useShip((s) => !!s.seated?.ground)
  const [riding, setRiding] = useState(false)
  const now = useRef<HTMLSpanElement>(null), last = useRef<HTMLSpanElement>(null), best = useRef<HTMLSpanElement>(null), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!trackOn() || !seated) { setRiding(false); return }
    let wasLast: number | null = null, litAt = 0, placedAt = 0
    const place = (): void => {
      const el = box.current, t = performance.now()
      if (!el || t - placedAt < 400) return
      placedAt = t
      const clear: Box[] = []
      for (const q of KEEP_CLEAR) for (const e of document.querySelectorAll(q)) {
        const b = e.getBoundingClientRect()
        if (b.width && b.height && getComputedStyle(e).visibility !== 'hidden') clear.push({ l: b.left, t: b.top, r: b.right, b: b.bottom })
      }
      const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat') || '0') + 12
      const at = placeLap(el.offsetWidth, el.offsetHeight, innerWidth, innerHeight, clear, top)
      el.style.left = `${Math.round(at.left)}px`; el.style.top = `${Math.round(at.top)}px`
      el.style.right = 'auto'; el.style.translate = 'none'
      el.classList.add('is-placed')
    }
    const write = (): void => {
      const l = trackLapNow()
      setRiding(l.riding)
      if (!l.riding) return
      const put = (el: HTMLSpanElement | null, t: string): void => { if (el && el.textContent !== t) el.textContent = t }
      put(now.current, lapText(l.now))
      put(last.current, lapText(l.last))
      put(best.current, lapText(l.best))
      if (l.last !== null && l.last !== wasLast) { wasLast = l.last; litAt = performance.now() }
      const lit = performance.now() - litAt < NEW_MS && wasLast !== null
      box.current?.classList.toggle('is-new', lit)
      box.current?.classList.toggle('is-best', lit && l.best === l.last)
      place()
      box.current?.classList.toggle('is-idle', l.now === null)
    }
    write()
    const id = setInterval(write, EVERY_MS)
    return () => clearInterval(id)
  }, [seated])
  if (!trackOn() || !seated || !riding) return null
  return (
    <div ref={box} className="track-lap chamfered is-idle" role="status" aria-label="Lap times" aria-live="off">
      <div className="track-lap__now"><Timer size={13} strokeWidth={2.25} aria-label="This lap" /><span ref={now}>-:--.--</span></div>
      <div className="track-lap__row">
        <span className="track-lap__last"><History size={11} strokeWidth={2.25} aria-label="Last lap" /><span ref={last}>-:--.--</span></span>
        <span className="track-lap__best"><Trophy size={11} strokeWidth={2.25} aria-label="Best lap" /><span ref={best}>-:--.--</span></span>
      </div>
    </div>
  )
}
