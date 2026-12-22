/**
 * walkKeys.ts: WALK's keyboard, first-person-shooter style (arkinox,
 * 2026-10-13).
 *
 * In WALK the camera is your eye, so the keys are the ones every first
 * person game has taught: W forward, S back, A and D sideways, with the
 * vertical on two pairs, Space and C as games have it, and R and F, which
 * sit above and below the left hand's home row. HOP and VIEW keep their own
 * keys (W up, S down, R far, F near, Space commit); this map is only read
 * while walking.
 *
 * | Key | Step | On a phone |
 * |---|---|---|
 * | W | forward | the stick pushed up (hud/WalkStick.tsx) |
 * | S | back | the stick pushed down |
 * | A / D | left / right | the stick pushed left or right |
 * | Space | up one cell, the view's up | JUMP (hud/TouchControls.tsx walkPad) |
 * | C | down one cell, the view's down; a quick double press switches gravity past the tour | DOWN |
 * | F / R | down / up one cell as C and Space, on the teaching list only, and F not on its TERRAIN steps, where it is SMASH (terrain/TerrainView.tsx); past the tour F is SMASH and R nothing (owner, 2026-12-15: "F should be smash. C should be down. R - unmapped."; hooks/useKeyboard.ts walkStep) | (none) |
 * | W or S with A or D held | 45 degrees to that side of the way you face | the stick pushed on a diagonal (the nearest of 8 ways, lib/walkStick.ts) |
 * | Shift held | run (store/walkHold.ts runHeld; owner, 2026-12-01), with any of the above | the stick pushed to its edge (lib/walkStick.ts STICK_RUN_FROM) |
 *
 * Forward and back go the way you face, snapped to 8 directions: a diagonal
 * when the facing is 22.5 to 45 degrees off the nearest axis, one step on
 * both axes, and a slide along a wall you are angled into
 * (lib/walkSlide.ts); A and D go along the facing's right the same way. The
 * stick does the same. A held key walks from the press on, its own
 * repeats ignored (store/walkHold.ts, walkHeldDir below).
 *
 * Under GRAVITY (store/useWalk.ts) up is a jump and down does nothing; Z,
 * answered by the keyboard itself, turns gravity on and off.
 *
 * Space and C, R and F, and the pad's JUMP and DOWN, always go up and down
 * as you see the world (arkinox, 2026-11-24: "in walk and terrain modes,
 * jump (space) should always go up relative to the view, and down (c)
 * should always go down"; owner, 2026-12-11: "R and F should do screen-UP
 * and screen-DOWN just like Space and C (respectively) in both modes, Go
 * and View", where R and F had stayed relative to where you look, like
 * WASD). The view's up is the compass view's up (store/useCyberspace.ts
 * `view`), snapped to the grid: the up gravity goes by (lib/walkDown.ts),
 * never tipped by LOOK. Under GRAVITY both pairs are the jump and Down they
 * always were, so nothing changes there (see verticalAlong).
 *
 * There is no Ctrl: Ctrl+W closes the browser tab and no page can prevent
 * it, so "down, then forward" would cost the tab.
 */

import { moveDirection, type MoveName } from './moves'
import { upOf } from './walkDown'
import type { AxisDirection, ViewAxes } from './space'

/**
 * A held WALK direction (store/walkHold.ts): forward +1 or back -1, right +1
 * or left -1, up +1 or down -1. `view` marks a vertical from Space, C, R, F
 * or the pad's JUMP and DOWN, which go along the view's up; without it, a
 * vertical goes along the camera's own up (no key asks for that now).
 */
export interface HeldDir {
  fwd: -1 | 0 | 1
  strafe: -1 | 0 | 1
  vert: -1 | 0 | 1
  view?: boolean
}

/**
 * The one switch for what Space, C and the pad's JUMP and DOWN go along with
 * gravity off: true, the view's up (the up gravity uses, never tipped by
 * LOOK); false, the camera's own up, snapped, as R and F went before
 * 2026-12-11 (and every key before 2026-11-24).
 */
export const JUMP_FOLLOWS_VIEW = true

/** The keys whose vertical is the view's: Space and C, and R and F where they are up and down (the teaching list, less F on its TERRAIN steps). */
const VIEW_VERTICAL_KEYS: ReadonlySet<string> = new Set(['Space', 'KeyC', 'KeyR', 'KeyF'])

/** Whether the WALK key `code` moves along the view's up (Space, C, R, F) rather than the camera's (none now). */
export function viewVerticalKey(code: string): boolean {
  return VIEW_VERTICAL_KEYS.has(code)
}

/**
 * The axis direction a WALK up or down step goes with gravity off: along
 * the view's up (against `down`, the walk's gravity axis as the view sets
 * it, lib/walkDown.ts) for Space, C, R, F and the pad (`view`), or along
 * the camera's own snapped up (`axes`, the screen's axes) otherwise. Under
 * GRAVITY no up or down step is taken: the walk jumps against `down`.
 */
export function verticalAlong(name: 'up' | 'down', view: boolean, axes: ViewAxes, down: AxisDirection): AxisDirection {
  if (!(view && JUMP_FOLLOWS_VIEW)) return moveDirection(axes, name)
  return name === 'up' ? upOf(down) : { axis: down.axis, dir: down.dir }
}

export const WALK_KEYS: Readonly<Record<string, MoveName>> = {
  KeyW: 'away',
  KeyS: 'toward',
  KeyA: 'left',
  KeyD: 'right',
  Space: 'up',
  KeyR: 'up',
  KeyC: 'down',
  KeyF: 'down',
}

/** The parts of a keydown the map reads. */
export interface WalkKeyEvent {
  code: string
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
}

/** The step a keydown asks for in WALK, or null when it is not a WALK key. */
export function walkMove(e: WalkKeyEvent): MoveName | null {
  // A modifier makes it something else, a browser shortcut; but Shift is the
  // run (owner, 2026-12-01), so Shift with a WALK key still walks it.
  if (e.ctrlKey || e.altKey || e.metaKey) return null
  return WALK_KEYS[e.code] ?? null
}

/**
 * The direction a WALK key holds (store/walkHold.ts), which combines with
 * the others held: W with D held is forward and right, whichever of the
 * two went down last; W with S, or A with D, cancel.
 */
export function walkHeldDir(move: MoveName, view = false): HeldDir {
  switch (move) {
    case 'away': return { fwd: 1, strafe: 0, vert: 0 }
    case 'toward': return { fwd: -1, strafe: 0, vert: 0 }
    case 'right': return { fwd: 0, strafe: 1, vert: 0 }
    case 'left': return { fwd: 0, strafe: -1, vert: 0 }
    case 'up': return view ? { fwd: 0, strafe: 0, vert: 1, view } : { fwd: 0, strafe: 0, vert: 1 }
    case 'down': return view ? { fwd: 0, strafe: 0, vert: -1, view } : { fwd: 0, strafe: 0, vert: -1 }
  }
}
