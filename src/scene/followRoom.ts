/**
 * followRoom.ts - how much room there is behind you, for VIEW's camera (scene/followCam.ts): the field's blocks, read
 * cell by cell along five rays (the middle of the picture and its corners, so no edge of it looks into a block), and the
 * faces of placed shards, chests and doors (store/walkWalls.ts cameraSweep), and the builds on gravity wells' curved
 * surfaces (`?wellbuild=1`, store/wellBuilds.ts wellBuildsOpen: the same rays, each well's cells by its own exact ray
 * walk), so VIEW keeps out of them as out of the chunks' blocks. It only looks: no wall is built, moved or
 * waited for because a camera asked. Asked several times a frame, so the rays make nothing.
 */

import { Matrix4, Vector3 } from 'three'
import { openLength } from '../lib/terrain/raycast'
import { csDirectionInto } from '../lib/pose'
import type { Position, ViewAxes } from '../lib/space'
import { cameraSweep } from '../store/walkWalls'
import { terrainSession } from '../store/useTerrain'
import { wellBuildAt, wellBuildsNear, wellBuildsOpen } from '../store/wellBuilds'
import { cellReaders, drawnScale, fieldMatrix, fieldVisible } from './TerrainLayer'

/** How far off the middle ray the corner rays end, in cells: the near plane's corners and a little. */
const CORNER = 0.22

/** How near a well's layers, gibsons, its builds are asked about: VIEW's farthest pull back and some. */
const WELL_REACH = 24

const field = new Matrix4()
const inverse = new Matrix4()
const end = new Vector3()
const o = new Vector3()
const e = new Vector3()
/** The sweep's start and way, cyberspace axes: written afresh for each ray, kept by nobody. */
const sweepFrom: [number, number, number] = [0, 0, 0]
const sweepWay: [number, number, number] = [0, 0, 0]

export class FollowRoom {
  private blocks: ((i: number, j: number, k: number) => boolean) | null = null
  /** The field's corner gibson, while a well build is near enough to ask (`?wellbuild=1`), else null. */
  private wellOrigin: Position | null = null
  private axes: ViewAxes | null = null
  private cursor: Position | null = null
  private plane = 0
  private readonly gibson = new Vector3()

  /** Once a frame, before `free`: whose room. `gibson` is the centre of the cursor's own gibson as drawn. */
  frame(axes: ViewAxes, plane: number, cursor: Position, gibson: readonly [number, number, number]): void {
    this.axes = axes; this.plane = plane; this.cursor = cursor
    this.gibson.set(gibson[0], gibson[1], gibson[2])
    const s = terrainSession
    this.blocks = s && fieldVisible(s, plane, drawnScale(), false) ? cellReaders(s).solid : null
    this.wellOrigin = null
    if (this.blocks || (s && s.plane === plane)) { fieldMatrix(s!, axes, drawnScale(), field); inverse.copy(field).invert() }
    if (s && s.plane === plane) {
      o.copy(this.gibson).applyMatrix4(inverse)
      if (wellBuildsNear(s.world.origin, plane, [o.x, o.y, o.z], WELL_REACH)) this.wellOrigin = s.world.origin
    }
  }

  /** How far from `from` along the unit `dir` is open, up to `length` (render cells, which are gibsons in GO). */
  readonly free = (from: Vector3, dir: Vector3, length: number, right: Vector3, up: Vector3): number => {
    let best = length
    if (this.blocks) {
      o.copy(from).applyMatrix4(inverse)
      for (let n = 0; n < 5; n++) {
        end.copy(from).addScaledVector(dir, length)
        if (n > 0) end.addScaledVector(right, n & 1 ? CORNER : -CORNER).addScaledVector(up, n & 2 ? CORNER : -CORNER)
        e.copy(end).applyMatrix4(inverse).sub(o)
        best = Math.min(best, openLength(o.x - 0.5, o.y - 0.5, o.z - 0.5, e.x, e.y, e.z, best, this.blocks))
      }
    }
    if (this.wellOrigin) {
      o.copy(from).applyMatrix4(inverse)
      for (let n = 0; n < 5; n++) {
        end.copy(from).addScaledVector(dir, best)
        if (n > 0) end.addScaledVector(right, n & 1 ? CORNER : -CORNER).addScaledVector(up, n & 2 ? CORNER : -CORNER)
        e.copy(end).applyMatrix4(inverse).sub(o)
        best *= wellBuildsOpen(this.wellOrigin, this.plane, [o.x, o.y, o.z], [e.x, e.y, e.z])
        if (best <= 0) break
      }
    }
    if (this.axes && this.cursor && best > 0) {
      csDirectionInto(sweepFrom, this.axes, from.x - this.gibson.x, from.y - this.gibson.y, from.z - this.gibson.z)
      csDirectionInto(sweepWay, this.axes, dir.x * best, dir.y * best, dir.z * best)
      const s = cameraSweep(this.plane, this.cursor, sweepFrom, sweepWay)
      if (s !== null) best *= s
    }
    return best
  }

  /** Whether the render point `p` is inside a block. */
  inBlock(p: Vector3): boolean {
    if (!this.blocks && !this.wellOrigin) return false
    o.copy(p).applyMatrix4(inverse)
    if (this.blocks && this.blocks(Math.floor(o.x), Math.floor(o.y), Math.floor(o.z))) return true
    return this.wellOrigin !== null && wellBuildAt(this.wellOrigin, this.plane, [o.x, o.y, o.z])
  }
}
