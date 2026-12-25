/**
 * SlotPulse.tsx - the outline that closes in on a hotbar slot as it takes something (terrain/slotPulseState.ts): the slot's
 * own chamfered shape drawn as a line (the house chamfer, its cut read off the slot), starting larger and drawing in
 * onto the slot while it fades to nothing, in about 400ms (styles.css .slotpulse). With reduced motion it does not
 * move: it shows on the slot and fades quickly.
 *
 * Drawn once for the whole page, over the hotbar that is on screen (MAIN's, or VIEW's), at the slot's own box: fixed,
 * a transform and an opacity only, so nothing moves and nothing takes a tap. The hotbar itself is not touched.
 *
 * Light: React, the pulse store and the reduced-motion question; nothing of the app's stores.
 */

import { useLayoutEffect, useState, type CSSProperties } from 'react'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useSlotPulse } from './slotPulseState'

/** How long the outline lasts, ms: the drawing in, and with reduced motion the quick fade. */
export const PULSE_MS = 400
export const PULSE_STILL_MS = 160

/** Where it is drawn: the slot's box on the screen, CSS pixels, and its corner's cut (a CSS length). */
interface Box { left: number; top: number; width: number; height: number; cut: string }

/** Whether an element is drawn: laid out, and not hidden (a hotbar kept but hidden under another is not). */
function drawn(el: HTMLElement): boolean {
  if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false
  if (typeof getComputedStyle !== 'function') return true
  return getComputedStyle(el).visibility !== 'hidden'
}

/** Slot `i` of the hotbar on screen (MAIN's or VIEW's: whichever is drawn and seen), or null when none is. */
export function slotElement(i: number): HTMLElement | null {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null
  const all = Array.from(document.querySelectorAll<HTMLElement>(`[data-hotbar-slot="${i}"]`))
  return all.find(drawn) ?? null
}

/** The slot's chamfer cut, as the house chamfer reads it (--chamfer), or the house default. */
function cutOf(el: HTMLElement): string {
  const v = typeof getComputedStyle === 'function' ? getComputedStyle(el).getPropertyValue('--chamfer').trim() : ''
  return v || '8px'
}

export function SlotPulse(): JSX.Element | null {
  const slot = useSlotPulse((s) => s.slot)
  const n = useSlotPulse((s) => s.n)
  const still = useReducedMotion()
  const [box, setBox] = useState<Box | null>(null)
  // Measured as it fires, before the paint, so it starts exactly round the slot.
  useLayoutEffect(() => {
    if (slot === null || n === 0) return
    const el = slotElement(slot)
    const r = el?.getBoundingClientRect?.()
    if (!r || (r.width === 0 && r.height === 0)) { setBox(null); return }
    setBox({ left: r.left, top: r.top, width: r.width, height: r.height, cut: cutOf(el!) })
    const t = setTimeout(() => setBox(null), (still ? PULSE_STILL_MS : PULSE_MS) + 60)
    return () => clearTimeout(t)
  }, [slot, n, still])
  if (!box) return null
  return (
    <span
      // A new pulse is a new element, so its animation starts again from the top.
      key={n}
      className={`slotpulse${still ? ' slotpulse--still' : ''}`}
      data-slot={slot ?? undefined}
      aria-hidden="true"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
    >
      {/* The line itself, in the slot's own cut; the glow goes on the outer span, which the clip does not cut. */}
      <span className="slotpulse__line chamfered" style={{ '--chamfer': box.cut } as CSSProperties} />
    </span>
  )
}
