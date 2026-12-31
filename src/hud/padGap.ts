/**
 * padGap.ts - a press anywhere on NUDGE's pad lands on a key (owner, 2026-12-27: "i hate that sometimes I touch BETWEEN
 * the nudge pad buttons").
 *
 * The keys keep their look and their size; only where a press counts changes. A finger that lands in a gap between two
 * keys, on a key's cut corner (the house chamfer clips its hit area with its shape, hud/ui/chamfer.css) or in an empty
 * cell of the grid lands on the pad itself, and the pad hands the press to the key nearest to it: the key does exactly
 * what a press of its own does (a step, a hold that repeats, a zoom), and shows it pressed (`is-pressed`, drawn as
 * `:active` is, styles.css) until the finger lifts. The nearest key disabled, the press does nothing, as a press on it
 * would.
 */

import type { PointerEvent as ReactPointerEvent } from 'react'

/** A key's box on the screen, in CSS pixels. */
export interface KeyBox { left: number; top: number; right: number; bottom: number }

/** How far the point (x, y) is from the box: 0 inside it or on its edge. */
export function boxDistance(x: number, y: number, b: KeyBox): number {
  const dx = Math.max(b.left - x, 0, x - b.right)
  const dy = Math.max(b.top - y, 0, y - b.bottom)
  return Math.hypot(dx, dy)
}

/** The index of the box nearest to (x, y), the first of equals; -1 with none. */
export function nearestBox(x: number, y: number, boxes: readonly KeyBox[]): number {
  let best = -1
  let bestD = Infinity
  boxes.forEach((b, i) => {
    const d = boxDistance(x, y, b)
    if (d < bestD) { best = i; bestD = d }
  })
  return best
}

/** The class a key wears while a press the pad handed it is held: its `:active` look (styles.css). */
export const PAD_PRESSED = 'is-pressed'

/** Whether a key of the pad is on screen to be pressed: drawn, not hidden in its place, not stood down. */
function shown(el: HTMLElement): boolean {
  if (el.getAttribute('aria-hidden') === 'true') return false
  const r = el.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return false
  if (typeof getComputedStyle !== 'function') return true
  const cs = getComputedStyle(el)
  return cs.visibility !== 'hidden' && cs.pointerEvents !== 'none' && cs.display !== 'none' && Number(cs.opacity) > 0
}

/** A pointer event of `type` for `pointerId` at (x, y), as a key's own press or lift would have it. */
function pointerEvent(type: string, from: { pointerId: number; pointerType?: string; clientX: number; clientY: number; isPrimary?: boolean }): Event {
  const init = { bubbles: true, cancelable: true, composed: true, clientX: from.clientX, clientY: from.clientY, button: 0, buttons: type === 'pointerdown' ? 1 : 0 }
  if (typeof PointerEvent === 'function') {
    return new PointerEvent(type, { ...init, pointerId: from.pointerId, pointerType: from.pointerType ?? 'touch', isPrimary: from.isPrimary ?? true })
  }
  // No PointerEvent (an old browser): a plain event carrying the same fields.
  const e = typeof MouseEvent === 'function' ? new MouseEvent(type, init) : new Event(type, init)
  const fields: Record<string, unknown> = { pointerId: from.pointerId, pointerType: from.pointerType ?? 'touch', isPrimary: from.isPrimary ?? true }
  if (!('clientX' in e)) Object.assign(fields, { clientX: from.clientX, clientY: from.clientY })
  for (const [k, v] of Object.entries(fields)) Object.defineProperty(e, k, { value: v })
  return e
}

/**
 * The pad's own onPointerDown: a press that reached the pad and not a key goes to the nearest key, held there until the
 * finger lifts. A key's own press never gets here (each stops its press at the key).
 */
export function pressNearestKey(e: ReactPointerEvent<HTMLElement>): void {
  const pad = e.currentTarget
  const target = e.target as Element | null
  const onKey = target?.closest?.('button')
  if (onKey && onKey !== pad && pad.contains(onKey)) return
  const keys = Array.from(pad.children).filter((el): el is HTMLButtonElement => el.tagName === 'BUTTON' && shown(el as HTMLElement))
  const i = nearestBox(e.clientX, e.clientY, keys.map((k) => k.getBoundingClientRect()))
  if (i < 0) return
  // The press is the pad's now: never the scene's under it, never a scroll or a synthetic click.
  e.preventDefault()
  e.stopPropagation()
  const key = keys[i]
  if (key.disabled) return
  const id = e.pointerId
  key.classList.add(PAD_PRESSED)
  // The lift goes to the key, as it would after a press of its own: it ends a hold there (hooks/useRepeatable.ts).
  try { key.setPointerCapture(id) } catch { /* the window's lift below ends it */ }
  const lift = (ev: Event): void => {
    const p = ev as PointerEvent
    if (p.pointerId !== id) return
    window.removeEventListener('pointerup', lift, true)
    window.removeEventListener('pointercancel', lift, true)
    key.classList.remove(PAD_PRESSED)
    // Captured, the lift itself is on its way to the key; otherwise the key hears it from here.
    let captured = false
    try { captured = key.hasPointerCapture(id) } catch { /* not captured */ }
    if (!captured) key.dispatchEvent(pointerEvent(ev.type, { pointerId: id, pointerType: p.pointerType, clientX: p.clientX, clientY: p.clientY }))
  }
  window.addEventListener('pointerup', lift, true)
  window.addEventListener('pointercancel', lift, true)
  key.dispatchEvent(pointerEvent('pointerdown', { pointerId: id, pointerType: e.pointerType, clientX: e.clientX, clientY: e.clientY, isPrimary: e.isPrimary }))
}
