/**
 * freshPress.ts - a card's buttons take only a press that began on them after the card opened (the fresh-press rule:
 * the tap that opens a card never also presses what the card puts under the finger).
 *
 * A phone hit-tests its click where the finger lifts. A card drawn while the opening press is still down can be under
 * that finger, and the lift's click would land on the card's own button. While the guard is on, a click inside the card
 * goes through only when a pointerdown began on that same control inside the card since the guard went on. The press
 * that opened the card began before, so neither its lift's click nor a mouse's click after it reaches the card. A
 * keyboard's click (Enter or Space, `detail` 0) always goes through.
 *
 * A minimal local stand-in for the well card's guard (hooks/usePressGuard.ts useFreshPress on the gravity well branch,
 * not merged yet): once that lands, the NEXT card can use it and this file can go.
 */

import { useLayoutEffect } from 'react'

/** What counts as one control. */
const CONTROL = 'button, a, input, [role="button"]'

function isElement(t: EventTarget | null): t is Element {
  return !!t && typeof (t as Partial<Element>).closest === 'function'
}

/** The control under `t` inside the card, or the card itself for anywhere else in it. */
function controlOf(t: Element, card: Element): Element {
  return t.closest(CONTROL) ?? card
}

/** Install on a window-like target; `inside` gives the guarded card holding an element, or null. Returns the uninstall. */
export function installFreshPress(
  win: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  inside: (el: Element) => Element | null,
): () => void {
  let pressed: Element | null = null
  const down = (e: Event): void => {
    const t = e.target
    const card = isElement(t) ? inside(t) : null
    pressed = card && isElement(t) ? controlOf(t, card) : null
  }
  const click = (e: Event): void => {
    const p = pressed
    pressed = null
    if ((e as MouseEvent).detail === 0) return
    const t = e.target
    const card = isElement(t) ? inside(t) : null
    if (!card || !isElement(t)) return
    if (p && controlOf(t, card) === p) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  win.addEventListener('pointerdown', down, { capture: true, passive: true })
  win.addEventListener('click', click, { capture: true })
  return () => {
    win.removeEventListener('pointerdown', down, { capture: true })
    win.removeEventListener('click', click, { capture: true })
  }
}

/** The guard for the card matching `selector` while `on`: put in place as the card is drawn, before any event reaches it. */
export function useFreshPress(selector: string, on: boolean): void {
  useLayoutEffect(() => {
    if (!on || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    return installFreshPress(window, (el) => el.closest(selector))
  }, [selector, on])
}
