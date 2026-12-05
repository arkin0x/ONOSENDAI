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
 * follows the cross as you look round; a step of it by hand holds it where it was put (aimHeld), so the next frame's
 * look does not take it back, until you look somewhere else (crossAt), line up something else, or the cards close.
 * Over MAIN a step goes only where the crosshair could aim: never into you, never into a solid block (setStepGuard).
 *
 * Light: the cyberspace store and pure helpers only, so the touch controls may import it.
 */

import { useCyberspace } from './useCyberspace'
import { moveDirection, type MoveName } from '../lib/moves'
import { clampAxis, stepFor, type AxisDirection, type Position } from '../lib/space'
import { moveStepOf } from '../lib/buildCursor'

/**
 * Whether a cell may take MAIN's placement: the crosshair's own checks (store/mainPlace.ts registers them: never a cell
 * your body takes, never a solid block). Every cell is allowed until it registers (it does before any aim is set).
 */
let allowed: (at: Position) => boolean = () => true

/** MAIN's checks for a stepped cell (store/mainPlace.ts). */
export function setStepGuard(fn: (at: Position) => boolean): void {
  allowed = fn
}

/** Whether MAIN's aim was stepped by hand: it no longer follows the cross, until the cross settles somewhere else. */
let held = false
/** The cell the cross was on when the hold began. */
let heldFrom: Position | null = null
/** Another cell the cross has stood on since (and from when), while held. */
let settling: { at: Position; since: number } | null = null

/** How long the cross must rest on another cell before the aim follows it again, in ms. */
export const CROSS_SETTLE_MS = 250

const same = (a: Position, b: Position): boolean => a.x === b.x && a.y === b.y && a.z === b.z

/** Whether MAIN's aim is held where a step put it. */
export function aimHeld(): boolean {
  return held
}

/** MAIN's aim follows the cross again: the cards came up, closed, or lined up something else (or AGAIN). */
export function releaseAim(): void {
  held = false
  heldFrom = null
  settling = null
}

/**
 * The cross now points at `at` (scene/TerrainLayer.tsx followAim, each frame): whether the aim should follow it. Always
 * when not held. While held, once the cross has rested on a cell other than the one it was on when the hold began for
 * CROSS_SETTLE_MS: you looked somewhere else, so the hold ends and the aim follows the look again (review of #1149: one
 * press froze the aim for the whole session).
 */
export function crossAt(at: Position, now: number): boolean {
  if (!held) return true
  if (heldFrom === null || same(at, heldFrom)) { settling = null; return false }
  if (settling === null || !same(settling.at, at)) { settling = { at: { ...at }, since: now }; return false }
  if (now - settling.since < CROSS_SETTLE_MS) return false
  releaseAim()
  return true
}

/**
 * Where one step along `dir` takes MAIN's aim (`aim`), or null when it cannot go: the edge of space, or a cell the
 * crosshair would refuse (inside you, a solid block).
 */
function nextAim(aim: Position, dir: AxisDirection, exp: number): Position | null {
  const next = { ...aim }
  next[dir.axis] = clampAxis(aim[dir.axis] + stepFor(exp) * BigInt(dir.dir))
  if (next[dir.axis] === aim[dir.axis]) return null
  return allowed(next) ? next : null
}

/** Whether a step along `dir` moves anything: always for VIEW's cursor (moveCursor knows its own edges); over MAIN, nextAim. */
export function canStepDir(dir: AxisDirection, s = useCyberspace.getState()): boolean {
  return s.placeAim === null || nextAim(s.placeAim, dir, moveStepOf(s)) !== null
}

/** Whether one of the six arrows moves anything now (the MOVE card dims one that cannot). */
export function canStepCursor(name: MoveName, s = useCyberspace.getState()): boolean {
  return canStepDir(moveDirection(s.screenAxes ?? s.axes(), name), s)
}

/**
 * The build cursor one step along `dir`: MAIN's aim while the cards are up over MAIN (held there from now on), else
 * the cursor (useCyberspace moveCursor, which knows VIEW's fly and STEP). A step MAIN's checks refuse moves nothing,
 * and says nothing: the arrow is dimmed (hud/DeployBar.tsx).
 */
export function stepBuildCursor(dir: AxisDirection): void {
  const s = useCyberspace.getState()
  const aim = s.placeAim
  if (aim === null) { s.moveCursor(dir); return }
  const next = nextAim(aim, dir, moveStepOf(s))
  if (next === null) return
  if (!held) { held = true; heldFrom = { ...aim }; settling = null }
  useCyberspace.setState({ placeAim: next })
}

/** One of the six arrows (FAR, NEAR, up, down, left, right as the screen shows them): the build cursor one step that way. */
export function stepCursor(name: MoveName): void {
  const s = useCyberspace.getState()
  stepBuildCursor(moveDirection(s.screenAxes ?? s.axes(), name))
}
