/**
 * terrainGlide.ts: a TV TERRAIN avatar walks over the blocks between its tape
 * positions, never through them (the TERRAIN plan, step 4).
 *
 * WALK sends one movement action per straight run (store/useWalk.ts), so the
 * tape has where a run began and where it ended, not the steps between, and
 * an avatar glides in a straight line from one to the other (OtherAvatar,
 * lib/avatarLerp.ts). Across uneven ground that line cuts through a rise
 * and floats over a dip. On a TERRAIN shot the walker's glide follows the
 * ground instead: at each point of the line, the avatar is lifted or lowered
 * rest in the column under it, on the top of the blocks there (an open
 * cell over a solid one: a liquid is walked through, store/walkStep.ts), the
 * footing nearest the line within GLIDE_SNAP. A step up or down is
 * taken over GLIDE_STEP_SPAN either side of the column's edge, and the lift
 * eases (GLIDE_TAU), so a step reads as a step, not a jump.
 *
 * Only a walk on the ground: both ends of the move must be footings (as
 * they are where WALK leaves you), else the glide is the straight line
 * it always was, so a climb, a fall or a flight is never pulled to the
 * floor, and an avatar at rest is drawn exactly where the tape puts it.
 *
 * The blocks are the camera's: the 3 by 3 by 3 chunks round the avatar as of
 * tape time (store/useTvTerrain.ts tvTerrainVoxels), read through the same
 * voxel frame (lib/tv/terrainCamera.ts). The glide lands on a footing's
 * centre; OtherAvatar then stands the avatar on that footing's floor, as
 * every avatar stands (scene/useRestDrop.ts AvatarRest). Render space, up is render +Y, as
 * TV's camera has it. Per frame: a few dozen cell reads and nothing
 * allocated; the frame's BigInt sums run only on a move or a re-anchor.
 */

import { Vector3 } from 'three'
import { solid } from '../terrain/blocks'
import type { Position, ViewAxes } from '../space'
import { cellAt, moveHeading, newVoxelFrame, setVoxelFrame, type TvVoxels, type VoxelFrame } from './terrainCamera'

/** The furthest the ground lifts or lowers the walker off its straight line, blocks. */
export const GLIDE_SNAP = 2.5
/** How far either side of a column's edge a step up or down is taken, blocks. */
export const GLIDE_STEP_SPAN = 0.3
/** How quickly the lift settles, seconds. */
export const GLIDE_TAU = 0.06

/** 1 for every block id that holds a walker up (lib/terrain/blocks.ts solid: not open, not a liquid). */
const SOLID = ((): Uint8Array => {
  const t = new Uint8Array(256)
  for (let id = 0; id < 256; id++) t[id] = solid(id) ? 1 : 0
  return t
})()

/** Whether the cell holds a walker up; a cell not read yet does not. */
function holds(f: VoxelFrame, v: TvVoxels, i: number, j: number, k: number): boolean {
  const id = cellAt(f, v, i, j, k)
  return id > 0 && SOLID[id] === 1
}

/** Whether the cell is a footing, a place a walker rests in: open (or a liquid) over one that holds it up, both read. */
export function footingAt(f: VoxelFrame, v: TvVoxels, i: number, j: number, k: number): boolean {
  return cellAt(f, v, i, j, k) >= 0 && !holds(f, v, i, j, k) && holds(f, v, i, j - 1, k)
}

/**
 * Where a walker rests in the column under `(x, z)` (render, from the
 * avatar's cell's centre), the footing nearest the height `y` within
 * GLIDE_SNAP, into GLIDE[0] as that cell's centre height; NaN when there is
 * none (or no frame). Into a typed array, so nothing is boxed.
 */
export function footingHeight(f: VoxelFrame, v: TvVoxels, x: number, z: number, y: number): void {
  GLIDE[0] = NaN
  if (!f.ok) return
  const i = Math.round(x), k = Math.round(z)
  let best = GLIDE_SNAP + 1e-9
  const lo = Math.floor(y - GLIDE_SNAP), hi = Math.ceil(y + GLIDE_SNAP)
  for (let j = lo; j <= hi; j++) {
    const d = Math.abs(j - y)
    if (d < best && footingAt(f, v, i, j, k)) { best = d; GLIDE[0] = j }
  }
}

/** Where footingHeight leaves its answer. */
export const GLIDE = new Float64Array(1)

/** What a walker's glide rests on: its cell on tape and the one before, its plane, where its cell is drawn, the axes and the blocks. */
export interface GlideOn {
  position: Position
  from: Position | undefined
  plane: number
  centre: readonly [number, number, number]
  axes: ViewAxes
  voxels: TvVoxels
}

/**
 * One walker's ground-following glide on a TERRAIN shot. `on` is set as the
 * scene draws (store/useTv's avatar, TvLayer); `apply` is called each frame
 * (OtherAvatar) with the avatar's drawn point (render), straight-line glide
 * included, and moves it up or down onto the ground under it.
 */
export class GroundGlide {
  on: GlideOn | null = null
  /** The clock, ms: performance.now() unless a test sets it. */
  now: number | null = null
  /** The lift applied last frame, blocks (eased). */
  lift = 0
  private readonly vf = newVoxelFrame()
  private readonly dir = new Vector3(1, 0, 0)
  /** Whether this move is a walk on the ground (both ends footings). */
  private walking = false
  private key: { position: Position | null; from: Position | undefined; centre: readonly number[] | null; corner: TvVoxels['corner']; axes: ViewAxes | null } = { position: null, from: undefined, centre: null, corner: null, axes: null }
  private last = -1

  /** One frame: `p` the avatar's drawn point, moved in place onto the ground. */
  apply(p: Vector3): void {
    const on = this.on
    const now = this.now ?? performance.now()
    let want = 0
    if (on) this.frameFor(on.position, on.from, on.plane, on.centre, on.axes, on.voxels)
    else this.walking = false
    if (this.walking && on) {
      const v = on.voxels
      const f = this.vf
      const x = p.x - f.rc.x, y = p.y - f.rc.y, z = p.z - f.rc.z
      // The column's edge taken as a slope GLIDE_STEP_SPAN either side: the footings a little behind and a little ahead.
      const sx = this.dir.x * GLIDE_STEP_SPAN, sz = this.dir.z * GLIDE_STEP_SPAN
      footingHeight(f, v, x - sx, z - sz, y)
      const a = GLIDE[0]
      footingHeight(f, v, x + sx, z + sz, y)
      const b = GLIDE[0]
      const h = a === a && b === b ? (a + b) / 2 : a === a ? a : b === b ? b : y
      want = Math.max(-GLIDE_SNAP, Math.min(GLIDE_SNAP, h - y))
    }
    const dt = this.last < 0 ? 0 : Math.min(0.25, (now - this.last) / 1000)
    this.last = now
    this.lift += (want - this.lift) * (dt > 0 ? 1 - Math.exp(-dt / GLIDE_TAU) : 0)
    p.y += this.lift
  }

  /** The voxel frame and whether this move walks the ground, worked out again only when something it rests on changed. */
  private frameFor(position: Position, from: Position | undefined, plane: number, centre: readonly [number, number, number], axes: ViewAxes, v: TvVoxels): void {
    const k = this.key
    if (k.position === position && k.from === from && k.centre === centre && k.corner === v.corner && k.axes === axes) return
    k.position = position; k.from = from; k.centre = centre; k.corner = v.corner; k.axes = axes
    setVoxelFrame(this.vf, v, position, plane, centre, axes)
    this.walking = false
    if (!this.vf.ok || !from || !moveHeading(from, position, axes, this.dir)) return
    // The move's start, in render cells from its end (the avatar's cell).
    const basis = [axes.right, axes.up, axes.out]
    const d = [0, 0, 0]
    for (let n = 0; n < 3; n++) d[n] = Number(from[basis[n].axis] - position[basis[n].axis]) * basis[n].dir
    if (Math.max(Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2])) > 32) return
    this.walking = footingAt(this.vf, v, 0, 0, 0) && footingAt(this.vf, v, d[0], d[1], d[2])
  }
}
