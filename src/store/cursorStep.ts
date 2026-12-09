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
 * follows the cross as you look round. A step of it by hand sets where it stands from the cross, in your own frame (so
 * many cells farther, to the right, up): the aim then follows the look at that offset, never snapping back to the cross
 * (owner, 2026-12-09: "when i look around the shard should not immediately snap back to near me but should maintain
 * its position relative to me and my look movement ... this allowed move to set a relative distance"). The offset lasts
 * until the cards close. Over MAIN a step goes only where the crosshair could aim: never into you, never into a solid
 * block (setStepGuard); a look that would put the offset aim there leaves it where it was.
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

/** MAIN's aim from the cross, in steps along your own frame: farther (+) or nearer, right (+) or left, up (+) or down. */
const offset = { away: 0, right: 0, up: 0 }

/** Whether MAIN's aim stands off the cross, where steps put it. */
export function aimHeld(): boolean {
  return offset.away !== 0 || offset.right !== 0 || offset.up !== 0
}

/** MAIN's aim on the cross again: the cards came up, or closed. */
export function releaseAim(): void {
  offset.away = 0
  offset.right = 0
  offset.up = 0
}

/** The three pairs of arrows, each as the name its plus side goes by. */
const PAIRS = [['away', 'toward', 'away'], ['right', 'left', 'right'], ['up', 'down', 'up']] as const

/** Which of the six arrows `dir` is on these axes, as its pair and sign, or null. */
function arrowOf(dir: AxisDirection, axes: ReturnType<typeof useCyberspace.getState>['screenAxes'] & object): { key: keyof typeof offset; sign: 1 | -1 } | null {
  for (const [plus, minus, key] of PAIRS) {
    const p = moveDirection(axes, plus)
    if (p.axis === dir.axis && p.dir === dir.dir) return { key, sign: 1 }
    const m = moveDirection(axes, minus)
    if (m.axis === dir.axis && m.dir === dir.dir) return { key, sign: -1 }
  }
  return null
}

/**
 * Where MAIN's aim stands with the cross at `at` (scene/TerrainLayer.tsx followAim, each frame): the cross itself, or
 * the cross with the offset steps put it at, along your frame as it is now. Null when that cell is one the crosshair
 * would refuse (inside you, a solid block): the aim stays where it was.
 */
export function aimFrom(at: Position, s = useCyberspace.getState()): Position | null {
  if (!aimHeld()) return at
  const axes = s.screenAxes ?? s.axes()
  const step = stepFor(moveStepOf(s))
  const next = { ...at }
  for (const [plus, , key] of PAIRS) {
    const n = offset[key]
    if (n === 0) continue
    const d = moveDirection(axes, plus)
    next[d.axis] = clampAxis(next[d.axis] + step * BigInt(n * d.dir))
  }
  return allowed(next) ? next : null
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
 * The build cursor one step along `dir`: MAIN's aim while the cards are up over MAIN (that far off the cross from now on), else
 * the cursor (useCyberspace moveCursor, which knows VIEW's fly and STEP). A step MAIN's checks refuse moves nothing,
 * and says nothing: the arrow is dimmed (hud/DeployBar.tsx).
 */
export function stepBuildCursor(dir: AxisDirection): void {
  const s = useCyberspace.getState()
  const aim = s.placeAim
  if (aim === null) { s.moveCursor(dir); return }
  const next = nextAim(aim, dir, moveStepOf(s))
  if (next === null) return
  // Counted in your own frame, so the look carries it round (aimFrom).
  const arrow = arrowOf(dir, s.screenAxes ?? s.axes())
  if (arrow) offset[arrow.key] += arrow.sign
  useCyberspace.setState({ placeAim: next })
}

/** One of the six arrows (FAR, NEAR, up, down, left, right as the screen shows them): the build cursor one step that way. */
export function stepCursor(name: MoveName): void {
  const s = useCyberspace.getState()
  stepBuildCursor(moveDirection(s.screenAxes ?? s.axes(), name))
}
