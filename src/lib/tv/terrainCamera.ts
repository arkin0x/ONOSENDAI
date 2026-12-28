/**
 * terrainCamera.ts: how Cyberspace TV's camera follows an avatar through
 * TERRAIN's blocks (the owner, 2026-11-28, ruled A).
 *
 * A TERRAIN shot opens on a short establishing orbit that swings round to
 * behind the avatar (ESTABLISH_S), then rides over its shoulder: a chase
 * camera 1 to 6 blocks behind as space allows, a little above, turning
 * with the avatar's heading (its last move across the ground) and eased so
 * a turn reads as a turn. On a long run a stretch plays first person (the
 * look direction is not public, so the eye looks the way the avatar last
 * moved), only where the way ahead is open.
 *
 * "As space allows": the arm from the avatar's shoulder back to the camera
 * is cast through the blocks drawn (as of tape time) and stops short of the
 * first block that hides the view; it comes in fast and goes back out
 * slowly, as a spring arm does. What the arm cannot clear is left to the
 * ant-farm cutaway (terrain/terrainMaterial.ts, TV only): the blocks
 * between the camera and the avatar thin out in a cone round the line of
 * sight, never the ground under its feet, fading in when the view is hidden
 * and back out once it is clear (CutawayFade), so a wall the camera swings
 * past never pops.
 *
 * The blocks are read cell by cell along a ray (a voxel walk, as
 * lib/terrain/raycast.ts walks, here with nothing allocated per call) from a
 * frame worked out once per move: the avatar's cell in the 3 by 3 by 3
 * chunks drawn round it (store/useTvTerrain.ts tvTerrainVoxels) and where
 * that cell is drawn. A chunk not read yet counts as open.
 *
 * Pure, and in render space (up is render +Y, as TV's orbit has it). Per
 * frame: a few short rays and no allocation; the frame's BigInt sums run
 * only when the avatar steps into another cell or the scene re-anchors.
 */

import { Vector3 } from 'three'
import { EMPTY, clear } from '../terrain/blocks'
import { idx } from '../terrain/coords'
import type { Position, ViewAxes } from '../space'
import { idFraction, type Shot } from './director'

/** How long a TERRAIN shot's establishing orbit runs before the chase, seconds. */
export const ESTABLISH_S = 2.6
/** How far round it swings in that time, radians, ending behind the avatar. */
export const ESTABLISH_TURN = 1.3
/** The chase arm's length where space allows, blocks: out to CHASE_FAR as the chase starts, settling to CHASE_NEAR over the shot. */
export const CHASE_FAR = 6
export const CHASE_NEAR = 4.5
/** The shortest arm: closer than this the cutaway clears the view instead. */
export const CHASE_MIN = 1
/** How far above level the chase camera looks down, radians. */
export const CHASE_PITCH = 0.36
/** The point the chase looks at: this far above the avatar's centre (its shoulder), and the camera this far to its right, at the full arm. */
export const SHOULDER_UP = 0.45
export const SHOULDER_SIDE = 0.5
/** How far short of a block the arm stops, blocks. */
export const ARM_MARGIN = 0.3
/** The arm's easing, seconds: in fast (a wall behind), out slowly. */
export const ARM_IN_TAU = 0.12
export const ARM_OUT_TAU = 0.9
/** How quickly the chase turns to a new heading, seconds. */
export const TURN_TAU = 0.7

/** First person: on shots at least this long, about this share of them, for a stretch of these seconds. */
export const FIRST_MIN_SHOT_S = 24
export const FIRST_SHARE = 0.35
export const FIRST_S: readonly [number, number] = [6, 10]
/** The first-person eye: this far ahead of the avatar's centre and this far up, looking at a point FIRST_LOOK ahead. */
export const FIRST_AHEAD = 0.75
export const FIRST_UP = 0.2
export const FIRST_LOOK = 4
/** First person only while this many blocks ahead are open. */
export const FIRST_CLEAR = 3

/**
 * The cutaway's cone (blocks): its radius at the avatar, soft from
 * CUT_SOFT of it outward; the share of a cut face's pixels kept, so the
 * wall still reads as there; how far short of the avatar's centre it stops,
 * so nothing beyond it is cut; and how far below its centre the ground is
 * never cut (the avatar's cell spans half a block either way, the top of
 * the block under it half a block down).
 */
export { CUT_RADIUS, CUT_SOFT } from '../../terrain/tvCutCone'
export const CUT_KEEP = 0.15
export const CUT_END = 0.5
export const CUT_FLOOR = 0.45
/** The cutaway's fade, ms, in or out; and how long it holds after the view is clear. */
export const CUT_FADE_MS = 280
export const CUT_HOLD_MS = 450

/** How a TV TERRAIN shot is taken: 'chase' (an establishing orbit, then over the shoulder), or 'orbit' throughout. */
export type TerrainCameraMode = 'orbit' | 'chase'

export interface TerrainCamera {
  mode: TerrainCameraMode
  /** Whether it opens on the establishing orbit (not when it follows straight on from the shot before). */
  establish?: boolean
  /** A first-person stretch, seconds into the shot, or none. */
  firstPerson?: readonly [number, number] | null
}

/** What the camera is doing `elapsed` seconds into a TERRAIN shot. */
export type TerrainPhase = 'orbit' | 'establish' | 'chase' | 'first'

export function terrainPhase(cam: TerrainCamera, elapsed: number): TerrainPhase {
  if (cam.mode === 'orbit') return 'orbit'
  if (cam.establish && elapsed < ESTABLISH_S) return 'establish'
  const fp = cam.firstPerson
  if (fp && elapsed >= fp[0] && elapsed < fp[1]) return 'first'
  return 'chase'
}

/**
 * How a TERRAIN shot is taken: the chase, opening on the establishing orbit
 * unless it follows straight on, and on a long shot (about FIRST_SHARE of
 * them, by its id) a first-person stretch in its middle, clear of the
 * opening and of the hold at its end.
 */
export function terrainCameraFor(shot: Pick<Shot, 'id' | 'length'>, continues: boolean): TerrainCamera {
  let firstPerson: [number, number] | null = null
  if (shot.length >= FIRST_MIN_SHOT_S && idFraction(shot.id, 3) < FIRST_SHARE) {
    const from = Math.max(ESTABLISH_S + 4, shot.length * 0.4)
    const to = Math.min(from + FIRST_S[0] + idFraction(shot.id, 4) * (FIRST_S[1] - FIRST_S[0]), shot.length - 5)
    if (to - from >= 4) firstPerson = [from, to]
  }
  return { mode: 'chase', establish: !continues, firstPerson }
}

/**
 * The blocks round a TERRAIN shot's avatar, for the camera: the 27 chunks
 * from `corner` (the lowest corner of the 3 by 3 by 3), each its blocks
 * (lib/terrain/coords.ts idx order), null for one with nothing in it, and
 * undefined for one not read yet. Index: cx + 3 cy + 9 cz.
 */
export interface TvVoxels {
  corner: { x: bigint; y: bigint; z: bigint; plane: number } | null
  cells: Array<Uint8Array | null | undefined>
}

/** 1 for every block id that hides what is behind it: anything solid or liquid but not seen through (an unknown id counts). */
const OPAQUE = ((): Uint8Array => {
  const t = new Uint8Array(256)
  for (let id = 0; id < 256; id++) t[id] = id !== EMPTY && !clear(id) ? 1 : 0
  return t
})()

/**
 * Where the avatar's cell is, for reading blocks along a ray in render
 * space: its render centre, its place in the 96 cube of drawn chunks on each
 * cyberspace axis, and which cyberspace axis (and which way) each render
 * axis runs along. `ok` false while there is no frame.
 */
export interface VoxelFrame {
  ok: boolean
  /** The avatar's cell's centre in the render frame. */
  rc: Vector3
  /** Its place in the 96 cube, cyberspace x, y, z. */
  base: Int32Array
  /** For render axis 0, 1, 2: the cyberspace axis (0 x, 1 y, 2 z) and its sign. */
  cs: Int8Array
  dir: Int8Array
}

export function newVoxelFrame(): VoxelFrame {
  return { ok: false, rc: new Vector3(), base: new Int32Array(3), cs: new Int8Array(3), dir: new Int8Array(3) }
}

const AXIS_INDEX = { x: 0, y: 1, z: 2 } as const

/**
 * Work out a voxel frame for the avatar's cell `cell` (a gibson), drawn at
 * render point `rc`, against the voxels' corner. Not ok when there is no
 * corner, another plane, or the cell is outside the 96 cube.
 */
export function setVoxelFrame(f: VoxelFrame, v: TvVoxels, cell: Position, plane: number, rc: readonly [number, number, number], axes: ViewAxes): VoxelFrame {
  const c = v.corner
  f.ok = false
  if (!c || c.plane !== plane) return f
  const bx = Number(cell.x - c.x), by = Number(cell.y - c.y), bz = Number(cell.z - c.z)
  if (bx < 0 || bx >= 96 || by < 0 || by >= 96 || bz < 0 || bz >= 96) return f
  f.base[0] = bx; f.base[1] = by; f.base[2] = bz
  const basis = [axes.right, axes.up, axes.out]
  for (let i = 0; i < 3; i++) { f.cs[i] = AXIS_INDEX[basis[i].axis]; f.dir[i] = basis[i].dir }
  f.rc.set(rc[0], rc[1], rc[2])
  f.ok = true
  return f
}

/** Whether the cell `(i, j, k)` render cells from the avatar's hides the view. Outside the drawn chunks, or in one not read, it is open. */
export function opaqueAt(f: VoxelFrame, v: TvVoxels, i: number, j: number, k: number): boolean {
  const id = cellAt(f, v, i, j, k)
  return id > 0 && OPAQUE[id] === 1
}

/**
 * The block in the cell `(i, j, k)` render cells from the avatar's: its id
 * (0 for open space, a chunk with nothing in it included), or -1 outside the
 * drawn chunks or in one not read yet. A small integer, so nothing is boxed.
 */
export function cellAt(f: VoxelFrame, v: TvVoxels, i: number, j: number, k: number): number {
  let lx = f.base[0], ly = f.base[1], lz = f.base[2]
  // Each render axis's step on its own cyberspace axis (inline: no closure made per call).
  for (let a = 0; a < 3; a++) {
    const d = f.dir[a] * (a === 0 ? i : a === 1 ? j : k)
    const cs = f.cs[a]
    if (cs === 0) lx += d
    else if (cs === 1) ly += d
    else lz += d
  }
  if (lx < 0 || lx >= 96 || ly < 0 || ly >= 96 || lz < 0 || lz >= 96) return -1
  const blocks = v.cells[(lx >> 5) + 3 * (ly >> 5) + 9 * (lz >> 5)]
  if (blocks === undefined) return -1
  if (blocks === null) return 0
  return blocks[idx(lx & 31, ly & 31, lz & 31)]
}

/**
 * A ray's question and answer, in one typed array: its origin (RAY_O, 3),
 * its unit direction (RAY_D, 3), the furthest it looks (RAY_MAX), and how
 * far it went (RAY_HIT). A double passed to or returned from a function V8
 * does not inline is boxed (about 11 bytes a ray, measured), so the
 * per-frame callers hand numbers over here and nothing is allocated.
 */
export const RAY = new Float64Array(8)
export const RAY_O = 0
export const RAY_D = 3
export const RAY_MAX = 6
export const RAY_HIT = 7

/** cast, for a caller with the numbers in hand (tests): the distance the ray went. */
export function march(f: VoxelFrame, v: TvVoxels, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number {
  RAY[0] = ox; RAY[1] = oy; RAY[2] = oz; RAY[3] = dx; RAY[4] = dy; RAY[5] = dz; RAY[RAY_MAX] = max
  cast(f, v)
  return RAY[RAY_HIT]
}

/**
 * How far the ray in RAY goes, in blocks, from its origin (render, from the
 * avatar's cell's centre) along its unit direction before it enters a cell
 * that hides the view, into RAY[RAY_HIT]: RAY_MAX when nothing does within
 * it, 0 when it starts in one. A voxel walk (Amanatides and Woo); nothing
 * allocated.
 */
export function cast(f: VoxelFrame, v: TvVoxels): void {
  const max = RAY[RAY_MAX]
  if (!f.ok) { RAY[RAY_HIT] = max; return }
  const dx = RAY[3], dy = RAY[4], dz = RAY[5]
  // Shifted half a block, so a cell is [n, n + 1) and its index a floor.
  const px = RAY[0] + 0.5, py = RAY[1] + 0.5, pz = RAY[2] + 0.5
  let cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz)
  if (opaqueAt(f, v, cx, cy, cz)) { RAY[RAY_HIT] = 0; return }
  const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0, sy = dy > 0 ? 1 : dy < 0 ? -1 : 0, sz = dz > 0 ? 1 : dz < 0 ? -1 : 0
  let tx = dx > 0 ? (cx + 1 - px) / dx : dx < 0 ? (px - cx) / -dx : Infinity
  let ty = dy > 0 ? (cy + 1 - py) / dy : dy < 0 ? (py - cy) / -dy : Infinity
  let tz = dz > 0 ? (cz + 1 - pz) / dz : dz < 0 ? (pz - cz) / -dz : Infinity
  const ex = dx !== 0 ? 1 / Math.abs(dx) : Infinity, ey = dy !== 0 ? 1 / Math.abs(dy) : Infinity, ez = dz !== 0 ? 1 / Math.abs(dz) : Infinity
  const steps = Math.ceil(3 * max) + 3
  for (let n = 0; n < steps; n++) {
    let t: number
    if (tx < ty && tx < tz) { t = tx; cx += sx; tx += ex }
    else if (ty < tz) { t = ty; cy += sy; ty += ey }
    else { t = tz; cz += sz; tz += ez }
    if (t > max) { RAY[RAY_HIT] = max; return }
    if (opaqueAt(f, v, cx, cy, cz)) { RAY[RAY_HIT] = t; return }
  }
  RAY[RAY_HIT] = max
}

/** Aim RAY from `o` along the unit `d`, out to RAY_MAX (set by the caller). */
function aim(o: Vector3, d: Vector3): void {
  RAY[0] = o.x; RAY[1] = o.y; RAY[2] = o.z; RAY[3] = d.x; RAY[4] = d.y; RAY[5] = d.z
}

/**
 * The chase arm's length, into RAY[RAY_HIT]: from the look point `o`
 * (render, from the avatar's cell's centre) back along the unit `dir`
 * toward where the camera wants to be, RAY[RAY_MAX] blocks (set by the
 * caller), stopping ARM_MARGIN short of the first block in the way; never
 * past what it wants, never under CHASE_MIN (closer than that the cutaway
 * clears the view).
 */
export function armInto(f: VoxelFrame, v: TvVoxels, o: Vector3, dir: Vector3): void {
  const want = RAY[RAY_MAX]
  aim(o, dir)
  RAY[RAY_MAX] = want + ARM_MARGIN
  cast(f, v)
  RAY[RAY_HIT] = Math.max(CHASE_MIN, Math.min(want, RAY[RAY_HIT] - ARM_MARGIN))
}

/** armInto, for a caller with the numbers in hand (tests). */
export function armLength(f: VoxelFrame, v: TvVoxels, o: Vector3, dir: Vector3, want: number): number {
  RAY[RAY_MAX] = want
  armInto(f, v, o, dir)
  return RAY[RAY_HIT]
}

/**
 * Whether blocks hide the avatar from the eye: rays from its centre, its
 * head and either side of it (`a`, render, from its cell's centre) to the
 * eye `e` (likewise), any of them stopped short. Plain arithmetic into RAY,
 * so nothing is boxed however much of it V8 inlines.
 */
export function sightBlocked(f: VoxelFrame, v: TvVoxels, a: Vector3, e: Vector3): boolean {
  if (!f.ok) return false
  // Across the line of sight, level, 0.3 of a block.
  let sx = e.z - a.z, sz = a.x - e.x
  const sl = Math.sqrt(sx * sx + sz * sz)
  if (sl < 1e-4) { sx = 0.3; sz = 0 } else { sx *= 0.3 / sl; sz *= 0.3 / sl }
  for (let n = 0; n < 4; n++) {
    const fx = a.x + (n === 2 ? sx : n === 3 ? -sx : 0)
    const fy = a.y + (n === 1 ? 0.35 : 0)
    const fz = a.z + (n === 2 ? sz : n === 3 ? -sz : 0)
    const dx = e.x - fx, dy = e.y - fy, dz = e.z - fz
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (len < 1e-6) continue
    RAY[0] = fx; RAY[1] = fy; RAY[2] = fz
    RAY[3] = dx / len; RAY[4] = dy / len; RAY[5] = dz / len
    RAY[RAY_MAX] = len
    cast(f, v)
    if (RAY[RAY_HIT] < len - 0.05) return true
  }
  return false
}

/**
 * The avatar's heading across the ground from a move (`from` to `to`), in
 * render space, level (render +Y dropped), into `out`; false when the move
 * has no level part (a climb or a fall straight up or down), leaving `out`.
 */
export function moveHeading(fromCell: Position, to: Position, axes: ViewAxes, out: Vector3): boolean {
  const basis = [axes.right, axes.up, axes.out]
  const d = [0, 0, 0]
  for (let i = 0; i < 3; i++) d[i] = Number(to[basis[i].axis] - fromCell[basis[i].axis]) * basis[i].dir
  const len = Math.hypot(d[0], d[2])
  if (!(len > 0)) return false
  out.set(d[0] / len, 0, d[2] / len)
  return true
}

/** The chase camera's direction from the look point for a heading (unit, level), into `out`: behind it, CHASE_PITCH up. */
export function chaseDirection(heading: Vector3, out: Vector3): Vector3 {
  // The heading is level and unit, so this is unit already.
  // Fields written by hand: a number passed to a call V8 does not inline is boxed.
  out.x = -heading.x * COS_PITCH; out.y = SIN_PITCH; out.z = -heading.z * COS_PITCH
  return out
}
const COS_PITCH = Math.cos(CHASE_PITCH)
const SIN_PITCH = Math.sin(CHASE_PITCH)

/**
 * Turn the unit `look` toward the unit `want` by the share `k` of the angle
 * between them, about the axis across both (about render +Y, as near as is
 * square to `look`, when they are opposite, so an about-face swings round
 * rather than through the subject). Plain arithmetic (Rodrigues' rotation),
 * so nothing is boxed.
 */
export function turnToward(look: Vector3, want: Vector3, k: number): Vector3 {
  TURN[0] = k
  return turnBy(look, want)
}

/** The share turnBy turns by: set before calling (a number passed to a call is boxed). */
export const TURN = new Float64Array(1)

/** turnToward by the share in TURN[0], for the per-frame caller. */
export function turnBy(look: Vector3, want: Vector3): Vector3 {
  const k = TURN[0]
  const lx = look.x, ly = look.y, lz = look.z
  const dot = Math.min(1, Math.max(-1, lx * want.x + ly * want.y + lz * want.z))
  const angle = Math.acos(dot)
  if (angle < 1e-5 || k >= 1) return look.copy(want)
  let ax = ly * want.z - lz * want.y, ay = lz * want.x - lx * want.z, az = lx * want.y - ly * want.x
  let al = Math.sqrt(ax * ax + ay * ay + az * az)
  if (al < 1e-5) {
    // Opposite: render +Y less its share along look (render +X if look is near vertical).
    if (Math.abs(ly) < 0.99) { ax = -lx * ly; ay = 1 - ly * ly; az = -lz * ly } else { ax = 1 - lx * lx; ay = -ly * lx; az = -lz * lx }
    al = Math.sqrt(ax * ax + ay * ay + az * az)
  }
  ax /= al; ay /= al; az /= al
  const th = angle * k
  const c = Math.cos(th), s = Math.sin(th)
  const ad = (ax * lx + ay * ly + az * lz) * (1 - c)
  const nx = lx * c + (ay * lz - az * ly) * s + ax * ad
  const ny = ly * c + (az * lx - ax * lz) * s + ay * ad
  const nz = lz * c + (ax * ly - ay * lx) * s + az * ad
  const n = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
  look.x = nx / n; look.y = ny / n; look.z = nz / n
  return look
}

/** The orbit's angle about render +Y for a direction (as framingDirection's theta: x = sin, z = cos). */
export function azimuthOf(dir: Vector3): number {
  return Math.atan2(dir.x, dir.z)
}

/**
 * The cutaway's level, 0 (none) to 1: toward 1 while the view is hidden,
 * back to 0 once it has been clear for CUT_HOLD_MS, at a whole swing per
 * CUT_FADE_MS, so a wall grazed on and off does not flicker.
 */
export class CutawayFade {
  level = 0
  private clearSince = -Infinity

  /** One frame at `clock` (now, ms; dt, seconds: read off an object, so no number is boxed). */
  step(blocked: boolean, clock: { now: number; dt: number }): void {
    const now = clock.now
    // Infinity: hidden now; -Infinity: clear since before it began.
    if (blocked) this.clearSince = Infinity
    else if (this.clearSince === Infinity) this.clearSince = now
    const goal = blocked || now - this.clearSince < CUT_HOLD_MS ? 1 : 0
    const s = (clock.dt * 1000) / CUT_FADE_MS
    this.level = goal > this.level ? Math.min(goal, this.level + s) : Math.max(goal, this.level - s)
  }

  /** Off at once (a cut). */
  reset(): void {
    this.level = 0
    this.clearSince = -Infinity
  }
}
