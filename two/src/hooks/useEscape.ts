/**
 * useEscape.ts - one Escape press closes one thing, in a fixed order.
 *
 * arkinox, 2026-10-01: "ESC should exit modals, then exit menu, then close ui
 * overlay chips." The things Escape can close each keep their own open state,
 * some in a store and some in a component, so the keyboard hook cannot know
 * them all without reaching into dozens of places. Instead each one says so
 * itself while it is on screen: it registers a closer with a layer, and the
 * keyboard hook calls the closer on top.
 *
 * The order is the layer first (a modal over the menu over a chip), then the
 * most recently opened within the layer. Recency is what makes a confirmation
 * layered over a modal close before the modal under it: the confirmation was
 * opened later. Only what is on screen is registered, so Escape never closes
 * something hidden behind the menu or folded away by another view.
 *
 * Recency is taken when a thing opens, during its render, not when its effect
 * runs. React runs a child's effects before its parent's, so effect order
 * would put a dialog that mounts together with its own confirmation (or a
 * chip that mounts open) in the wrong order; render order is parent first.
 */

import { useEffect, useRef, useSyncExternalStore } from 'react'

/** The options of an entry that keeps the look (EscapeOptions): one object, so an effect's dependencies hold still. */
export const KEEPS_LOOK: EscapeOptions = Object.freeze({ keepsLook: true })

/** Where a closer sits in the order: a modal before the menu before a chip. */
export type EscapeLayer = 'modal' | 'menu' | 'chip'

const RANK: Record<EscapeLayer, number> = { chip: 0, menu: 1, modal: 2 }

interface Entry {
  layer: EscapeLayer
  /** When it opened: higher is more recent. */
  order: number
  close: () => void
  /** It needs no pointer: the captured mouse keeps looking while it is up (EscapeOptions). */
  keepsLook: boolean
}

/** How an entry stands on the stack besides its layer. */
export interface EscapeOptions {
  /**
   * A chip worked by the keyboard with the mouse captured (the shard's OPEN chip, hud/ShardOfferChip.tsx; the CHAT,
   * typed into, hud/ChatDock.tsx): Esc still closes it, but it is no card over the scene, so the captured mouse keeps
   * looking and no triangle stands in for it (hooks/useMouseLock.ts cardOpen).
   */
  keepsLook?: boolean
}

const entries = new Set<Entry>()
let opened = 0

/**
 * Who wants to know when the stack changes: the pad hides while a modal is
 * up (useModalUp). The stack is the one place every modal already announces
 * itself, so nothing else has to be told about a new one.
 */
const listeners = new Set<() => void>()
let version = 0
function changed(): void {
  version += 1
  for (const l of listeners) l()
}

/** The next opening's place in time. */
export function nextEscapeOrder(): number {
  opened += 1
  return opened
}

/**
 * Put a closer on the stack until the returned function takes it off. The
 * order defaults to now; useEscape passes the one it took at render.
 */
export function registerEscape(layer: EscapeLayer, close: () => void, order: number = nextEscapeOrder(), opts: EscapeOptions = {}): () => void {
  const entry: Entry = { layer, order, close, keepsLook: opts.keepsLook === true }
  entries.add(entry)
  changed()
  return () => { if (entries.delete(entry)) changed() }
}

/** Whether anything on the modal layer is open: a modal, a record, a sheet over the scene. */
export function modalUp(): boolean {
  for (const e of entries) if (e.layer === 'modal') return true
  return false
}

/** How many are open on the modal layer (terrain/savedActs.ts savedByKey: anything besides SAVED). */
export function modalCount(): number {
  let n = 0
  for (const e of entries) if (e.layer === 'modal') n++
  return n
}

/** Whether a dialog is up: anything on the modal layer (a modal, a record, a sheet over the scene) or the menu. */
export function dialogOpen(): boolean {
  for (const e of entries) if (e.layer === 'modal' || e.layer === 'menu') return true
  return false
}

/** Whether anything is open that needs the pointer: every entry but those that keep the look (EscapeOptions). */
export function pointerEscapeOpen(): boolean {
  for (const e of entries) if (!e.keepsLook) return true
  return false
}

/** Hear every change of the stack, until the returned function stops it. */
export function subscribeEscape(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

const stackVersion = (): number => version

/**
 * Whether a modal is up, live. The controls pad hides while one is, so it
 * never hovers over a modal (arkinox, 2026-10-10), and comes back by itself
 * when the last modal closes, since its own open state is untouched.
 */
export function useModalUp(): boolean {
  useSyncExternalStore(subscribeEscape, stackVersion, stackVersion)
  return modalUp()
}

/** The highest layer's most recent entry. */
function top(): Entry | null {
  let best: Entry | null = null
  for (const e of entries) {
    if (best === null || RANK[e.layer] > RANK[best.layer] || (RANK[e.layer] === RANK[best.layer] && e.order > best.order)) best = e
  }
  return best
}

/** The layer and recency of what Escape would close now, or null when nothing is open. */
export function topEscape(): { layer: EscapeLayer; order: number } | null {
  const t = top()
  return t === null ? null : { layer: t.layer, order: t.order }
}

/**
 * Close the one thing on top. True when something was there to close, false
 * when nothing is open (Escape then does nothing at all: the old "reset to
 * top down" fallback is gone, arkinox 2026-10-01).
 */
export function escapeTop(): boolean {
  const t = top()
  if (t === null) return false
  t.close()
  return true
}

/**
 * Register `close` on the Escape stack while `active`. Call it above any early
 * return, as with every hook. The closer may change every render (it usually
 * closes over local state); the latest one is what Escape calls, and a new
 * closer never moves the entry's place in the order.
 */
export function useEscape(layer: EscapeLayer, active: boolean, close: () => void, opts: EscapeOptions = {}): void {
  const latest = useRef(close)
  latest.current = close
  // Taken in render, on the render that opens it: see the header for why.
  const order = useRef<number | null>(null)
  if (!active) order.current = null
  else if (order.current === null) order.current = nextEscapeOrder()
  useEffect(() => {
    if (!active || order.current === null) return
    return registerEscape(layer, () => latest.current(), order.current, opts)
  }, [active, layer, opts.keepsLook]) // eslint-disable-line react-hooks/exhaustive-deps
}
