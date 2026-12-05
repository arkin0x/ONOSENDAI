/**
 * HudLine.tsx - the one line MAIN and VIEW say things in (owner, 2026-12-05: "the "PLACE THIS IN VIEW" text above the
 * reticle... that's just bad ui design ... we are refining a product"): a refusal, a survey done, a first hint.
 *
 * One store, one style, one rule for where:
 *   - the words are useTerrain `message` (useTerrain say, MESSAGE_MS), in MAIN and in VIEW alike (VIEW's sayInView
 *     says them there too); `idle` stands in while nothing is said (MAIN's LOADING, SURVEYING, COMPILING);
 *   - the HUD's plate (the toast chips' look: the house chamfer, the plate's fill, a light line), white words;
 *   - never over the cross, never over a control (planLine): its top edge at least LINE_CLEAR below the screen's middle
 *     (on a short screen, a phone on its side, LINE_CLEAR beside it when nothing fits under it), its box clear of every
 *     control drawn (the tools, JUMP and DOWN, LOOK, the walk pad, NUDGE, PLACE HERE, SCAN, the
 *     hotbar and its row, a first visit's steps, the placing cards), as near the hotbar's middle as there is room: just
 *     over the hotbar, over the controls over it, or beside them (a phone on its side, LINE_BESIDE from the cross where
 *     there is room). Never touching a control either: every box grown by HUD_LINE_GAP (touching, it reads as that
 *     control's tooltip). Where nothing fits at its size, a size smaller. With the placing cards up and no room round
 *     them, inside the cards clear of all they show, else in their title row's place (the title gives way), a size
 *     smaller if need be, and on one line that cannot hold the words, the words slide along it (review of #1137).
 *   - measured again on known events only (review of #1137, round 2: no timer): the words change, the cards come or
 *     go, the steps change, the mode or the pad's fold changes, the window resizes or turns, a control's size changes
 *     (one ResizeObserver), or a control's slide or fade ends (transitionend, animationend).
 *
 * The line is drawn in the app's own layer (a portal to `.app`), over the cards, under the menus and modals; the bag
 * hides it (.app--bag), and so does TERRAIN covered.
 */

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useTerrain } from '../store/useTerrain'
import { useShards } from '../store/useShards'
import { useCyberspace } from '../store/useCyberspace'
import { usePad } from '../store/usePad'

/** The line's widest, CSS pixels, and its gap from what it stands by. */
export const HUD_LINE_MAX = 420
export const HUD_LINE_GAP = 8
/** How far below the screen's middle the line's top edge stays at least (the cross and its ring above it). */
export const LINE_CLEAR = 60

/**
 * What the line never covers: every control (buttons: MAIN's tools, VIEW's NUDGE, FAR and NEAR, PLACE HERE, SCAN, the
 * bottom row, JUMP and DOWN), the hotbar's slots, the walk pad's rest, LOOK, a first visit's steps or the prize strip.
 */
export const HUD_LINE_UNDER = 'button, .terrain-slot, .walkstick-home, .walklook, .terrain-hint > *, .compass-3d:not(.compass-3d--hidden)'
/** The placing cards: the line stands clear of them, or failing that inside their top, drawn over them. */
export const HUD_LINE_DECK = '.deploybar'
/** What the line watches for a change of size while it shows (one ResizeObserver): the bar, the cards, the controls. */
export const HUD_LINE_WATCH = `.terrain-hotbar, ${HUD_LINE_DECK}, .terrain-hint, .terrain-tools, .walkside, .touchpad, .terraindock, .terrain-viewbar`

export interface LineBox { left: number; top: number; right: number; bottom: number }
/** What gives way to the line (hidden while it stands there): the first visit's steps, the compass on a short screen. */
export type LineYield = 'steps' | 'compass' | 'title'
/**
 * Where the line stands; `over`: inside the deck's top, drawn over it; `yields`: what it stands on, which gives way while
 * it shows; `small`: its words a size smaller (the cards' title row is all there is); `lines`: as many lines as show there;
 * `tick`: on one line that cannot hold them, how far the words slide along to show the rest (px).
 */
export interface LineSpot { left: number; top: number; width: number; over: boolean; yields?: LineYield[]; small?: boolean; lines?: number; tick?: number }
/** How far beside the cross a line on a phone on its side would rather stand (LINE_CLEAR is the least). */
export const LINE_BESIDE = 80

/**
 * Where the line goes (pure and self-contained, so the layout test runs this very function in a browser): a box of the
 * line's size clear of the cross (outside the square `clear` round the screen's middle: under it, its top edge
 * `clear` below the middle, or on a short screen beside it), clear of every box in `under`, of the placing cards
 * (`deck`) and what they hold (`inDeck`), as near as can be to just over the middle of `hotbar`. The words wrap to a
 * narrower box when a narrower one fits where the widest does not: `nat` is their width on one line, `oneLine` the
 * box's height then, `lh` a line's height, `pad` the plate's own sides (`small`, `heightAt(w, true)`: the same a size
 * smaller). Every box in the way is grown by `gap`. With no such box: on what may give way to it (`soft`: the first
 * visit's steps, the compass on a short screen; hidden while it shows, `yields`); then the same a size smaller; on a short
 * screen only then, over the cross with its bottom edge `clear` above the middle; else, with the cards up, inside them
 * clear of all they show, else in their title row's place (`over`, drawn over them; see below); else the box that
 * covers least. Null with no hotbar.
 */
export function planLine(
  view: { vw: number; vh: number },
  hotbar: LineBox | null,
  under: readonly LineBox[],
  deck: LineBox | null,
  inDeck: readonly LineBox[],
  soft: readonly (LineBox & { kind: LineYield })[],
  text: { nat: number; oneLine: number; lh: number; pad: number; heightAt?: (w: number, small?: boolean) => number; small?: { oneLine: number; lh: number; nat?: number } },
  opts: { max: number; gap: number; clear: number; short: number; beside: number } = { max: 420, gap: 8, clear: 60, short: 520, beside: 80 },
): LineSpot | null {
  if (!hotbar) return null
  const { vw, vh } = view
  const cx = vw / 2, cy = vh / 2
  const edge = 8
  const side = vh <= opts.short
  const widest = Math.max(60, Math.min(opts.max, vw - 2 * edge, Math.ceil(text.nat)))
  const widths = [widest, 300, 240, 200, 180, 160, 140, 120, 100].filter((w, i, a) => w <= widest && a.indexOf(w) === i)
  // The words' height at a width: as the page lays them out when it can say (readLine), else reckoned from one line.
  const small = text.small ?? { oneLine: Math.round(text.oneLine * 0.8), lh: Math.round(text.lh * 0.875) }
  const heightAt = (w: number, little = false): number => text.heightAt?.(w, little)
    ?? (little ? small.oneLine : text.oneLine) + (Math.max(1, Math.ceil(Math.max(1, text.nat * (little ? 0.875 : 1) - text.pad) / Math.max(1, w - text.pad))) - 1) * (little ? small.lh : text.lh)
  const all = deck ? [...under, ...inDeck, deck] : [...under]
  // Overlap with each box grown by the gap: the line never touches a control, so it never reads as that control's tooltip.
  const hits = (r: LineBox, boxes: readonly LineBox[], g = opts.gap): number => {
    let area = 0
    for (const o of boxes) {
      const x = Math.min(r.right, o.right + g) - Math.max(r.left, o.left - g)
      const y = Math.min(r.bottom, o.bottom + g) - Math.max(r.top, o.top - g)
      if (x > 0.5 && y > 0.5) area += x * y
    }
    return area
  }
  // Clear of the cross: under it by `clear` at least, or (a short screen) beside it by as much.
  const clearOf = (r: LineBox): boolean => r.top >= cy + opts.clear - 0.5 || (side && (r.left >= cx + opts.clear - 0.5 || r.right <= cx - opts.clear + 0.5))
  const home = { x: (hotbar.left + hotbar.right) / 2, y: hotbar.top - opts.gap }
  type Found = { r: LineBox; w: number; score: number }
  const search = (boxes: readonly LineBox[], clear: (r: LineBox) => boolean = clearOf, little = false): { best: Found | null; least: (Found & { area: number }) | null } => {
    let best: Found | null = null
    let least: (Found & { area: number }) | null = null
    for (const w of widths) {
      const h = heightAt(w, little)
      const xs = [home.x - w / 2, cx - w / 2, edge, vw - edge - w]
      const feet = [home.y, cy + opts.clear + h, vh - edge]
      for (const o of boxes) {
        xs.push(o.right + opts.gap, o.left - opts.gap - w)
        feet.push(o.top - opts.gap, o.bottom + opts.gap + h)
      }
      if (side) {
        xs.push(cx + opts.clear, cx - opts.clear - w, cx + opts.beside, cx - opts.beside - w)
        for (let y = edge + h; y <= vh - edge; y += 8) feet.push(y)
      }
      for (const x0 of xs) {
        const left = Math.max(edge, Math.min(vw - edge - w, x0))
        for (const foot of feet) {
          const top = foot - h
          if (top < edge - 0.5 || foot > vh - edge + 0.5) continue
          const r = { left, top, right: left + w, bottom: foot }
          if (!clear(r)) continue
          // Nearest the hotbar's middle, just over it; a wrapped line a little worse than one that fits on one line.
          // Beside the cross (a phone on its side), LINE_BESIDE from it rather than the least LINE_CLEAR.
          const off = top >= cy + opts.clear - 0.5 ? opts.beside : Math.max(left - cx, cx - (left + w))
          const score = Math.abs(foot - home.y) + 0.5 * Math.abs(left + w / 2 - home.x) + 12 * (h - text.oneLine) / Math.max(1, text.lh) + 4 * Math.max(0, opts.beside - off)
          const area = hits(r, boxes)
          if (area === 0) { if (!best || score < best.score) best = { r, w, score } }
          else if (!least || area < least.area || (area === least.area && score < least.score)) least = { r, w, area, score }
        }
      }
    }
    return { best, least }
  }
  const first = search([...all, ...soft])
  const least = first.least
  const spotOf = (f: Found, little: boolean): LineSpot => {
    // What it stands on gives way (touching only, by less than the gap, is not standing on it).
    const yields = [...new Set(soft.filter((o) => hits(f.r, [o], 0) > 0).map((o) => o.kind))]
    return { left: Math.round(f.r.left), top: Math.round(f.r.top), width: f.w, over: false, ...(yields.length ? { yields } : {}), ...(little ? { small: true } : {}) }
  }
  // Clear of everything; else in the place of what may give way to it (the first visit's steps, the compass on a phone on
  // its side), hidden while the words show; each first at the words' own size, then a size smaller.
  if (first.best) return spotOf(first.best, false)
  const freed = (little: boolean): Found | null => (soft.length ? search(all, clearOf, little).best : null)
  const normalFreed = freed(false)
  if (normalFreed) return spotOf(normalFreed, false)
  const smallPlain = search([...all, ...soft], clearOf, true).best
  if (smallPlain) return spotOf(smallPlain, true)
  const smallFreed = freed(true)
  if (smallFreed) return spotOf(smallFreed, true)
  // A phone on its side with no room under the cross or beside it (long words while the steps and the controls fill
  // the rest): over the cross, its bottom edge `clear` above the middle, the steps and the compass giving way.
  if (side) {
    for (const little of [false, true]) {
      const high = search(all, (r) => clearOf(r) || r.bottom <= cy - opts.clear + 0.5, little).best
      if (high) return spotOf(high, little)
    }
  }
  // The cards up and no room round them: inside them, drawn over them, clear of everything else and of what the cards
  // show (their buttons, title, labels, icons and plates: `inDeck`).
  if (deck) {
    const title = soft.find((o) => o.kind === 'title') ?? null
    const others = [...under, ...soft.filter((o) => o.kind !== 'title')]
    const inside = (o: LineBox, b: LineBox): boolean => o.left >= b.left - 1 && o.right <= b.right + 1 && o.top >= b.top - 1 && o.bottom <= b.bottom + 1
    const fits = (r: LineBox, blockers: readonly LineBox[]): boolean => clearOf(r) && hits(r, blockers) === 0
    for (const w of widths) {
      const fit = Math.min(w, deck.right - deck.left - 12)
      if (fit < 60) continue
      const h = heightAt(fit)
      for (let top = Math.max(deck.top + 6, edge); top + h <= Math.min(deck.bottom, vh - edge); top += 4) {
        for (const x0 of [(deck.left + deck.right) / 2 - fit / 2, deck.left + 6, deck.right - 6 - fit]) {
          const left = Math.max(edge, Math.min(vw - edge - fit, x0))
          const r = { left, top, right: left + fit, bottom: top + h }
          if (fits(r, [...others, ...inDeck])) return { left: Math.round(left), top: Math.round(top), width: fit, over: true }
        }
      }
    }
    // Only the cards' title row: the line in its place (the title gives way while it shows), reaching up from it as far
    // as the cut allows (or, where the cards themselves stand over the cut, as far as their own top: never nearer the
    // cross than the cards are), down to the row's foot (the cards' own spacing under it); its words a size smaller if
    // they do not fit, and as many lines of them as the room holds if even those do not (the whole words kept for the
    // screen reader and a long press).
    if (title) {
      const cards = inDeck.filter((o) => !inside(o, title))
      const high = Math.max(Math.min(cy + opts.clear, deck.top + 4), edge)
      const foot = title.bottom
      // The row's own width (the cards' row may run on past the cards' plate), a little past its ends.
      const full = Math.max(60, Math.min(vw - 2 * edge, deck.right - deck.left - 12, title.right - title.left + 12))
      const sizes = [full, ...widths.filter((w) => w < full)]
      const free = (r: LineBox): boolean => hits(r, others) === 0 && hits(r, cards, 0) === 0
      let roomiest: { left: number; top: number; width: number; room: number } | null = null
      for (const little of [false, true]) {
        for (const w of sizes) {
          const h = heightAt(w, little)
          for (const x0 of [title.left - 6, title.right + 6 - w, (title.left + title.right) / 2 - w / 2]) {
            const left = Math.max(edge, Math.min(vw - edge - w, x0))
            const r = { left, top: Math.max(high, foot - h), right: left + w, bottom: foot }
            if (r.top <= foot - h + 0.5 && free(r)) return { left: Math.round(left), top: Math.round(r.top), width: w, over: true, yields: ['title'], ...(little ? { small: true } : {}) }
            if (little && free({ ...r, top: high }) && (!roomiest || foot - high > roomiest.room || (foot - high === roomiest.room && w > roomiest.width))) roomiest = { left, top: high, width: w, room: foot - high }
          }
        }
      }
      const at = roomiest ?? { left: Math.max(edge, title.left - 6), top: high, width: full, room: foot - high }
      const lines = Math.max(1, Math.floor((at.room - (small.oneLine - small.lh)) / small.lh))
      // One line only: the words slide along it to show the rest, rather than end in an ellipsis.
      const slide = lines === 1 && small.nat ? Math.ceil(small.nat - at.width) : 0
      return { left: Math.round(at.left), top: Math.round(Math.max(high, foot - (small.oneLine + (lines - 1) * small.lh))), width: at.width, over: true, yields: ['title'], small: true, lines, ...(slide > 0 ? { tick: slide } : {}) }
    }
  }
  if (least) return { left: Math.round(least.r.left), top: Math.round(least.r.top), width: least.w, over: false }
  const w = widths[0]!
  return { left: Math.round(Math.max(edge, home.x - w / 2)), top: Math.round(cy + opts.clear), width: w, over: false }
}

/**
 * The line's spot on this page now: the boxes of what it stands clear of, read from the page (self-contained, as
 * planLine, and run as is by the layout test). `self` is the line itself, `measure` its words on one line.
 */
export function readLine(doc: Document, win: Window, self: Element | null, measure: HTMLElement | null, plan: typeof planLine, sel: { under: string; deck: string }): LineSpot | null {
  const shown = (el: Element): boolean => {
    const c = win.getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return c.visibility !== 'hidden' && c.display !== 'none' && Number(c.opacity) > 0.05 && r.width > 0 && r.height > 0
  }
  const boxOf = (el: Element): LineBox => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } }
  const bar = [...doc.querySelectorAll('.terrain-hotbar')].find(shown) ?? null
  const deckEl = [...doc.querySelectorAll(sel.deck)].find(shown) ?? null
  const mine = (el: Element): boolean => !!self && self.contains(el)
  const under: LineBox[] = []
  const inDeck: LineBox[] = []
  const soft: (LineBox & { kind: LineYield })[] = []
  // What gives way to the line: counted while laid out, even hidden (hidden by the line itself, it must not then let
  // the line stand there only because it hid them). The compass gives way only on a short screen (a phone on its side).
  const laid = (el: Element): boolean => { const r = el.getBoundingClientRect(); return win.getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0 }
  if (win.innerHeight <= 520) for (const el of doc.querySelectorAll('.compass-3d:not(.compass-3d--hidden)')) if (laid(el)) soft.push({ ...boxOf(el), kind: 'compass' })
  for (const el of doc.querySelectorAll(sel.under)) {
    if (mine(el)) continue
    if (el.matches('.terrain-hint > *')) {
      if (laid(el)) soft.push({ ...boxOf(el), kind: 'steps' })
      continue
    }
    // The compass, upright and on a desktop: never covered.
    if (el.matches('.compass-3d') && win.innerHeight <= 520) continue
    if (deckEl && deckEl.contains(el)) continue
    if (!shown(el)) continue
    under.push(boxOf(el))
  }
  if (bar) under.push(boxOf(bar))
  // What the cards show: their buttons and slots, and every word, icon and plate on them. Their title row may give way to
  // the line (counted while laid out, even hidden by it, as the steps are).
  const title = deckEl ? deckEl.querySelector('.deploybar__titleline') : null
  if (title && laid(title)) soft.push({ ...boxOf(title), kind: 'title' })
  if (deckEl) {
    for (const el of deckEl.querySelectorAll('*')) {
      if (mine(el)) continue
      const own = el.matches(sel.under) || el.matches('svg, img, .chamfered') || [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '')
      if (!own || (el.parentElement && el.parentElement.closest('button, svg') && deckEl.contains(el.parentElement.closest('button, svg')))) continue
      if (title && title.contains(el) ? !laid(el) : !shown(el)) continue
      inDeck.push(boxOf(el))
    }
  }
  // The deck's box with all it shows (its cards may stand past its own box).
  let deck: LineBox | null = deckEl ? boxOf(deckEl) : null
  if (deck) {
    for (const el of deckEl!.querySelectorAll('*')) {
      if (!shown(el)) continue
      const b = boxOf(el)
      deck = { left: Math.min(deck.left, b.left), top: Math.min(deck.top, b.top), right: Math.max(deck.right, b.right), bottom: Math.max(deck.bottom, b.bottom) }
    }
    // Only what is on the screen (the cards' row runs on past its edge, scrolled).
    deck = { left: Math.max(0, deck.left), top: Math.max(0, deck.top), right: Math.min(win.innerWidth, deck.right), bottom: Math.min(win.innerHeight, deck.bottom) }
  }
  const one = measure ? measure.getBoundingClientRect() : null
  const cs = measure ? win.getComputedStyle(measure) : null
  const lh = cs ? parseFloat(cs.lineHeight) || 16 : 16
  const pad = cs ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + 4 : 28
  // Each width's height as the page wraps the words (the unseen copy, laid out at that width, a size smaller when asked,
  // then put back).
  const heights = new Map<string, number>()
  const heightAt = measure ? (w: number, little = false): number => {
    const key = `${w}${little ? 's' : ''}`
    const had = heights.get(key)
    if (had !== undefined) return had
    if (little) measure.classList.add('hudline__text--small')
    measure.style.whiteSpace = w > 0 ? 'normal' : ''
    measure.style.width = w > 0 ? `${w}px` : ''
    measure.style.boxSizing = 'border-box'
    const h = measure.getBoundingClientRect().height
    measure.style.whiteSpace = ''
    measure.style.width = ''
    measure.style.boxSizing = ''
    if (little) measure.classList.remove('hudline__text--small')
    heights.set(key, h)
    return h
  } : undefined
  // A size smaller: one line's box, and a line.
  let smallSize: { oneLine: number; lh: number; nat: number } | undefined
  if (measure && heightAt) {
    measure.classList.add('hudline__text--small')
    const lhSmall = parseFloat(win.getComputedStyle(measure).lineHeight) || lh * 0.875
    const natSmall = measure.getBoundingClientRect().width
    measure.classList.remove('hudline__text--small')
    smallSize = { oneLine: heightAt(0, true), lh: lhSmall, nat: natSmall }
  }
  return plan({ vw: win.innerWidth, vh: win.innerHeight }, bar ? boxOf(bar) : null, under, deck, inDeck, soft, { nat: one ? one.width : 240, oneLine: one ? one.height : 28, lh, pad, heightAt, small: smallSize })
}

/** The line, with `idle` while nothing is said. `kind` marks a standing state's words (COMPILING's colour). */
export function HudLine({ idle = null, kind, hidden = false }: { idle?: string | null; kind?: 'compiling'; hidden?: boolean }): JSX.Element {
  const message = useTerrain((s) => s.message)
  const bag = useTerrain((s) => s.sheet)
  const deckUp = useShards((s) => s.pending !== null)
  // What moves the controls round it: the steps, the mode (VIEW, WALK), the pad put away. Looked at again on each.
  const steps = useTerrain((s) => s.hint)
  const walking = useCyberspace((s) => s.walking)
  const viewing = useCyberspace((s) => s.viewing())
  const folded = usePad((s) => !s.open)
  const words = hidden || bag ? null : message ?? idle
  const ref = useRef<HTMLDivElement>(null)
  const probe = useRef<HTMLSpanElement>(null)
  const [spot, setSpot] = useState<LineSpot | null>(null)
  // The app's own layer, once there is a page: over the placing cards (TERRAIN's own layer is under them).
  const [host, setHost] = useState<Element | null>(null)
  useLayoutEffect(() => {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return
    setHost(document.querySelector('.app') ?? document.body ?? null)
  }, [])
  useLayoutEffect(() => {
    if (!words || typeof window === 'undefined' || typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return
    let frame = 0
    // One watcher of sizes for as long as the words show: whatever the line stands clear of, added as it comes.
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => soon()) : null
    const seen = new Set<Element>()
    const measure = (): void => {
      frame = 0
      const next = readLine(document, window, ref.current, probe.current, planLine, { under: HUD_LINE_UNDER, deck: HUD_LINE_DECK })
      setSpot((was) => (was && next && was.left === next.left && was.top === next.top && was.width === next.width && was.over === next.over && String(was.yields) === String(next.yields) && was.small === next.small && was.lines === next.lines && was.tick === next.tick ? was : next))
      if (!sizes) return
      for (const el of document.querySelectorAll(HUD_LINE_WATCH)) if (!seen.has(el)) { seen.add(el); sizes.observe(el) }
      if (probe.current && !seen.has(probe.current)) { seen.add(probe.current); sizes.observe(probe.current) }
    }
    const soon = (): void => { if (!frame && typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(measure) }
    // A control that slid or faded into its place changes no size: looked at again when its move ends (not the line's own).
    const moved = (e: Event): void => { if (!(e.target instanceof Node) || !ref.current?.contains(e.target)) soon() }
    measure()
    window.addEventListener('resize', soon)
    window.addEventListener('orientationchange', soon)
    document.addEventListener('transitionend', moved, true)
    document.addEventListener('animationend', moved, true)
    return () => {
      window.removeEventListener('resize', soon)
      window.removeEventListener('orientationchange', soon)
      document.removeEventListener('transitionend', moved, true)
      document.removeEventListener('animationend', moved, true)
      sizes?.disconnect()
      seen.clear()
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    }
  }, [words, deckUp, steps, walking, viewing, folded])
  // As many lines as the room holds (the cards' title row at its narrowest): clipped inside the plate's padding, not by it.
  const clamp = spot?.lines ? { display: '-webkit-box', WebkitBoxOrient: 'vertical' as const, WebkitLineClamp: spot.lines, overflow: 'hidden' } : undefined
  const line = (
    <div
      ref={ref}
      className={`hudline${spot?.over ? ' hudline--over' : ''}${spot?.small ? ' hudline--small' : ''}${(spot?.yields ?? []).map((y) => ` hudline--yield-${y}`).join('')}`}
      role="status"
      aria-live="polite"
      style={spot ? { left: spot.left, top: spot.top, width: spot.width, right: 'auto', bottom: 'auto' } : undefined}
    >
      {words ? <span className={`hudline__text chamfered${message === null && kind ? ` hudline__text--${kind}` : ''}`} title={spot?.lines ? words : undefined}>{spot?.tick
        ? <span className="hudline__tick"><span className="hudline__tickwords" style={{ '--tick-by': `-${spot.tick}px` } as CSSProperties}>{words}</span></span>
        : clamp ? <span className="hudline__clamp" style={clamp}>{words}</span> : words}</span> : null}
      {/* The words on one line, unseen: how wide and high they are before the spot is picked. */}
      {words ? <span ref={probe} className="hudline__text hudline__probe" aria-hidden>{words}</span> : null}
    </div>
  )
  return host ? createPortal(line, host) as unknown as JSX.Element : line
}
