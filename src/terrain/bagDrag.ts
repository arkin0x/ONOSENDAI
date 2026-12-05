/**
 * bagDrag.ts - picking a tile up in the BAG and dropping it on a hotbar slot (owner, 2026-12-05: "touch-hold-drag from
 * bag modal to hotbar should be a feature").
 *
 * While the BAG is open the hotbar stays on top, under the card, as the row things drop into (#1133). A tile of the
 * bag (RESOURCES' blocks and Quarry Charges, SHARDS' shards) is picked up:
 *   - by a finger (or a pen) held still on it for HOLD_MS. A finger that moves more than SLOP_PX first is a scroll, and
 *     the list scrolls as it always did; one lifted first is a tap, which does what a tap does;
 *   - by a mouse moved more than MOUSE_START_PX with its button down. A click that does not move is a tap.
 * Once picked up, a ghost of the tile's picture follows just over the finger or the pointer (terrain/BagDragGhost.tsx)
 * and the slot under the finger or the pointer lights when it would take it (terrain/Hotbar.tsx). Let go over a slot, the tile's own equip runs for
 * that slot (the same function a tap on it runs, with every guard it has); let go anywhere else, or Esc, or the bag
 * closing, and nothing happens. While a tile is up the page does not scroll, and a long press raises no menu and
 * selects no text. The keyboard is unchanged: there is no keyboard drag.
 *
 * The rules are one pure step (stepDrag), tested alone; the rest wires it to the window. Light on purpose (zustand and
 * a type only), so the hotbar can read which slot is under the drag without pulling in a store.
 */

import { useEffect, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { create } from 'zustand'
import { toolSlot, type HeldEntry } from '../lib/terrain/hotbarSlots'
import { isQuarry, type Inventory } from '../lib/terrain/terrainDb'

/** How long a finger stays still on a tile to pick it up, in ms: shorter than the browser's own long press. */
export const HOLD_MS = 280
/** How far a finger may drift before the hold and still pick the tile up, in CSS pixels; more is a scroll. */
export const SLOP_PX = 8
/** How far a mouse moves with its button down before the tile is picked up, in CSS pixels; less is a click. */
export const MOUSE_START_PX = 5
/** How long after a drag ends a click is the drag's own (a finger let go over its tile), not a tap, in ms. */
export const SWALLOW_CLICK_MS = 500

/** What a tile carries: a block, the Quarry Charges, or a typed thing (a shard), as its tap equips it. */
export type BagLoad = { kind: 'block'; id: number } | { kind: 'charges' } | { kind: 'held'; entry: HeldEntry }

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
  /** The hotbar slot under the pointer while dragging, or null. */
  over: number | null
}

export const IDLE: DragState = { phase: 'idle', pointerId: null, touch: false, x0: 0, y0: 0, x: 0, y: 0, load: null, over: null }

export type DragInput =
  | { t: 'down'; pointerId: number; touch: boolean; x: number; y: number; load: BagLoad }
  | { t: 'move'; pointerId: number; x: number; y: number; over: number | null }
  | { t: 'hold' }
  | { t: 'up'; pointerId: number }
  | { t: 'cancel' }

/** What a step asks of the world: nothing, the tile picked up, a drop on a slot, or a drag ended with nothing done. */
export type DragOut = { do: 'none' } | { do: 'picked' } | { do: 'drop'; slot: number; load: BagLoad } | { do: 'ended' }

const NONE: DragOut = { do: 'none' }

/** One step of the drag. Pure. */
export function stepDrag(s: DragState, i: DragInput): { s: DragState; out: DragOut } {
  switch (i.t) {
    case 'down':
      // One pointer at a time: a second finger while one is down changes nothing.
      if (s.phase !== 'idle') return { s, out: NONE }
      return { s: { phase: 'pressing', pointerId: i.pointerId, touch: i.touch, x0: i.x, y0: i.y, x: i.x, y: i.y, load: i.load, over: null }, out: NONE }
    case 'move': {
      if (s.phase === 'idle' || i.pointerId !== s.pointerId) return { s, out: NONE }
      if (s.phase === 'dragging') return { s: { ...s, x: i.x, y: i.y, over: i.over }, out: NONE }
      const far = Math.hypot(i.x - s.x0, i.y - s.y0)
      // A finger that moves before the hold is scrolling the list: let it.
      if (s.touch) return far > SLOP_PX ? { s: IDLE, out: NONE } : { s: { ...s, x: i.x, y: i.y }, out: NONE }
      if (far > MOUSE_START_PX) return { s: { ...s, phase: 'dragging', x: i.x, y: i.y, over: i.over }, out: { do: 'picked' } }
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
      return { s: IDLE, out: s.over !== null && s.load ? { do: 'drop', slot: s.over, load: s.load } : { do: 'ended' } }
    case 'cancel':
      if (s.phase === 'idle') return { s, out: NONE }
      return { s: IDLE, out: s.phase === 'dragging' ? { do: 'ended' } : NONE }
  }
}

export const useBagDrag = create<DragState>(() => IDLE)

/**
 * Whether slot `i` takes a BAG tile dropped on it, so it lights under the drag: a block or a shard any slot but a
 * tool's (the Compiler, the charges), the Quarry Charges only their own slot. The drop itself still goes through the
 * tile's equip, which says why when it does not take it.
 */
export function bagDropTakes(load: BagLoad, inv: Pick<Inventory, 'hotbar'>, i: number): boolean {
  if (load.kind === 'charges') return isQuarry(inv.hotbar[i])
  return !toolSlot(inv, i)
}

/** The hotbar slot at a point on the screen: the slot button's data-hotbar-slot, or null. */
export function slotAt(x: number, y: number): number | null {
  if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') return null
  const el = document.elementFromPoint(x, y)?.closest?.('[data-hotbar-slot]')
  const n = el ? Number(el.getAttribute('data-hotbar-slot')) : NaN
  return Number.isInteger(n) ? n : null
}

/** What runs a drop: the tile's own equip, for the slot it was dropped on. */
let onDrop: ((slot: number) => void) | null = null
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
  // Over: the listeners go, and a drop runs the tile's equip once everything is put back.
  const run = onDrop
  onDrop = null
  finish(before.phase === 'dragging')
  if (out.do === 'drop') run?.(out.slot)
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
  if (s.phase === 'dragging' && ev.pointerId === s.pointerId) useBagDrag.setState({ over: slotAt(ev.clientX, ev.clientY), x: ev.clientX, y: ev.clientY })
  feed({ t: 'up', pointerId: ev.pointerId })
}
const onCancel = (): void => feed({ t: 'cancel' })
// Esc puts the tile down, and only that: the bag stays open.
const onKey = (ev: KeyboardEvent): void => {
  if (ev.key !== 'Escape' || useBagDrag.getState().phase !== 'dragging') return
  ev.preventDefault()
  ev.stopImmediatePropagation()
  feed({ t: 'cancel' })
}
// No menu on a long press while a tile is pressed or up.
const noMenu = (ev: Event): void => { ev.preventDefault() }
// No page scroll while a tile is up (passive: false, or the browser ignores it).
const noScroll = (ev: Event): void => { if (useBagDrag.getState().phase === 'dragging' && ev.cancelable) ev.preventDefault() }
// The click a drag can end in (a finger let go over its own tile, a mouse back on it) is not a tap.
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

/** A press on a tile carrying `load`; `drop` equips it in the slot it is let go over. */
export function pressTile(ev: PressEvent, load: BagLoad, drop: (slot: number) => void): void {
  if (useBagDrag.getState().phase !== 'idle') return
  const touch = ev.pointerType !== 'mouse'
  if (!touch && ev.button !== 0) return
  // A mouse press selects no text and starts no native drag of the picture; it still clicks.
  if (!touch) ev.preventDefault()
  onDrop = drop
  feed({ t: 'down', pointerId: ev.pointerId, touch, x: ev.clientX, y: ev.clientY, load })
  listen(true)
  if (touch) holdTimer = setTimeout(() => feed({ t: 'hold' }), HOLD_MS)
}

/** Put down whatever is pressed or up, doing nothing (the bag closing). */
export function cancelBagDrag(): void {
  feed({ t: 'cancel' })
}

let guards = 0
/**
 * While the bag is open: the page-wide listeners a drag needs from before its first touch (a touchmove listener added
 * mid-gesture may not be allowed to stop the scroll) and the click swallower. Put down a drag when the bag closes.
 */
export function useBagDragGuards(): void {
  useEffect(() => {
    if (!pageListens()) return
    if (guards++ === 0) {
      document.addEventListener('touchmove', noScroll, { passive: false })
      window.addEventListener('click', swallowClick, true)
    }
    return () => {
      cancelBagDrag()
      if (--guards === 0) {
        document.removeEventListener('touchmove', noScroll)
        window.removeEventListener('click', swallowClick, true)
      }
    }
  }, [])
}

/** The props a tile needs to be picked up: null `load` (an empty shard, no charges left) is never picked up. */
export function bagDragProps(load: BagLoad | null, drop: (slot: number) => void): {
  onPointerDown?: (ev: ReactPointerEvent) => void
  onContextMenu: (ev: ReactMouseEvent) => void
  onDragStart: (ev: ReactDragEvent) => void
  draggable: false
} {
  return {
    onPointerDown: load ? (ev) => pressTile(ev, load, drop) : undefined,
    onContextMenu: (ev) => ev.preventDefault(),
    onDragStart: (ev) => ev.preventDefault(),
    draggable: false,
  }
}

/** Whether the tile carrying something with this identity is the one up (for its dimmed look). */
export function useLifted(match: (l: BagLoad) => boolean): boolean {
  return useBagDrag((d) => d.phase === 'dragging' && !!d.load && match(d.load))
}
