/**
 * laneData.ts - a LANE as data (TRACK-KIT.md section 6; owner, 2026-12-30, RULED: "a lane declares its width"). The
 * shape a published shard will carry (the LANE spec PR, slice 3), and the one the kit's pieces make for themselves, so
 * the guard rail (lib/track/lane.ts railStep) reads one thing for both: never the triangles, never a piece's section.
 *
 * | Field | What | Units |
 * |---|---|---|
 * | `points` | the line, in order, in the shard's own space | gibsons |
 * | `up` | one up for each point: which side of the slab the lane is on | unit vectors |
 * | `halfWidths` | one `[left, right]` for each point: how far the lane reaches either side of the line to its edge (a lip), measured across the surface (round a curl, up a wall), never negative | gibsons |
 * | `strength` | optional: the lane's own strength over the vehicle's (a rollercoaster piece) | 0 and up |
 *
 * Left and right are as you ride along the lane, from each point toward the next, with `up` up: left is
 * `up x forward`, right is `forward x up`. Between two points a half-width runs straight from one to the other, so a
 * road narrows or widens smoothly. Nothing here is published yet.
 */

import { Matrix4, Vector3 } from 'three'
import type { PieceDef } from './pieces'
import { pieceFrames, SEC_N } from './pieces'

export type V3 = [number, number, number]

export interface Lane {
  points: V3[]
  up: V3[]
  halfWidths: [number, number][]
  strength?: number
}

/**
 * A kit piece's lane, in the piece's own space: down the middle of its deck, a point at every frame, its half-widths
 * its section's own edges there (the flat and any curl: lib/track/pieces.ts edgeL and edgeR), its strength the
 * piece's own if it has one.
 */
export function pieceLane(def: PieceDef): Lane {
  const f = pieceFrames(def)
  const lane: Lane = { points: [], up: [], halfWidths: [] }
  for (let i = 0; i < f.n; i++) {
    const a = i * 3, o = i * SEC_N
    lane.points.push([f.p[a], f.p[a + 1], f.p[a + 2]])
    lane.up.push([f.U[a], f.U[a + 1], f.U[a + 2]])
    // Section numbers: aL, aR, lL, lR first (pieces.ts SEC_KEYS).
    lane.halfWidths.push([f.sec[o] + f.sec[o + 2], f.sec[o + 1] + f.sec[o + 3]])
  }
  if (def.lane?.strength !== undefined) lane.strength = def.lane.strength
  return lane
}

const v = new Vector3()

/**
 * A lane laid with its shard: moved and turned by `M`, ridden the other way (`rev`: the points in reverse, so left and
 * right swap) and or mirrored (`mirror`: left and right swap again). Into a new lane.
 */
export function placeLane(lane: Lane, M: Matrix4, rev: boolean, mirror: boolean): Lane {
  const n = lane.points.length
  const swap = rev !== mirror
  const out: Lane = { points: [], up: [], halfWidths: [] }
  for (let i = 0; i < n; i++) {
    const j = rev ? n - 1 - i : i
    out.points.push(v.fromArray(lane.points[j]).applyMatrix4(M).toArray() as V3)
    out.up.push(v.fromArray(lane.up[j]).transformDirection(M).toArray() as V3)
    const [l, r] = lane.halfWidths[j]
    out.halfWidths.push(swap ? [r, l] : [l, r])
  }
  if (lane.strength !== undefined) out.strength = lane.strength
  return out
}

/**
 * The lane's edges at `k` (0 to 1) of the way from point `i` to point `i + 1`, as two numbers across from the line
 * (negative left): `[-left, right]`, into `out`. A follower finds `i` and `k` by where it is along the lane.
 */
export function laneEdges(lane: Lane, i: number, k: number, out: [number, number]): [number, number] {
  const n = lane.halfWidths.length
  const a = Math.max(0, Math.min(n - 1, i)), b = Math.min(n - 1, a + 1)
  const t = Math.max(0, Math.min(1, k))
  const A = lane.halfWidths[a], B = lane.halfWidths[b]
  out[0] = -(A[0] + (B[0] - A[0]) * t)
  out[1] = A[1] + (B[1] - A[1]) * t
  return out
}
