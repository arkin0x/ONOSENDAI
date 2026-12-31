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
import { walkFacing, walkFallUp } from '../lib/walkEye'
import { wellNudgeHook } from './wellNudgeHook'

/**
 * Whether a cell may take MAIN's placement: the crosshair's own checks (store/mainPlace.ts registers them: never a cell
 * your body takes, never a solid block). Every cell is allowed until it registers (it does before any aim is set).
 */
let allowed: (at: Position) => boolean = () => true

/** MAIN's checks for a stepped cell (store/mainPlace.ts). */
export function setStepGuard(fn: (at: Position) => boolean): void {
  allowed = fn
}

/**
 * MAIN's aim from the cross, in gibsons along your level frame: farther (+) along where you face, right (+), up (+)
 * against gravity. Level whatever the pitch, and turned with you continuously (review: the screen's snapped axes
 * swapped at 45 degrees, and "farther" went into the floor looking down).
 */
const offset = { away: 0, right: 0, up: 0 }

/** The farthest the offset goes, in steps: far past any reach, and a bound on aimFrom's pull back (review). */
const MAX_OFFSET = 64

/** The cross aimFrom last followed: a step starts from the aim shown there (review: a pulled-back aim ate presses). */
let lastCross: Position | null = null

/**
 * The sign that makes up × right your level heading: read from each frame with a level heading, kept for a look straight
 * down or up, where the heading is gone but the right still holds (review: no jump to screen axes). Cyberspace's axes
 * are left-handed as WALK reads them (facing +z, right +x, up +y), so -1 before any frame is read.
 */
let handed = -1

/**
 * A placed point MAIN's aim is to stand on exactly, brought from VIEW by the placing cards' GO/VIEW toggle
 * (store/placeToggle.ts; owner, 2026-12-11: "the object did not stay where it was when going from VIEW to GO mode").
 * The aim stays on it, refused cell or not, until you turn (`anchorLook`, the level frame it was first seen from) or an
 * arrow steps it: every cross till then only sets the offset to it, so a cross still settling (the ground loading under
 * the ray, the zoom coming back) never moves it. From the turn on it follows the look at that offset.
 */
let anchor: Position | null = null
let anchorLook: { away: Vec; right: Vec } | null = null

/** Whether MAIN's aim stands off the cross, where steps put it. */
export function aimHeld(): boolean {
  return offset.away !== 0 || offset.right !== 0 || offset.up !== 0
}

/** MAIN's aim on the cross again: the cards came up, or closed. */
export function releaseAim(): void {
  offset.away = 0
  offset.right = 0
  offset.up = 0
  lastCross = null
  anchor = null
  anchorLook = null
}

/** MAIN's aim to stand on `at` exactly until you turn or an arrow steps it (see `anchor`). */
export function holdAimAt(at: Position): void {
  anchor = { ...at }
  anchorLook = null
}

/** Whether two unit vectors differ by more than a hair (a turn, not a float's noise). */
function turned(a: Vec, b: Vec): boolean {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) > 1e-3
}

type Vec = { x: number; y: number; z: number }

/**
 * Your level frame now, in cyberspace axes: `up` against gravity (lib/walkEye.ts walkFallUp), `away` where WALK's camera
 * faces with its pitch taken out, `right` its right, all unit vectors. Outside WALK, or looking straight up or down (no
 * level heading), the screen's own axes.
 */
function levelFrame(s: ReturnType<typeof useCyberspace.getState>): { away: Vec; right: Vec; up: Vec } {
  const unit = (d: AxisDirection): Vec => { const v = { x: 0, y: 0, z: 0 }; v[d.axis] = d.dir; return v }
  const up = { x: 0, y: 0, z: 0 }
  up[walkFallUp.axis] = walkFallUp.dir
  if (walkFacing.valid) {
    const level = (v: Vec): Vec | null => {
      const k = v.x * up.x + v.y * up.y + v.z * up.z
      const w = { x: v.x - k * up.x, y: v.y - k * up.y, z: v.z - k * up.z }
      const n = Math.hypot(w.x, w.y, w.z)
      return n > 1e-3 ? { x: w.x / n, y: w.y / n, z: w.z / n } : null
    }
    const right = level(walkFacing.right)
    const crossed = right && { x: up.y * right.z - up.z * right.y, y: up.z * right.x - up.x * right.z, z: up.x * right.y - up.y * right.x }
    const away = level(walkFacing.forward)
    if (away && right && crossed) {
      handed = crossed.x * away.x + crossed.y * away.y + crossed.z * away.z < 0 ? -1 : 1
      return { away, right, up }
    }
    if (right && crossed) return { away: { x: handed * crossed.x, y: handed * crossed.y, z: handed * crossed.z }, right, up }
  }
  const axes = s.screenAxes ?? s.axes()
  return { away: unit(moveDirection(axes, 'away')), right: unit(moveDirection(axes, 'right')), up: unit(moveDirection(axes, 'up')) }
}

/** The offset times `k`, in whole cells of `step` from `at`, along `frame`. */
function offsetCell(at: Position, frame: { away: Vec; right: Vec; up: Vec }, k: number, step: bigint): Position {
  const next = { ...at }
  for (const axis of ['x', 'y', 'z'] as const) {
    const d = Math.round(k * (offset.away * frame.away[axis] + offset.right * frame.right[axis] + offset.up * frame.up[axis]))
    if (d !== 0) next[axis] = clampAxis(next[axis] + step * BigInt(d))
  }
  return next
}

/**
 * Where MAIN's aim stands with the cross at `at` (scene/TerrainLayer.tsx followAim, each frame): the cross itself, or
 * the cross with the offset steps set, along your level frame as it is now. Where that cell is refused (inside you, a
 * solid block), the nearest cell back toward the cross that is not: never a spot you are not looking toward.
 */
export function aimFrom(at: Position, s = useCyberspace.getState()): Position {
  lastCross = at
  const frame = levelFrame(s)
  const step = stepFor(moveStepOf(s))
  if (anchor && anchorLook && (turned(frame.away, anchorLook.away) || turned(frame.right, anchorLook.right))) {
    // You turned: the aim follows the look from here, at the offset the last cross before the turn set.
    anchor = null
    anchorLook = null
  }
  if (anchor) {
    // The offset that puts the aim on the anchor from this cross, in your level frame (unit vectors, so it reads back
    // whole), uncapped: the placement stays where it was, however far.
    const d = { x: Number(anchor.x - at.x), y: Number(anchor.y - at.y), z: Number(anchor.z - at.z) }
    const dot = (v: Vec): number => (d.x * v.x + d.y * v.y + d.z * v.z) / Number(step)
    offset.away = dot(frame.away)
    offset.right = dot(frame.right)
    offset.up = dot(frame.up)
    anchorLook ??= { away: { ...frame.away }, right: { ...frame.right } }
    return anchor
  }
  if (!aimHeld()) return at
  const n = Math.max(1, Math.ceil(Math.hypot(offset.away, offset.right, offset.up)))
  for (let i = n; i > 0; i--) {
    const next = offsetCell(at, frame, i / n, step)
    if (allowed(next)) return next
  }
  return at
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
  // On a gravity well (`?wellbuild=1`) its own steps, which stay on the well's grid (store/wellNudgeHook.ts).
  if (wellNudgeHook.takes?.()) return true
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
  // On a gravity well (`?wellbuild=1`): the well face's own step, held over the cross (store/wellNudgeHook.ts).
  if (wellNudgeHook.step?.(dir, null) === true) return
  const next = nextAim(aim, dir, moveStepOf(s))
  if (next === null) return
  anchor = null
  anchorLook = null
  // Counted in your level frame, so the look carries it round (aimFrom): from the aim as shown (pulled back toward the
  // cross or not), the step, as that frame reads it now.
  const frame = levelFrame(s)
  const step = stepFor(moveStepOf(s))
  const d = { x: 0, y: 0, z: 0 }
  if (lastCross) for (const axis of ['x', 'y', 'z'] as const) d[axis] = Number((aim[axis] - lastCross[axis]) / step)
  d[dir.axis] += dir.dir
  const dot = (v: Vec): number => d.x * v.x + d.y * v.y + d.z * v.z
  const o = { away: dot(frame.away), right: dot(frame.right), up: dot(frame.up) }
  if (!lastCross) { o.away += offset.away; o.right += offset.right; o.up += offset.up }
  const len = Math.hypot(o.away, o.right, o.up)
  // The whole offset capped, whichever way it was counted.
  const k = len > MAX_OFFSET ? MAX_OFFSET / len : 1
  offset.away = o.away * k
  offset.right = o.right * k
  offset.up = o.up * k
  useCyberspace.setState({ placeAim: next })
}

/** One of the six arrows (FAR, NEAR, up, down, left, right as the screen shows them): the build cursor one step that way. */
export function stepCursor(name: MoveName): void {
  const s = useCyberspace.getState()
  stepBuildCursor(moveDirection(s.screenAxes ?? s.axes(), name))
}
