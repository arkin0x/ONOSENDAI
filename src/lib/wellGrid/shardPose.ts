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
 * | its cell | the cell its origin is in: a cell of the built layers, or of shell -1 under the ground (k -32 to -1: shards only, never a block), so a shard whose body stands above its origin rests on the ground (owner, 2027-01-01) |
 * | settling | placed, a shard's origin goes into the layer of the aimed cell's column that puts its lowest point onto that cell's floor: the highest such layer with no point under the floor, so it never floats, and never one that buries it (settleOrigin) |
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
import { SHELL, pointAt, type Cell, type Vec3, type WellGrid } from './wellGrid'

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

/** The lowest layer a shard's origin may be in: the bottom of shell -1, under the ground (owner, 2027-01-01). */
export const SHARD_LOWEST_K = -SHELL

/** Whether `k` is a layer a shard's origin may be in on grid `g`: shell -1 under the ground, or the built layers. */
export const shardLayer = (g: WellGrid, k: number): boolean => Number.isInteger(k) && k >= SHARD_LOWEST_K && k < g.layers

/**
 * The cell a shard's origin goes into when it is placed with `seat` the aimed cell (owner, 2027-01-01: "auto-settle the
 * lowest point onto the ground on place"): the same column, at the layer that puts its lowest point onto the seat's
 * floor, the ground for a seat on it (k 0). `points` are the shard's points in its model's axes at its size (gibsons);
 * lowest is along its own up (its model's -Y, whatever its spin), as the world stands a shard on its base. Whole layers:
 * the highest layer with no point under the floor (it never floats; it sinks less than a layer; a shard whose origin is
 * at its base stands exactly on the floor), unless that buries it (no point over the floor), then the one above. Held to
 * shell -1 and the built layers (shardLayer). No points: the seat itself. A wide flat base still meets the curve at its
 * middle only, as before.
 */
export function settleOrigin(g: WellGrid, seat: Cell, _spin: number, points: ReadonlyArray<Vec3>): Cell {
  if (points.length === 0) return { ...seat }
  let low = Infinity, high = -Infinity
  for (const v of points) { if (v[1] < low) low = v[1]; if (v[1] > high) high = v[1] }
  const EPS = 1e-9
  const top = g.layers - 1
  // Its lowest point is low over its origin: the origin's floor at most -low under the seat's floor.
  let k = seat.k + Math.floor(-low / g.h + EPS)
  // Buried (its highest point not over the floor): the layer above, where it shows.
  if ((k - seat.k) * g.h + high <= EPS) k++
  k = Math.max(SHARD_LOWEST_K, Math.min(top, k))
  return { f: seat.f, i: seat.i, j: seat.j, k }
}

/** A shard's model points (its own vertices, else its bounds' corners) in its model's axes, at `scale` gibsons a model unit. */
export function modelPoints(vertices: ReadonlyArray<{ p: readonly number[]; t?: readonly number[] }>, scale: number, ticks: number, bounds?: { min: readonly number[]; max: readonly number[] } | null): Vec3[] {
  if (vertices.length) return vertices.map((v) => [(v.p[0] + (v.t?.[0] ?? 0) / ticks) * scale, (v.p[1] + (v.t?.[1] ?? 0) / ticks) * scale, (v.p[2] + (v.t?.[2] ?? 0) / ticks) * scale] as const)
  if (!bounds) return []
  const out: Vec3[] = []
  for (const x of [bounds.min[0], bounds.max[0]]) for (const y of [bounds.min[1], bounds.max[1]]) for (const z of [bounds.min[2], bounds.max[2]]) out.push([x * scale, y * scale, z * scale])
  return out
}
