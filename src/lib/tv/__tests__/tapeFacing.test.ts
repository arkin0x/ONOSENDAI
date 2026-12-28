/**
 * tapeFacing.test.ts - an avatar walking on Mossweave faces on Cyberspace TV as the walker's own game draws it
 * (lib/tv/tapeFacing.ts; the owner, 2026-12-28: "avatars walking on Mossweave must face the correct direction on TV").
 *
 * - On a Mossweave wall its top is the wall's way out and its nose along the walk; on a ceiling it hangs upside down.
 * - Upright or path, the same: on a face it stands on it.
 * - On the ground, Mossweave or not, at the foot of a wall, and where TV has no blocks: as before.
 * - Under a compass-turned view it still stands on the same face of the world.
 * - Round a corner the face under both ends wins; the walker's view is worked out without touching the one on screen.
 */

import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { tapeTurn, tapeUp, tvBlocksNear, type MoveBlocks } from '../tapeFacing'
import type { TvVoxels } from '../terrainCamera'
import { idx } from '../../terrain/coords'
import { MOSSWEAVE } from '../../materials/materialRecipes'
import { GRIDSTONE } from '../../blueprint/recipes'
import { mossFaceOfMove, mossFacesAt } from '../../materials/mossWalls'
import { facingTurn, standingTurn, uprightTurn } from '../../facing'
import { axesOfView, renderDirection, viewAxes, type AxisName, type Position } from '../../space'

const CORNER = { x: 1000n * 32n, y: 2000n * 32n, z: 3000n * 32n, plane: 0 }
/** A cell in the middle chunk; offsets from it are cyberspace x, y, z. */
const CELL: Position = { x: CORNER.x + 48n, y: CORNER.y + 48n, z: CORNER.z + 48n }
const at = (dx: number, dy = 0, dz = 0): Position => ({ x: CELL.x + BigInt(dx), y: CELL.y + BigInt(dy), z: CELL.z + BigInt(dz) })

function voxels(): TvVoxels {
  return { corner: CORNER, cells: Array.from({ length: 27 }, () => new Uint8Array(32768)) }
}
function put(v: TvVoxels, dx: number, dy: number, dz: number, id: number): void {
  const lx = 48 + dx, ly = 48 + dy, lz = 48 + dz
  ;(v.cells[(lx >> 5) + 3 * (ly >> 5) + 9 * (lz >> 5)] as Uint8Array)[idx(lx & 31, ly & 31, lz & 31)] = id
}
/** A Mossweave wall in the plane dx = 1, from dy -8 to 8 and dz -8 to 8: its face looks toward -X. */
function wallAtPlusX(v: TvVoxels): void {
  for (let dy = -8; dy <= 8; dy++) for (let dz = -8; dz <= 8; dz++) put(v, 1, dy, dz, MOSSWEAVE)
}
const blocksOf = (v: TvVoxels, move: [Position, Position]): MoveBlocks => ({ to: tvBlocksNear(v, move[1], 0), from: tvBlocksNear(v, move[0], 0) })

/** Where the model's top (+Y) and nose (+Z) are drawn under `q`. */
const top = (q: Quaternion): Vector3 => new Vector3(0, 1, 0).applyQuaternion(q)
const nose = (q: Quaternion): Vector3 => new Vector3(0, 0, 1).applyQuaternion(q)
/** Where cyberspace `dir` along `axis` is drawn in the view `view`. */
const drawnAs = (view: Quaternion, axis: AxisName, dir: 1 | -1): Vector3 => new Vector3(...renderDirection(axesOfView(view), axis)).multiplyScalar(dir)
const near = (a: Vector3, b: Vector3): void => { expect(a.distanceTo(b)).toBeLessThan(1e-6) }

const VIEW = new Quaternion()
const AXES = viewAxes(VIEW)

describe('an avatar on a Mossweave wall on TV', () => {
  it('stands on the wall, its nose along the walk', () => {
    const v = voxels()
    wallAtPlusX(v)
    // Along the wall, toward +Z, with nothing under the feet.
    const move: [Position, Position] = [at(0, 0, -3), at(0, 0, 0)]
    const q = tapeTurn({ level: null }, VIEW, AXES, move, 'path', blocksOf(v, move))
    near(top(q), drawnAs(VIEW, 'x', -1))
    // The same nose as the same walk on the ground has.
    near(nose(q), nose(facingTurn(AXES, move, 'path')))
  })

  it('up the wall too: nose up, feet on the wall', () => {
    const v = voxels()
    wallAtPlusX(v)
    const move: [Position, Position] = [at(0, -3, 0), at(0, 0, 0)]
    const q = tapeTurn({ level: null }, VIEW, AXES, move, 'path', blocksOf(v, move))
    near(top(q), drawnAs(VIEW, 'x', -1))
    near(nose(q), nose(facingTurn(AXES, move, 'path')))
  })

  it('was drawn upright to the view before, top to cyberspace +Y (what TV did with no blocks)', () => {
    const move: [Position, Position] = [at(0, 0, -3), at(0, 0, 0)]
    const q = tapeTurn({ level: null }, VIEW, AXES, move, 'path', null)
    near(top(q), drawnAs(VIEW, 'y', 1))
  })

  it('upright or path, it stands on the face', () => {
    const v = voxels()
    wallAtPlusX(v)
    const move: [Position, Position] = [at(0, 2, -3), at(0, 0, 0)]
    const path = tapeTurn({ level: null }, VIEW, AXES, move, 'path', blocksOf(v, move))
    const upright = tapeTurn({ level: null }, VIEW, AXES, move, 'upright', blocksOf(v, move))
    near(top(path), drawnAs(VIEW, 'x', -1))
    near(top(upright), drawnAs(VIEW, 'x', -1))
    near(nose(path), nose(upright))
  })

  it('hangs from a Mossweave ceiling', () => {
    const v = voxels()
    for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) put(v, dx, 1, dz, MOSSWEAVE)
    const move: [Position, Position] = [at(-3, 0, 0), at(0, 0, 0)]
    const q = tapeTurn({ level: null }, VIEW, AXES, move, 'upright', blocksOf(v, move))
    near(top(q), drawnAs(VIEW, 'y', -1))
    near(nose(q), nose(facingTurn(AXES, move, 'path')))
  })

  it('under a compass-turned view it stands on the same face of the world', () => {
    const v = voxels()
    wallAtPlusX(v)
    // A quarter turn about the screen's out: cyberspace X is now up or down on screen.
    const view = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2)
    const axes = axesOfView(view)
    const move: [Position, Position] = [at(0, 0, -3), at(0, 0, 0)]
    const q = tapeTurn({ level: null }, view, axes, move, 'path', blocksOf(v, move))
    near(top(q), drawnAs(view, 'x', -1))
    near(nose(q), nose(facingTurn(axes, move, 'path')))
  })
})

describe('as before, off Mossweave walls', () => {
  it('on a Mossweave floor, at the foot of a wall, beside a stone wall, and where TV has no blocks', () => {
    const move: [Position, Position] = [at(0, 0, -3), at(0, 0, 0)]
    const before = facingTurn(AXES, move, 'path')
    const floor = voxels()
    for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) put(floor, dx, -1, dz, MOSSWEAVE)
    const foot = voxels()
    wallAtPlusX(foot)
    for (let dx = -8; dx <= 0; dx++) for (let dz = -8; dz <= 8; dz++) put(foot, dx, -1, dz, GRIDSTONE)
    const stone = voxels()
    for (let dy = -8; dy <= 8; dy++) for (let dz = -8; dz <= 8; dz++) put(stone, 1, dy, dz, GRIDSTONE)
    const unread: TvVoxels = { corner: CORNER, cells: new Array(27).fill(undefined) }
    for (const v of [floor, foot, stone, unread]) {
      const q = tapeTurn({ level: null }, VIEW, AXES, move, 'path', blocksOf(v, move))
      expect(q.angleTo(before)).toBeLessThan(1e-6)
    }
  })

  it('upright keeps its heading on a climb, as it did', () => {
    const keep = { level: null as [Position, Position] | null }
    const level: [Position, Position] = [at(-3, -3, 0), at(0, -3, 0)]
    tapeTurn(keep, VIEW, AXES, level, 'upright', null)
    const climb: [Position, Position] = [at(0, -3, 0), at(0, 0, 0)]
    const q = tapeTurn(keep, VIEW, AXES, climb, 'upright', null)
    expect(q.angleTo(uprightTurn(AXES, level))).toBeLessThan(1e-6)
  })
})

describe('the face, and the walker\'s view', () => {
  it('a walk round an inside corner keeps the face under both ends', () => {
    const v = voxels()
    wallAtPlusX(v)
    for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 1; dx++) put(v, dx, dy, 1, MOSSWEAVE)
    // Ends at the corner of the +X wall and the +Z wall, having walked along the +X wall.
    const face = mossFaceOfMove(tvBlocksNear(v, at(0), 0), tvBlocksNear(v, at(0, 0, -3), 0))
    expect(face).toEqual({ axis: 'x', dir: -1 })
    expect(mossFacesAt(tvBlocksNear(v, at(0), 0))).toEqual([{ axis: 'x', dir: -1 }, { axis: 'z', dir: -1 }])
  })

  it('with the view\'s own up it is the upright turn', () => {
    const move: [Position, Position] = [at(-3), at(0)]
    expect(standingTurn(VIEW, { axis: 'y', dir: 1 }, move).angleTo(uprightTurn(AXES, move))).toBeLessThan(1e-6)
  })

  it('works out the walker\'s view without changing the axes every caller of viewAxes shares', () => {
    const shared = viewAxes(VIEW)
    standingTurn(VIEW, { axis: 'x', dir: -1 }, [at(0, 0, -3), at(0)])
    expect(viewAxes(VIEW)).toBe(shared)
  })
})

describe('the up a TV avatar stands with (its feet on the face, scene/OtherAvatar.tsx `up`)', () => {
  it('is the wall\'s way out on a Mossweave wall, the same face its turn stands it on', () => {
    const v = voxels()
    wallAtPlusX(v)
    const move: [Position, Position] = [at(0, 0, -3), at(0, 0, 0)]
    expect(tapeUp(move, blocksOf(v, move))).toEqual({ axis: 'x', dir: -1 })
    near(top(tapeTurn({ level: null }, VIEW, AXES, move, 'upright', blocksOf(v, move))), drawnAs(VIEW, 'x', -1))
  })
  it('is cyberspace down under a Mossweave ceiling', () => {
    const v = voxels()
    for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) put(v, dx, 1, dz, MOSSWEAVE)
    const move: [Position, Position] = [at(-3, 0, 0), at(0, 0, 0)]
    expect(tapeUp(move, blocksOf(v, move))).toEqual({ axis: 'y', dir: -1 })
  })
  it('is none on the ground, at the foot of a wall, before any move and where TV has no blocks', () => {
    const v = voxels()
    for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) put(v, dx, -1, dz, GRIDSTONE)
    const move: [Position, Position] = [at(-3, 0, 0), at(0, 0, 0)]
    expect(tapeUp(move, blocksOf(v, move))).toBeNull()
    wallAtPlusX(v)
    expect(tapeUp(move, blocksOf(v, move))).toBeNull()
    expect(tapeUp(null, blocksOf(v, move))).toBeNull()
    expect(tapeUp(move, null)).toBeNull()
  })
})
