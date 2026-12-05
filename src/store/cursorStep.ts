/**
 * cursorStep.ts - one step of the cursor the pad's six arrows move, and of the placement under the placing cards
 * (owner, 2026-12-05: "the 'move' card should have all 6 degrees of movement like the nudge buttons. then we can get
 * rid of the NUDGE button altogether during hide").
 *
 * The pad (hud/TouchControls.tsx, NUDGE's arrows) and the placing cards' MOVE card (hud/DeployBar.tsx) both step
 * through stepCursor, so a press of the same arrow moves the same thing the same way from either. Each of the six
 * resolves against the axes on screen (lib/moves.ts moveDirection), as the keys do.
 *
 * What a step moves is the build cursor (lib/buildCursor.ts buildAt): VIEW's cursor, one STEP (useCyberspace
 * moveCursor); or, while the cards are up over MAIN (store/mainPlace.ts), the aim, one cell of MAIN's STEP. MAIN's aim
 * follows the cross as you look round; a step of it by hand holds it where it was put (aimHeld) until the cards close,
 * so the next frame's look does not take it back.
 *
 * Light: the cyberspace store and pure helpers only, so the touch controls may import it.
 */

import { useCyberspace } from './useCyberspace'
import { moveDirection, type MoveName } from '../lib/moves'
import { clampAxis, stepFor, type AxisDirection } from '../lib/space'
import { moveStepOf } from '../lib/buildCursor'

/** Whether MAIN's aim was stepped by hand since the cards came up: it no longer follows the cross. */
let held = false

/** Whether MAIN's aim is held where a step put it (store/mainPlace.ts aimFollows). */
export function aimHeld(): boolean {
  return held
}

/** MAIN's aim follows the cross again: the cards came up, or closed. */
export function releaseAim(): void {
  held = false
}

/**
 * The build cursor one step along `dir`: MAIN's aim while the cards are up over MAIN (held there from now on), else
 * the cursor (useCyberspace moveCursor, which knows VIEW's fly and STEP). Clamped at the edge of space, as the cursor is.
 */
export function stepBuildCursor(dir: AxisDirection): void {
  const s = useCyberspace.getState()
  const aim = s.placeAim
  if (aim === null) { s.moveCursor(dir); return }
  const next = { ...aim }
  next[dir.axis] = clampAxis(aim[dir.axis] + stepFor(moveStepOf(s)) * BigInt(dir.dir))
  held = true
  if (next[dir.axis] !== aim[dir.axis]) useCyberspace.setState({ placeAim: next })
}

/** One of the six arrows (FAR, NEAR, up, down, left, right as the screen shows them): the build cursor one step that way. */
export function stepCursor(name: MoveName): void {
  const s = useCyberspace.getState()
  stepBuildCursor(moveDirection(s.screenAxes ?? s.axes(), name))
}
