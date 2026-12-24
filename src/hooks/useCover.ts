/**
 * useCover.ts - the overlays that cover the scene, measured from the DOM.
 *
 * An overlay opts in with the ref this hook returns and the edge it covers
 * from (lib/coverBand.ts). Nothing is measured unless someone is watching
 * (setCoverWatch): the scene, only while the lens shift is in use in BUILD
 * (the pad is registered nearly all the time, and a layout read twice a
 * second through HOP, VIEW and TV bought nothing for the framing), and the
 * target markers, while there are any and the workshop is closed, so a
 * chevron stops beside the menu instead of drawing over it (hud/Targets.tsx).
 * With only the markers watching, the covers they ignore (the pad) are not
 * measured at all. While watched, the boxes
 * are measured when the watch begins, when one of them changes size (a
 * ResizeObserver, whose callback runs after layout, so the read is free),
 * when the window does, and twice a second, which catches a bar that moves
 * without changing size (the HOSAKA mark lifting the deploy bar). The scene
 * reads the last measurement each frame (readCovers) and never measures
 * anything itself.
 *
 * Opting in is deliberate: chips and toasts that come and go are left out, so
 * the picture does not slide every time one appears. The one exception is a
 * toast moved to the top line in a ship on a phone on its side
 * (hud/ToastChip.tsx placeToast): the markers stop short of it there, as of
 * the throttle beside it, so no name ends up under it. Upright and on a
 * desktop a toast never moves a marker.
 *
 * Guards are a second list, measured on the same clock only while a target
 * marker stands on the screen's edge (the 'guards' watch, hud/Targets.tsx):
 * HUD that a marker on the edge moves along the edge to stay clear of
 * (lib/behindMarker.ts perimeterClear), the pad, the deploy bar, the
 * hotbar, PLACE and SURVEY, the chips, the compass, the menu button and the
 * chat. A guard is never a cover unless it says so: BUILD's framing does
 * not see it, and no marker stops short of it along its bearing. One out of
 * sight (visibility hidden) is skipped. The pad and the deploy bar fold with
 * taps on the scene: they are kept at their unfolded extent, and only the
 * markers behind you keep clear of them; a chevron that dodged them would
 * jump with every tap (GuardFolds).
 */

import { useCallback, useRef } from 'react'
import type { Box, Cover, CoverEdge } from '../lib/coverBand'
import { whileVisible } from '../lib/whileVisible'

/** How often the boxes are measured again while anyone watches them, ms. */
const REMEASURE_MS = 500
/**
 * How often, while only the scene labels watch, ms: a slow sweep for what no event tells of (HUD put out of sight with
 * visibility and no transition, the chat hiding), the moves themselves heard as their transitions end (review of #1140).
 */
const LABELS_SWEEP_MS = 2000

/** What an overlay says about itself when it opts in. */
interface Entry {
  edge: CoverEdge
  /** Whether the target markers keep clear of it (Cover.markers). */
  markers: boolean
  /** Whether a target marker on the screen's edge keeps clear of it (readGuards). */
  guard: boolean
  /** False for an element that is only a guard: never a cover, for the framing or the chevrons. */
  cover: boolean
  /** A guard that folds with taps on the scene: how its unfolded extent is kept (GuardFolds). */
  folds?: GuardFolds
  /** A row with gaps between its cells (TERRAIN's bottom row): each shown cell that draws something guards, the gaps and empty cells none. */
  cells?: boolean
}

/**
 * How a guard that folds with taps on the scene is kept at its unfolded
 * extent, so a fold never moves a marker behind you:
 *   - 'keep': it unmounts when it folds (the pad and the block under it):
 *     its last box measured while it showed stays, under `slot`, after it
 *     goes, and is replaced when it comes back.
 *   - 'widest': it stays but narrows (the deploy bar beside the pad): the
 *     widest box it has had since it came, gone when it goes.
 */
export type GuardFolds = { kind: 'keep'; slot: string } | { kind: 'widest' }

/**
 * One guard as the markers read it: its box, and whether it folds (only the markers behind you keep clear of those).
 * A guard that folds also carries `live`, its box as it stands now, absent while it is folded away: a scene label
 * gives way only to HUD that is there (lib/labelClear.ts meetsHud; review of #1140).
 */
export interface Guard { box: Box; folds: boolean; live?: Box }

const entries = new Map<HTMLElement, Entry>()
let snapshot: readonly Cover[] = []
let guards: readonly Guard[] = []
/** The unfolded box of each 'keep' guard, by slot, kept while it is folded away. */
const keptBoxes = new Map<string, Box>()
/** The widest box of each 'widest' guard while it stands. */
const widestBoxes = new Map<HTMLElement, Box>()
let observer: ResizeObserver | null = null
let timer: number | null = null
/** The period `timer` runs at, ms. */
let timerMs = 0
/** A measure asked for on the next frame (a transition's end), so a slide of many parts measures once. */
let settleFrame: number | null = null
let watching = false
/** Who is watching: the boxes are measured while anyone is. */
const watchers = new Set<string>()

/** Measures the boxes, only while watched: otherwise the last snapshot stands until the watch begins. */
function remeasure(): void {
  if (watching) measure()
}

/** Whether `el` is out of sight while it keeps its box: visibility hidden, or faded out. */
export function unseen(el: HTMLElement): boolean {
  const check = (el as HTMLElement & { checkVisibility?: (o: object) => boolean }).checkVisibility
  if (typeof check === 'function') return !check.call(el, { visibilityProperty: true, opacityProperty: true })
  if (typeof getComputedStyle !== 'function') return false
  const cs = getComputedStyle(el)
  return cs.visibility === 'hidden' || cs.opacity === '0'
}

/** `box` grown to the widest `el` has had while it stood (GuardFolds 'widest'). */
function widen(el: HTMLElement, box: Box): Box {
  const o = widestBoxes.get(el)
  const w = o ? { left: Math.min(o.left, box.left), top: Math.min(o.top, box.top), right: Math.max(o.right, box.right), bottom: Math.max(o.bottom, box.bottom) } : box
  widestBoxes.set(el, w)
  return w
}

/** Whether two boxes (either maybe absent) are the same. */
function sameBox(a: Box | undefined, b: Box | undefined): boolean {
  if (!a || !b) return a === b
  return a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom
}

function measure(): void {
  const next: Cover[] = []
  // The markers alone have no use for the covers they do not keep clear of.
  const all = watchers.has('lens') || [...watchers].some((w) => w !== 'targets' && w !== 'guards' && w !== 'labels')
  // The guards, only while a marker stands on the screen's edge (hud/Targets.tsx) or a scene label is drawn
  // (scene/WorldLabel.tsx: it fades where it meets the HUD, lib/labelClear.ts).
  const guarding = watchers.has('guards') || watchers.has('labels')
  const nextGuards: Guard[] = []
  const standing = new Map<string, Box>()
  for (const [el, { edge, markers, guard, cover, folds, cells }] of entries) {
    const asCover = cover && (markers || all)
    const asGuard = guard && guarding
    if (!asCover && !asGuard) continue
    if (cells && !asCover) {
      for (const c of el.children) {
        // A cell kept empty (the columns held for HOP HERE, STOP's while no walk is proved) draws nothing: no guard.
        if (c.childElementCount === 0 && !(typeof c.matches === 'function' && c.matches('button, .chamfered'))) continue
        const r = c.getBoundingClientRect()
        if (r.width > 0 && r.height > 0 && !unseen(c as HTMLElement)) nextGuards.push({ box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, folds: false })
      }
      continue
    }
    const r = el.getBoundingClientRect()
    // Hidden (display: none, or under a modal's hidden wrapper) measures empty.
    if (r.width <= 0 || r.height <= 0) continue
    const box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    if (asCover) next.push(markers ? { edge, box } : { edge, box, markers: false })
    // A guard put out of sight but kept in place (visibility: hidden, as
    // TERRAIN's hotbar folds with the pad) still measures its size: skipped.
    if (!asGuard || unseen(el)) continue
    if (folds?.kind === 'keep') { keptBoxes.set(folds.slot, box); standing.set(folds.slot, box) }
    else if (folds?.kind === 'widest') nextGuards.push({ box: widen(el, box), folds: true, live: box })
    else nextGuards.push({ box, folds: false })
  }
  for (const [slot, box] of keptBoxes) {
    const live = standing.get(slot)
    nextGuards.push(live ? { box, folds: true, live } : { box, folds: true })
  }
  const sameGuards = nextGuards.length === guards.length && nextGuards.every((g, i) => {
    const o = guards[i]
    return o.folds === g.folds && sameBox(o.box, g.box) && sameBox(o.live, g.live)
  })
  if (!sameGuards) guards = nextGuards
  // The same boxes keep the same snapshot, so a reader can tell nothing moved.
  const same = next.length === snapshot.length && next.every((c, i) => {
    const o = snapshot[i]
    return o.edge === c.edge && o.markers === c.markers && o.box.left === c.box.left && o.box.top === c.box.top && o.box.right === c.box.right && o.box.bottom === c.box.bottom
  })
  if (!same) snapshot = next
}

/** The window's width when the folded guards were last kept, to tell a turn of the phone from the URL bar coming and going. */
let keptWidth: number | null = null

/** Measures `el`, a 'keep' guard, now, into its slot (GuardFolds). */
function keepNow(el: HTMLElement, slot: string): void {
  const r = el.getBoundingClientRect()
  if (r.width > 0 && r.height > 0 && !unseen(el)) keptBoxes.set(slot, { left: r.left, top: r.top, right: r.right, bottom: r.bottom })
}

/**
 * A new window width (the phone turned, the window resized across): the
 * kept unfolded boxes and the widest ones belong to the old layout, so they
 * go, and whatever is standing now is kept afresh. Only the height changing
 * (a phone's URL bar) keeps them: the pad folded meanwhile would otherwise
 * leave no guard where it unfolds.
 */
function relayout(): void {
  const width = typeof window.innerWidth === 'number' ? window.innerWidth : null
  if (width !== keptWidth) {
    keptWidth = width
    keptBoxes.clear()
    widestBoxes.clear()
    for (const [el, e] of entries) if (e.folds?.kind === 'keep') keepNow(el, e.folds.slot)
  }
  remeasure()
}

/** A turn of the phone: always a new layout, whatever the width says yet. */
function turned(): void {
  keptWidth = null
  relayout()
}

function start(): void {
  if (typeof ResizeObserver !== 'undefined') observer = new ResizeObserver(remeasure)
  keptWidth = typeof window.innerWidth === 'number' ? window.innerWidth : null
  window.addEventListener('resize', relayout)
  window.addEventListener('orientationchange', turned)
}

function stop(): void {
  observer?.disconnect()
  observer = null
  window.removeEventListener('resize', relayout)
  window.removeEventListener('orientationchange', turned)
}

/** A transition or an animation ended somewhere: the HUD may stand somewhere new. Measured once on the next frame. */
function settled(): void {
  if (!watching) return
  if (typeof requestAnimationFrame !== 'function') { measure(); return }
  if (settleFrame !== null) return
  settleFrame = requestAnimationFrame(() => { settleFrame = null; remeasure() })
}

/**
 * Starts or stops `who`'s watch (the scene's lens shift by default; the
 * target markers as 'targets'). While anyone watches: measured at once, then
 * on every change (a size, the window, a transition or animation ending), and
 * twice a second while anyone but the scene labels does, every two seconds
 * while only they do. Once nobody does: nothing is read until the next
 * watch. One watcher ending never stops another's.
 */
export function setCoverWatch(on: boolean, who = 'lens'): void {
  if (on) watchers.add(who)
  else watchers.delete(who)
  const any = watchers.size > 0
  // The scene labels alone are measured when something changes size, the window does, HUD comes or goes or a transition
  // ends, and on a slow sweep: a label is drawn nearly all the time, and a layout read twice a second for it bought
  // nothing (review of #1140).
  // HUD that moves without changing size (JUMP and DOWN easing up, the menu's slide) is measured as its transition or
  // animation ends, and the labels alone keep a slow sweep for what no event tells of (review of #1140).
  const ms = [...watchers].some((w) => w !== 'labels') ? REMEASURE_MS : any ? LABELS_SWEEP_MS : 0
  if (any !== watching && typeof window.addEventListener === 'function') {
    for (const type of ['transitionend', 'animationend']) {
      if (any) window.addEventListener(type, settled, true)
      else window.removeEventListener(type, settled, true)
    }
  }
  watching = any
  if (ms !== timerMs) {
    if (timer !== null) window.clearInterval(timer)
    timer = ms > 0 ? window.setInterval(whileVisible(measure), ms) : null
    timerMs = ms
  }
  // Begun, or someone else joined or left: the covers worth measuring may have changed. Ended: the last snapshot stands.
  if (any) measure()
}

/**
 * Measures again now, if anyone watches: for HUD that has just moved without changing size, which no ResizeObserver
 * hears.
 */
export function remeasureCovers(): void {
  remeasure()
}

/** The overlays over the scene as last measured, in viewport pixels. */
export function readCovers(): readonly Cover[] {
  return snapshot
}

/**
 * The HUD a marker on the screen's edge keeps clear of (hud/Targets.tsx,
 * lib/behindMarker.ts), as last measured, in viewport pixels: the hotbar,
 * the chips and the like, and the pad and the deploy bar at their unfolded
 * extent (folds true: only the markers behind you keep clear of those).
 * The same boxes keep the same array.
 */
export function readGuards(): readonly Guard[] {
  return guards
}

/**
 * Registers `el` as covering the scene from `edge`; the returned function
 * takes it out. `markers` false for an overlay the target markers need not
 * keep clear of (CoverOptions).
 */
export function registerCover(el: HTMLElement, edge: CoverEdge, markers = true, guard = false, cover = true, folds?: GuardFolds, cells = false): () => void {
  if (entries.size === 0) start()
  entries.set(el, { edge, markers, guard, cover, folds, cells })
  observer?.observe(el)
  // A pad coming back is measured at once, watched or not, so its unfolded
  // box is known before it next folds away (one read per unfold).
  if (folds?.kind === 'keep' && !watchers.has('guards') && !watchers.has('labels')) keepNow(el, folds.slot)
  remeasure()
  return () => {
    if (!entries.delete(el)) return
    widestBoxes.delete(el)
    observer?.unobserve(el)
    if (entries.size === 0) stop()
    remeasure()
  }
}

/** How an overlay takes part, beyond the edge it covers from. */
export interface CoverOptions {
  /**
   * Whether the target markers stop short of it (hud/Targets.tsx); true
   * unless said otherwise. False for the pad: it folds and comes back with
   * every tap on the scene, and a marker that dodged it would jump between
   * the screen's foot and the middle each time; the deploy bar too, which
   * docks beside the pad and narrows as it folds. A marker under them is
   * under them, as it always was (both draw over the markers).
   */
  markers?: boolean
  /**
   * Whether a marker on the screen's edge moves along the edge to stay
   * clear of it (readGuards); false unless said otherwise. It never stops
   * short along its bearing as it does at a cover.
   */
  guard?: boolean
  /**
   * For a guard that folds with taps on the scene (the pad, the deploy
   * bar): kept at its unfolded extent (GuardFolds), and kept clear of only
   * by the markers behind you; the chevrons ignore it, as they always did.
   */
  folds?: GuardFolds
}

/**
 * A ref for an overlay that covers the scene from `edge`: attach it to the
 * overlay's outer element. `on` false registers nothing, for an overlay that
 * only sometimes stands over the scene (the menu's columns on a desktop).
 */
export function useCover(edge: CoverEdge, on = true, { markers = true, guard = false, folds }: CoverOptions = {}): (el: HTMLElement | null) => void {
  const off = useRef<(() => void) | null>(null)
  const kind = folds?.kind
  const slot = folds?.kind === 'keep' ? folds.slot : undefined
  return useCallback((el: HTMLElement | null) => {
    off.current?.()
    const f: GuardFolds | undefined = kind === 'keep' ? { kind, slot: slot ?? '' } : kind === 'widest' ? { kind } : undefined
    off.current = el && on ? registerCover(el, edge, markers, guard, true, f) : null
  }, [edge, on, markers, guard, kind, slot])
}

/**
 * A ref for HUD that a marker on the screen's edge keeps clear of, and
 * nothing else does (readGuards): the hotbar, the chips, the chat.
 * Never a cover: BUILD's framing does not see it. `cells` for a row with
 * gaps between its cells: each shown child guards, the gaps stay clear.
 */
export function useGuard(on = true, cells = false): (el: HTMLElement | null) => void {
  const off = useRef<(() => void) | null>(null)
  return useCallback((el: HTMLElement | null) => {
    off.current?.()
    off.current = el && on ? registerCover(el, 'bottom', false, true, false, undefined, cells) : null
  }, [on, cells])
}
