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
 *
 * The keyboard's F is the same DOWN past the tour (owner, 2026-12-12: "We
 * should make a rapid F-double-tap turn on gravity. While gravity is on, a
 * double tap turns it off again. While gravity is on, pressing F does
 * nothing."): gravity off it is pressDown, gravity on pressDownUnderGravity.
 * Since 2026-12-15 that keyboard DOWN is C (owner: "F should be smash. C
 * should be down."), and the double press went with it.
 *
 * Caught by Mossweave (owner, 2026-12-25; store/mossCaught.ts) the button
 * reads CAUGHT, and what would have turned gravity off lets go instead:
 * gravity stays on.
 */

import { shipDrive } from '../lib/ships/drive'
import { useWalk } from './useWalk'
import { mossLetGo } from './mossCaught'

/** How quick the second press of a double press is, from the first press. */
export const DOUBLE_PRESS_MS = 350

let lastDown = -Infinity
/** When a double press last turned gravity on: a GRAVITY press within DOUBLE_PRESS_MS of it is a stray third tap. */
let turnedOnAt = -Infinity

/** What DOWN's button is now: CAUGHT while Mossweave has you, GRAVITY while gravity is on, else DOWN. */
export function downFace(gravity: boolean, caught = false): 'caught' | 'gravity' | 'down' {
  return gravity ? (caught ? 'caught' : 'gravity') : 'down'
}

/**
 * DOWN pressed while gravity is off. 'gravity' when this press is the second
 * of a quick double press: gravity is turned on, and the press is not a step.
 * 'step' otherwise: the caller steps down as before.
 */
export function pressDown(now: number = performance.now()): 'gravity' | 'step' {
  // In a ship DOWN is the down thruster, tapped as fast as you like: never gravity's switch (lib/ships/drive.ts).
  if (shipDrive.seated) return 'step'
  const quick = now - lastDown <= DOUBLE_PRESS_MS
  if (quick) {
    lastDown = -Infinity
    turnedOnAt = now
    useWalk.getState().setGravity(true)
    return 'gravity'
  }
  lastDown = now
  return 'step'
}

/**
 * GRAVITY pressed (DOWN's face while gravity is on): gravity goes off, and a
 * press just after is a first press again. Not within DOUBLE_PRESS_MS of a
 * double press that turned it on (review of #1083): a quick descent's third
 * tap lands on GRAVITY and is ignored. False when ignored.
 */
export function pressGravityOff(now: number = performance.now()): boolean {
  if (now - turnedOnAt <= DOUBLE_PRESS_MS) return false
  lastDown = -Infinity
  // Caught by Mossweave the button reads CAUGHT, and the tap lets go: gravity stays on (owner, 2026-12-25).
  if (mossLetGo()) return true
  useWalk.getState().setGravity(false)
  return true
}

/**
 * F pressed while gravity is on (hooks/useKeyboard.ts walkKeyDown): true when
 * it is the second of a quick double press, and gravity has been turned off.
 * A single press does nothing. Not within DOUBLE_PRESS_MS of a double press
 * that turned gravity on: a quick third tap is ignored, as GRAVITY's is.
 */
export function pressDownUnderGravity(now: number = performance.now()): boolean {
  if (now - turnedOnAt <= DOUBLE_PRESS_MS) { lastDown = -Infinity; return false }
  if (now - lastDown <= DOUBLE_PRESS_MS) {
    lastDown = -Infinity
    // Caught by Mossweave, the double press lets go, as the tap on CAUGHT does.
    if (mossLetGo()) return true
    useWalk.getState().setGravity(false)
    return true
  }
  lastDown = now
  return false
}

/** Any other key of the pad pressed (JUMP): it breaks a double press, so DOWN, JUMP, DOWN is two steps, not gravity. */
export function otherPadPress(): void {
  lastDown = -Infinity
}

/** For the tests: forget the last presses. */
export function resetDownPresses(): void {
  lastDown = -Infinity
  turnedOnAt = -Infinity
}
