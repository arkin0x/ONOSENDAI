/**
 * geometryShard.ts - a prize made in code (toyModel.ts ToyGeometry: the missiles' dart, a Salvage's rings, a ship, the
 * Voidsiren) as a shard, so a card can turn it as it turns any other prize (scene/CardSpin.tsx) and the bag can
 * picture it (hud/ItemThumb.tsx). For drawing only: it is never saved, placed or published, and its colours are the
 * geometry's own, not palette entries.
 */

import type { ShardModel, ShardVertex } from 'sno-core/shards'
import type { ToyGeometry } from './toyModel'

/** How far the shard reaches from its middle, in units: enough ticks that the smallest dart keeps its shape. */
export const GEOMETRY_SHARD_REACH = 6

const TICKS = 120

/**
 * `g` as a solid shard, centred, its longest reach GEOMETRY_SHARD_REACH units. The geometry is in render axes, a
 * shard in world axes: Z is negated and each triangle wound the other way, so every face still faces out. Each face
 * takes its first corner's colour, as the geometry's flat faces are coloured.
 */
export function shardOfGeometry(g: ToyGeometry, id: string, name: string): ShardModel {
  const n = g.positions.length / 3
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
    const v = g.positions[i * 3 + a]
    if (v < min[a]) min[a] = v
    if (v > max[a]) max[a] = v
  }
  const centre = n ? [0, 1, 2].map((a) => (min[a] + max[a]) / 2) : [0, 0, 0]
  const reach = n ? Math.max(1e-6, ...[0, 1, 2].map((a) => (max[a] - min[a]) / 2)) : 1
  const k = GEOMETRY_SHARD_REACH / reach
  const vertices: ShardVertex[] = []
  for (let i = 0; i < n; i++) {
    const at = [0, 1, 2].map((a) => Math.round((g.positions[i * 3 + a] - centre[a]) * k * (a === 2 ? -1 : 1) * TICKS))
    const p = at.map((x) => Math.floor(x / TICKS)) as [number, number, number]
    const t = at.map((x, a) => x - p[a] * TICKS) as [number, number, number]
    const c: [number, number, number] = [g.colors[i * 3] ?? 1, g.colors[i * 3 + 1] ?? 1, g.colors[i * 3 + 2] ?? 1]
    vertices.push(t.some((x) => x !== 0) ? { p, t, c } : { p, c })
  }
  const faces: Array<[number, number, number]> = [], facecolors: Array<[number, number, number]> = []
  for (let f = 0; f + 2 < g.index.length; f += 3) {
    const a = g.index[f], b = g.index[f + 1], d = g.index[f + 2]
    if (a >= n || b >= n || d >= n) continue
    faces.push([a, d, b])
    facecolors.push([...vertices[a].c])
  }
  return { id, name, unit: 0, extent: GEOMETRY_SHARD_REACH + 2, mode: 'solid', vertices, faces, facecolors, up: false, spin: 0, updatedAt: 0 } as ShardModel
}
