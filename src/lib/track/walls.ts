/**
 * walls.ts - the test course as WALK's walls (owner, 2026-12-30, on the preview: "the track pieces do not have
 * collision turned on, so I can't stand or ride on them"). The same walls the game's blocks and shards are: each piece's
 * slab (its deck with its walls and roof, the round edges and the underside) as triangles, cut into one wall for each
 * aligned 32-cube it reaches and given to WALK as its extra solids (store/walkWalls.ts setExtraWalls), as a ship's WORK
 * PAD is. So a walker stands, walks and lands on the course, a ship bumps it, and the Hornet's own grip rides it, and
 * nothing about it is published (DECK-0003 §1.12).
 *
 * | Part | How |
 * |---|---|
 * | the shape | lib/track/surface.ts surfAt, the very faces the ride follows: the top across its whole width (curls included), the underside under it, each edge round in two steps, and the slab's end where a piece ends open (a lip, a mouth) |
 * | along | a row at each frame where the piece has turned or changed its section by more than a little, and at least every ROW_MAX gibsons: a straight is a few long rows, a loop many |
 * | across | the flat in one, each curl in steps of at most COL_MAX |
 * | in the world | course space to cyberspace by the laid course's three axes (whole axes, signed) and its rise; each triangle given to every 32-cube its box reaches, as model coordinates from that cube's corner gibson's middle (lib/terrain/walls.ts) |
 *
 * The gates' arches and the checkpoints' rings are not walls: the bike rides through them.
 */

import { newShard, type ShardModel, type ShardVertex } from 'sno-core/shards'
import type { WallItem } from '../../store/walkWalls'
import type { AxisName, Position } from '../space'
import type { Placed } from './course'
import { frameAt, freshFrame, freshSurf, surfAt, type Face } from './surface'
import { edgeL, edgeR } from './pieces'

/** The longest a row of the course's walls runs along, gibsons. */
export const ROW_MAX = 16
/** The turn (radians) or section change (gibsons) between rows that asks for a new one. */
const ROW_TURN = (3 * Math.PI) / 180
const ROW_SEC = 0.5
/** The widest a curl's step across is, gibsons. */
export const COL_MAX = 3
/** The walls' cubes: 2^5 = 32 gibsons a side, as the WORK PAD's. */
export const TRACK_WALL_HEIGHT = 5
const SIDE = 2 ** TRACK_WALL_HEIGHT

/** Triangles, nine numbers each (three corners), and the outward normal of each, three numbers. */
export interface Tris { p: number[]; n: number[] }

const S = freshSurf()
const F = freshFrame()
const F2 = freshFrame()

/** The rows a piece's walls are made at: how far along each is. */
export function wallRows(pl: Placed): number[] {
  const rows = [0]
  let last = 0
  frameAt(pl, 0, F2)
  const T0 = [...F2.T], U0 = [...F2.U], sec0 = { ...F2.sec }
  for (let i = 1; i < pl.n; i++) {
    const s = Math.min(pl.L, i * pl.step)
    const f = frameAt(pl, s, F)
    const turn = Math.acos(Math.min(1, f.T[0] * T0[0] + f.T[1] * T0[1] + f.T[2] * T0[2])) + Math.acos(Math.min(1, f.U[0] * U0[0] + f.U[1] * U0[1] + f.U[2] * U0[2]))
    const sec = Math.max(Math.abs(f.sec.aL - sec0.aL), Math.abs(f.sec.aR - sec0.aR), Math.abs(f.sec.lL - sec0.lL), Math.abs(f.sec.lR - sec0.lR), Math.abs(f.sec.th - sec0.th))
    if (turn > ROW_TURN || sec > ROW_SEC || s - last >= ROW_MAX - 1e-9 || i === pl.n - 1) {
      rows.push(s)
      last = s
      for (let k = 0; k < 3; k++) { T0[k] = f.T[k]; U0[k] = f.U[k] }
      Object.assign(sec0, f.sec)
    }
  }
  if (rows[rows.length - 1] < pl.L - 1e-6) rows.push(pl.L)
  return rows
}

/** How many steps each curl of a piece takes across (the most it needs anywhere along it). */
function curlSteps(pl: Placed, rows: readonly number[]): [number, number] {
  let l = 0, r = 0
  for (const s of rows) { const f = frameAt(pl, s, F); l = Math.max(l, f.sec.lL); r = Math.max(r, f.sec.lR) }
  return [l > 1e-6 ? Math.ceil(l / COL_MAX) : 0, r > 1e-6 ? Math.ceil(r / COL_MAX) : 0]
}

/** The places across the top at `s`: the left curl's steps, the flat's two ends, the right curl's steps. */
function columns(pl: Placed, s: number, nl: number, nr: number, out: number[]): number[] {
  const f = frameAt(pl, s, F)
  out.length = 0
  const eL = edgeL(f.sec), eR = edgeR(f.sec), a = -f.sec.aL, b = f.sec.aR
  for (let k = 0; k < nl; k++) out.push(eL + ((a - eL) * k) / nl)
  out.push(a, b)
  for (let k = 1; k <= nr; k++) out.push(b + ((eR - b) * k) / nr)
  return out
}

/** One quad as two triangles, turned so its face looks along `n`. */
function quad(t: Tris, a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], n: readonly number[]): void {
  tri(t, a, b, c, n)
  tri(t, a, c, d, n)
}

function tri(t: Tris, a: readonly number[], b: readonly number[], c: readonly number[], n: readonly number[]): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx
  const area = Math.hypot(cx, cy, cz)
  if (area < 1e-9) return
  const flip = cx * n[0] + cy * n[1] + cz * n[2] < 0
  if (flip) t.p.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2])
  else t.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
  t.n.push(n[0], n[1], n[2])
}

const at = (pl: Placed, face: Face, s: number, w: number): { p: number[]; n: number[] } => {
  surfAt(pl, face, s, w, S)
  return { p: [S.p[0], S.p[1], S.p[2]], n: [S.n[0], S.n[1], S.n[2]] }
}
const mid = (a: readonly number[], b: readonly number[]): number[] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
const unit = (v: number[]): number[] => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }

/** One piece's slab as triangles, in course space. */
export function pieceTris(pl: Placed, t: Tris = { p: [], n: [] }): Tris {
  const rows = wallRows(pl)
  const [nl, nr] = curlSteps(pl, rows)
  const cols: number[] = [], cols2: number[] = []
  const CAP = [0, Math.PI / 2, Math.PI]
  for (let r = 0; r + 1 < rows.length; r++) {
    const s0 = rows[r], s1 = rows[r + 1]
    const c0 = columns(pl, s0, nl, nr, cols).slice(), c1 = columns(pl, s1, nl, nr, cols2).slice()
    for (let k = 0; k + 1 < c0.length; k++) {
      if (Math.abs(c0[k + 1] - c0[k]) < 1e-6 && Math.abs(c1[k + 1] - c1[k]) < 1e-6) continue
      for (const face of ['top', 'under'] as const) {
        const a = at(pl, face, s0, c0[k]), b = at(pl, face, s0, c0[k + 1]), c = at(pl, face, s1, c1[k + 1]), d = at(pl, face, s1, c1[k])
        quad(t, a.p, b.p, c.p, d.p, unit(mid(mid(a.n, b.n), mid(c.n, d.n))))
      }
    }
    // Round each edge in two steps, from the top to the underside.
    for (const face of ['capL', 'capR'] as const) {
      for (let k = 0; k + 1 < CAP.length; k++) {
        const a = at(pl, face, s0, CAP[k]), b = at(pl, face, s0, CAP[k + 1]), c = at(pl, face, s1, CAP[k + 1]), d = at(pl, face, s1, CAP[k])
        quad(t, a.p, b.p, c.p, d.p, unit(mid(mid(a.n, b.n), mid(c.n, d.n))))
      }
    }
  }
  // An open end: the slab's end, top to underside, across.
  const ends: Array<[number, number]> = []
  if (pl.prev === null) ends.push([0, -1])
  if (pl.next === null) ends.push([pl.L, 1])
  for (const [s, sign] of ends) {
    const f = frameAt(pl, s, F)
    const n = [f.T[0] * sign, f.T[1] * sign, f.T[2] * sign]
    const c = columns(pl, s, nl, nr, cols).slice()
    for (let k = 0; k + 1 < c.length; k++) {
      if (Math.abs(c[k + 1] - c[k]) < 1e-6) continue
      const a = at(pl, 'top', s, c[k]).p, b = at(pl, 'top', s, c[k + 1]).p, cc = at(pl, 'under', s, c[k + 1]).p, d = at(pl, 'under', s, c[k]).p
      quad(t, a, b, cc, d, n)
    }
  }
  return t
}

/** The whole course's slabs as triangles, in course space. */
export function courseTris(course: { placed: readonly Placed[] }): Tris {
  const t: Tris = { p: [], n: [] }
  for (const pl of course.placed) pieceTris(pl, t)
  return t
}

/** A course laid in the world: its start's gibson, course +X, +Y and +Z as cyberspace axes, and how far its deck sits over that gibson's middle along +Y. */
export interface LaidAxes { origin: Position; right: { axis: AxisName; dir: 1 | -1 }; up: { axis: AxisName; dir: 1 | -1 }; back: { axis: AxisName; dir: 1 | -1 }; rise: number }

const IDX: Record<AxisName, 0 | 1 | 2> = { x: 0, y: 1, z: 2 }
const NAMES: readonly AxisName[] = ['x', 'y', 'z']

/** A course-space point as cyberspace offsets from the laid origin gibson's middle, into `out`. */
export function toWorld(l: LaidAxes, x: number, y: number, z: number, out: number[]): number[] {
  out[0] = 0; out[1] = 0; out[2] = 0
  out[IDX[l.right.axis]] += x * l.right.dir
  out[IDX[l.up.axis]] += (y + l.rise) * l.up.dir
  out[IDX[l.back.axis]] += z * l.back.dir
  return out
}

/** A cyberspace offset from the laid origin's middle back into course space. */
export function toCourse(l: LaidAxes, w: readonly number[], out: number[]): number[] {
  out[0] = w[IDX[l.right.axis]] * l.right.dir
  out[1] = w[IDX[l.up.axis]] * l.up.dir - l.rise
  out[2] = w[IDX[l.back.axis]] * l.back.dir
  return out
}

const WHITE: [number, number, number] = [1, 1, 1]
/** A model coordinate as whole units and ticks (120 a unit). */
function vertex(v: readonly number[]): ShardVertex {
  const q = [Math.round(v[0] * 120), Math.round(v[1] * 120), Math.round(v[2] * 120)]
  const p: [number, number, number] = [Math.floor(q[0] / 120), Math.floor(q[1] / 120), Math.floor(q[2] / 120)]
  const t: [number, number, number] = [q[0] - p[0] * 120, q[1] - p[1] * 120, q[2] - p[2] * 120]
  return t.some((x) => x !== 0) ? { p, t, c: WHITE } : { p, c: WHITE }
}

const floorDiv = (a: bigint, b: bigint): bigint => (a >= 0n ? a / b : -((-a + b - 1n) / b))

/**
 * The course's walls in the world: one WallItem per 32-cube its slabs reach, each holding the triangles whose box
 * reaches that cube, from its corner gibson's middle. Mine, so trusted; never a block of the field.
 */
export function courseWallItems(tris: Tris, l: LaidAxes, plane: number, key = 'track'): WallItem[] {
  const B = BigInt(SIDE)
  const o = [l.origin.x, l.origin.y, l.origin.z]
  const base = o.map((v) => floorDiv(v, B))
  const rem = o.map((v, i) => Number(v - base[i] * B))
  const cubes = new Map<string, { c: number[]; vertices: ShardVertex[]; faces: Array<[number, number, number]> }>()
  const w = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  for (let i = 0; i < tris.p.length; i += 9) {
    for (let k = 0; k < 3; k++) {
      toWorld(l, tris.p[i + k * 3], tris.p[i + k * 3 + 1], tris.p[i + k * 3 + 2], w[k])
      for (let a = 0; a < 3; a++) w[k][a] += rem[a]
    }
    const lo = [0, 1, 2].map((a) => Math.floor(Math.min(w[0][a], w[1][a], w[2][a]) / SIDE))
    const hi = [0, 1, 2].map((a) => Math.floor(Math.max(w[0][a], w[1][a], w[2][a]) / SIDE))
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const k = `${x},${y},${z}`
      let cube = cubes.get(k)
      if (!cube) cubes.set(k, (cube = { c: [x, y, z], vertices: [], faces: [] }))
      const n = cube.vertices.length
      for (let v = 0; v < 3; v++) cube.vertices.push(vertex([w[v][0] - x * SIDE, w[v][1] - y * SIDE, w[v][2] - z * SIDE]))
      cube.faces.push([n, n + 1, n + 2])
    }
  }
  const items: WallItem[] = []
  for (const cube of cubes.values()) {
    const corner = cube.c.map((v, i) => (base[i] + BigInt(v)) * B)
    const shard: ShardModel = { ...newShard('Test course'), unit: 0, extent: 64, mode: 'solid', vertices: cube.vertices, faces: cube.faces, up: false, spin: 0, extra: { constrain: 'all' } }
    items.push({
      key: `${key}:${NAMES.map((a, i) => `${a}${corner[i]}`).join(',')}`,
      at: { x: corner[0], y: corner[1], z: corner[2] },
      height: TRACK_WALL_HEIGHT,
      plane: plane as WallItem['plane'],
      shard,
      mine: true,
    })
  }
  return items
}
