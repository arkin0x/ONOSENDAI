/**
 * usePressGuard.ts - a click goes only to what was pressed.
 *
 * A phone hit-tests its click after the finger lifts, at the place it lifted,
 * and only then. The deploy bar's steppers act on the lift (useRepeatable
 * scrollSafe), React draws the change at once, and when that change moves the
 * bar's layout the click lands on whatever is under the finger now: AUTO,
 * which put the value back, SEAL IN ROOM, which put the room back on and its
 * height over the one chosen, or the scene behind the bar (owner, 2026-11-29:
 * "when the controls panel is open, pressing a button shifts the layout and
 * then it resets. If I close the controls panel then the bug ceases"). Beside
 * the open controls the bar is narrow, so its labels wrap and a new word or
 * the AUTO button appearing moved the stepper out from under the finger; with
 * the controls closed the bar is wide enough that nothing moved.
 *
 * The guard: a press that begins inside the bar remembers the control it
 * began on (a button, a field, a label), and the click that follows it is
 * stopped, before anything sees it, scene included, unless it lands on that
 * same control. One click per press is checked, so a label's own follow-up
 * click on its field still goes through, and a keyboard's click (no press,
 * `detail` 0) is never touched.
 */

import { useEffect } from 'react'

/** What counts as one control: a click is let through only onto the control the press began on. */
const CONTROL = 'button, a, input, textarea, select, label, [role="switch"], [role="button"]'

/** How long after its lift a click is still that press's, in milliseconds: counted from pointerup, so a long hold keeps its click (review of #1010). */
const CLICK_WITHIN_MS = 1500

/** Whether `t` is an element (asked by shape, so it reads the same without a DOM). */
function isElement(t: EventTarget | null): t is Element {
  return !!t && typeof (t as Partial<Element>).closest === 'function'
}

/** The control under `t`, or `root` for anywhere else inside it, or `t` itself outside it (the scene, another panel). */
function controlOf(t: EventTarget | null, inside: (el: Element) => Element | null): EventTarget | null {
  if (!isElement(t)) return t
  const root = inside(t)
  if (!root) return t
  return t.closest(CONTROL) ?? root
}

/**
 * Install on a window-like target; returns the uninstall. `inside` gives the
 * guarded element holding `el` (the deploy bar), or null when `el` is
 * outside it.
 */
export function installPressGuard(
  win: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  inside: (el: Element) => Element | null,
  now: () => number = () => performance.now(),
): () => void {
  let pressed: { control: EventTarget | null; at: number } | null = null

  const down = (e: Event): void => {
    const t = e.target
    pressed = isElement(t) && inside(t) ? { control: controlOf(t, inside), at: now() } : null
  }

  // The window runs from the lift: a held stepper repeating for seconds still owns the click that follows its release.
  const up = (): void => {
    if (pressed) pressed.at = now()
  }

  const click = (e: Event): void => {
    const p = pressed
    pressed = null
    if (!p || (e as MouseEvent).detail === 0 || now() - p.at > CLICK_WITHIN_MS) return
    if (controlOf(e.target, inside) === p.control) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }

  win.addEventListener('pointerdown', down, { capture: true, passive: true })
  win.addEventListener('pointerup', up, { capture: true, passive: true })
  win.addEventListener('click', click, { capture: true })
  return () => {
    win.removeEventListener('pointerdown', down, { capture: true })
    win.removeEventListener('pointerup', up, { capture: true })
    win.removeEventListener('click', click, { capture: true })
  }
}

/** The press guard for elements matching `selector` (the deploy bar), while `on`. */
export function usePressGuard(selector: string, on = true): void {
  useEffect(() => {
    if (!on || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    return installPressGuard(window, (el) => el.closest(selector))
  }, [selector, on])
}
