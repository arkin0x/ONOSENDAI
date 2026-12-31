/**
 * mossWalls.ts - Mossweave on walls and ceilings (owner, rulings of
 * 2026-12-25; plan part 3): the switch, and the turn of the view.
 *
 * What has you is a direction: the way the face you hit looks. Caught on a
 * wall or a ceiling, that face is under your feet: the view turns so its up
 * is the face's way out, and the walk's down follows the view as it always
 * has (lib/walkDown.ts), so stairs, falls and jumps are the walk's own along
 * the new down. Let go, the view turns back to the up it had.
 *
 * ON FOR EVERYONE (the owner, 2026-12-26, after playing it on a preview: "ship it"). It was a preview's alone, asked
 * for with `?mosswalls=1`. The switch is kept the other way round, to turn it off on one device if it ever must be:
 * a page opened with `?mosswalls=0` has Mossweave catch on floors only, as part 2, and that device remembers until it
 * is opened with `?mosswalls=1`.
 */

import { Quaternion, Vector3 } from 'three'
import type { AxisDirection } from '../space'
import { solid } from '../terrain/blocks'
import { MOSSWEAVE } from './materialRecipes'

const KEY = 'onosendai:mosswalls'

/**
 * The switch for a page opened at `search`, kept in `store`: on unless this device was told off. `?mosswalls=0` turns
 * it off and is remembered; `?mosswalls=1` forgets that. A '1' an earlier preview left in the store is on, as all are.
 */
export function mossWallsSwitch(search: string, store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): boolean {
  const asked = new URLSearchParams(search).get('mosswalls')
  if (asked === '0') store.setItem(KEY, '0')
  else if (asked === '1') store.removeItem(KEY)
  return store.getItem(KEY) !== '0'
}

function switchedHere(): boolean {
  try {
    if (typeof document === 'undefined') return true
    return mossWallsSwitch(location.search, localStorage)
  } catch { return true }
}
let on = switchedHere()

/** Whether Mossweave catches on walls and ceilings here: everywhere, unless this device was told off (`?mosswalls=0`). */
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

/**
 * The ways a Mossweave face can look and have a walker, its way out being the walker's up: the four walls, then a
 * ceiling. A floor is the up the view has of its own (cyberspace +Y), which turns nothing.
 */
const WAYS: readonly AxisDirection[] = [
  { axis: 'x', dir: 1 }, { axis: 'x', dir: -1 }, { axis: 'z', dir: 1 }, { axis: 'z', dir: -1 }, { axis: 'y', dir: -1 },
]

/** The block `dx, dy, dz` cells from a walker's own, along cyberspace x, y, z: its id, or -1 where it is not known. */
export type BlockNear = (dx: number, dy: number, dz: number) => number

/**
 * The Mossweave faces a walker standing in a cell could be on, by the way each looks (its way out, the walker's up),
 * for whoever sees only where walkers stand: Cyberspace TV (a walk's down is never published: store/mossCaught.ts).
 * Ground under the feet, cyberspace -Y, is a floor and turns nothing: none, as there are none where that block is not
 * known. Otherwise each Mossweave block beside the cell or over it is a wall or a ceiling that holds it there.
 */
export function mossFacesAt(block: BlockNear): AxisDirection[] {
  const under = block(0, -1, 0)
  if (under < 0 || solid(under)) return []
  const faces: AxisDirection[] = []
  for (const w of WAYS) {
    // The block a face looking `w` belongs to lies the other way from the walker.
    const o = -w.dir
    if (block(w.axis === 'x' ? o : 0, w.axis === 'y' ? o : 0, w.axis === 'z' ? o : 0) === MOSSWEAVE) faces.push(w)
  }
  return faces
}

/**
 * The Mossweave face a walker's move ends on, by the way it looks; null on the ground or off Mossweave. `to` reads the
 * blocks round where the move ended, `from` round where it began: a face under both ends first (a walk along a wall),
 * else the first under the end alone (onto it round a corner).
 */
export function mossFaceOfMove(to: BlockNear, from: BlockNear | null): AxisDirection | null {
  const end = mossFacesAt(to)
  if (end.length === 0) return null
  const start = from ? mossFacesAt(from) : []
  return end.find((f) => start.some((g) => g.axis === f.axis && g.dir === f.dir)) ?? end[0]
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

/** How much of the turn is left at `now`, 1 as it begins to 0 when it is over or none is on: the turn's own ease. */
export function viewTurnShare(now: number): number {
  if (!turning.on) return 0
  const t = (now - turning.at) / VIEW_TURN_MS
  if (!(t < 1)) return 0
  return t <= 0 ? 1 : 1 - t * t * (3 - 2 * t)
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
