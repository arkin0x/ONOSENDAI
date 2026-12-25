/**
 * bagDrag.ts - picking a tile up in the BAG and dropping it on a hotbar slot (owner, 2026-12-05: "touch-hold-drag from
 * bag modal to hotbar should be a feature").
 *
 * While the BAG is open the hotbar stays on top, under the card, as the row things drop into (#1133). A tile of the
 * bag (RESOURCES' blocks and Quarry Charges, SHARDS' shards), or the picture of a row of ITEMS or BLUEPRINTS (owner,
 * 2026-12-05: "can we drag and drop other items/key items into the hotbar?"; the picture only, so the row's buttons and
 * words do what they did), is picked up:
 *   - by a finger (or a pen) held still on it for HOLD_MS. A finger that moves more than SLOP_PX first is a scroll, and
 *     the list scrolls as it always did; one lifted first is a tap, which does what a tap does. A slow tap, held past
 *     HOLD_MS and lifted without moving past SLOP_PX, is a tap too: it equips as a tap does;
 *   - by a mouse moved more than MOUSE_START_PX with its button down. A click that does not move is a tap.
 * Once picked up, a ghost of the tile's picture follows over the finger or the pointer (terrain/BagDragGhost.tsx), and
 * the slot under the finger or the pointer lights when it would take it (terrain/Hotbar.tsx); over a slot the ghost
 * stands clear above it, so the lit slot and its number show. Let go over a slot, the tile's own equip runs for that
 * slot (the same function a tap on it runs, with every guard it has); let go anywhere else, or Esc, or the bag
 * closing, and nothing happens. While a tile is up the page does not scroll, and a long press raises no menu and
 * selects no text. The keyboard is unchanged: there is no keyboard drag.
 *
 * The rules are one pure step (stepDrag), tested alone; the rest wires it to the window. Light on purpose: zustand
 * and the pure hotbar libraries (lib/terrain/hotbarSlots.ts, lib/terrain/terrainDb.ts), never a store, so the hotbar
 * can read which slot is under the drag.
 */

import { useEffect, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { create } from 'zustand'
import type { HeldEntry } from '../lib/terrain/hotbarSlots'
import { HOTBAR_SLOTS, type Inventory } from '../lib/terrain/terrainDb'

/** How long a finger stays still on a tile to pick it up, in ms (the browser's own long press menu is stopped). */
export const HOLD_MS = 380
/** How far a finger may drift before the hold and still pick the tile up, in CSS pixels; more is a scroll. */
export const SLOP_PX = 8
/** How far a mouse moves with its button down before the tile is picked up, in CSS pixels; less is a click. */
export const MOUSE_START_PX = 5
/** How long after a drag ends a click is the drag's own (a finger let go over its tile), not a tap, in ms. */
export const SWALLOW_CLICK_MS = 500

/** What a tile carries: a block, the Quarry Charges, or a typed thing (a shard, an item, a blueprint), as its equip puts it in. */
export type BagLoad = { kind: 'block'; id: number } | { kind: 'charges'; plus?: true } | { kind: 'compiler'; art?: string } | { kind: 'held'; entry: HeldEntry }

export type DragPhase = 'idle' | 'pressing' | 'dragging'

export interface DragState {
  phase: DragPhase
  pointerId: number | null
  /** A finger or a pen: picked up by a hold, not by moving. */
  touch: boolean
  /** Where the press began, and where the pointer is now (client pixels). */
  x0: number
  y0: number
  x: number
  y: number
  load: BagLoad | null
  /** The hotbar slot under the pointer while dragging, or null, and that slot's top edge (client pixels). */
  over: number | null
  overTop: number | null
  /** Whether the pointer has gone further than SLOP_PX from where the press began: not, a held finger let go is a tap. */
  moved: boolean
}

export const IDLE: DragState = { phase: 'idle', pointerId: null, touch: false, x0: 0, y0: 0, x: 0, y: 0, load: null, over: null, overTop: null, moved: false }

/** A hotbar slot under a point: which, and its top edge. */
export type SlotHit = { i: number; top: number }

export type DragInput =
  | { t: 'down'; pointerId: number; touch: boolean; x: number; y: number; load: BagLoad }
  | { t: 'move'; pointerId: number; x: number; y: number; over: SlotHit | null }
  | { t: 'hold' }
  | { t: 'up'; pointerId: number }
  | { t: 'cancel' }

/** What a step asks of the world: nothing, the tile picked up, a drop on a slot, a slow tap, or a drag ended with nothing done. */
export type DragOut = { do: 'none' } | { do: 'picked' } | { do: 'drop'; slot: number; load: BagLoad } | { do: 'tap' } | { do: 'ended' }

const NONE: DragOut = { do: 'none' }

/** One step of the drag. Pure. */
export function stepDrag(s: DragState, i: DragInput): { s: DragState; out: DragOut } {
  switch (i.t) {
    case 'down':
      // One pointer at a time: a second finger while one is down changes nothing.
      if (s.phase !== 'idle') return { s, out: NONE }
      return { s: { ...IDLE, phase: 'pressing', pointerId: i.pointerId, touch: i.touch, x0: i.x, y0: i.y, x: i.x, y: i.y, load: i.load }, out: NONE }
    case 'move': {
      if (s.phase === 'idle' || i.pointerId !== s.pointerId) return { s, out: NONE }
      const far = Math.hypot(i.x - s.x0, i.y - s.y0)
      const over = { over: i.over?.i ?? null, overTop: i.over?.top ?? null }
      if (s.phase === 'dragging') return { s: { ...s, x: i.x, y: i.y, ...over, moved: s.moved || far > SLOP_PX }, out: NONE }
      // A finger that moves before the hold is scrolling the list: let it.
      if (s.touch) return far > SLOP_PX ? { s: IDLE, out: NONE } : { s: { ...s, x: i.x, y: i.y }, out: NONE }
      if (far > MOUSE_START_PX) return { s: { ...s, phase: 'dragging', x: i.x, y: i.y, ...over, moved: true }, out: { do: 'picked' } }
      return { s: { ...s, x: i.x, y: i.y }, out: NONE }
    }
    case 'hold':
      // The mouse picks up by moving; its hold does nothing.
      if (s.phase !== 'pressing' || !s.touch) return { s, out: NONE }
      return { s: { ...s, phase: 'dragging' }, out: { do: 'picked' } }
    case 'up':
      if (s.phase === 'idle' || i.pointerId !== s.pointerId) return { s, out: NONE }
      // Let go before it was picked up: a tap, which the tile's own click answers.
      if (s.phase === 'pressing') return { s: IDLE, out: NONE }
      // A finger held and let go without going anywhere: a slow tap, answered as a tap.
      if (!s.moved) return { s: IDLE, out: { do: 'tap' } }
      return { s: IDLE, out: s.over !== null && s.load ? { do: 'drop', slot: s.over, load: s.load } : { do: 'ended' } }
    case 'cancel':
      if (s.phase === 'idle') return { s, out: NONE }
      return { s: IDLE, out: s.phase === 'dragging' ? { do: 'ended' } : NONE }
  }
}

export const useBagDrag = create<DragState>(() => IDLE)

/**
 * Whether slot `i` takes a BAG tile dropped on it, so it lights under the drag: any slot takes anything (owner,
 * 2026-12-05: "we should be able to put anything in hotbar slot 1 and 2"), a tool's slot and the tools themselves
 * included. The drop itself still goes through the tile's equip, which says why when it does not take it.
 */
export function bagDropTakes(_load: BagLoad, _inv: Pick<Inventory, 'hotbar'>, i: number): boolean {
  return Number.isInteger(i) && i >= 0 && i < HOTBAR_SLOTS
}

/** The hotbar slot at a point on the screen (the slot button's data-hotbar-slot) and its top edge, or null. */
export function slotAt(x: number, y: number): SlotHit | null {
  if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') return null
  const el = document.elementFromPoint(x, y)?.closest?.('[data-hotbar-slot]')
  const n = el ? Number(el.getAttribute('data-hotbar-slot')) : NaN
  if (!el || !Number.isInteger(n)) return null
  return { i: n, top: typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect().top : y }
}

/** What runs a drop (the tile's own equip, for the slot it was dropped on) and a slow tap (the tile's tap). */
let onDrop: ((slot: number) => void) | null = null
let onTap: (() => void) | null = null
let holdTimer: ReturnType<typeof setTimeout> | undefined
let swallowUntil = 0

/** Whether a click now is the end of a drag (to be swallowed), not a tap. */
export function clickIsDrags(now = Date.now()): boolean {
  return now < swallowUntil
}

/** The page's mark while a tile is up (styles.css html.is-bagdragging: the grabbing cursor, no selection). */
function dragging(on: boolean): void {
  if (typeof document !== 'undefined') document.documentElement?.classList?.toggle('is-bagdragging', on)
}

function feed(i: DragInput): void {
  const before = useBagDrag.getState()
  const { s, out } = stepDrag(before, i)
  if (s !== before) useBagDrag.setState(s, true)
  if (out.do === 'picked') dragging(true)
  if (s.phase !== 'idle' || before.phase === 'idle') return
  // Over: the listeners go, and a drop or a slow tap runs the tile's own function once everything is put back.
  const drop = onDrop
  const tap = onTap
  onDrop = null
  onTap = null
  finish(before.phase === 'dragging')
  if (out.do === 'drop') drop?.(out.slot)
  if (out.do === 'tap') tap?.()
}

const onMove = (ev: PointerEvent): void => {
  const s = useBagDrag.getState()
  // Where the slot is looked for only once the tile is up (or about to be, with a mouse).
  const over = s.phase === 'dragging' || !s.touch ? slotAt(ev.clientX, ev.clientY) : null
  feed({ t: 'move', pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY, over })
}
const onUp = (ev: PointerEvent): void => {
  const s = useBagDrag.getState()
  // The very point it was let go at decides the slot, not the last move.
  if (s.phase === 'dragging' && ev.pointerId === s.pointerId && s.moved) { const hit = slotAt(ev.clientX, ev.clientY); useBagDrag.setState({ over: hit?.i ?? null, overTop: hit?.top ?? null, x: ev.clientX, y: ev.clientY }) }
  feed({ t: 'up', pointerId: ev.pointerId })
}
const onCancel = (): void => feed({ t: 'cancel' })
// Esc puts the tile down, and only that: the bag stays open.
// (MAIN's and VIEW's own key handlers ask escapeBagDrag first; this is for anywhere else.)
const onKey = (ev: KeyboardEvent): void => {
  if (ev.key !== 'Escape' || !escapeBagDrag()) return
  ev.preventDefault()
  ev.stopImmediatePropagation()
}
// No menu on a long press while a tile is pressed or up.
const noMenu = (ev: Event): void => { ev.preventDefault() }
// No page scroll while a tile is up (passive: false, or the browser ignores it).
const noScroll = (ev: Event): void => { if (useBagDrag.getState().phase === 'dragging' && ev.cancelable) ev.preventDefault() }
// A new press: any click the last drag could have ended in has come by now, so nothing more is swallowed.
const disarmSwallow = (): void => { swallowUntil = 0 }
// The click a drag can end in (a finger let go over its own tile, a mouse back on it) is not a tap; after a slow tap,
// the browser's own click (if it sends one) is not a second tap.
const swallowClick = (ev: Event): void => {
  if (!clickIsDrags()) return
  swallowUntil = 0
  ev.preventDefault()
  ev.stopPropagation()
}

/** Whether there is a page to listen on (not in a server render or a bare test). */
function pageListens(): boolean {
  return typeof window !== 'undefined' && typeof window.addEventListener === 'function' && typeof document !== 'undefined' && typeof document.addEventListener === 'function'
}

function listen(on: boolean): void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  if (on) {
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('blur', onCancel)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('contextmenu', noMenu, true)
  } else {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('blur', onCancel)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('contextmenu', noMenu, true)
  }
}

function finish(dragged: boolean): void {
  clearTimeout(holdTimer)
  listen(false)
  dragging(false)
  if (dragged) swallowUntil = Date.now() + SWALLOW_CLICK_MS
}

/** The fields of a pointer event a press reads. */
export type PressEvent = Pick<PointerEvent, 'pointerId' | 'pointerType' | 'button' | 'clientX' | 'clientY' | 'preventDefault'>

/** A press on a tile carrying `load`; `drop` equips it in the slot it is let go over; `tap` is the tile's tap, for a slow tap. */
export function pressTile(ev: PressEvent, load: BagLoad, drop: (slot: number) => void, tap?: () => void): void {
  if (useBagDrag.getState().phase !== 'idle') return
  const touch = ev.pointerType !== 'mouse'
  if (!touch && ev.button !== 0) return
  // A mouse press selects no text and starts no native drag of the picture; it still clicks.
  if (!touch) ev.preventDefault()
  onDrop = drop
  onTap = tap ?? null
  feed({ t: 'down', pointerId: ev.pointerId, touch, x: ev.clientX, y: ev.clientY, load })
  listen(true)
  if (touch) holdTimer = setTimeout(() => feed({ t: 'hold' }), HOLD_MS)
}

/** Put down whatever is pressed or up, doing nothing (the bag closing). */
export function cancelBagDrag(): void {
  feed({ t: 'cancel' })
}

/** Esc while a tile is up: it is put down, and true, so the key goes no further (the bag stays open); false otherwise. */
export function escapeBagDrag(): boolean {
  if (useBagDrag.getState().phase !== 'dragging') return false
  feed({ t: 'cancel' })
  return true
}

let guards = 0
/**
 * While the bag is open: the page-wide listeners a drag needs from before its first touch (a touchmove listener added
 * mid-gesture may not be allowed to stop the scroll), the click swallower and what disarms it (a new press). Returns
 * what takes them off again, putting down any drag (the bag closing).
 */
export function installBagDragGuards(): () => void {
  if (!pageListens()) return () => {}
  if (guards++ === 0) {
    document.addEventListener('touchmove', noScroll, { passive: false })
    window.addEventListener('click', swallowClick, true)
    window.addEventListener('pointerdown', disarmSwallow, true)
  }
  return () => {
    cancelBagDrag()
    if (--guards === 0) {
      document.removeEventListener('touchmove', noScroll)
      window.removeEventListener('click', swallowClick, true)
      window.removeEventListener('pointerdown', disarmSwallow, true)
    }
  }
}

/** installBagDragGuards for as long as the open bag is mounted. */
export function useBagDragGuards(): void {
  useEffect(() => installBagDragGuards(), [])
}

/**
 * The props a tile needs to be picked up: null `load` (an empty shard, no charges left) is never picked up. `drop`
 * equips it in a slot; `tap` is what its click does, run for a slow tap (held, then let go where it began).
 */
export function bagDragProps(load: BagLoad | null, drop: (slot: number) => void, tap: () => void): {
  onPointerDown?: (ev: ReactPointerEvent) => void
  onContextMenu: (ev: ReactMouseEvent) => void
  onDragStart: (ev: ReactDragEvent) => void
  draggable: false
} {
  return {
    onPointerDown: load ? (ev) => pressTile(ev, load, drop, tap) : undefined,
    onContextMenu: (ev) => ev.preventDefault(),
    onDragStart: (ev) => ev.preventDefault(),
    draggable: false,
  }
}

/** Whether the tile carrying something with this identity is the one up (for its dimmed look). */
export function useLifted(match: (l: BagLoad) => boolean): boolean {
  return useBagDrag((d) => d.phase === 'dragging' && !!d.load && match(d.load))
}
