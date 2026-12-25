/**
 * cardPlace.ts - where the NEW BLUEPRINT card stands (hud/BlueprintUnlockChip.tsx): never on a control.
 *
 * Its own place is the instrument stack's last line. On a phone on its side, or with the tutorial's box pushing the
 * stack down, that line can come down on MOVE, the hotbar, the menu button or the cross. So its place is read from the
 * page (readCard), as the HUD line's is (terrain/HudLine.tsx), and reckoned (planCard):
 *   1. moved already, where it stands, while that is clear: a step of the tutorial or a chip going moves it nowhere;
 *   2. its own place, when that is clear;
 *   3. else the clear place nearest its own, at its full size, off the middle of the screen if there is one;
 *   4. else the same at a small size (picture, name, OPEN and ✕), for a short screen with the tutorial up;
 *   5. else nowhere: it waits, and has its moment once there is room.
 * For the blueprint card the tutorial's finish chest counts as one of the controls, where it is on the screen (store/finishChestBox.ts).
 * It is moved by a translate from its own place, so its coming and going lays out nothing else.
 */
import { useLayoutEffect, useRef, useState } from 'react'
import { HUD_LINE_UNDER, HUD_LINE_WATCH, type LineBox } from '../terrain/HudLine'
import { finishChestBox, onFinishChestBox } from '../store/finishChestBox'

export interface CardSize { w: number; h: number }
/** The card's box, CSS pixels, best first: full, then small, then small and narrow (blueprint/unlock.css). */
export const CARD_SIZES: readonly CardSize[] = [{ w: 240, h: 102 }, { w: 164, h: 54 }, { w: 128, h: 54 }]
/** What it keeps from every control, and from the screen's edge. */
export const CARD_GAP = 6
/** The same as a last resort, before it waits. */
export const CARD_TIGHT = 2
/** Half the square round the middle of the screen it would rather leave open: what you aim at, or your ship from behind. */
export const CARD_MIDDLE = 60
export const CARD_EDGE = 8

/** What it never covers: what the HUD line never does, the cross, the tutorial's box, the walk pad, a ship's throttle and speed. */
export const CARD_CLEAR = `${HUD_LINE_UNDER}, .compass-3d, .terrain-crosshair, .demo, .touchpad.is-open, .ship-throttle, .ship-speed, .terrain-viewline > *`

export interface CardSpot { left: number; top: number; /** Which of CARD_SIZES. */ size: number; /** In its own place, the stack's last line. */ home: boolean }

/** Pure and self-contained, so the layout test runs this very function in a page. */
export function planCard(
  view: { vw: number; vh: number },
  home: { left: number; top: number },
  boxes: readonly LineBox[],
  was: CardSpot | null,
  o: { sizes: readonly CardSize[]; gap: number; tight: number; middle: number; edge: number },
): CardSpot | null {
  const fits = (left: number, top: number, s: CardSize, gap: number): boolean => {
    if (left < Math.min(o.edge, home.left) - 0.5 || top < o.edge - 0.5 || left + s.w > view.vw - o.edge + 0.5 || top + s.h > view.vh - o.edge + 0.5) return false
    return !boxes.some((b) => left + s.w > b.left - gap + 0.5 && left < b.right + gap - 0.5 && top + s.h > b.top - gap + 0.5 && top < b.bottom + gap - 0.5)
  }
  if (was && !was.home && fits(was.left, was.top, o.sizes[was.size]!, 0)) return was
  // The stack's own lines stand a little closer than the gap: there only what it would lie on counts.
  if (fits(home.left, home.top, o.sizes[0]!, 0)) return { ...home, size: 0, home: true }
  const cx = view.vw / 2, cy = view.vh / 2
  for (const gap of [o.gap, o.tight]) for (const [size, s] of o.sizes.entries()) {
    const xs = new Set([home.left, o.edge, view.vw - o.edge - s.w, Math.round((view.vw - s.w) / 2)])
    const ys = new Set([home.top, o.edge, view.vh - o.edge - s.h])
    for (const b of boxes) {
      xs.add(Math.ceil(b.right + gap)); xs.add(Math.floor(b.left - gap - s.w))
      ys.add(Math.ceil(b.bottom + gap)); ys.add(Math.floor(b.top - gap - s.h))
    }
    let best: CardSpot | null = null
    let least = Infinity
    for (const left of xs) for (const top of ys) {
      const amid = left < cx + o.middle && left + s.w > cx - o.middle && top < cy + o.middle && top + s.h > cy - o.middle
      const far = Math.abs(left - home.left) + Math.abs(top - home.top) + (amid ? 1e4 : 0)
      if (far < least && fits(left, top, s, gap)) { least = far; best = { left, top, size, home: false } }
    }
    if (best) return best
  }
  return null
}

/**
 * A card's sizes, best first, how far from the middle of the screen it always keeps, and what gives way to it: that it
 * stands clear of as it comes, so it moves nothing, and no longer once it stands, so two cards never chase each other.
 * `chest`: it keeps clear of the tutorial's finish chest too, and waits when that leaves no room. Never a card that must
 * be read at once (FailureLine.tsx).
 */
export interface CardPlan { sizes: readonly CardSize[]; middle?: number; yields?: string; chest?: boolean }
const BLUEPRINT_CARD: CardPlan = { sizes: CARD_SIZES, chest: true }

/** The boxes on the page now that the card stands clear of, `line` (its own) and what is in a `not` left out. Self-contained, as planCard. */
export function readCard(doc: Document, win: Window, line: Element | null, sel: string, not: string | null = null): LineBox[] {
  const out: LineBox[] = []
  for (const el of doc.querySelectorAll(sel)) {
    if (line?.contains(el) || (not !== null && el.closest(not))) continue
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0 || r.right <= 0 || r.bottom <= 0 || r.left >= win.innerWidth || r.top >= win.innerHeight) continue
    // A layer over the whole screen is no control.
    if (r.width * r.height > 0.6 * win.innerWidth * win.innerHeight) continue
    const c = win.getComputedStyle(el)
    // MOVE's ring hides under the thumb that holds it: its place counts all the same.
    if (!el.matches('.walkstick-home') && (c.visibility === 'hidden' || Number(c.opacity) <= 0.05)) continue
    out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })
  }
  return out
}

/**
 * The card's spot, and how far that is from its own place. `line` is the stack's last line, on the page while a card is
 * due. Read again when something that takes room comes, goes or changes size, and when a slide or a fade ends: no timer.
 */
export function useCardPlace(line: { current: HTMLElement | null }, due: boolean, plan: CardPlan = BLUEPRINT_CARD): { spot: CardSpot | null; dx: number; dy: number } {
  const [at, setAt] = useState<{ spot: CardSpot | null; dx: number; dy: number }>({ spot: null, dx: 0, dy: 0 })
  const was = useRef<CardSpot | null>(null)
  useLayoutEffect(() => {
    if (!due) { was.current = null; return }
    const el = line.current
    const stack = el?.parentElement
    if (!el || !stack || typeof window === 'undefined' || typeof document === 'undefined' || typeof document.querySelectorAll !== 'function' || typeof el.getBoundingClientRect !== 'function') {
      setAt({ spot: { left: 0, top: 0, size: 0, home: true }, dx: 0, dy: 0 })
      return
    }
    let frame = 0
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => soon()) : null
    const seen = new Set<Element>()
    const measure = (): void => {
      frame = 0
      // Its own place as laid out: the line may be gliding with the fold arrow (a translate).
      const s = stack.getBoundingClientRect()
      const home = { left: s.left + el.offsetLeft, top: s.top + el.offsetTop }
      const boxes = readCard(document, window, el, CARD_CLEAR, was.current ? plan.yields : null)
      const cx = window.innerWidth / 2, cy = window.innerHeight / 2, m = plan.middle
      if (m !== undefined) boxes.push({ left: cx - m, top: cy - m, right: cx + m, bottom: cy + m })
      const chest = plan.chest ? finishChestBox() : null
      if (chest) boxes.push(chest)
      const spot = planCard({ vw: window.innerWidth, vh: window.innerHeight }, home, boxes, was.current, { sizes: plan.sizes, gap: CARD_GAP, tight: CARD_TIGHT, middle: CARD_MIDDLE, edge: CARD_EDGE })
      was.current = spot
      const next = { spot, dx: spot && !spot.home ? spot.left - home.left : 0, dy: spot && !spot.home ? spot.top - home.top : 0 }
      setAt((p) => (p.dx === next.dx && p.dy === next.dy && !p.spot === !spot && p.spot?.size === spot?.size && p.spot?.home === spot?.home ? p : next))
      for (const e of document.querySelectorAll(`${HUD_LINE_WATCH}, .demo`)) if (!seen.has(e)) { seen.add(e); sizes?.observe(e) }
    }
    const soon = (): void => { if (!frame) frame = requestAnimationFrame(measure) }
    const moved = (e: Event): void => { if (!(e.target instanceof Node) || !el.contains(e.target)) soon() }
    // The tutorial's box, MAIN's or VIEW's controls, a ship's throttle: come and gone.
    const comings = typeof MutationObserver === 'function' ? new MutationObserver(soon) : null
    const app = el.closest('.app')
    if (app) comings?.observe(app, { childList: true })
    // A line of the stack, or another card moved.
    comings?.observe(stack, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] })
    for (const e of document.querySelectorAll('.hudpad, .terrainview')) comings?.observe(e, { childList: true, subtree: true })
    // The chest moves on the screen with every look round: read again only as it comes to where the card stands, or while
    // the card waits for room.
    const offChest = !plan.chest ? undefined : onFinishChestBox(() => {
      const c = finishChestBox(), s = was.current
      if (!s) { soon(); return }
      const z = plan.sizes[s.size]!
      if (c && s.left < c.right && s.left + z.w > c.left && s.top < c.bottom && s.top + z.h > c.top) soon()
    })
    measure()
    window.addEventListener('resize', soon)
    document.addEventListener('transitionend', moved, true)
    document.addEventListener('animationend', moved, true)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      sizes?.disconnect()
      comings?.disconnect()
      offChest?.()
      window.removeEventListener('resize', soon)
      document.removeEventListener('transitionend', moved, true)
      document.removeEventListener('animationend', moved, true)
    }
  }, [due, line, plan])
  return at
}
