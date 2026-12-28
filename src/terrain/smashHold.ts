/**
 * smashHold.ts - SMASH is a hold, like SURVEY (terrain/surveyHold.ts), so it
 * is never done by accident: COMPILER_HOLD_MS with the Compiler in hand,
 * BARE_HOLD_MS with the Hammer (what a bare hand had until 2026-12-26) (lib/blueprint/smash.ts; the owner tunes them). The bar fills as SURVEY's does; letting go,
 * the mouse sliding off, or F coming up before the end cancels with nothing
 * spent. A finger holds on till it lifts, wherever it slides, and drags to
 * look meanwhile (holdLook.ts). The block hit is fixed when the hold starts. When the hold completes
 * `done` runs once, and the swing begins (`swingAt`) unless `done` says false:
 * a smash that asks first (lib/blueprint/smashConfirm.ts) swings only on its
 * SMASH, through `startSwing`.
 */

import { create } from 'zustand'

export interface SmashHoldState {
  /** When the hold began (performance.now), or null when nothing is held. */
  since: number | null
  /** How long this hold lasts. */
  ms: number
  /** The block the hold aims at, in the field's cs offsets. */
  target: readonly [number, number, number] | null
  /** With the Hammer (not the Compiler). */
  bare: boolean
  /** When the last swing began (performance.now): the held Compiler's swing, the comet trail. */
  swingAt: number | null
}

export const useSmashHold = create<SmashHoldState>(() => ({ since: null, ms: 0, target: null, bare: false, swingAt: null }))

let timer: ReturnType<typeof setTimeout> | null = null
/** The hold under way's end: what its timer runs, or a let-go that came once its time was up (cancelSmashHold). */
let finish: (() => void) | null = null

/**
 * Start holding at a block; a hold already under way goes on. `done` runs when it completes; the swing starts then,
 * unless `done` returns false (it asks first, and starts the swing itself with `startSwing`).
 */
export function startSmashHold(target: readonly [number, number, number], ms: number, bare: boolean, done: (target: readonly [number, number, number], bare: boolean) => boolean | void, now: number = performance.now()): void {
  if (useSmashHold.getState().since !== null) return
  useSmashHold.setState({ since: now, ms, target, bare })
  const end = (): void => {
    if (finish !== end) return
    finish = null
    if (timer !== null) { clearTimeout(timer); timer = null }
    // The hold ends and the swing begins in one change, so the hammer's clock never reads it as a let-go (hammerClock.ts).
    let swing = true
    try { swing = done(target, bare) !== false } finally {
      useSmashHold.setState(swing ? { since: null, swingAt: performance.now() } : { since: null })
    }
  }
  finish = end
  timer = setTimeout(end, ms)
}

/** The swing begins now: the held Compiler's swing and its comet trail. */
export function startSwing(now: number = performance.now()): void {
  useSmashHold.setState({ swingAt: now })
}

/**
 * Whether a let-go at `at` (its event's time, on performance.now's clock) came once the hold under way was complete.
 * A busy page can hear a finger lift or F come up before the hold's own timer, though the bar was full when it
 * happened (owner, 2026-12-27: the Compiler "kinda just flips sideways" at the end of the hold): that let-go completes
 * the hold. A time on another clock (a test's Date-based event time) says nothing, and is no completion.
 */
export function heldToEnd(at: number | undefined, now: number = performance.now()): boolean {
  const h = useSmashHold.getState()
  if (h.since === null || at === undefined || !Number.isFinite(at) || at < 0 || at > now + 1000) return false
  return at >= h.since + h.ms
}

/**
 * Let go before the end: the bar empties and nothing is smashed. `at`, the let-go's own time (a key-up's or a lift's
 * event time): one at or past the hold's end completes it instead, as its timer would have (heldToEnd).
 */
export function cancelSmashHold(at?: number): void {
  if (finish && heldToEnd(at)) { finish(); return }
  if (timer !== null) { clearTimeout(timer); timer = null }
  finish = null
  if (useSmashHold.getState().since !== null) useSmashHold.setState({ since: null, target: null })
}
