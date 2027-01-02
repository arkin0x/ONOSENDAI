/**
 * wellStep.ts - the placing cursor's steps on a gravity well's grid (`?wellbuild=1`): NUDGE's six arrows, the MOVE
 * card's and the keys, in the well face's own frame where the cursor is, never the world's X, Y and Z (owner,
 * 2026-12-31: "the nudge controls send the cursor off in unpredictable directions, and the whole thing seems to be
 * relative to a Y+ space that isn't relative to the well at all").
 *
 * | Arrow | Step |
 * |---|---|
 * | up, down | one layer out of the well, or in toward it (k + 1, k - 1), held inside the layers (a shard's down goes on under the ground to `lowest`: lib/wellGrid/shardPose.ts lowestSeat) |
 * | right, left | one cell along the face, the grid way nearest the camera's right as it lies on the face there |
 * | away, toward | one cell along the face, the grid way nearest the camera's forward as it lies on the face there (its up, looking straight down at the face) |
 *
 * Each step is chosen afresh at the cell it starts from, so a step over a seam or a corner goes on the next face the way
 * the camera sees it. Pure maths, the well's axes (the field's), nothing drawn, nothing sent.
 */

import type { AxisDirection } from '../space'
import type { MoveName } from '../moves'
import { neighbour, pointAt, type Cell, type Vec3, type WellGrid } from './wellGrid'

type V3 = [number, number, number]

/** The camera's way in the well's axes: forward (into the screen), right and up on the screen, unit vectors. */
export interface WellLook { forward: Vec3; right: Vec3; up: Vec3 }

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: Vec3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
const sub = (a: Vec3, b: Vec3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]

/** A cell's own frame: up (out of the well through its middle), and the unit ways +i and +j go along the face there. */
export function cellAxes(g: WellGrid, c: Cell): { up: V3; across: V3; down: V3 } {
  const w = c.k + 0.5
  const up = unit(pointAt(g, c.f, c.i + 0.5, c.j + 0.5, w))
  const flat = (v: V3): V3 => { const k = dot(v, up); return unit([v[0] - k * up[0], v[1] - k * up[1], v[2] - k * up[2]]) }
  const across = flat(sub(pointAt(g, c.f, c.i + 1, c.j + 0.5, w), pointAt(g, c.f, c.i, c.j + 0.5, w)))
  const down = flat(sub(pointAt(g, c.f, c.i + 0.5, c.j + 1, w), pointAt(g, c.f, c.i + 0.5, c.j, w)))
  return { up, across, down }
}

const cross = (a: Vec3, b: Vec3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/**
 * The camera's forward and right as they lie on the face at a cell: two unit ways along the face, square to each other.
 * Forward is the camera's forward on the face (its up on the face when it looks nearly straight at it); right is the
 * way square to that, turned as the camera's own right is turned from its forward and up. So the four arrows always go
 * four different ways, even in a VIEW that looks along a side face from beside the well, where the screen's right
 * points out of the well.
 */
export function faceFrame(up: Vec3, look: WellLook): { right: V3; forward: V3 } | null {
  const flat = (v: Vec3): V3 => { const k = dot(v, up); return [v[0] - k * up[0], v[1] - k * up[1], v[2] - k * up[2]] }
  const len = (v: Vec3): number => Math.hypot(v[0], v[1], v[2])
  let f = flat(look.forward)
  if (len(f) < 0.2) f = flat(look.up)
  if (len(f) < 1e-6) return null
  const forward = unit(f)
  // The camera's own turn: its right is hand x (forward x up).
  const hand = dot(cross(look.forward, look.up), look.right) < 0 ? -1 : 1
  const r = cross(forward, up)
  return { forward, right: unit([r[0] * hand, r[1] * hand, r[2] * hand]) }
}

/** The way along the face an arrow means at cell `c`: right or forward as the camera sees it (faceFrame), signed. */
function faceWay(g: WellGrid, c: Cell, move: 'left' | 'right' | 'away' | 'toward', look: WellLook): V3 | null {
  const fr = faceFrame(cellAxes(g, c).up, look)
  if (!fr) return null
  const s = move === 'left' || move === 'toward' ? -1 : 1
  const way = move === 'left' || move === 'right' ? fr.right : fr.forward
  return [way[0] * s, way[1] * s, way[2] * s]
}

/** One arrow's step from cell `c` (see the table above), into `out`; a step past the layers, or down past `lowest`, stays where it is. */
export function stepCell(g: WellGrid, c: Cell, move: MoveName, look: WellLook, out: Cell = { f: 0, i: 0, j: 0, k: 0 }, lowest = 0): Cell {
  out.f = c.f; out.i = c.i; out.j = c.j; out.k = c.k
  if (move === 'up') { out.k = Math.min(g.layers - 1, c.k + 1); return out }
  if (move === 'down') { out.k = Math.min(c.k, Math.max(Math.min(0, lowest), c.k - 1)); return out }
  const way = faceWay(g, c, move, look)
  if (!way) return out
  const { across, down } = cellAxes(g, c)
  const a = dot(way, across), b = dot(way, down)
  if (Math.abs(a) >= Math.abs(b)) neighbour(g, c, a > 0 ? 1 : -1, 0, out)
  else neighbour(g, c, 0, b > 0 ? 1 : -1, out)
  return out
}

/** A placing offset held over MAIN's cross, in steps: away (+) or toward, right (+) or left, up (+) or down. */
export interface WellOffset { away: number; right: number; up: number }

/** The cell `off` steps from `base` (up first, then right, then away), each step taken at the cell it starts from; down no lower than `lowest`. */
export function offsetCell(g: WellGrid, base: Cell, off: WellOffset, look: WellLook, lowest = 0): Cell {
  let c: Cell = { ...base, k: Math.max(Math.min(0, lowest), Math.min(g.layers - 1, base.k + off.up)) }
  for (const [n, plus, minus] of [[off.right, 'right', 'left'], [off.away, 'away', 'toward']] as const) {
    for (let s = 0; s < Math.abs(n); s++) c = stepCell(g, c, n > 0 ? plus : minus, look, undefined, lowest)
  }
  return c
}

/** Which arrow a screen step along `dir` is, read against the axes on screen (lib/moves.ts moveDirection), or null. */
export function moveNameOf(dir: AxisDirection, axes: { right: AxisDirection; up: AxisDirection; out: AxisDirection }): MoveName | null {
  const is = (d: AxisDirection): 1 | -1 | 0 => (d.axis !== dir.axis ? 0 : d.dir === dir.dir ? 1 : -1)
  const u = is(axes.up), r = is(axes.right), o = is(axes.out)
  if (u) return u > 0 ? 'up' : 'down'
  if (r) return r > 0 ? 'right' : 'left'
  if (o) return o > 0 ? 'toward' : 'away'
  return null
}
