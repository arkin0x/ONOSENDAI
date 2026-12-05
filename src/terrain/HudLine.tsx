/**
 * HudLine.tsx - the one line MAIN and VIEW say things in (owner, 2026-12-05: "the "PLACE THIS IN VIEW" text above the
 * reticle... that's just bad ui design ... we are refining a product"): a refusal, a survey done, a first hint.
 *
 * One store, one style, one rule for where:
 *   - the words are useTerrain `message` (useTerrain say, MESSAGE_MS), in MAIN and in VIEW alike (VIEW's sayInView
 *     says them there too); `idle` stands in while nothing is said (MAIN's LOADING, SURVEYING, COMPILING);
 *   - the HUD's plate (the toast chips' look: the house chamfer, the plate's fill, a light line), white words;
 *   - never over the cross: just over the hotbar, or over the controls standing above its middle (MAIN's walk pad,
 *     tools, JUMP and DOWN on a phone; a first visit's steps or the prize strip), measured from them when the words
 *     change and when the window does. Its slot is fixed and the words grow upward from it, so nothing moves.
 */

import { useLayoutEffect, useRef, useState } from 'react'
import { useTerrain } from '../store/useTerrain'

/** The line's widest, CSS pixels, and its gap from what it stands over. */
export const HUD_LINE_MAX = 420
export const HUD_LINE_GAP = 8

/**
 * What may stand over the hotbar, under the line: any control (MAIN's tools, VIEW's NUDGE, FAR and NEAR, SCAN), JUMP
 * and DOWN, the walk pad, a first visit's steps or the prize strip. Only those right over the hotbar and visible count.
 */
export const HUD_LINE_UNDER = ['button', '.walkside', '.walkstick-home', '.terrain-hint > *']

interface Box { left: number; right: number; top: number; bottom: number; width: number }

/**
 * Where the line goes: centred on the hotbar, as wide as fits, its foot `gap` over the highest of `others` that
 * stands over that span (or the hotbar itself). Pure, for the tests.
 */
export function lineDock(hotbar: Box, others: readonly Box[], viewWidth: number, viewHeight: number, gap = HUD_LINE_GAP): { left: number; width: number; bottom: number } {
  const width = Math.min(HUD_LINE_MAX, viewWidth - 32)
  const centre = (hotbar.left + hotbar.right) / 2
  const left = Math.max(16, Math.min(viewWidth - 16 - width, centre - width / 2))
  let top = hotbar.top
  for (const o of others) {
    if (o.width <= 0 || o.right <= left || o.left >= left + width) continue
    // Only what stands over the hotbar, not anything higher up the screen, and never so tall that the line would climb
    // to the cross (a deck of cards over the bar: the line stays at the bar's top then).
    if (o.bottom > hotbar.top + 1 || o.bottom < hotbar.top - 240 || o.top < viewHeight / 2 + 60) continue
    top = Math.min(top, o.top)
  }
  return { left: Math.round(left), width: Math.round(width), bottom: Math.max(0, Math.round(viewHeight - top + gap)) }
}

const boxOf = (el: Element | null): Box | null => {
  if (!el || typeof el.getBoundingClientRect !== 'function') return null
  const r = el.getBoundingClientRect()
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }
}

/** Whether an element is drawn: not hidden in place (MAIN's controls step aside while the cards are up). */
const shown = (el: Element): boolean => {
  if (typeof getComputedStyle !== 'function') return true
  const c = getComputedStyle(el)
  return c.visibility !== 'hidden' && c.display !== 'none' && c.opacity !== '0'
}

/** The line, with `idle` while nothing is said. `kind` marks a standing state's words (COMPILING's colour). */
export function HudLine({ idle = null, kind }: { idle?: string | null; kind?: 'compiling' }): JSX.Element {
  const message = useTerrain((s) => s.message)
  const words = message ?? idle
  const ref = useRef<HTMLDivElement>(null)
  const [dock, setDock] = useState<{ left: number; width: number; bottom: number } | null>(null)
  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    const measure = (): void => {
      const el = ref.current
      const root: ParentNode = (typeof el?.closest === 'function' ? el.closest('.terrainview') : null) ?? document
      if (typeof root.querySelector !== 'function' || typeof document.querySelectorAll !== 'function') return
      const hotbar = boxOf(root.querySelector('.terrain-hotbar'))
      if (!hotbar || hotbar.width <= 0) { setDock(null); return }
      const others = HUD_LINE_UNDER.flatMap((q) => [...document.querySelectorAll(q)].filter(shown).map(boxOf).filter((b): b is Box => b !== null))
      setDock(lineDock(hotbar, others, window.innerWidth, window.innerHeight))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [words !== null, words])
  return (
    <div ref={ref} className="hudline" role="status" aria-live="polite" style={dock ? { left: dock.left, width: dock.width, bottom: dock.bottom } : undefined}>
      {words ? <span className={`hudline__text chamfered${message === null && kind ? ` hudline__text--${kind}` : ''}`}>{words}</span> : null}
    </div>
  )
}
