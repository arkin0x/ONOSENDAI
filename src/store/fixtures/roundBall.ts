/**
 * roundBall.ts - a plain round ball for the walk's tests: 1280 flat faces, corners off the whole gibsons, every face
 * a wall to WALK (store/__tests__/walkRoundBall.test.ts). And one with hills and hollows, corners on whole gibsons.
 */
import { newShard, type ShardModel } from 'sno-core/shards'
import { withConstrain } from '../../lib/walkConstrain'

/** A closed ball round its origin, 20 * 4^level faces, every face outward: its corners as unit vectors, and its faces. */
function sphere(level: number): { v: [number, number, number][]; f: [number, number, number][] } {
  const g = (1 + Math.sqrt(5)) / 2
  let v: [number, number, number][] = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]]
  let f: [number, number, number][] = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
  const unit = (p: number[]): [number, number, number] => { const l = Math.hypot(...p); return [p[0] / l, p[1] / l, p[2] / l] }
  v = v.map(unit)
  for (let n = 0; n < level; n++) {
    const mid = new Map<string, number>()
    const m = (a: number, b: number): number => { const k = a < b ? `${a},${b}` : `${b},${a}`; let i = mid.get(k); if (i === undefined) { i = v.push(unit([v[a][0] + v[b][0], v[a][1] + v[b][1], v[a][2] + v[b][2]])) - 1; mid.set(k, i) } return i }
    f = f.flatMap(([a, b, c]) => { const x = m(a, b), y = m(b, c), z = m(c, a); return [[a, x, z], [b, y, x], [c, z, y], [x, y, z]] as [number, number, number][] })
  }
  return { v, f }
}

/** A closed ball of radius `r` gibsons round its origin, 20 * 4^level faces, every face outward. */
export function roundBall(r: number, level = 3): ShardModel {
  const { v, f } = sphere(level)
  return withConstrain({ ...newShard('Ball'), mode: 'solid', extent: 128, vertices: v.map((p) => { const t = p.map((x) => Math.round(x * r * 120)), w = t.map((x) => Math.floor(x / 120)); return { p: w as [number, number, number], t: t.map((x, k) => x - w[k] * 120) as [number, number, number], c: [0.3, 0.34, 0.4] as [number, number, number] } }), faces: f }, 'all')
}

/** A ball of radius `r` with 5120 faces and its corners on whole gibsons, each `hills` of its way out further, as a share of `r` (`u`: which way it is). */
export function hillyBall(r: number, hills: (u: readonly number[]) => number = () => 0): ShardModel {
  const { v, f } = sphere(4)
  return withConstrain({ ...newShard('Ball'), mode: 'solid', extent: 128, vertices: v.map((q) => {
    const p = q.map((x) => Math.round(x * r))
    const k = 1 + hills(p.map((x) => x / r))
    return { p: p.map((x) => Math.round(x * k)) as [number, number, number], c: [0.3, 0.34, 0.4] as [number, number, number] }
  }), faces: f }, 'all')
}

/**
 * A slab, its top through its origin, with a thin fence across it at 0, `high` gibsons, and the ground beyond the fence
 * 0.3 lower. `turn` lays it: along it to the fence, off its top, across.
 */
export function fencedSlab(turn: (along: number, off: number, across: number) => [number, number, number], high: number): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: ShardModel['faces'] = []
  const box = (a0: number, a1: number, n0: number, n1: number): void => {
    const b = vertices.length
    for (const a of [a0, a1]) for (const n of [n0, n1]) for (const z of [-20, 20]) {
      const t = turn(a, n, z).map((x) => Math.round(x * 120)), w = t.map((x) => Math.floor(x / 120))
      vertices.push({ p: w as [number, number, number], t: t.map((x, k) => x - w[k] * 120) as [number, number, number], c: [0.3, 0.34, 0.4] })
    }
    for (const [p, q, r, u] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([b + p, b + q, b + r], [b + p, b + r, b + u])
  }
  box(-29.4, 0.6, -3.7, 0.3)
  box(0.6, 30.6, -3.7, 0)
  box(0.6, 0.8, 0, high + 0.3)
  return withConstrain({ ...newShard('Fence'), mode: 'solid', extent: 128, vertices, faces }, 'all')
}

/**
 * A block with a pocket from its top down, a gibson across, the walker's own at its origin: its floor 0.7 under that,
 * `deep` gibsons under the top. All its sides but the one to +z begin `foot` over the floor.
 */
export function pocket(deep: number, foot = 0): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: ShardModel['faces'] = []
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void => {
    const b = vertices.length
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) {
      const t = [x, y, z].map((q) => Math.round(q * 120)), w = t.map((q) => Math.floor(q / 120))
      vertices.push({ p: w as [number, number, number], t: t.map((q, k) => q - w[k] * 120) as [number, number, number], c: [0.3, 0.34, 0.4] })
    }
    for (const [p, q, r, u] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([b + p, b + q, b + r], [b + p, b + r, b + u])
  }
  const top = deep - 0.7
  box(-9, 9, -4.7, -0.7, -9, 9)
  box(-9, -0.55, foot - 0.7, top, -9, 9)
  box(0.55, 9, foot - 0.7, top, -9, 9)
  box(-0.55, 0.55, foot - 0.7, top, -9, -0.55)
  box(-0.55, 0.55, -0.7, top, 0.55, 9)
  return withConstrain({ ...newShard('Pocket'), mode: 'solid', extent: 128, vertices, faces }, 'all')
}
