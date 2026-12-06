/**
 * InstrumentStack.tsx - the order of the chips in the top-left stack.
 *
 * arkinox's rule (2026-10-14): "Toasts on the bottom, return button
 * notification ui stuff on the top, persistent stuff in the middle." So a
 * chip says which group it belongs to by where App puts it, and the groups
 * are drawn in one fixed order whatever order they are handed in:
 *
 * | Group | What | Examples |
 * |---|---|---|
 * | row | the status row, always first (owner, 2026-12-03): the chain chip, NEARBY and who is here, one line | CHAIN, the gem and its count, the people and theirs |
 * | return | a view you can leave: the chip carries RETURN or EXIT | VIEWING (focus, /C/ link, hyperspace stop), BUILD |
 * | status | what is simply true right now, there until it stops being true | broken chain, the line, a ride, the chain, XOR BITS, notifications, nearby (with what is new), presence |
 * | toast | a word about something that just happened, gone when tapped or timed out | job done, starred, WALK stopped, a /C/ link's block |
 *
 * Each group is `display: contents`, so the stack's own gap and alignment
 * apply across all of them as if they were one list. The arrow chip under
 * them puts the row, the statuses and the toasts away and brings them back
 * (hud/ChipFold.tsx); the return group stays (owner, 2026-12-03: BUILD's
 * bar, and every mode's working bar, shows whether the chips are folded or
 * not), and the arrow sits under it.
 */

import { useCallback, useRef, type ReactNode } from 'react'
import { remeasurePanels } from './statusPanels'

export type InstrumentGroup = 'row' | 'return' | 'status' | 'toast'

/** Top to bottom. */
export const INSTRUMENT_GROUPS: readonly InstrumentGroup[] = ['row', 'return', 'status', 'toast']

/** The groups that stay while the chips are folded away: a mode's working bars (BUILD's, a view's RETURN), never folded. */
export const KEPT_FOLDED: readonly InstrumentGroup[] = ['return']

export function InstrumentStack({ groups, folded = false }: { groups: Partial<Record<InstrumentGroup, ReactNode>>; folded?: boolean }): JSX.Element {
  return (
    <>
      {INSTRUMENT_GROUPS.map((g) => (
        <div key={g} className={`instruments__group instruments__group--${g}`}>{folded && !KEPT_FOLDED.includes(g) ? null : groups[g]}</div>
      ))}
    </>
  )
}

/**
 * The height the status row keeps, whichever of its chips are drawn (owner rule: no layout jumps). Beside TERRAIN's big
 * compass on a narrow phone the row wraps, so a chip coming or going (NEARBY, its +N, who is here, NOW PLAYING as audio
 * starts or stops) would wrap or unwrap it and move everything under it. The row is held at its worst case instead: its
 * lead chip as drawn (CHAIN, or the LIVE dot's chip), then NEARBY with a three-figure count and a +N, who is here and NOW
 * PLAYING, laid out unseen at the row's own width. Chips that come and go then only fill that space.
 * Self-contained (it runs in a page as it is, nowPlayingRowLayout.test.tsx).
 */
export function reservedRowHeight(row: HTMLElement): number {
  const ghost = row.cloneNode(false) as HTMLElement
  ghost.removeAttribute('style')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.style.cssText = 'position:absolute;left:0;top:0;width:max-content;min-height:0;visibility:hidden;pointer-events:none'
  const lead = row.firstElementChild
  const counted = (e: Element): boolean => e.matches('.statchip--nearby, .statchip--audio') || !!e.querySelector(':scope > .statchip--presence, :scope > .statchip--audio')
  if (lead && !counted(lead)) {
    const copy = lead.cloneNode(true) as HTMLElement
    // A lead chip with its panel open: the panel is not the chip's width.
    copy.querySelectorAll('.hudpanel').forEach((p) => p.remove())
    ghost.appendChild(copy)
  }
  const chip = (plus: boolean): string => '<span class="statchip chamfered"><svg width="13" height="13"></svg><span class="statchip__n">999</span>'
    + (plus ? '<span class="statchip__plus">+99</span>' : '') + '</span>'
  ghost.insertAdjacentHTML('beforeend', chip(true) + chip(false) + chip(false))
  ;(row.parentElement ?? row).appendChild(ghost)
  const h = ghost.offsetHeight
  ghost.remove()
  return h
}

/**
 * The status row's real height on the stack, as `--statusrow-h` (the row wraps beside TERRAIN's big compass on a
 * narrow phone): the panels it opens lie under all of it, and their height cap counts it (styles.css .hudpanel).
 * The row first gets its kept height (reservedRowHeight), worked out again only when its width or its lead chip
 * changes. A callback ref for the stack; it follows the stack's size, the window's, and chips coming and going.
 */
export function useStatusRowHeight(): (el: HTMLElement | null) => void {
  const stop = useRef<(() => void) | null>(null)
  return useCallback((el: HTMLElement | null) => {
    stop.current?.()
    stop.current = null
    if (!el || typeof ResizeObserver === 'undefined') return
    let kept = ''
    const measure = (): void => {
      const row = el.querySelector<HTMLElement>('.statusrow')
      if (row) {
        const lead = row.firstElementChild
        const key = `${getComputedStyle(row).maxWidth}|${lead?.className ?? ''}|${lead ? Math.round(lead.getBoundingClientRect().width) : 0}`
        // Worked out again only on a change of width or lead, so the unseen copy's own coming and going ends here.
        if (key !== kept || !row.style.minHeight) {
          kept = key
          row.style.minHeight = `${reservedRowHeight(row)}px`
        }
      }
      if (row && row.offsetHeight > 0) el.style.setProperty('--statusrow-h', `${row.offsetHeight}px`)
      else el.style.removeProperty('--statusrow-h')
      // A lower panel open while the stack changes (a chip came, the row wrapped) moves down: its cap follows it.
      remeasurePanels()
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    // A chip, the row or its lead coming or going (the row redrawn on entering BUILD, say) need not resize the stack.
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(measure)
    mo?.observe(el, { childList: true, subtree: true })
    window.addEventListener('resize', measure)
    measure()
    stop.current = () => { ro.disconnect(); mo?.disconnect(); window.removeEventListener('resize', measure) }
  }, [])
}
