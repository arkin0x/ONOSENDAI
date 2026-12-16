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
 * While the speakeasy door is drawn (hud/SpeakeasyChip.tsx, the only way into a speakeasy, so never hidden for room),
 * the fullest case holds it too, at its one width (styles.css .statchip--speakeasy): it never wraps the row, and
 * the row is fitted again as it comes and goes (fitRowNow's key), which is only as you cross a region's edge.
 * Self-contained (it runs in a page as it is, nowPlayingRowLayout.test.tsx).
 */
export function fitStatusRow(row: HTMLElement): { tight: boolean; reserve: number } {
  const ghost = row.cloneNode(false) as HTMLElement
  ghost.removeAttribute('style')
  ghost.classList.remove('statusrow--tight')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.style.cssText = 'position:absolute;left:0;top:0;width:max-content;min-height:0;visibility:hidden;pointer-events:none'
  const lead = row.firstElementChild
  const counted = (e: Element): boolean => e.matches('.statchip--nearby, .statchip--audio, .statchip--speakeasy')
    || !!e.querySelector(':scope > .statchip--presence, :scope > .statchip--audio, :scope > .statchip--speakeasy')
  if (lead && !counted(lead)) {
    const copy = lead.cloneNode(true) as HTMLElement
    // A lead chip with its panel open: the panel is not the chip's width.
    copy.querySelectorAll('.hudpanel').forEach((p) => p.remove())
    ghost.appendChild(copy)
  }
  const chip = (plus: boolean): string => '<span class="statchip chamfered"><svg width="13" height="13"></svg><span class="statchip__n">999</span>'
    + (plus ? '<span class="statchip__plus">+99</span>' : '') + '</span>'
  // The door at its widest: open, a name longer than its cap (styles.css .statchip--speakeasy.is-active).
  const door = row.querySelector(':scope > .statchip--speakeasy, :scope > .statchip-wrap > .statchip--speakeasy')
    ? '<span class="statchip statchip--speakeasy chamfered is-active"><svg width="13" height="13"></svg><span class="statchip__words statchip__speakeasy">'
      + 'M'.repeat(40) + '</span></span>'
    : ''
  ghost.insertAdjacentHTML('beforeend', door + chip(true) + chip(false) + chip(false))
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
 * Whether a chip that comes and goes outside the row's fullest case (a beacon flare's, hud/FlareChip.tsx) fits where
 * it stands without making the row taller: on the row's line, or in the second line the row keeps anyway. Where it
 * would wrap the row onto a line of its own (VIEW on a narrow phone, every chip showing), it is not drawn, so nothing
 * under the row moves (owner rule: no layout jumps; review of #1250). Self-contained, as fitStatusRow.
 */
export function flareChipFits(chip: HTMLElement): boolean {
  const row = chip.parentElement
  if (!row) return true
  chip.style.display = 'none'
  const without = row.getBoundingClientRect().height
  chip.style.display = ''
  const withIt = row.getBoundingClientRect().height
  return withIt <= without + 0.5
}

/**
 * The boxes laid out inside `el`, in order: a wrapper with no box of its own (display: contents, as the stack's groups
 * and the row's `.statchip-wrap` round who is here and NOW PLAYING) is looked through to what is in it, and what is
 * placed out of the flow (absolute or fixed: a panel, a word laid over the row) is left out, as it takes no line.
 */
export function boxesIn(el: Element): HTMLElement[] {
  const out: HTMLElement[] = []
  const walk = (at: Element): void => {
    for (const c of at.children) {
      const cs = getComputedStyle(c)
      if (cs.display === 'contents') walk(c)
      else if (cs.position !== 'absolute' && cs.position !== 'fixed' && (c as HTMLElement).offsetHeight > 0) out.push(c as HTMLElement)
    }
  }
  walk(el)
  return out
}

/** How far `el`'s layout box (offsetTop, which no transform or translate moves) starts under the top of `stack`. */
export function topIn(el: HTMLElement, stack: HTMLElement): number {
  let top = 0
  let at: HTMLElement | null = el
  while (at && at !== stack) {
    top += at.offsetTop
    at = at.offsetParent as HTMLElement | null
  }
  return top
}

/**
 * What the status row holds and leaves empty (see liftFoldArrow): `lift`, the room under the foot of the row's lowest
 * chip that its held height (fitStatusRow `reserve`) keeps, `foot`, that foot in the stack (null with no row drawn),
 * and `under`, whether anything is drawn right under the row other than the fold arrow (a notice, a status, a toast,
 * a working bar). The row's box in the stack is the row itself or the box holding it (the CHAIN chip's .explorer).
 * Layout boxes only, so a glide under way changes nothing; the lift is a margin, so it never changes what it measures.
 */
export function readFoldLift(stack: HTMLElement): { lift: number; foot: number | null; under: boolean } {
  const drawn = boxesIn(stack)
  const at = drawn.findIndex((b) => b.matches('.statusrow') || !!b.querySelector(':scope > .statusrow'))
  const box = at < 0 ? undefined : drawn[at]
  const row = box?.matches('.statusrow') ? box : box?.querySelector<HTMLElement>(':scope > .statusrow')
  if (!box || !row) return { lift: 0, foot: null, under: false }
  const next = drawn[at + 1]
  const under = !!next && !next.matches('.chipfold')
  const lines = boxesIn(row).map((c) => topIn(c, stack) + c.offsetHeight)
  if (lines.length === 0) return { lift: 0, foot: null, under }
  const foot = Math.max(...lines)
  return { lift: Math.max(0, topIn(box, stack) + box.offsetHeight - foot), foot, under }
}

/**
 * Whatever is under the status row right under its lowest chip, the stack's gap between: the fold arrow (owner item 69,
 * 2026-12-11: "can we make the collapse chip (that hides every other chip) move as high up as it can while being on a
 * row below the lowest chip?") and every chip under the row (owner, 2026-12-11: "When I first load the app and
 * hyperspace gets ready, it has this awkward gap between the other chips and the hyperspace chip"). The row keeps room
 * for its fullest case's second line (fitStatusRow `reserve`, beside TERRAIN's big compass on a phone), and while that
 * line is empty the room was an empty row: under it stood HYPERSPACE READY, a notice, the line, or the arrow. So the
 * row's box gives the room back to what follows it (`--row-lift`, its negative bottom margin, styles.css
 * .instruments__group--row); the lines' own boxes count, so a chip wrapping onto a second line takes everything under
 * the row down with it. While a chip's panel is open (the CHAIN explorer, who is here, the line, XOR BITS) the rest of
 * the stack is out of sight and keeps its box (styles.css "One chip open"), so nothing shows over or under a panel and
 * nothing moves when the panel closes.
 *
 * NO JUMP (owner rule: no layout jumps). With `glide`, while the chips are at rest, a row that wraps or unwraps moves
 * everything under it (the notices, the statuses, the toasts, the arrow, the OPEN and HYPERSPACE lines) by a glide from
 * where it was, the fold's own glide (320ms, --fold-glide), not at once. Going down they slide under the chip that just
 * wrapped, never over it. Not while the chips fold or unfold (that move carries them), and not with reduced motion
 * asked for. Self-contained but for the helpers above, so a test runs it in a page as it is.
 */
export function liftFoldArrow(stack: HTMLElement, glide = false): void {
  const { lift, foot, under } = readFoldLift(stack)
  // Something drawn under the row: the fluid pause's word lies over it, not under the held room (styles.css .fluidnote).
  if (under) stack.dataset.rowUnder = '1'
  else delete stack.dataset.rowUnder
  const kept = stack.dataset.foldFoot
  const was = kept === undefined || kept === '' ? null : Number(kept)
  if (lift > 0) stack.style.setProperty('--row-lift', `${lift}px`)
  else stack.style.removeProperty('--row-lift')
  if (foot === null) delete stack.dataset.foldFoot
  else stack.dataset.foldFoot = String(foot)
  if (!glide || was === null || foot === null || Math.abs(foot - was) < 0.5) return
  if (!stack.classList.contains('instruments--shown') || typeof stack.animate !== 'function') return
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const ease = getComputedStyle(stack).getPropertyValue('--fold-glide').trim() || 'cubic-bezier(0.65, 0, 0.35, 1)'
  const down = foot > was
  // Everything laid out after the row's box, in the stack's order.
  const drawn = boxesIn(stack)
  const at = drawn.findIndex((b) => b.matches('.statusrow') || !!b.querySelector(':scope > .statusrow'))
  for (const el of drawn.slice(at + 1)) {
    // From where it is drawn now: a glide still under way carries on from its place.
    let from = was - foot
    const under = el.getAnimations().filter((a) => a.id === 'fold-follow')
    if (under.length > 0) {
      const t = getComputedStyle(el).transform
      if (t && t !== 'none') from += new DOMMatrixReadOnly(t).m42
      for (const a of under) a.cancel()
    }
    el.style.zIndex = down ? '-1' : ''
    const move = el.animate([{ transform: `translateY(${from}px)` }, { transform: 'translateY(0px)' }], { duration: 320, easing: ease, id: 'fold-follow' })
    move.onfinish = () => { el.style.zIndex = '' }
  }
}

/** What fitStatusRow found for each row, kept until its width, its lead chip or the speakeasy door's presence changes. */
const rowFits = new WeakMap<HTMLElement, { key: string; tight: boolean; reserve: number }>()

/**
 * The status row fitted to its fullest case now: tight or not, and its held height (fitStatusRow), worked out again
 * only on a change of width or lead, so the unseen copy's own coming and going ends here. On every change of the stack
 * (useStatusRowHeight), and before the fold arrow is placed for an unfold (hud/ChipFold.tsx prepareMove), when the row
 * has only just been drawn again and has neither yet.
 */
export function fitRowNow(row: HTMLElement): void {
  const lead = row.firstElementChild
  const door = row.querySelector(':scope > .statchip--speakeasy, :scope > .statchip-wrap > .statchip--speakeasy') ? 1 : 0
  const key = `${getComputedStyle(row).maxWidth}|${lead?.className.replace(/\bis-\S+/g, '') ?? ''}|${lead ? lead.childElementCount : 0}|${door}`
  let fit = rowFits.get(row)
  if (!fit || fit.key !== key) {
    fit = { key, ...fitStatusRow(row) }
    rowFits.set(row, fit)
  }
  // Kept on every pass: a redraw of the row may have put its class back.
  row.classList.toggle('statusrow--tight', fit.tight)
  row.style.minHeight = fit.reserve > 0 ? `${fit.reserve}px` : ''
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
    let frame = 0
    const measure = (): void => {
      const row = el.querySelector<HTMLElement>('.statusrow')
      if (row) fitRowNow(row)
      if (row && row.offsetHeight > 0) el.style.setProperty('--statusrow-h', `${row.offsetHeight}px`)
      else el.style.removeProperty('--statusrow-h')
      // A chip in the row growing (a count's third figure) can wrap the next onto a second line inside the held room,
      // which neither resizes the stack nor adds a node: each chip in the row is watched too, for the arrow's place.
      const chips = new Set<Element>(row ? boxesIn(row) : [])
      for (const c of watched) if (!chips.has(c)) { ro.unobserve(c); watched.delete(c) }
      for (const c of chips) if (!watched.has(c)) { ro.observe(c); watched.add(c) }
      // The row's lift and what follows it, written on the next frame and only when it changed: written here, in the observer's own
      // callback, the stack it resizes would be observed again in the same pass (the "ResizeObserver loop" error).
      const { lift, foot, under } = readFoldLift(el)
      const kept = el.dataset.foldFoot
      const changed = lift !== (parseFloat(el.style.getPropertyValue('--row-lift')) || 0) || String(foot ?? '') !== (kept ?? '')
        || under !== (el.dataset.rowUnder === '1')
      if (changed && !frame) frame = requestAnimationFrame(() => { frame = 0; liftFoldArrow(el, true) })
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
    stop.current = () => { ro.disconnect(); mo?.disconnect(); window.removeEventListener('resize', measure); if (frame) cancelAnimationFrame(frame) }
  }, [])
}
