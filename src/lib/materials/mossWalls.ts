/**
 * mossWalls.ts - Mossweave on walls and ceilings (owner, rulings of
 * 2026-12-25; plan part 3): the preview switch, and the turn of the view.
 *
 * What has you is a direction: the way the face you hit looks. Caught on a
 * wall or a ceiling, that face is under your feet: the view turns so its up
 * is the face's way out, and the walk's down follows the view as it always
 * has (lib/walkDown.ts), so stairs, falls and jumps are the walk's own along
 * the new down. Let go, the view turns back to the up it had.
 *
 * PREVIEW ONLY until the owner's phone test: off on production, whatever is
 * asked. A preview build or localhost opened with `?mosswalls=1` has it,
 * and that device remembers until `?mosswalls=0` (as lib/materials/released.ts
 * does for its own switch). Off, Mossweave catches on floors only, as part 2.
 */

import { Quaternion, Vector3 } from 'three'
import { previewHost } from '../blueprint/devGrant'
import type { AxisDirection } from '../space'

const KEY = 'onosendai:mosswalls'

function switchedHere(): boolean {
  try {
    if (!previewHost() || typeof document === 'undefined') return false
    const asked = new URLSearchParams(location.search).get('mosswalls')
    if (asked === '1') localStorage.setItem(KEY, '1')
    else if (asked === '0') localStorage.removeItem(KEY)
    return localStorage.getItem(KEY) === '1'
  } catch { return false }
}
let on = switchedHere()

/** Whether Mossweave catches on walls and ceilings here: a preview with the switch, never production. */
export const mossWallsOn = (): boolean => on

/** For tests and the pictures script: the switch, as if the page had been opened with it or without. */
export function setMossWallsForTest(v: boolean): void {
  on = v
}

/** A cyberspace axis direction as a vector in the scene's space (Z flips between the two: lib/space.ts flipHandedness). */
function render(d: AxisDirection): Vector3 {
  return new Vector3(d.axis === 'x' ? d.dir : 0, d.axis === 'y' ? d.dir : 0, d.axis === 'z' ? -d.dir : 0)
}

/**
 * `view` turned the short way so that the screen's up is `up`: a quarter turn about the axis across both (walking into a
 * wall, you end up looking along it, the way that was up), a half turn about the way the view faces when `up` is
 * straight opposite (a ceiling: you face the same way, upside down), and `view` itself when it is up already. Every
 * view the compass can reach stays one the compass can reach.
 */
export function viewWithUp(view: Quaternion, up: AxisDirection): Quaternion {
  const now = new Vector3(0, 1, 0).applyQuaternion(view)
  const want = render(up)
  const dot = now.dot(want)
  if (dot > 0.5) return view
  const turn = new Quaternion()
  if (dot < -0.5) turn.setFromAxisAngle(new Vector3(0, 0, -1).applyQuaternion(view).normalize(), Math.PI)
  else turn.setFromAxisAngle(now.cross(want).normalize(), Math.PI / 2)
  return turn.multiply(view).normalize()
}

/** How long the face you just left may not take you again, in ms; any other face takes you at once (the owner: face to face). */
export const LET_GO_REST_MS = 300

/** A face that held the walk this long ago or less, in ms, is one you are moving into now. */
export const PUSH_FRESH_MS = 300

/** How long a turn toward a face may take to land you on it, in ms, before it is given up and the view turned back. */
export const ARRIVE_MS = 1500

/** Caught on a wall or a ceiling, a drop of this many blocks or more lets go (ruling 4). */
export const LET_GO_DROP = 2

/** How long the view takes to turn onto a face, and back, in ms: half a second, eased in and out (the owner, of a quarter of a second on his phone: "might be too quick"). */
export const VIEW_TURN_MS = 500

/**
 * The turn still to show. A change of view redraws the world turned at once (the scene has no ease of its own), so the
 * camera is held back by what is left of the turn and let come round: `left` is that hold at `at`, a rotation in the
 * scene's space, and it eases to nothing over VIEW_TURN_MS. Display only: the walk, its down and the look never see it.
 */
const turning = { on: false, at: 0, left: new Quaternion(), begun: 0 }
const NONE = new Quaternion()
const shown = new Quaternion()
const inv = new Quaternion()

/** What is left of the turn at `now`, into `out`; null when there is none. Eased in and out. */
export function viewTurnLeft(now: number, out: Quaternion): Quaternion | null {
  if (!turning.on) return null
  const t = (now - turning.at) / VIEW_TURN_MS
  if (!(t < 1)) { turning.on = false; return null }
  const k = t <= 0 ? 0 : t * t * (3 - 2 * t)
  return out.copy(turning.left).slerp(NONE, k)
}

/**
 * The view went from `from` to `to` at `now`: the picture stays as it was this instant and comes round from there. A
 * turn already on its way is carried into the new one, so a let-go in the middle of a catch never jumps.
 */
export function beginViewTurn(from: Quaternion, to: Quaternion, now: number): void {
  const had = viewTurnLeft(now, shown)
  // A direction drawn at r under `from` is drawn at (to^-1 * from) r under `to`.
  turning.left.copy(inv.copy(to).invert()).multiply(from)
  if (had) turning.left.multiply(had)
  turning.left.normalize()
  turning.at = now
  turning.on = true
  turning.begun++
}

/** How many turns have begun: one the rig has not yet drawn a frame of has a camera that is not the new view's (scene/mossTurn.ts). */
export function viewTurnsBegun(): number {
  return turning.begun
}

/** No turn left to show (the walk ended, a test). */
export function endViewTurn(): void {
  turning.on = false
}
