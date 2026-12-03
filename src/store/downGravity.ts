/**
 * downGravity.ts - DOWN doubles as GRAVITY (owner, 2026-12-03: "while gravity
 * is on, DOWN does nothing today, so it shows GRAVITY and a tap turns gravity
 * off. While gravity is off it is DOWN again, and a quick double press turns
 * gravity on. One less button."). It replaces the separate GRAVITY button
 * over JUMP and DOWN on a touch screen (hud/TouchControls.tsx); Z still
 * switches gravity from a keyboard, as ever.
 *
 * Gravity on: the button says GRAVITY, lit, and a tap turns gravity off.
 * Gravity off: the button is DOWN, a press steps down as it always did, and a
 * second press within DOUBLE_PRESS_MS of the first turns gravity on instead
 * of stepping (the first press's step has been made; the second is not one).
 */

import { useWalk } from './useWalk'

/** How quick the second press of a double press is, from the first press. */
export const DOUBLE_PRESS_MS = 350

let lastDown = -Infinity

/** What DOWN's button is now: GRAVITY while gravity is on, else DOWN. */
export function downFace(gravity: boolean): 'gravity' | 'down' {
  return gravity ? 'gravity' : 'down'
}

/**
 * DOWN pressed while gravity is off. 'gravity' when this press is the second
 * of a quick double press: gravity is turned on, and the press is not a step.
 * 'step' otherwise: the caller steps down as before.
 */
export function pressDown(now: number = performance.now()): 'gravity' | 'step' {
  const quick = now - lastDown <= DOUBLE_PRESS_MS
  if (quick) {
    lastDown = -Infinity
    useWalk.getState().setGravity(true)
    return 'gravity'
  }
  lastDown = now
  return 'step'
}

/** GRAVITY pressed (DOWN's face while gravity is on): gravity goes off, and a press just after is a first press again. */
export function pressGravityOff(): void {
  lastDown = -Infinity
  useWalk.getState().setGravity(false)
}

/** For the tests: forget the last press. */
export function resetDownPresses(): void {
  lastDown = -Infinity
}
