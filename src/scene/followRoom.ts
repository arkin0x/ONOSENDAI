/**
 * followRoom.ts - how much room there is behind you, for VIEW's camera (scene/followCam.ts): the field's blocks, read
 * cell by cell along five rays (the middle of the picture and its corners, so no edge of it looks into a block), and the
 * faces of placed shards, chests and doors (store/walkWalls.ts cameraSweep). And how much there is to what holds you up:
 * the blocks under your feet and the solid cores of gravity wells (lib/gravityWell/wellField.ts). It only looks: no wall
 * is built, moved or waited for because a camera asked. Asked several times a frame, so the rays make nothing.
 */

import { Matrix4, Vector3 } from 'three'
import { openLength } from '../lib/terrain/raycast'
import { csDirectionInto } from '../lib/pose'
import type { Position, ViewAxes } from '../lib/space'
import { cameraSweep } from '../store/walkWalls'
import { terrainSession } from '../store/useTerrain'
import { FIELD_SLOTS } from '../lib/gravityWell/wellField'
import { wellField } from '../store/wellHold'
import { cellReaders, drawnScale, fieldMatrix, fieldVisible } from './TerrainLayer'

/** How far off the middle ray the corner rays end, in cells: the near plane's corners and a little. */
const CORNER = 0.22
/**
 * A core counts as every ball from its own size (and CORNER) to one this much bigger, in cells, and what is open is the
 * mean of them: the camera comes in evenly as its line meets a ball, where one ball would shorten it all at once.
 */
const CORE_SOFT = 0.45

/** How far under your eye the middle of a block is that you stand on, at least: the block your feet are in is nearer. */
const UNDER = 0.75

/** The integral of sqrt(r r - m m) over r, up to `r`. */
function half(r: number, m: number): number {
  const s = Math.sqrt(Math.max(0, r * r - m * m))
  return (r * s - (m > 0 ? m * m * Math.log(r + s) : 0)) / 2
}

const field = new Matrix4()
const inverse = new Matrix4()
const end = new Vector3()
const o = new Vector3()
const e = new Vector3()
/** A point just under your feet and the way down, in the field's own cells. */
const feet = new Vector3()
const down = new Vector3()
/** The sweep's start and way, cyberspace axes: written afresh for each ray, kept by nobody. */
const sweepFrom: [number, number, number] = [0, 0, 0]
const sweepWay: [number, number, number] = [0, 0, 0]

export class FollowRoom {
  private blocks: ((i: number, j: number, k: number) => boolean) | null = null
  private axes: ViewAxes | null = null
  private cursor: Position | null = null
  private plane = 0
  private readonly gibson = new Vector3()
  /** The standing cores of this room: centre from the cursor's gibson (cyberspace axes) and radius, four numbers each. */
  private readonly cores = new Float64Array(4 * FIELD_SLOTS)
  private readonly core = new Float64Array(4)
  private coreCount = 0
  private coresGen = -1
  private coresAt: Position | null = null
  private coresPlane = 0

  /** Once a frame, before `free`: whose room. `gibson` is the centre of the cursor's own gibson as drawn. */
  frame(axes: ViewAxes, plane: number, cursor: Position, gibson: readonly [number, number, number]): void {
    this.axes = axes; this.plane = plane; this.cursor = cursor
    this.gibson.set(gibson[0], gibson[1], gibson[2])
    // Bigint work, so only when you are in another gibson or the wells changed.
    if (this.coresAt !== cursor || this.coresPlane !== plane || this.coresGen !== wellField.gen) this.readCores(cursor, plane)
    const s = terrainSession
    this.blocks = s && fieldVisible(s, plane, drawnScale(), false) ? cellReaders(s).solid : null
    if (this.blocks) { fieldMatrix(s!, axes, drawnScale(), field); inverse.copy(field).invert() }
  }

  private readCores(cursor: Position, plane: number): void {
    this.coresAt = cursor; this.coresPlane = plane; this.coresGen = wellField.gen
    this.coreCount = 0
    for (let i = 0; i < wellField.n; i++) if (wellField.coreFrom(i, cursor, plane, this.core)) this.cores.set(this.core, 4 * this.coreCount++)
  }

  /** `length`, or how far it is to the nearest core along the unit `way` from `p` (both cyberspace axes), kept CORNER off it. */
  private coreAhead(p: readonly number[], way: readonly number[], length: number): number {
    let best = length
    for (let i = 0; i < 4 * this.coreCount; i += 4) {
      const x = this.cores[i] - p[0], y = this.cores[i + 1] - p[1], z = this.cores[i + 2] - p[2]
      const along = x * way[0] + y * way[1] + z * way[2]
      if (along <= 0) continue
      const far = Math.sqrt(x * x + y * y + z * z), miss = Math.sqrt(Math.max(0, far * far - along * along))
      // The balls: `least` across to `most`, no bigger than leaves `p` outside.
      const least = this.cores[i + 3] + CORNER, most = Math.min(least + CORE_SOFT, far)
      if (most <= least) { best = 0; continue }
      if (miss >= most) continue
      // Of them those the line meets within `length`: from `meets` up, each `along - sqrt(r r - miss miss)` away.
      const past = Math.max(0, along - length)
      const meets = Math.max(least, Math.sqrt(miss * miss + past * past))
      if (meets >= most) continue
      const mean = (along * (most - meets) - (half(most, miss) - half(meets, miss)) + length * (meets - least)) / (most - least)
      best = Math.min(best, Math.max(0, mean))
    }
    return best
  }

  private rays(from: Vector3, dir: Vector3, length: number, right: Vector3, up: Vector3, solid: (i: number, j: number, k: number) => boolean): number {
    let best = length
    o.copy(from).applyMatrix4(inverse)
    for (let n = 0; n < 5; n++) {
      end.copy(from).addScaledVector(dir, length)
      if (n > 0) end.addScaledVector(right, n & 1 ? CORNER : -CORNER).addScaledVector(up, n & 2 ? CORNER : -CORNER)
      e.copy(end).applyMatrix4(inverse).sub(o)
      best = Math.min(best, openLength(o.x - 0.5, o.y - 0.5, o.z - 0.5, e.x, e.y, e.z, best, solid))
    }
    return best
  }

  /** How far from `from` along the unit `dir` is open, up to `length` (render cells, which are gibsons in GO). */
  readonly free = (from: Vector3, dir: Vector3, length: number, right: Vector3, up: Vector3): number => {
    let best = this.blocks ? this.rays(from, dir, length, right, up, this.blocks) : length
    if (this.axes && this.cursor && best > 0) {
      csDirectionInto(sweepFrom, this.axes, from.x - this.gibson.x, from.y - this.gibson.y, from.z - this.gibson.z)
      csDirectionInto(sweepWay, this.axes, dir.x * best, dir.y * best, dir.z * best)
      const s = cameraSweep(this.plane, this.cursor, sweepFrom, sweepWay)
      if (s !== null) best *= s
    }
    return best
  }

  /** A block wholly under your feet, or under where they were before a jump: its middle that far down from your eye. */
  private readonly under = (i: number, j: number, k: number): boolean =>
    (i + 0.5 - feet.x) * down.x + (j + 0.5 - feet.y) * down.y + (k + 0.5 - feet.z) * down.z > 0 && this.blocks!(i, j, k)

  /** The same for what holds you up alone (followCam.ts FollowFrame.ground). */
  readonly ground = (from: Vector3, dir: Vector3, length: number, right: Vector3, up: Vector3, eye: Vector3, stand: Vector3, air: number): number => {
    let best = length
    if (this.blocks) {
      feet.copy(eye).addScaledVector(stand, -UNDER - air).applyMatrix4(inverse)
      down.copy(stand).negate().transformDirection(inverse)
      best = this.rays(from, dir, length, right, up, this.under)
    }
    if (this.coreCount > 0 && this.axes) {
      csDirectionInto(sweepFrom, this.axes, from.x - this.gibson.x, from.y - this.gibson.y, from.z - this.gibson.z)
      csDirectionInto(sweepWay, this.axes, dir.x, dir.y, dir.z)
      best = this.coreAhead(sweepFrom, sweepWay, best)
    }
    return best
  }

  /** Whether the render point `p` is inside a block. */
  inBlock(p: Vector3): boolean {
    if (!this.blocks) return false
    o.copy(p).applyMatrix4(inverse)
    return this.blocks(Math.floor(o.x), Math.floor(o.y), Math.floor(o.z))
  }
}
