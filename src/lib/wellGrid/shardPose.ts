/**
 * shardPose.ts - how a shard stands on a gravity well's curved surface (the spec draft's §6), modelled on DECK-0003
 * §1.7, "Standing on Earth" (lib/pose.ts), with the well in the Earth's place. Pure maths, nothing drawn, nothing sent.
 *
 * | Part | Rule |
 * |---|---|
 * | its foot | the middle of its cell's floor, point(i + 0.5, j + 0.5, k) |
 * | up (+Y) | from the well's centre out through the foot |
 * | east | the face's across direction there (point(i, j + 0.5, k) to point(i + 1, j + 0.5, k)), its part along up taken off |
 * | north | east x up: on every face that is the face's own down direction (FACE_BASIS t, as (s, n, t) is right handed) |
 * | spin | a bearing, whole degrees 0..359, of the way the shard's +Z faces, clockwise from north seen from above (0 north, 90 east), exactly as on the Earth; it turns the frame about up and nothing else |
 *
 * Why the face's own directions and not a pole: a pole's north is undefined at the pole itself, and on a well the
 * poles are the middles of the top and bottom faces, where building starts. The face's across and down are defined at
 * every cell and every client derives them from the cell alone. North turns by a quarter across a seam, which nothing
 * shows: a shard's facing is chosen from where the player stands (facingSpin) and kept as its spin.
 *
 * (east, up, north) is right handed in the well's axes (cyberspace's), as the Earth's frame is (lib/pose.ts), so a
 * shard stands on a well exactly as it stands on the bench, never mirrored.
 */

import { wrapSpin } from 'sno-core/pose'
import { poseMatrix, type Frame } from '../pose'
import { pointAt, type Cell, type Vec3, type WellGrid } from './wellGrid'

type V3 = [number, number, number]

const sub = (a: Vec3, b: Vec3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: Vec3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

/** A cell's standing frame: its foot, and east, up and north there, unit vectors in the well's axes. */
export function wellFrameAt(g: WellGrid, c: Cell): { foot: V3; frame: Frame } {
  const foot = pointAt(g, c.f, c.i + 0.5, c.j + 0.5, c.k)
  const up = unit(foot)
  const a = sub(pointAt(g, c.f, c.i + 1, c.j + 0.5, c.k), pointAt(g, c.f, c.i, c.j + 0.5, c.k))
  const along = dot(a, up)
  const east = unit([a[0] - up[0] * along, a[1] - up[1] * along, a[2] - up[2] * along])
  const north = unit(cross(east, up))
  return { foot, frame: { east, up, north } }
}

/**
 * The matrix a shard standing in cell `c` at `spin` wears, column major (three's Matrix4 elements): its model's +X to
 * the right of its facing, +Y up, +Z along its facing, its origin on the foot. The model's own axes, never the render
 * mapping's: the drawer undoes its z flip inside this frame (scene/WellBuilds.tsx WellShard).
 */
export function wellShardMatrix(g: WellGrid, c: Cell, spin: number, out: number[] = new Array(16)): number[] {
  const { foot, frame } = wellFrameAt(g, c)
  const p = poseMatrix(frame, spin)
  out[0] = p[0]; out[1] = p[1]; out[2] = p[2]; out[3] = 0
  out[4] = p[3]; out[5] = p[4]; out[6] = p[5]; out[7] = 0
  out[8] = p[6]; out[9] = p[7]; out[10] = p[8]; out[11] = 0
  out[12] = foot[0]; out[13] = foot[1]; out[14] = foot[2]; out[15] = 1
  return out
}

/**
 * The spin a shard takes by default in cell `c` for a player looking along `sight` (the well's axes): its +Z along the
 * sight and its -Z to the player, as the bench shows a shard, held to the nearest quarter, so it turns to the player in
 * 90 degree steps as they walk round it (owner, 2026-12-30). Looking straight along up, north.
 */
export function facingSpin(g: WellGrid, c: Cell, sight: Vec3): number {
  const { frame } = wellFrameAt(g, c)
  const e = dot(sight, frame.east), n = dot(sight, frame.north)
  if (Math.hypot(e, n) < 1e-9) return 0
  const bearing = (Math.atan2(e, n) * 180) / Math.PI
  return wrapSpin(Math.round(bearing / 90) * 90)
}

/** The spin kept for a shard: the default facing and quarter turns on top (the TURN card's Y, BUILD's Z). */
export function shardSpin(facing: number, quarters: number): number {
  return wrapSpin(facing + 90 * quarters)
}
