/**
 * TrackLapHud.tsx - the test course's lap timer (scene/trackRide.ts, lib/track/lap.ts), while you ride it: the running
 * lap large, the last and the best under it, in the Hornet's own HUD style (Monaspace, white over the scene, its yellow
 * for a new best). No instruction text: the gate's lit line starts and ends a lap. Written straight onto the page a few
 * times a second, never through React. Display only: it takes no touch.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { History, Timer, Trophy } from 'lucide-react'
import { rideLook } from '../lib/ships/rideLook'
import { lapText } from '../lib/track/lap'
import { trackOn } from '../lib/track/switch'
import { trackLapNow } from '../scene/trackRide'
import { useShip } from '../store/useShip'
import { useCover } from '../hooks/useCover'
import './trackLapHud.css'

/** How often it is written, ms. */
const EVERY_MS = 50
/** How long a lap just finished shows lit, ms. */
const NEW_MS = 2500

/** What it must never sit over (owner, 2026-12-31: no overlaps): the chips, the map, the throttle, LOOK, the pad, the
 *  speed, the bar. */
// A vehicle's too (hud/VehicleHud.tsx): LOOK at the top right, STEER, EXIT, and the seat's speed drawn on the screen.
// The compass as drawn, not its dock: a vehicle hides the compass and leaves the dock's empty box at the top right.
const KEEP_CLEAR = ['.instruments > :not(.instruments__group)', '.instruments__group > *', '.hudplate', '.compassdock .compass-3d', '.ship-throttle', '.orbsquare.walklook', '.walkside', '.touchpad', '.ship-speed', '.terrain-hotbar', '.chatdock__chip', '.hamburger-menu', '.racerpad', '.vslot-steer', '.vslot-lever', '.vslot-under', '.vslot-look', '.vslot-middle', '.vehicle-exit', '.vehicle-view', '.ship-screen-hud__box']
const GAP = 8

type Box = { l: number; t: number; r: number; b: number }
const hits = (a: Box, b: Box, gap = GAP): boolean => a.l < b.r + gap && a.r > b.l - gap && a.t < b.b + gap && a.b > b.t - gap
/** The room kept round it in its own spots (never wedged into a notch between two plates). */
const ROOM = 14

/**
 * Where it goes: top center if that is clear (a wide screen; a little smaller between CHAIN and LOOK on an upright
 * phone), else under the map at the right, else centered under the
 * chips, each with room round it; where none of those fits at its size, the same spots a little smaller (a short phone
 * screen: his 1078 x 1376, between the throttle and LOOK); only then the first clear spot down the middle. Measured from
 * the page, so it holds at every size and in either view. `scale` is how much smaller it's drawn (1: as it is).
 */
/** Drawn at no opacity (itself or what holds it): on the page, seen nowhere (a toast's slot between notes, a faded chip). */
function faded(e: Element): boolean {
  let o = 1
  for (let p: Element | null = e; p; p = p.parentElement) { o *= Number(getComputedStyle(p).opacity || 1); if (o < 0.05) return true }
  return false
}

/** Where the timer is its compact self, pinned on the top line (trackLapHud.css, the same query): an upright phone. */
const COMPACT = '(orientation: portrait) and (max-width: 599px)'

/**
 * The room on the top line between the chips (the top-left stack's plates in the timer's band) and LOOK's plate, px
 * across; null without LOOK (not riding a vehicle's HUD).
 */
function pinRoom(top: number, h: number): { l: number; r: number } | null {
  const look = document.querySelector('.vslot-look .vslot-plate, .vslot-look')?.getBoundingClientRect()
  if (!look || !look.width) return null
  let l = 0
  for (const e of document.querySelectorAll('.instruments .chamfered')) {
    const b = e.getBoundingClientRect()
    if (b.width && b.height && b.top < top + h && b.bottom > top && b.left < look.left) l = Math.max(l, b.right)
  }
  return { l, r: look.left }
}

export function placeLap(w0: number, h0: number, vw: number, vh: number, clear: Box[], top = 12, pin: { l: number; r: number } | null = null): { left: number; top: number; scale: number } {
  const map = clear.find((b) => b.r > vw * 0.6 && b.t < vh * 0.25)
  const chips = clear.filter((b) => b.r < vw * 0.6 && b.t < vh * 0.25)
  const free = (me: Box, gap: number): boolean => me.l >= 0 && me.r <= vw && !clear.some((b) => hits(me, b, gap))
  // Centered in the gap between what is down the left and what is down the right at that height.
  const mid = (y: number, w: number, h: number, gap: number): number => {
    const band = clear.filter((b) => b.t < y + h + gap && b.b > y - gap)
    const L = Math.max(0, ...band.filter((b) => b.l < vw / 2).map((b) => b.r + gap))
    const R = Math.min(vw, ...band.filter((b) => b.r > vw / 2).map((b) => b.l - gap))
    return R > L ? (L + R - w) / 2 : (vw - w) / 2
  }
  // Pinned (the compact timer on an upright phone, trackLapHud.css): on the top line, in the middle of the room between
  // what stands at the left (the chips) and at the right (LOOK), as it is, never touching either (design review,
  // 2027-01-02); the usual places only if that room is too small.
  // `pin` is that room across (the chips' right edge on the top line, LOOK's plate's left edge).
  if (pin && pin.r - pin.l > w0) {
    const t = { left: (pin.l + pin.r - w0) / 2, top }
    if (free({ l: t.left, t: t.top, r: t.left + w0, b: t.top + h0 }, 0)) return { ...t, scale: 1 }
  }
  // Top center first, a little smaller where that is what it takes (an upright phone between CHAIN and LOOK): the
  // middle of the top edge line is its place (owner, 2027-01-02: one layout, centered and symmetric).
  for (const scale of [1, 0.9, 0.8]) {
    const w = w0 * scale, h = h0 * scale, t = { left: (vw - w) / 2, top }
    if (free({ l: t.left, t: t.top, r: t.left + w, b: t.top + h }, ROOM)) return { ...t, scale }
  }
  // Else still in the middle, just under the chips' rows (an upright phone), before it would leave the middle for the
  // map's side: a little smaller, then a little closer, where that is what it takes.
  if (chips.length) {
    for (const gap of [ROOM, GAP]) for (const scale of [1, 0.9, 0.8, 0.72, 0.64]) {
      const w = w0 * scale, h = h0 * scale, y = Math.max(...chips.map((b) => b.b)) + gap + 2, t = { left: mid(y, w, h, gap), top: y }
      if (free({ l: t.left, t: t.top, r: t.left + w, b: t.top + h }, gap)) return { ...t, scale }
    }
  }
  for (const scale of [1, 0.9, 0.8, 0.72]) {
    const w = w0 * scale, h = h0 * scale
    const tries: Array<{ left: number; top: number }> = []
    if (map) tries.push({ left: map.r - w, top: map.b + ROOM + 2 })
    for (const t of tries) if (free({ l: t.left, t: t.top, r: t.left + w, b: t.top + h }, ROOM)) return { ...t, scale }
  }
  // Else as high as it finds room, a little smaller before it goes lower.
  for (let y = top; y + h0 * 0.64 < vh; y += 6) {
    for (const scale of [1, 0.9, 0.8, 0.72, 0.64]) {
      const w = w0 * scale, h = h0 * scale
      // The screen's middle first, else the middle of the gap it stands in.
      for (const left of [(vw - w) / 2, mid(y, w, h, GAP)]) {
        if (y + h < vh && free({ l: left, t: y, r: left + w, b: y + h }, GAP)) return { left, top: y, scale }
      }
    }
  }
  return { left: (vw - w0) / 2, top, scale: 1 }
}

export function TrackLapHud(): JSX.Element | null {
  const seated = useShip((s) => !!s.seated?.ground)
  const [riding, setRiding] = useState(false)
  const now = useRef<HTMLSpanElement>(null), last = useRef<HTMLSpanElement>(null), best = useRef<HTMLSpanElement>(null), box = useRef<HTMLDivElement | null>(null)
  // A target marker stops short of it and a scene label gives way to it, as to the pads (hooks/useCover.ts): the Earth's
  // marker had stood under it (owner, 2027-01-02).
  const cover = useCover('top', true, { guard: true })
  const hold = useCallback((el: HTMLDivElement | null) => { box.current = el; cover(el) }, [cover])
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
        if (b.width && b.height && getComputedStyle(e).visibility !== 'hidden' && !faded(e)) clear.push({ l: b.left, t: b.top, r: b.right, b: b.bottom })
      }
      // On the top edge line the chips and LOOK stand on (styles.css .app--vehicle --v-edge-t, the stack's top).
      const stack = document.querySelector('.app--vehicle .instruments')
      const top = stack ? stack.getBoundingClientRect().top : parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat') || '0') + 12
      const at = placeLap(el.offsetWidth, el.offsetHeight, innerWidth, innerHeight, clear, top, matchMedia(COMPACT).matches ? pinRoom(top, el.offsetHeight) : null)
      el.style.left = `${Math.round(at.left)}px`; el.style.top = `${Math.round(at.top)}px`
      el.style.right = 'auto'; el.style.translate = 'none'
      el.style.transformOrigin = '0 0'; el.style.scale = at.scale === 1 ? '' : String(at.scale)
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
      // Looking down from the saddle (LOOK), at the dash: it steps back so the key and the button show through.
      box.current?.classList.toggle('is-under', rideLook.pitch < -0.2)
    }
    write()
    const id = setInterval(write, EVERY_MS)
    return () => clearInterval(id)
  }, [seated])
  if (!trackOn() || !seated || !riding) return null
  return (
    <div ref={hold} className="track-lap chamfered is-idle" role="status" aria-label="Lap times" aria-live="off">
      <div className="track-lap__now"><Timer size={13} strokeWidth={2.25} aria-label="This lap" /><span ref={now}>-:--.--</span></div>
      <div className="track-lap__row">
        <span className="track-lap__last"><History size={11} strokeWidth={2.25} aria-label="Last lap" /><span ref={last}>-:--.--</span></span>
        <span className="track-lap__best"><Trophy size={11} strokeWidth={2.25} aria-label="Best lap" /><span ref={best}>-:--.--</span></span>
      </div>
    </div>
  )
}
