/**
 * terrainGlide.test.ts - a TV TERRAIN walker steps over the blocks between its
 * tape positions (lib/tv/terrainGlide.ts).
 *
 * - On flat ground the glide is the straight line it always was.
 * - Over a rise it steps up and back down; into a dip it steps down; over a
 *   wall a block high it climbs over, never through.
 * - A move that is not a walk on the ground (from the air, a climb), a chunk
 *   not read, or no TERRAIN shot: the straight line, untouched.
 * - At rest the avatar is exactly where the tape puts it.
 */

import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { GLIDE, GLIDE_SNAP, GroundGlide, footingAt, footingHeight } from '../terrainGlide'
import { newVoxelFrame, setVoxelFrame, type TvVoxels } from '../terrainCamera'
import { idx } from '../../terrain/coords'
import type { Position, ViewAxes } from '../../space'

const UP: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const CORNER = { x: 1000n * 32n, y: 2000n * 32n, z: 3000n * 32n, plane: 0 }
/** The avatar's cell (the move's end), in the middle chunk. */
const CELL: Position = { x: CORNER.x + 48n, y: CORNER.y + 48n, z: CORNER.z + 48n }
const at = (dx: number, dy = 0, dz = 0): Position => ({ x: CELL.x + BigInt(dx), y: CELL.y + BigInt(dy), z: CELL.z + BigInt(dz) })

function voxels(): TvVoxels {
  return { corner: CORNER, cells: Array.from({ length: 27 }, () => new Uint8Array(32768)) }
}
function put(v: TvVoxels, dx: number, dy: number, dz: number, id = 1): void {
  const lx = 48 + dx, ly = 48 + dy, lz = 48 + dz
  ;(v.cells[(lx >> 5) + 3 * (ly >> 5) + 9 * (lz >> 5)] as Uint8Array)[idx(lx & 31, ly & 31, lz & 31)] = id
}
/** Ground under the walk: rock up to (not including) height `h(dx)` in every column. */
function ground(v: TvVoxels, h: (dx: number) => number): void {
  for (let dx = -16; dx <= 16; dx++) for (let dz = -3; dz <= 3; dz++) for (let dy = -4; dy < h(dx); dy++) put(v, dx, dy, dz)
}

/**
 * A walk from `from` to CELL drawn at the origin, the straight glide's point
 * at share `t` of the way (0 at the start), settled: the lift applied.
 */
function liftAt(v: TvVoxels, from: Position, t: number, o: { on?: boolean } = {}): number {
  const g = new GroundGlide()
  const d = [Number(from.x - CELL.x), Number(from.y - CELL.y), Number(from.z - CELL.z)]
  g.on = o.on === false ? null : { position: CELL, from, plane: 0, centre: [0, 0, 0], axes: UP, voxels: v }
  const p = new Vector3()
  // Settled: a second of frames at the same point.
  for (let n = 0; n <= 60; n++) {
    g.now = n * 16
    p.set(d[0] * (1 - t), d[1] * (1 - t), d[2] * (1 - t))
    g.apply(p)
  }
  return p.y - d[1] * (1 - t)
}

describe('footings', () => {
  it('an open cell over a solid one, both read; a liquid is stood in, not on', () => {
    const v = voxels()
    ground(v, () => 0)
    const f = setVoxelFrame(newVoxelFrame(), v, CELL, 0, [0, 0, 0], UP)
    expect(footingAt(f, v, 0, 0, 0)).toBe(true)
    expect(footingAt(f, v, 0, 1, 0)).toBe(false)
    expect(footingAt(f, v, 0, -1, 0)).toBe(false)
    // Tidewater on the ground: the walker is in it, on the rock below.
    put(v, 2, 0, 0, 11)
    expect(footingAt(f, v, 2, 0, 0)).toBe(true)
    expect(footingAt(f, v, 2, 1, 0)).toBe(false)
    footingHeight(f, v, 0.2, 0, 0.4)
    expect(GLIDE[0]).toBe(0)
    v.cells.fill(undefined)
    footingHeight(f, v, 0, 0, 0)
    expect(Number.isNaN(GLIDE[0])).toBe(true)
  })
})

describe('the glide over the ground', () => {
  it('on flat ground it is the straight line', () => {
    const v = voxels()
    ground(v, () => 0)
    for (const t of [0, 0.3, 0.5, 0.9, 1]) expect(Math.abs(liftAt(v, at(-6), t))).toBeLessThan(1e-6)
  })

  it('over a rise it steps up a block in the middle and back down, the ends untouched', () => {
    const v = voxels()
    ground(v, (dx) => (dx >= -4 && dx <= -2 ? 1 : 0))
    expect(liftAt(v, at(-6), 0.5)).toBeCloseTo(1, 3)
    expect(Math.abs(liftAt(v, at(-6), 0))).toBeLessThan(1e-6)
    expect(Math.abs(liftAt(v, at(-6), 1))).toBeLessThan(1e-6)
  })

  it('a step is taken across the column edge, not as a jump', () => {
    const v = voxels()
    ground(v, (dx) => (dx >= -2 ? 0 : -1))
    // From the low side (-6, a block down) up onto the high side, where CELL is.
    const from = at(-6, -1)
    // The edge is at x -2.5: a little before it, half way up.
    const t = (-2.5 - -6) / 6
    const mid = liftAt(v, from, t)
    const straight = -1 * (1 - t)
    expect(mid + straight).toBeGreaterThan(-1)
    expect(mid + straight).toBeLessThan(0)
  })

  it('into a dip it steps down', () => {
    const v = voxels()
    ground(v, (dx) => (dx >= -4 && dx <= -2 ? -2 : 0))
    expect(liftAt(v, at(-6), 0.5)).toBeCloseTo(-2, 3)
  })

  it('over a wall a block high it climbs over, never through', () => {
    const v = voxels()
    ground(v, () => 0)
    for (let dz = -3; dz <= 3; dz++) put(v, -3, 0, dz)
    expect(liftAt(v, at(-6), 0.5)).toBeCloseTo(1, 3)
  })

  it('never more than GLIDE_SNAP off the line: a cliff is not climbed by the glide', () => {
    const v = voxels()
    ground(v, (dx) => (dx >= -4 && dx <= -2 ? 6 : 0))
    expect(Math.abs(liftAt(v, at(-6), 0.5))).toBeLessThanOrEqual(GLIDE_SNAP)
  })

  it('not a walk on the ground (from the air), no chunk read, or no TERRAIN shot: the straight line', () => {
    const v = voxels()
    ground(v, (dx) => (dx >= -4 && dx <= -2 ? 1 : 0))
    // From four blocks up: a fall, not a walk.
    expect(Math.abs(liftAt(v, at(-6, 4), 0.5))).toBeLessThan(1e-6)
    expect(Math.abs(liftAt(v, at(-6), 0.5, { on: false }))).toBeLessThan(1e-6)
    const unread = voxels()
    unread.cells.fill(undefined)
    expect(Math.abs(liftAt(unread, at(-6), 0.5))).toBeLessThan(1e-6)
  })
})
