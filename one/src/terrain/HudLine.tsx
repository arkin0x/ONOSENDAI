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
 *     hotbar and its row, the prize strip, the placing cards), as near the hotbar's middle as there is room: just
 *     over the hotbar, over the controls over it, or beside them (a phone on its side, LINE_BESIDE from the cross where
 *     there is room). Never touching a control either: every box grown by HUD_LINE_GAP (touching, it reads as that
 *     control's tooltip). Where nothing fits at its size, a size smaller; only then the prize strip gives way to
 *     it, and as the very last resort the compass on a phone on its side. With the placing cards up the line stands
 *     only outside them and under the cut (or beside the cross on a phone on its side); words with no room there are
 *     held and said when the cards close (review of #1137, round 3: none of them is about the placement, whose own
 *     errors show on the cards).
 *   - measured again on known events only (review of #1137, round 2: no timer): the words change, the cards come or
 *     go, the mode or the pad's fold changes, the window resizes or turns, a control's size changes
 *     (one ResizeObserver), or a control's slide or fade ends (transitionend, animationend).
 *
 * The line is drawn in the app's own layer (a portal to `.app`), under the menus and modals; the bag hides it
 * (.app--bag), and so does TERRAIN covered.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
 * bottom row, JUMP and DOWN), the hotbar's slots, the walk pad's rest, LOOK, the prize strip or the RECORD strip
 * (over the tools), the compass, and
 * SCAN's controls (the height, its steps, the status line, the pay terms, the visor), the HOSAKA mark, the top-left
 * stack's plates, notices and toasts (the chain chip, HYPERSPACE RETRYING, a blueprint found, the tutorial's prompt:
 * App.tsx .instruments; they draw over the line) and what is in hand (a block, a Charge,
 * a shard or a card in the bottom right corner or the hotbar's pocket: HeldShard.tsx). Not the swarm pod's stick:
 * its box is the whole screen, as the held Compiler's canvas is (HeldLaunchPanel.tsx), so counted it would leave the
 * line no clear place at all.
 */
export const HUD_LINE_UNDER = 'button, .routeov, .terrain-slot, .walkstick-home, .walklook, .terrain-hint > *, .compass-3d:not(.compass-3d--hidden), .scanorbs > *, .scanorbs__terms, .scanvisor, .hosaka-pulse, .instruments :is(.hyperbar, .hudnotice, .hudplate, .chamfered, .statchip), .terrain-held:not(.terrain-held--pod)'
/** The placing cards: the line stands clear of them, or waits for them to close. */
export const HUD_LINE_DECK = '.deploybar'
/** What the line watches for a change of size while it shows (one ResizeObserver): the bar, the cards, the controls. */
export const HUD_LINE_WATCH = `.terrain-hotbar, ${HUD_LINE_DECK}, .terrain-hint, .terrain-tools, .walkside, .touchpad, .terraindock, .terrain-viewbar, .scanorbs, .instruments, .terrain-held:not(.terrain-held--pod)`

export interface LineBox { left: number; top: number; right: number; bottom: number }
/** What gives way to the line (hidden while it stands there): the strip over the tools (`steps`), the compass on a short screen. */
export type LineYield = 'steps' | 'compass'
/** Where the line stands; `yields`: what it stands on, which gives way while it shows; `small`: its words a size smaller. */
export interface LineSpot { left: number; top: number; width: number; yields?: LineYield[]; small?: boolean }
/** No room for the words while the placing cards are up: held, and said when they close. */
export const LINE_HOLD = 'hold' as const
/** How far beside the cross a line on a phone on its side would rather stand (LINE_CLEAR is the least). */
export const LINE_BESIDE = 80

/**
 * Where the line goes (pure and self-contained, so the layout test runs this very function in a browser): a box of the
 * line's size clear of the cross (outside the square `clear` round the screen's middle: under it, its top edge
 * `clear` below the middle, or on a short screen beside it), clear of every box in `under`, of the placing cards
 * (`deck`) and what they hold (`inDeck`), as near as can be to just over the middle of `hotbar`. The words wrap to a
 * narrower box when a narrower one fits where the widest does not: `nat` is their width on one line, `oneLine` the
 * box's height then, `lh` a line's height, `pad` the plate's own sides (`small`, `heightAt(w, true)`: the same a size
 * smaller). Every box in the way is grown by `gap`. Each try at the words' size, then a size smaller: clear of
 * everything; where the strip over the tools gives way (`soft`, hidden while it shows: `yields`); on a short screen with the
 * cards down, over the cross with its bottom edge `clear` above the middle; last of all where the compass gives way (a
 * short screen). With the cards up and none of that, LINE_HOLD: the words wait for the cards to close (never in or over
 * them, never nearer the cross than the cut). Else the box that covers least. Null with no hotbar.
 */
export function planLine(
  view: { vw: number; vh: number },
  hotbar: LineBox | null,
  under: readonly LineBox[],
  deck: LineBox | null,
  inDeck: readonly LineBox[],
  soft: readonly (LineBox & { kind: LineYield })[],
  text: { nat: number; oneLine: number; lh: number; pad: number; heightAt?: (w: number, small?: boolean) => number; small?: { oneLine: number; lh: number } },
  opts: { max: number; gap: number; clear: number; short: number; beside: number } = { max: 420, gap: 8, clear: 60, short: 520, beside: 80 },
): LineSpot | typeof LINE_HOLD | null {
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
  const spotOf = (f: Found, little: boolean): LineSpot => {
    // What it stands on gives way (touching only, by less than the gap, is not standing on it).
    const yields = [...new Set(soft.filter((o) => hits(f.r, [o], 0) > 0).map((o) => o.kind))]
    return { left: Math.round(f.r.left), top: Math.round(f.r.top), width: f.w, ...(yields.length ? { yields } : {}), ...(little ? { small: true } : {}) }
  }
  const steps = soft.filter((o) => o.kind === 'steps')
  const compass = soft.filter((o) => o.kind === 'compass')
  // On a phone on its side, with the cards down: over the cross, its bottom edge `clear` above the middle.
  const high = (r: LineBox): boolean => clearOf(r) || r.bottom <= cy - opts.clear + 0.5
  // In order, each at the words' size and then a size smaller: clear of everything; where the strip over the tools
  // gives way; (a phone on its side, the cards down) over the cross; and last of all, where the compass gives way.
  const tries: Array<[readonly LineBox[], (r: LineBox) => boolean]> = [[[...all, ...soft], clearOf]]
  if (steps.length) tries.push([[...all, ...compass], clearOf])
  if (side && !deck) tries.push([[...all, ...compass], high])
  if (compass.length) tries.push([all, clearOf])
  if (compass.length && side && !deck) tries.push([all, high])
  let least: (Found & { area: number }) | null = null
  for (const [i, [boxes, clear]] of tries.entries()) {
    for (const little of [false, true]) {
      const found = search(boxes, clear, little)
      if (found.best) return spotOf(found.best, little)
      if (i === 0 && !little) least = found.least
    }
  }
  // The cards up and no room outside them under the cut: the words wait for the cards to close.
  // (Spelt out, not LINE_HOLD: the layout test runs this function alone in a page.)
  if (deck) return 'hold'
  if (least) return { left: Math.round(least.r.left), top: Math.round(least.r.top), width: least.w }
  const w = widths[0]!
  return { left: Math.round(Math.max(edge, home.x - w / 2)), top: Math.round(cy + opts.clear), width: w }
}

/**
 * The line's spot on this page now: the boxes of what it stands clear of, read from the page (self-contained, as
 * planLine, and run as is by the layout test). `self` is the line itself, `measure` its words on one line.
 */
export function readLine(doc: Document, win: Window, self: Element | null, measure: HTMLElement | null, plan: typeof planLine, sel: { under: string; deck: string }): LineSpot | typeof LINE_HOLD | null {
  const shown = (el: Element): boolean => {
    const c = win.getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return c.visibility !== 'hidden' && c.display !== 'none' && Number(c.opacity) > 0.05 && r.width > 0 && r.height > 0
  }
  const boxOf = (el: Element): LineBox => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } }
  // What the line stands over: the hotbar, or in SCAN (the hotbar stepped down) SCAN's controls in its band.
  const bar = [...doc.querySelectorAll('.terrain-hotbar')].find(shown) ?? [...doc.querySelectorAll('.scanorbs')].find(shown) ?? null
  const deckEl = [...doc.querySelectorAll(sel.deck)].find(shown) ?? null
  const mine = (el: Element): boolean => !!self && self.contains(el)
  const under: LineBox[] = []
  const soft: (LineBox & { kind: LineYield })[] = []
  // What gives way to the line: counted while laid out, even hidden (hidden by the line itself, it must not then let
  // the line stand there only because it hid them). The compass gives way only on a short screen (a phone on its side).
  const laid = (el: Element): boolean => { const r = el.getBoundingClientRect(); return win.getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0 }
  if (win.innerHeight <= 520) for (const el of doc.querySelectorAll('.compass-3d:not(.compass-3d--hidden)')) if (laid(el)) soft.push({ ...boxOf(el), kind: 'compass' })
  for (const el of doc.querySelectorAll(sel.under)) {
    if (mine(el)) continue
    if (el.matches('.terrain-hint > *')) {
      // Only a strip that shows where it stands (not hidden by its own slot: a hold's ring, the pad folded).
      const slot = el.parentElement
      if (laid(el) && (!slot || win.getComputedStyle(slot).visibility !== 'hidden')) soft.push({ ...boxOf(el), kind: 'steps' })
      continue
    }
    // The compass, upright and on a desktop: never covered.
    if (el.matches('.compass-3d') && win.innerHeight <= 520) continue
    if (deckEl && deckEl.contains(el)) continue
    // PLACE HERE hidden in its place (nothing placeable in hand; terrain/Hotbar.tsx PlaceHere) keeps its spot: the line
    // never stands there, so choosing a slot that shows it moves nothing.
    if (el.matches('.terrain-placehere') ? !laid(el) : !shown(el)) continue
    under.push(boxOf(el))
  }
  if (bar) under.push(boxOf(bar))
  // (What the cards show is inside their box, which the line stands clear of.)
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
  let smallSize: { oneLine: number; lh: number } | undefined
  if (measure && heightAt) {
    measure.classList.add('hudline__text--small')
    const lhSmall = parseFloat(win.getComputedStyle(measure).lineHeight) || lh * 0.875
    measure.classList.remove('hudline__text--small')
    smallSize = { oneLine: heightAt(0, true), lh: lhSmall }
  }
  return plan({ vw: win.innerWidth, vh: win.innerHeight }, bar ? boxOf(bar) : null, under, deck, [], soft, { nat: one ? one.width : 240, oneLine: one ? one.height : 28, lh, pad, heightAt, small: smallSize })
}

/** The line, with `idle` while nothing is said. `kind` marks a standing state's words (COMPILING's colour). */
export function HudLine({ idle = null, kind, hidden = false }: { idle?: string | null; kind?: 'compiling'; hidden?: boolean }): JSX.Element {
  const message = useTerrain((s) => s.message)
  const bag = useTerrain((s) => s.sheet)
  const deckUp = useShards((s) => s.pending !== null)
  // What moves the controls round it: the mode (VIEW, WALK), the pad put away. Looked at again on each.
  const walking = useCyberspace((s) => s.walking)
  const viewing = useCyberspace((s) => s.viewing())
  const folded = usePad((s) => !s.open)
  const words = hidden || bag ? null : message ?? idle
  const ref = useRef<HTMLDivElement>(null)
  const probe = useRef<HTMLSpanElement>(null)
  const [spot, setSpot] = useState<LineSpot | typeof LINE_HOLD | null>(null)
  // Words with no room while the cards are up: said again when they close (the latest only).
  const held = useRef<string | null>(null)
  useEffect(() => {
    if (deckUp || held.current === null) return
    const words = held.current
    held.current = null
    useTerrain.getState().say(words)
  }, [deckUp])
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
      if (next === LINE_HOLD && message !== null) held.current = message
      setSpot((was) => (was === next || (was && next && was !== LINE_HOLD && next !== LINE_HOLD && was.left === next.left && was.top === next.top && was.width === next.width && String(was.yields) === String(next.yields) && was.small === next.small) ? was : next))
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
  }, [words, message, deckUp, walking, viewing, folded])
  const at = spot && spot !== LINE_HOLD ? spot : null
  const line = (
    <div
      ref={ref}
      className={`hudline${at?.small ? ' hudline--small' : ''}${(at?.yields ?? []).map((y) => ` hudline--yield-${y}`).join('')}`}
      role="status"
      aria-live="polite"
      style={at ? { left: at.left, top: at.top, width: at.width, right: 'auto', bottom: 'auto' } : undefined}
    >
      {/* Held while the cards are up and there is no room: nothing shown until they close. */}
      {words && spot !== LINE_HOLD ? <span className={`hudline__text chamfered${message === null && kind ? ` hudline__text--${kind}` : ''}`}>{words}</span> : null}
      {/* The words on one line, unseen: how wide and high they are before the spot is picked. */}
      {words ? <span ref={probe} className="hudline__text hudline__probe" aria-hidden>{words}</span> : null}
    </div>
  )
  return host ? createPortal(line, host) as unknown as JSX.Element : line
}
