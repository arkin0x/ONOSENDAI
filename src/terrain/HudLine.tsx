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
 *     over the hotbar, over the controls over it, or beside them (a phone on its side). With the placing cards up and no
 *     room round them, inside the top of the deck, drawn over it (review of #1137).
 *   - measured again whenever any of those changes size, the words change, the cards come or go, or the window does
 *     (a ResizeObserver on each, and a slow look while words show, for a control that only moved).
 *
 * The line is drawn in the app's own layer (a portal to `.app`), over the cards, under the menus and modals; the bag
 * hides it (.app--bag), and so does TERRAIN covered.
 */

import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTerrain } from '../store/useTerrain'
import { useShards } from '../store/useShards'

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

export interface LineBox { left: number; top: number; right: number; bottom: number }
/** What gives way to the line (hidden while it stands there): the first visit's steps, the compass on a short screen. */
export type LineYield = 'steps' | 'compass'
/** Where the line stands; `over`: inside the deck's top, drawn over it; `yields`: what it stands on, which gives way while it shows. */
export interface LineSpot { left: number; top: number; width: number; over: boolean; yields?: LineYield[] }

/**
 * Where the line goes (pure and self-contained, so the layout test runs this very function in a browser): a box of the
 * line's size clear of the cross (outside the square `clear` round the screen's middle: under it, its top edge
 * `clear` below the middle, or on a short screen beside it), clear of every box in `under`, of the placing cards
 * (`deck`) and what they hold (`inDeck`), as near as can be to just over the middle of `hotbar`. The words wrap to a
 * narrower box when a narrower one fits where the widest does not: `nat` is their width on one line, `oneLine` the
 * box's height then, `lh` a line's height, `pad` the plate's own sides. With no such box: on what may give way to it
 * (`soft`: the first visit's steps, the compass on a short screen; hidden while it shows, `yields`); on a short screen
 * only then, over the cross with its bottom edge `clear` above the middle; else inside the top of the deck when there is one
 * (`over`: drawn over it), clear of everything else; else the box that covers least. Null with no hotbar.
 */
export function planLine(
  view: { vw: number; vh: number },
  hotbar: LineBox | null,
  under: readonly LineBox[],
  deck: LineBox | null,
  inDeck: readonly LineBox[],
  soft: readonly (LineBox & { kind: LineYield })[],
  text: { nat: number; oneLine: number; lh: number; pad: number; heightAt?: (w: number) => number },
  opts: { max: number; gap: number; clear: number; short: number } = { max: 420, gap: 8, clear: 60, short: 520 },
): LineSpot | null {
  if (!hotbar) return null
  const { vw, vh } = view
  const cx = vw / 2, cy = vh / 2
  const edge = 8
  const side = vh <= opts.short
  const widest = Math.max(60, Math.min(opts.max, vw - 2 * edge, Math.ceil(text.nat)))
  const widths = [widest, 300, 240, 200, 180, 160, 140, 120, 100].filter((w, i, a) => w <= widest && a.indexOf(w) === i)
  // The words' height at a width: as the page lays them out when it can say (readLine), else reckoned from one line.
  const heightAt = (w: number): number => text.heightAt?.(w) ?? text.oneLine + (Math.max(1, Math.ceil(Math.max(1, text.nat - text.pad) / Math.max(1, w - text.pad))) - 1) * text.lh
  const all = deck ? [...under, ...inDeck, deck] : [...under]
  const hits = (r: LineBox, boxes: readonly LineBox[]): number => {
    let area = 0
    for (const o of boxes) {
      const x = Math.min(r.right, o.right) - Math.max(r.left, o.left)
      const y = Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top)
      if (x > 0.5 && y > 0.5) area += x * y
    }
    return area
  }
  // Clear of the cross: under it by `clear` at least, or (a short screen) beside it by as much.
  const clearOf = (r: LineBox): boolean => r.top >= cy + opts.clear - 0.5 || (side && (r.left >= cx + opts.clear - 0.5 || r.right <= cx - opts.clear + 0.5))
  const home = { x: (hotbar.left + hotbar.right) / 2, y: hotbar.top - opts.gap }
  type Found = { r: LineBox; w: number; score: number }
  const search = (boxes: readonly LineBox[], clear: (r: LineBox) => boolean = clearOf): { best: Found | null; least: (Found & { area: number }) | null } => {
    let best: Found | null = null
    let least: (Found & { area: number }) | null = null
    for (const w of widths) {
      const h = heightAt(w)
      const xs = [home.x - w / 2, cx - w / 2, edge, vw - edge - w]
      const feet = [home.y, cy + opts.clear + h, vh - edge]
      for (const o of boxes) {
        xs.push(o.right + opts.gap, o.left - opts.gap - w)
        feet.push(o.top - opts.gap, o.bottom + opts.gap + h)
      }
      if (side) {
        xs.push(cx + opts.clear, cx - opts.clear - w)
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
          const score = Math.abs(foot - home.y) + 0.5 * Math.abs(left + w / 2 - home.x) + 12 * (h - text.oneLine) / Math.max(1, text.lh)
          const area = hits(r, boxes)
          if (area === 0) { if (!best || score < best.score) best = { r, w, score } }
          else if (!least || area < least.area || (area === least.area && score < least.score)) least = { r, w, area, score }
        }
      }
    }
    return { best, least }
  }
  const first = search([...all, ...soft])
  const best = first.best
  const least = first.least
  if (best) return { left: Math.round(best.r.left), top: Math.round(best.r.top), width: best.w, over: false }
  // No room round the first visit's steps: in their place, and they give way while the words show.
  if (soft.length) {
    const freed = search(all).best
    if (freed) {
      const yields = [...new Set(soft.filter((o) => hits(freed.r, [o]) > 0).map((o) => o.kind))]
      return { left: Math.round(freed.r.left), top: Math.round(freed.r.top), width: freed.w, over: false, ...(yields.length ? { yields } : {}) }
    }
  }
  // A phone on its side with no room under the cross or beside it (long words while the steps and the controls fill
  // the rest): over the cross, its bottom edge `clear` above the middle, the steps and the compass giving way.
  if (side) {
    const high = search(all, (r) => clearOf(r) || r.bottom <= cy - opts.clear + 0.5).best
    if (high) {
      const yields = [...new Set(soft.filter((o) => hits(high.r, [o]) > 0).map((o) => o.kind))]
      return { left: Math.round(high.r.left), top: Math.round(high.r.top), width: high.w, over: false, ...(yields.length ? { yields } : {}) }
    }
  }
  // The cards up and no room round them: inside their top, drawn over them, clear of everything else.
  if (deck) {
    for (const w of widths) {
      const fit = Math.min(w, deck.right - deck.left - 12)
      if (fit < 60) continue
      const h = heightAt(fit)
      for (let top = Math.max(deck.top + 6, edge); top + h <= Math.min(deck.bottom, vh - edge); top += 8) {
        for (const x0 of [(deck.left + deck.right) / 2 - fit / 2, deck.left + 6, deck.right - 6 - fit]) {
          const left = Math.max(edge, Math.min(vw - edge - fit, x0))
          const r = { left, top, right: left + fit, bottom: top + h }
          if (clearOf(r) && hits(r, under) === 0) return { left: Math.round(left), top: Math.round(top), width: fit, over: true }
        }
      }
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
    if (!shown(el)) continue
    if (deckEl && deckEl.contains(el)) inDeck.push(boxOf(el))
    else under.push(boxOf(el))
  }
  if (bar) under.push(boxOf(bar))
  // The deck's box with all it shows (its cards may stand past its own box).
  let deck: LineBox | null = deckEl ? boxOf(deckEl) : null
  if (deck) {
    for (const el of deckEl!.querySelectorAll('*')) {
      if (!shown(el)) continue
      const b = boxOf(el)
      deck = { left: Math.min(deck.left, b.left), top: Math.min(deck.top, b.top), right: Math.max(deck.right, b.right), bottom: Math.max(deck.bottom, b.bottom) }
    }
  }
  const one = measure ? measure.getBoundingClientRect() : null
  const cs = measure ? win.getComputedStyle(measure) : null
  const lh = cs ? parseFloat(cs.lineHeight) || 16 : 16
  const pad = cs ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + 4 : 28
  // Each width's height as the page wraps the words (the unseen copy, laid out at that width, then put back).
  const heights = new Map<number, number>()
  const heightAt = measure ? (w: number): number => {
    const had = heights.get(w)
    if (had !== undefined) return had
    measure.style.whiteSpace = 'normal'
    measure.style.width = `${w}px`
    measure.style.boxSizing = 'border-box'
    const h = measure.getBoundingClientRect().height
    measure.style.whiteSpace = ''
    measure.style.width = ''
    measure.style.boxSizing = ''
    heights.set(w, h)
    return h
  } : undefined
  return plan({ vw: win.innerWidth, vh: win.innerHeight }, bar ? boxOf(bar) : null, under, deck, inDeck, soft, { nat: one ? one.width : 240, oneLine: one ? one.height : 28, lh, pad, heightAt })
}

/** The line, with `idle` while nothing is said. `kind` marks a standing state's words (COMPILING's colour). */
export function HudLine({ idle = null, kind, hidden = false }: { idle?: string | null; kind?: 'compiling'; hidden?: boolean }): JSX.Element {
  const message = useTerrain((s) => s.message)
  const bag = useTerrain((s) => s.sheet)
  const deckUp = useShards((s) => s.pending !== null)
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
    let watched: ResizeObserver | null = null
    const measure = (): void => {
      frame = 0
      const next = readLine(document, window, ref.current, probe.current, planLine, { under: HUD_LINE_UNDER, deck: HUD_LINE_DECK })
      setSpot((was) => (was && next && was.left === next.left && was.top === next.top && was.width === next.width && was.over === next.over && String(was.yields) === String(next.yields) ? was : next))
      // Whatever it stood clear of this time, watched for a change of size (the cards, the steps, the controls, the bar).
      if (typeof ResizeObserver === 'function') {
        watched?.disconnect()
        watched = new ResizeObserver(soon)
        for (const el of document.querySelectorAll(`.terrain-hotbar, ${HUD_LINE_DECK}, .terrain-hint, .terrain-tools, .walkside, .touchpad, .terraindock, .terrain-viewbar`)) watched.observe(el)
        if (probe.current) watched.observe(probe.current)
      }
    }
    const soon = (): void => { if (!frame && typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(measure) }
    measure()
    window.addEventListener('resize', soon)
    // A control that only moved (a layout swap, a class) changes no size: looked at again a few times a second.
    const slow = window.setInterval(soon, 400)
    return () => {
      window.removeEventListener('resize', soon)
      window.clearInterval(slow)
      watched?.disconnect()
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    }
  }, [words, deckUp])
  const line = (
    <div
      ref={ref}
      className={`hudline${spot?.over ? ' hudline--over' : ''}${(spot?.yields ?? []).map((y) => ` hudline--yield-${y}`).join('')}`}
      role="status"
      aria-live="polite"
      style={spot ? { left: spot.left, top: spot.top, width: spot.width, right: 'auto', bottom: 'auto' } : undefined}
    >
      {words ? <span className={`hudline__text chamfered${message === null && kind ? ` hudline__text--${kind}` : ''}`}>{words}</span> : null}
      {/* The words on one line, unseen: how wide and high they are before the spot is picked. */}
      {words ? <span ref={probe} className="hudline__text hudline__probe" aria-hidden>{words}</span> : null}
    </div>
  )
  return host ? createPortal(line, host) as unknown as JSX.Element : line
}
