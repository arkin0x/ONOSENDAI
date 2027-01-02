/**
 * ShipSpeed.tsx - the ship's speed from behind you in VIEW (store/followView.ts), where the cockpit and its own number are
 * not in sight: a small plate over the hotbar. Written straight onto the page a few times a second, never through React.
 *
 * A ground vehicle's is its seat's own digits in their family look (owner, 2026-12-31: one clear place for the speed in
 * each view): three digits, leading zeros dimmed, G/S, and four pips for the quarters of its top, in its own colour
 * (ShipKind seatButtons), with no plate.
 */

import { useCallback, useEffect, useRef, type CSSProperties } from 'react'
import { shipFlight } from '../lib/ships/flight'
import { useFollowView } from '../store/followView'
import { useShip } from '../store/useShip'
import { speedDigits } from '../lib/ships/speedDigits'
import { useCover } from '../hooks/useCover'

/** How often the number is written, ms. */
const EVERY_MS = 100

/**
 * Where a ground vehicle's plate stands (owner, 2026-12-30: "i dont like that the G/S overlay in 3rd person is right on
 * top of the back tire ... maybe align right with the hotbar right edge"): its right edge on the hotbar's, read off the
 * page as the number is written, so it follows the bar wherever the layout puts it. A ship's stays centred.
 */
function alignRight(box: HTMLDivElement): void {
  const bar = document.querySelector('.terrain-hotbar')
  const at = bar?.getBoundingClientRect()
  // Riding a vehicle the hotbar is gone (hud/VehicleHud.tsx): it stands by EXIT instead, and nothing steps up for it.
  if (!at || at.width === 0) {
    document.documentElement.style.removeProperty('--speed-lift')
    placeByExit(box)
    box.classList.add('is-placed')
    return
  }
  const right = Math.round(window.innerWidth - at.right)
  const was = box.style.getPropertyValue('--speed-right')
  if (was !== `${right}px`) box.style.setProperty('--speed-right', `${right}px`)
  box.classList.add('is-placed')
  liftPad(box)
}

/** The room kept round the readout in a vehicle's HUD, px. */
const BY_EXIT_GAP = 4

/**
 * Where it stands in a vehicle's HUD (hud/VehicleHud.tsx): beside EXIT on its right, their feet on one line, off the
 * back tyre from behind (owner, 2026-12-30: "i dont like that the G/S overlay in 3rd person is right on top of the back
 * tire"); where the right thumb's column leaves no room there (an upright phone), over EXIT in the middle, and higher
 * only as far as a pad under it asks. Read off the page as the number is written, so it follows the pads.
 */
function placeByExit(box: HTMLDivElement): void {
  const exit = document.querySelector('.vehicle-exit')?.getBoundingClientRect()
  if (!exit || exit.width === 0) return
  const pads = [...document.querySelectorAll('.racerpad, .racer-speed .ship-throttle, .walkside--racer .touchpad__key')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0)
  const w = box.offsetWidth, h = box.offsetHeight, g = BY_EXIT_GAP
  const hit = (l: number, t: number): boolean => pads.some((p) => l < p.right + g && l + w > p.left - g && t < p.bottom + g && t + h > p.top - g)
  let l = exit.right + g * 2, t = exit.bottom - h
  if (l + w > window.innerWidth - g || hit(l, t)) {
    l = exit.left + exit.width / 2 - w / 2
    t = exit.top - g - h
    for (let i = 0; i < 300 && t > 0 && hit(l, t); i++) t -= 2
  }
  const left = `${Math.round(l)}px`, top = `${Math.round(t)}px`
  if (box.style.left !== left) box.style.left = left
  if (box.style.top !== top) box.style.top = top
}

/** The gap kept between the readout's top and the touch pad (JUMP, ACCEL) over it, px. */
const PAD_GAP_PX = 6

/**
 * On a touch layout JUMP and ACCEL stand over the hotbar's right end, where the readout goes (owner, 2026-12-31): the
 * pad steps up just enough to clear it (--speed-lift on the page, read by .walkside and a racer's cluster), and the readout keeps its place.
 */
function liftPad(box: HTMLDivElement): void {
  const root = document.documentElement
  const was = parseFloat(root.style.getPropertyValue('--speed-lift')) || 0
  // A racer's throttle lever and LOOK (hud/RacerPads.tsx) stand there in JUMP's and ACCEL's place, and step up the same.
  const keys = [...document.querySelectorAll('.walkside > .touchpad__key, .racer-speed .ship-throttle, .racerlook')].map((k) => k.getBoundingClientRect()).filter((r) => r.width > 0)
  let lift = 0
  if (keys.length) {
    const p = { left: Math.min(...keys.map((r) => r.left)), right: Math.max(...keys.map((r) => r.right)), bottom: Math.max(...keys.map((r) => r.bottom)) }
    const b = box.getBoundingClientRect()
    const across = p.right > b.left && p.left < b.right
    // The pad's bottom where it stands unlifted.
    if (across) lift = Math.max(0, Math.ceil(p.bottom + was - (b.top - PAD_GAP_PX)))
  }
  if (lift !== was) {
    if (lift > 0) root.style.setProperty('--speed-lift', `${lift}px`)
    else root.style.removeProperty('--speed-lift')
  }
}

export function ShipSpeed(): JSX.Element | null {
  const shown = useShip((s) => s.seated !== null)
  const edge = useShip((s) => !!s.seated?.ground)
  const behind = useFollowView((s) => s.on && s.outside)
  const n = useRef<HTMLSpanElement>(null)
  const box = useRef<HTMLDivElement | null>(null)
  // A vehicle's digits: a target marker stops short of them and a scene label gives way (hooks/useCover.ts), as for the
  // pads round them (hud/VehicleHud.tsx).
  const cover = useCover('bottom', edge, { guard: true })
  const hold = useCallback((el: HTMLDivElement | null) => { box.current = el; cover(el) }, [cover])
  const pips = useRef<HTMLSpanElement>(null)
  const tone = useShip((s) => s.seated?.seatButtons?.main)
  useEffect(() => {
    if (!shown || !behind) return
    const write = (): void => {
      if (edge) {
        const d = speedDigits(shipFlight.speed)
        const el = n.current
        if (el && (el.dataset.d !== d.dim || el.dataset.l !== d.lit)) {
          el.dataset.d = d.dim; el.dataset.l = d.lit
          ;(el.firstChild as HTMLElement).textContent = d.dim
          ;(el.lastChild as HTMLElement).textContent = d.lit
        }
        const top = shipFlight.top > 0 ? shipFlight.top : 1
        pips.current?.querySelectorAll('i').forEach((p, i) => p.classList.toggle('is-on', shipFlight.speed >= ((i + 1) * top) / 4))
      } else {
        const t = shipFlight.speed.toFixed(1)
        if (n.current && n.current.textContent !== t) n.current.textContent = t
      }
      box.current?.classList.toggle('is-burn', shipFlight.burn > 0.5)
      if (edge && box.current) alignRight(box.current)
    }
    write()
    const id = setInterval(write, EVERY_MS)
    return () => { clearInterval(id); document.documentElement.style.removeProperty('--speed-lift') }
  }, [shown, behind, edge])
  if (!shown || !behind) return null
  if (edge) {
    return (
      <div ref={hold} className="ship-speed ship-speed--edge ship-speed--digits" style={tone ? ({ '--speed-tone': tone } as CSSProperties) : undefined} role="status" aria-label="Speed, gibsons a second" aria-live="off">
        <span ref={n} className="ship-speed__n"><span className="ship-speed__dim">00</span><span>0</span></span><span className="ship-speed__u">G/S</span>
        <span ref={pips} className="ship-speed__pips" aria-hidden><i /><i /><i /><i /></span>
      </div>
    )
  }
  return <div ref={box} className="ship-speed chamfered" role="status" aria-label="Speed, gibsons a second" aria-live="off"><span ref={n} className="ship-speed__n">0.0</span><span className="ship-speed__u">G/S</span></div>
}
