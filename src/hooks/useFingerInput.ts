/**
 * useFingerInput.ts: whether the player is on a touch screen with a finger
 * now, which decides whether WALK and TERRAIN show the stick
 * (hud/WalkStick.tsx) or WASD's key hints.
 *
 * | What happens | Fingers? |
 * |---|---|
 * | at load: a touch screen whose main pointer is a finger (`pointer: coarse`, a phone or a tablet) | yes |
 * | at load: anything else (a desktop, or a laptop with a touch screen as well as its trackpad) | no |
 * | a finger (or a pen) touches the page | yes, from then on |
 * | a mouse presses | no, until the next touch |
 * | a mouse moves | no, until the next touch; not within MOUSE_AFTER_TOUCH_MS of a touch (a touch laptop's cursor jump) |
 * | a key goes down | no change: a key is no pointer |
 *
 * So a phone always has the stick, a desktop never does (WASD walks, and
 * the stick's spot prints the keys), and a laptop with a touch screen
 * follows whichever pointer was used last. A tablet with a keyboard keeps
 * its stick and its throttle while a key is held (owner, 2026-12-28:
 * "holding W on my tablet keyboard makes the throttle ui disappear"; a
 * movement key used to count as "no fingers", so a held W, its repeats and
 * the thumb looking meanwhile swapped them back and forth every event).
 * Watched on the window in the capture phase, before anything else handles
 * the event.
 */

import { useSyncExternalStore } from 'react'

/** The main pointer is a finger (a phone, a tablet). */
function coarsePrimary(): boolean {
  try { return typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches } catch { return false }
}

let finger: boolean | null = null
const listeners = new Set<() => void>()
let attached = false

function set(next: boolean): void {
  if (finger === next) return
  finger = next
  for (const l of listeners) l()
}

/**
 * How long after a finger a mouse's MOVE is not taken for the mouse, ms: a touch screen laptop moves its cursor to where
 * a finger lifts, and a trackpad resting under a palm twitches, and either one swapped the thumb pads straight back to
 * the key hints (owner, 2027-01-01: "even though I have a touch screen laptop I can't use the touch screen controls on my
 * laptop"). A mouse press switches at once, whenever it comes.
 */
export const MOUSE_AFTER_TOUCH_MS = 800
let touchedAt = -Infinity
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** What the last input says, from what a pointer event is. Exported for the tests. */
export function noteInput(e: { pointerType?: string; type: string }, at: number = now()): void {
  if (e.pointerType === 'touch' || e.pointerType === 'pen') { touchedAt = at; set(true) }
  else if (e.pointerType === 'mouse') {
    if (e.type === 'pointermove' && at - touchedAt < MOUSE_AFTER_TOUCH_MS) return
    set(false)
  }
}

function attach(): void {
  if (attached || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  attached = true
  const opts = { capture: true, passive: true }
  const note = (e: PointerEvent): void => noteInput(e)
  window.addEventListener('pointerdown', note, opts)
  window.addEventListener('pointermove', note, opts)
}

/** Whether fingers drive the page now (see the table above). */
export function fingerInput(): boolean {
  if (finger === null) finger = coarsePrimary()
  return finger
}

/** Set by hand (tests, the layout script). */
export function setFingerInput(on: boolean): void { set(on) }

/** Hear every change of fingerInput (the centre reticle's free mark, hooks/useMouseLock.ts); returns what stops it. */
export function onFingerInputChange(l: () => void): () => void {
  attach()
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/** fingerInput, re-rendered whenever it changes. */
export function useFingerInput(): boolean {
  return useSyncExternalStore(
    (l) => { attach(); listeners.add(l); return () => { listeners.delete(l) } },
    fingerInput,
    fingerInput,
  )
}
