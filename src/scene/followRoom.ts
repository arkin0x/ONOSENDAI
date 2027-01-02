/**
 * followRoom.ts - how much room there is behind you, for VIEW's camera (scene/followCam.ts): the field's blocks, read
 * cell by cell along five rays (the middle of the picture and its corners, so no edge of it looks into a block), and the
 * faces of placed shards, chests and doors (store/walkWalls.ts cameraSweep), and the core of the gravity well that holds
 * you (coreRoom: riding round a core fast, the camera behind was taken inside the ball, owner 2027-01-01: "hovercrafts
 * just don't seem to work on wells at all"). It only looks: no wall is built, moved or waited for because a camera
 * asked. Asked several times a frame, so the rays make nothing.
 */

import { Matrix4, Vector3 } from 'three'
import { openLength } from '../lib/terrain/raycast'
import { csDirectionInto } from '../lib/pose'
import type { Position, ViewAxes } from '../lib/space'
import { cameraSweep } from '../store/walkWalls'
import { terrainSession } from '../store/useTerrain'
import { wellField, wellHold, wellWalker } from '../store/wellHold'
import { cellReaders, drawnScale, fieldMatrix, fieldVisible } from './TerrainLayer'

/** How far off the middle ray the corner rays end, in cells: the near plane's corners and a little. */
const CORNER = 0.22

const field = new Matrix4()
const inverse = new Matrix4()
const end = new Vector3()
const o = new Vector3()
const e = new Vector3()
/** The sweep's start and way, cyberspace axes: written afresh for each ray, kept by nobody. */
const sweepFrom: [number, number, number] = [0, 0, 0]
const sweepWay: [number, number, number] = [0, 0, 0]
/** The held core's middle less the cursor's gibson, gibsons, and its radius (wellField coreFrom). */
const coreAt = new Float64Array(4)
/** How far off a core's surface the camera keeps, gibsons: the near plane and a little. */
export const CORE_CLEAR = 0.8

/**
 * Where a ray from `f` along `d` (cyberspace axes, gibsons; `d` the whole length) first meets the ball of radius `r`
 * round `c`, as a share of `d` (0 to 1), or 1 when it never does on the way. Starting inside the ball: 0.
 */
export function ballShare(f: readonly number[], d: readonly number[], c: ArrayLike<number>, r: number): number {
  const fx = f[0] - c[0], fy = f[1] - c[1], fz = f[2] - c[2]
  const a = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
  if (!(a > 1e-12) || !(r > 0)) return 1
  const b = fx * d[0] + fy * d[1] + fz * d[2]
  const cc = fx * fx + fy * fy + fz * fz - r * r
  if (cc <= 0) return 0
  if (b >= 0) return 1
  const disc = b * b - a * cc
  if (disc < 0) return 1
  const t = (-b - Math.sqrt(disc)) / a
  return t >= 0 && t < 1 ? t : 1
}

/**
 * The ball round a core of radius `rc` the arm keeps out of, for a sweep starting `away` from its middle: CORE_CLEAR off
 * its surface, or from a point nearer than that (a low eye, or one drawn a little into the core at speed) the ball
 * through that point, so the camera never goes deeper than where the sweep starts and a sweep outward is always clear:
 * at 150 g/s the eye drawn 0.1 into the core had the whole arm cut, and the camera fell into the seat.
 */
export function coreClearRadius(away: number, rc: number): number {
  return Math.min(rc + CORE_CLEAR, away - 0.01)
}

export class FollowRoom {
  private blocks: ((i: number, j: number, k: number) => boolean) | null = null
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
    if (this.blocks) { fieldMatrix(s!, axes, drawnScale(), field); inverse.copy(field).invert() }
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
    if (this.axes && this.cursor && best > 0) {
      csDirectionInto(sweepFrom, this.axes, from.x - this.gibson.x, from.y - this.gibson.y, from.z - this.gibson.z)
      csDirectionInto(sweepWay, this.axes, dir.x * best, dir.y * best, dir.z * best)
      const s = cameraSweep(this.plane, this.cursor, sweepFrom, sweepWay)
      if (s !== null) best *= s
      best *= this.coreRoom()
    }
    return best
  }

  /**
   * The share of the last sweep (sweepFrom along sweepWay) clear of the core of the well that holds you, kept CORE_CLEAR
   * off its surface: 1 with no well holding you. The core is a ball, so one ray is exact.
   */
  private coreRoom(): number {
    if (!wellHold.active || wellWalker.core < 0 || !this.cursor) return 1
    if (!wellField.coreFrom(wellWalker.core, this.cursor, this.plane, coreAt)) return 1
    const away = Math.hypot(sweepFrom[0] - coreAt[0], sweepFrom[1] - coreAt[1], sweepFrom[2] - coreAt[2])
    const r = coreClearRadius(away, coreAt[3])
    return r > 0 ? ballShare(sweepFrom, sweepWay, coreAt, r) : 1
  }

  /** Whether the render point `p` is inside a block. */
  inBlock(p: Vector3): boolean {
    if (!this.blocks) return false
    o.copy(p).applyMatrix4(inverse)
    return this.blocks(Math.floor(o.x), Math.floor(o.y), Math.floor(o.z))
  }
}
