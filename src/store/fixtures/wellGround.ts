/**
 * wellGround.ts - plain ground authored for the walk under gravity wells (store/__tests__/walkWellGround.test.ts):
 * what ground built from tiles asks of a walker, and nothing copied from any tile.
 *
 * | Part (model x) | Height |
 * |---|---|
 * | -32 to 0, one shard | a gentle swell, slopes up to about 0.4 a gibson, so most heights fall between whole gibsons |
 * | 0, the seam | the second shard's edge, SEAM_LIP higher |
 * | 0 to 32, the second shard | terraces: up a gibson at 8, up two at 16, down a gibson at 24 |
 *
 * Each runs from z -32 to 32 on a grid every 2 gibsons; a riser is a cell RISER wide, all but upright.
 */
import { newShard, type ShardModel } from 'sno-core/shards'
import { withConstrain } from '../../lib/walkConstrain'

const TICKS = 120
export const SEAM_LIP = 0.25
const RISER = 1 / 8

const swell = (x: number, z: number): number => 0.9 * Math.sin(x * 0.31) * Math.cos(z * 0.23) + 0.5 * Math.sin(z * 0.4)
const flat = (x: number, z: number): number => (Math.abs(x) >= 32 ? 0 : Math.max(0, 1 - Math.max(0, Math.abs(x) - 24) / 8) * swell(x, z))

function sheet(name: string, xs: number[], height: (x: number, z: number, i: number) => number): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  const zs = Array.from({ length: 33 }, (_, i) => i * 2 - 32)
  xs.forEach((x, i) => {
    for (const z of zs) {
      const t = [x, height(x, z, i), z].map((v) => Math.round(v * TICKS))
      const p = t.map((v) => Math.floor(v / TICKS)) as [number, number, number]
      const r = t.map((v, n) => v - p[n] * TICKS) as [number, number, number]
      vertices.push(r.some((v) => v !== 0) ? { p, t: r, c: [0.3, 0.35, 0.3] } : { p, c: [0.3, 0.35, 0.3] })
    }
  })
  const at = (i: number, k: number): number => i * zs.length + k
  for (let i = 0; i + 1 < xs.length; i++) for (let k = 0; k + 1 < zs.length; k++) {
    faces.push([at(i, k), at(i + 1, k), at(i + 1, k + 1)], [at(i, k), at(i + 1, k + 1), at(i, k + 1)])
  }
  return withConstrain({ ...newShard(name), mode: 'solid', vertices, faces }, 'all')
}

/** The swell, x -32 to 0. */
export function swellGround(): ShardModel {
  return sheet('Swell', Array.from({ length: 17 }, (_, i) => i * 2 - 32), (x, z) => (x === 0 ? swell(0, z) * 0 : flat(x, z) * Math.min(1, -x / 6)))
}

/** The terraces, x 0 to 32, SEAM_LIP over the swell's edge. */
export function terraceGround(): ShardModel {
  const xs: number[] = []
  const hs: number[] = []
  let h = SEAM_LIP
  const rises: Record<number, number> = { 8: 1, 16: 2, 24: -1 }
  for (let x = 0; x <= 32; x += 2) {
    xs.push(x); hs.push(h)
    if (rises[x] !== undefined) { h += rises[x]; xs.push(x + RISER); hs.push(h) }
  }
  return sheet('Terraces', xs, (_x, _z, i) => hs[i])
}
