/**
 * holdCard.ts - touch and hold a tile of the BAG's MINING, right click it, or hold a mouse button still on it, and its
 * card opens (terrain/MiningCard.tsx; owner, 2026-12-25: "I'd like to be able to see the item description/detail of
 * anything in my Mining tab by touching and holding it"). MINING's tiles are no longer picked up for the hotbar ("I
 * guess I don't think we need touch and hold to drag to the hot bar"); a tap still equips them, as it always did.
 *
 * A press held still for HOLD_MS (the bag's own hold, terrain/bagDrag.ts) opens the card; one that moves more than
 * SLOP_PX first is a scroll, and one lifted first is a tap, which does what a tap does. The click a held press ends in is
 * not a tap. The browser's own long press menu comes after a touch hold: it is stopped, and opens nothing a second time.
 */

import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { HOLD_MS, SLOP_PX, SWALLOW_CLICK_MS } from './bagDrag'

interface Press { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout>; opened: boolean }
let press: Press | null = null
/** Until when the next click is a held press's own, not a tap (ms since the epoch). */
let swallowUntil = 0

/** Runs `f` once the moves waiting for the next frame are heard (at once where there are no frames). */
const nextFrame = (f: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => f())
  else f()
}

const pageListens = (): boolean => typeof window !== 'undefined' && typeof window.addEventListener === 'function'

const onMove = (ev: PointerEvent): void => {
  if (!press || ev.pointerId !== press.id || press.opened) return
  if (Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > SLOP_PX) end()
}
const onUp = (ev: PointerEvent): void => { if (press && ev.pointerId === press.id) end() }
const onCancel = (): void => end()
const swallow = (ev: Event): void => {
  if (Date.now() >= swallowUntil) return
  swallowUntil = 0
  ev.preventDefault()
  ev.stopPropagation()
}
/** The page the click swallower listens on (one, while the page lasts). */
let swallowOn: unknown = null
const disarm = (): void => { swallowUntil = 0 }

function listen(on: boolean): void {
  if (!pageListens()) return
  const f = on ? window.addEventListener.bind(window) : window.removeEventListener.bind(window)
  f('pointermove', onMove as EventListener)
  f('pointerup', onUp as EventListener)
  f('pointercancel', onCancel)
  f('blur', onCancel)
}

/** The press is over: a held one's click is swallowed. */
function end(): void {
  if (!press) return
  clearTimeout(press.timer)
  if (press.opened) swallowUntil = Date.now() + SWALLOW_CLICK_MS
  press = null
  listen(false)
}

/** For tests: no press under way, nothing swallowed. */
export function resetHoldCard(): void {
  if (press) clearTimeout(press.timer)
  press = null
  listen(false)
  swallowUntil = 0
}

/** The props a MINING tile needs for its card: `open` shows it. A tap (its onClick) is the tile's own. */
export function holdCardProps(open: () => void): {
  onPointerDown: (ev: ReactPointerEvent) => void
  onContextMenu: (ev: ReactMouseEvent) => void
  onDragStart: (ev: ReactDragEvent) => void
  draggable: false
} {
  return {
    onPointerDown: (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return
      end()
      swallowUntil = 0
      if (pageListens() && swallowOn !== window) {
        window.addEventListener('click', swallow, true)
        // A browser that sends no click after a hold (Android, mostly): the next press anywhere is a press of its own.
        window.addEventListener('pointerdown', disarm, true)
        swallowOn = window
      }
      // A mouse press selects no text and starts no native drag of the picture; it still clicks.
      if (ev.pointerType === 'mouse') ev.preventDefault()
      const p: Press = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, opened: false, timer: setTimeout(() => {
        // The browser hands moves over at the next frame: a finger that moved before the hold was up is heard first,
        // so a slow frame never turns a swipe into a card.
        nextFrame(() => {
          if (press !== p) return
          p.opened = true
          open()
        })
      }, HOLD_MS) }
      press = p
      listen(true)
    },
    onContextMenu: (ev) => {
      ev.preventDefault()
      // A touch hold opened it already: the menu the browser raises after it opens nothing more.
      if (press?.opened || Date.now() < swallowUntil) return
      end()
      open()
    },
    onDragStart: (ev) => ev.preventDefault(),
    draggable: false,
  }
}
