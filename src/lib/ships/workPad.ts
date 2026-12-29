/**
 * workPad.ts - a ship's WORK PAD (owner, 2026-12-28, final: "a 16 x 16 block HOLOGRAM floor like floating glass, with
 * floating metal guards around its edge. A virtual 'works anywhere' vibe"; shipDef.ts ShipKind pad). The store is
 * store/useSeatUtility.ts, the look scene/UtilityFx.tsx.
 *
 * - Its toggle shows only while the ship is LANDED: still, with a solid block under its gibson (shipLanded).
 * - Set down, the pad is the layer of gibsons under the ship, side x side round it, square to down. It is SOLID to WALK
 *   (padWallItem: one box, a wall of WALK's own like STAY IN THIS CHUNK's), so you can step out and walk on it and
 *   smash blueprints from it.
 * - LOCAL ONLY: this device's, never kept, never published (others seeing a parked ship needs a new published kind and
 *   the owner's OK on its spec). Toggled off, or TERRAIN left, it folds away.
 */

import { newShard, type ShardModel, type ShardVertex } from 'sno-core/shards'
import type { WallItem } from '../../store/walkWalls'
import type { AxisDirection } from '../space'

/** The pad as set down: its floor's gibsons, field cells, low and high corners (inclusive), and its down. */
export interface PadBox { lo: [number, number, number]; hi: [number, number, number]; down: AxisDirection }

const AXES = { x: 0, y: 1, z: 2 } as const

/** The pad under a ship at `cell`, `side` gibsons a side, square to `down`: the layer just under its gibson. */
export function padBox(cell: readonly number[], down: AxisDirection, side: number): PadBox {
  const a = AXES[down.axis]
  const lo: [number, number, number] = [0, 0, 0], hi: [number, number, number] = [0, 0, 0]
  const half = Math.floor(side / 2)
  for (let i = 0; i < 3; i++) {
    if (i === a) { lo[i] = hi[i] = cell[i] + down.dir; continue }
    lo[i] = cell[i] - half
    hi[i] = cell[i] - half + side - 1
  }
  return { lo, hi, down }
}

/** Whether a gibson is in the pad's floor. */
export const onPad = (p: PadBox, x: number, y: number, z: number): boolean =>
  x >= p.lo[0] && x <= p.hi[0] && y >= p.lo[1] && y <= p.hi[1] && z >= p.lo[2] && z <= p.hi[2]

/**
 * Whether a ship at `cell` is landed: still (`speed` under a tenth of a gibson a second) with a solid gibson right under
 * it, along `down`.
 */
export function shipLanded(cell: readonly number[], down: AxisDirection, speed: number, solidAt: (x: number, y: number, z: number) => boolean): boolean {
  if (!(Math.abs(speed) < 0.1)) return false
  const a = AXES[down.axis]
  const u = [cell[0], cell[1], cell[2]]
  u[a] += down.dir
  return solidAt(u[0], u[1], u[2])
}

function vertex(x: number, y: number, z: number): ShardVertex {
  const p: [number, number, number] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const t: [number, number, number] = [Math.round((x - p[0]) * 120), Math.round((y - p[1]) * 120), Math.round((z - p[2]) * 120)]
  return t.some((v) => v !== 0) ? { p, t, c: [1, 1, 1] } : { p, c: [1, 1, 1] }
}

/** Where the pad's wall is placed from its floor's low corner, gibsons: its region (height 5) holds the pad and room round it. */
export const PAD_WALL_SHIFT = 8

/**
 * The pad as one solid box in model coordinates (`size` gibsons along each axis from `from`), its six faces wound as a
 * solid cell's are (lib/terrain/walls.ts cubeShard, lib/terrain/chunkWall.ts stayHull), facing out.
 */
export function padShard(from: readonly number[], size: readonly number[]): ShardModel {
  const [x0, y0, z0] = [from[0] - 0.5, from[1] - 0.5, from[2] - 0.5]
  const [x1, y1, z1] = [x0 + size[0], y0 + size[1], z0 + size[2]]
  const vertices: ShardVertex[] = []
  const faces: Array<[number, number, number]> = []
  const quad = (q: number[][]): void => {
    const n = vertices.length
    for (const v of q) vertices.push(vertex(v[0], v[1], v[2]))
    faces.push([n, n + 1, n + 2], [n, n + 2, n + 3])
  }
  quad([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]])
  quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]])
  quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]])
  quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]])
  quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]])
  quad([[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]])
  return { ...newShard('Work pad'), unit: 0, extent: 64, mode: 'solid', vertices, faces, up: false, spin: 0, extra: { constrain: 'all' } }
}

/**
 * The pad as one of WALK's walls: placed PAD_WALL_SHIFT gibsons below its floor's low corner (absolute, `origin` the
 * field's), region height 5. Mine, so trusted; never a block of the field.
 */
export function padWallItem(p: PadBox, origin: { x: bigint; y: bigint; z: bigint }, plane: number): WallItem {
  const s = PAD_WALL_SHIFT
  const size = [p.hi[0] - p.lo[0] + 1, p.hi[1] - p.lo[1] + 1, p.hi[2] - p.lo[2] + 1]
  return {
    key: `workpad:${p.lo.join(',')}`,
    at: { x: origin.x + BigInt(p.lo[0] - s), y: origin.y + BigInt(p.lo[1] - s), z: origin.z + BigInt(p.lo[2] - s) },
    height: 5,
    plane: plane as WallItem['plane'],
    shard: padShard([s, s, s], size),
    mine: true,
  }
}

/** The pad set down now, as WALK's wall, and the field it was set down in (store/useSeatUtility.ts writes it; useTerrain's walls read it). */
export const padWall: { item: WallItem | null; field: unknown } = { item: null, field: null }
