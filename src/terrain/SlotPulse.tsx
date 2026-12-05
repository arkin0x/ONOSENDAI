/**
 * SlotPulse.tsx - the outline that closes in on a hotbar slot as it takes something (terrain/slotPulse.ts): a square
 * line round the slot, starting larger and drawing in to the slot's own size while it fades to nothing, in about
 * 400ms (styles.css .slotpulse). With reduced motion it does not move: it shows on the slot and fades quickly.
 *
 * Drawn once for the whole page, over the hotbar that is on screen (MAIN's, or VIEW's), at the slot's own box: fixed,
 * a transform and an opacity only, so nothing moves and nothing takes a tap. The hotbar itself is not touched.
 *
 * Light: React, the pulse store and the reduced-motion question; nothing of the app's stores.
 */

import { useLayoutEffect, useState } from 'react'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useSlotPulse } from './slotPulse'

/** How long the outline lasts, ms: the drawing in, and with reduced motion the quick fade. */
export const PULSE_MS = 400
export const PULSE_STILL_MS = 160

/** Where it is drawn: the slot's box on the screen, CSS pixels. */
interface Box { left: number; top: number; width: number; height: number }

/** Slot `i` of the hotbar on screen (MAIN's or VIEW's: whichever is drawn), or null when none is. */
export function slotElement(i: number): HTMLElement | null {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null
  const all = Array.from(document.querySelectorAll<HTMLElement>(`[data-hotbar-slot="${i}"]`))
  return all.find((el) => typeof el.getClientRects !== 'function' || el.getClientRects().length > 0) ?? all[0] ?? null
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
    setBox({ left: r.left, top: r.top, width: r.width, height: r.height })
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
    />
  )
}
