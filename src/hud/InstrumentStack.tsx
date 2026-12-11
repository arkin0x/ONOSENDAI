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
 * How the status row fits its fullest case (owner rule: no layout jumps; owner, 2026-12-06: no row of its own when it
 * is not needed). A chip coming or going (NEARBY, its +N, who is here, NOW PLAYING as audio starts or stops) must never
 * wrap or unwrap the row and move everything under it. So the row is sized for its fullest case: its lead chip as drawn
 * (CHAIN, or the LIVE dot's chip), then NEARBY with a three-figure count and a +N, who is here and NOW PLAYING, laid out
 * unseen at the row's own width. Where that would wrap at the chips' full size, the row is drawn tight
 * (styles.css .statusrow--tight: less padding, a narrower gap and CHAIN bar, count chips 40px wide at the least), which
 * puts it on one line in VIEW on a phone. Only where even tight it wraps (beside TERRAIN's big compass) does the row
 * keep its fullest case's height, `reserve` px; otherwise `reserve` is 0. Chips that come and go only fill that space.
 * Self-contained (it runs in a page as it is, nowPlayingRowLayout.test.tsx).
 */
export function fitStatusRow(row: HTMLElement): { tight: boolean; reserve: number } {
  const ghost = row.cloneNode(false) as HTMLElement
  ghost.removeAttribute('style')
  ghost.classList.remove('statusrow--tight')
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
  const line = Math.max(...[...ghost.children].map((c) => (c as HTMLElement).offsetHeight))
  const full = ghost.offsetHeight
  ghost.classList.add('statusrow--tight')
  const tight = ghost.offsetHeight
  ghost.remove()
  if (full <= line + 1) return { tight: false, reserve: 0 }
  // Tight, if that saves a line; held at the fullest case's height only if it still wraps.
  if (tight < full) return { tight: true, reserve: tight <= line + 1 ? 0 : tight }
  return { tight: false, reserve: full }
}

/**
 * The boxes drawn inside `el`, in order: a wrapper with no box of its own (display: contents, as the stack's groups and
 * the row's `.statchip-wrap` round who is here and NOW PLAYING) is looked through to what is in it.
 */
export function boxesIn(el: Element): HTMLElement[] {
  const out: HTMLElement[] = []
  const walk = (at: Element): void => {
    for (const c of at.children) {
      if (getComputedStyle(c).display === 'contents') walk(c)
      else if ((c as HTMLElement).offsetHeight > 0) out.push(c as HTMLElement)
    }
  }
  walk(el)
  return out
}

/**
 * The fold arrow (hud/ChipFold.tsx) right under the lowest chip, the stack's gap between (owner item 69, 2026-12-11:
 * "can we make the collapse chip (that hides every other chip) move as high up as it can while being on a row below
 * the lowest chip?"). The arrow is the stack's last item in its flex column, so it already follows every chip that
 * comes or goes. The one space it should not keep is the status row's held height (fitStatusRow `reserve`, beside
 * TERRAIN's big compass on a phone): the row keeps that room so a chip wrapping onto its second line moves nothing
 * under it, but while nothing is under the row the room is empty, and the arrow stood under it. So when the row is
 * the last thing drawn above the arrow, the arrow is lifted by the room the row's lines leave empty (`--fold-lift`,
 * its negative top margin, styles.css .chipfold); the lines' own boxes count, so a chip wrapping onto a second line
 * takes the arrow down with it. Anything drawn under the row (a notice, a toast, the line, XOR BITS at whatever
 * height it has) already stands under the held room, and the arrow follows it with no lift. While a chip's panel is
 * open (the CHAIN explorer, who is here, the line, XOR BITS) the arrow is out of sight with every other chip and keeps
 * its box (styles.css "One chip open"), so it never shows over or under a panel and nothing moves when the panel
 * closes.
 */
export function liftFoldArrow(stack: HTMLElement): void {
  let lift = 0
  const arrow = stack.querySelector<HTMLElement>(':scope > .chipfold')
  if (arrow) {
    // What is drawn above the arrow, in the stack's order (the groups take no box of their own).
    const drawn = boxesIn(stack)
    const last = drawn.slice(0, drawn.indexOf(arrow)).pop()
    const row = last?.matches('.statusrow') ? last : last?.querySelector<HTMLElement>(':scope > .statusrow')
    if (last && row) {
      const lines = boxesIn(row).map((c) => c.getBoundingClientRect().bottom)
      if (lines.length > 0) lift = Math.max(0, last.getBoundingClientRect().bottom - Math.max(...lines))
    }
  }
  if (lift > 0) stack.style.setProperty('--fold-lift', `${lift}px`)
  else stack.style.removeProperty('--fold-lift')
}

/**
 * The status row's real height on the stack, as `--statusrow-h` (the row wraps beside TERRAIN's big compass on a
 * narrow phone): the panels it opens lie under all of it, and their height cap counts it (styles.css .hudpanel).
 * The row is first fitted to its fullest case (fitStatusRow), worked out again only when its width or its lead chip
 * changes. A callback ref for the stack; it follows the stack's size, the window's, and chips coming and going.
 */
export function useStatusRowHeight(): (el: HTMLElement | null) => void {
  const stop = useRef<(() => void) | null>(null)
  return useCallback((el: HTMLElement | null) => {
    stop.current?.()
    stop.current = null
    if (!el || typeof ResizeObserver === 'undefined') return
    const fits = new WeakMap<HTMLElement, { key: string; tight: boolean; reserve: number }>()
    const measure = (): void => {
      const row = el.querySelector<HTMLElement>('.statusrow')
      if (row) {
        const lead = row.firstElementChild
        const key = `${getComputedStyle(row).maxWidth}|${lead?.className.replace(/\bis-\S+/g, '') ?? ''}|${lead ? lead.childElementCount : 0}`
        let fit = fits.get(row)
        // Worked out again only on a change of width or lead, so the unseen copy's own coming and going ends here.
        if (!fit || fit.key !== key) {
          fit = { key, ...fitStatusRow(row) }
          fits.set(row, fit)
        }
        // Kept on every pass: a redraw of the row may have put its class back.
        row.classList.toggle('statusrow--tight', fit.tight)
        row.style.minHeight = fit.reserve > 0 ? `${fit.reserve}px` : ''
      }
      if (row && row.offsetHeight > 0) el.style.setProperty('--statusrow-h', `${row.offsetHeight}px`)
      else el.style.removeProperty('--statusrow-h')
      // A chip in the row growing (a count's third figure) can wrap the next onto a second line inside the held room,
      // which neither resizes the stack nor adds a node: each chip in the row is watched too, for the arrow's lift.
      const chips = new Set<Element>(row ? boxesIn(row) : [])
      for (const c of watched) if (!chips.has(c)) { ro.unobserve(c); watched.delete(c) }
      for (const c of chips) if (!watched.has(c)) { ro.observe(c); watched.add(c) }
      liftFoldArrow(el)
      // A lower panel open while the stack changes (a chip came, the row wrapped) moves down: its cap follows it.
      remeasurePanels()
    }
    const watched = new Set<Element>()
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
