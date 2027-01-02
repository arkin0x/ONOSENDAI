/**
 * shardWalls.ts - a walker against the still shards standing on a well's curved surface (owner, 2027-01-01: "Constrain
 * for still shards on wells ... Give each well shard a wallMesh, cached, posed by wellShardMatrix + wellShardFit. Honor
 * constrainOf/blocks. Run sweepHit in the well walker's sweep, with ground meaning a normal mostly along local up, plus
 * snap and the camera test"). The faces are the world's own (lib/walkConstrain.ts wallMesh and sweepHit: the shard's
 * `constrain`, mode and opacity decide which stop a walker, exactly as in the world), each shard's posed into the well's
 * frame by the matrix it is drawn with. Up is away from the core's centre, as the pull makes it.
 *
 * | Case | What happens |
 * |---|---|
 * | coming down onto a face mostly along up (GROUND) | stood on it: the feet on the face, the speed into it gone |
 * | walking into any other face | held short of it, the speed into it gone, the rest of the move slides along it |
 * | a low edge in the way, on the ground | stepped up onto it when it is no higher than one layer (the wells' step, as the builds' one) and there is room over it |
 * | the head under a face | held under it, the speed up gone |
 * | walking on along a top | kept on it (standing); down a slope, put back on it within the snap's gap (snapShardWalls) |
 *
 * A shard that moves (`anim`) stops nothing here yet: motion pieces on wells come later (owner, 2027-01-01).
 */

import { enclosed, sweepHit, type WallMesh } from '../walkConstrain'
import { BODY } from './collide'

type V = Float64Array | number[]

/** One still shard's faces where it stands: its walls in its model's render frame, and the matrix into the well's. */
export interface ShardWall {
  mesh: WallMesh
  /** Model render frame (model units) to the well's frame (gibsons from its centre), column major. */
  m: Float64Array
  /** The inverse. */
  inv: Float64Array
  /** Where its faces reach in the well's frame, a box (gibsons). */
  min: [number, number, number]
  max: [number, number, number]
}

/** A face whose normal is at least this along up is ground: stood on, never a wall (about 45 degrees). */
export const GROUND = 0.7
/** The feet's ray runs this far over the feet, gibsons: the face stood on is never met by a move along it. */
const FOOT = 0.02
/** The head's height over the feet for the sweep, gibsons (lib/wellGrid/collide.ts HEAD). */
const HEAD = BODY - 0.02
/** How far short of a face the walker is held, gibsons: a wall square to it, and a floor over it. */
const CLEAR = 0.05
const EPS = 1e-4
/** At most this many slides in one move. */
const SLIDES = 3

const len3 = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z)

/** 4x4 column-major product. */
function mul(a: ArrayLike<number>, b: ArrayLike<number>): Float64Array {
  const out = new Float64Array(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return out
}

/** The inverse of an affine 4x4 (column major). */
function invAffine(m: ArrayLike<number>): Float64Array {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10]
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g
  const det = a * A + b * B + c * C
  const k = 1 / det
  const out = new Float64Array(16)
  out[0] = A * k; out[4] = -(b * i - c * h) * k; out[8] = (b * f - c * e) * k
  out[1] = B * k; out[5] = (a * i - c * g) * k; out[9] = -(a * f - c * d) * k
  out[2] = C * k; out[6] = -(a * h - b * g) * k; out[10] = (a * e - b * d) * k
  out[15] = 1
  for (let r = 0; r < 3; r++) out[12 + r] = -(out[r] * m[12] + out[4 + r] * m[13] + out[8 + r] * m[14])
  return out
}

/**
 * A shard's walls posed where it stands: `stand` its standing frame in the well (lib/wellGrid/shardPose.ts
 * wellShardMatrix), `lift` how far up that frame its origin is drawn (scene/WellBuilds.tsx Fitted), `s` gibsons a model
 * unit (2^unit). Its faces are in the render frame (z flipped), as the draw's are. Null when it stops nothing.
 */
export function poseShardWall(mesh: WallMesh, stand: ArrayLike<number>, lift: number, s: number): ShardWall | null {
  if (!mesh.min || !mesh.max) return null
  // The render frame's z flip undone, the size, then the lift up the frame: the draw's own chain.
  const local = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, -s, 0, 0, lift, 0, 1]
  const m = mul(stand, local)
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const x of [mesh.min[0], mesh.max[0]]) for (const y of [mesh.min[1], mesh.max[1]]) for (const z of [mesh.min[2], mesh.max[2]]) {
    for (let r = 0; r < 3; r++) {
      const w = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]
      if (w < min[r]) min[r] = w
      if (w > max[r]) max[r] = w
    }
  }
  return { mesh, m, inv: invAffine(m), min, max }
}

const O = [0, 0, 0] as [number, number, number]
const D = [0, 0, 0] as [number, number, number]

/** The first face of `walls` the segment from `o` along `d` meets, (0, 1] along it, and its normal in the well's frame facing the segment; null for none. */
export function firstShardWall(walls: readonly ShardWall[], o: ArrayLike<number>, d: ArrayLike<number>): { s: number; n: [number, number, number] } | null {
  let best: { s: number; n: [number, number, number] } | null = null
  const lo = [0, 1, 2].map((k) => Math.min(o[k], o[k] + d[k]))
  const hi = [0, 1, 2].map((k) => Math.max(o[k], o[k] + d[k]))
  for (const w of walls) {
    if (lo[0] > w.max[0] + EPS || hi[0] < w.min[0] - EPS || lo[1] > w.max[1] + EPS || hi[1] < w.min[1] - EPS || lo[2] > w.max[2] + EPS || hi[2] < w.min[2] - EPS) continue
    const v = w.inv
    for (let r = 0; r < 3; r++) {
      O[r] = v[r] * o[0] + v[4 + r] * o[1] + v[8 + r] * o[2] + v[12 + r]
      D[r] = v[r] * d[0] + v[4 + r] * d[1] + v[8 + r] * d[2]
    }
    const hit = sweepHit(w.mesh, O, D, 0)
    if (!hit || (best && hit.s >= best.s)) continue
    // The normal into the well's frame: the matrix is a turn, a flip and one size, so its own linear part turns it.
    const m = w.m
    let nx = m[0] * hit.n[0] + m[4] * hit.n[1] + m[8] * hit.n[2]
    let ny = m[1] * hit.n[0] + m[5] * hit.n[1] + m[9] * hit.n[2]
    let nz = m[2] * hit.n[0] + m[6] * hit.n[1] + m[10] * hit.n[2]
    const l = len3(nx, ny, nz)
    nx /= l; ny /= l; nz /= l
    if (nx * d[0] + ny * d[1] + nz * d[2] > 0) { nx = -nx; ny = -ny; nz = -nz }
    best = { s: hit.s, n: [nx, ny, nz] }
  }
  return best
}

const UP = [0, 0, 0]
/** The unit up at `p` (away from the centre) into UP, or false at the centre. */
function upAt(p: ArrayLike<number>): boolean {
  const r = len3(p[0], p[1], p[2])
  if (r < 1e-9) return false
  UP[0] = p[0] / r; UP[1] = p[1] / r; UP[2] = p[2] / r
  return true
}

const SO = [0, 0, 0]
const SD = [0, 0, 0]
/** The first face the move from `a` to `p` meets at `height` over the feet (each end's own up), or null. */
function bodyHit(walls: readonly ShardWall[], a: V, p: V, height: number): { s: number; n: [number, number, number] } | null {
  if (!upAt(a)) return null
  SO[0] = a[0] + UP[0] * height; SO[1] = a[1] + UP[1] * height; SO[2] = a[2] + UP[2] * height
  if (!upAt(p)) return null
  SD[0] = p[0] + UP[0] * height - SO[0]; SD[1] = p[1] + UP[1] * height - SO[1]; SD[2] = p[2] + UP[2] * height - SO[2]
  if (len3(SD[0], SD[1], SD[2]) < 1e-9) return null
  return firstShardWall(walls, SO, SD)
}

/**
 * The heights over the feet the body's sweep asks at: its feet, a quarter up, its middle and its head. The quarter: a
 * flat base is a plane on the curve, so near its edge the ground falls away under it, and the feet alone passed under
 * its lip there (the eye then under the shard, 2027-01-01).
 */
const HEIGHTS = [FOOT, BODY / 4, BODY / 2, HEAD]

/**
 * The first face the body meets moving from `a` to `p`: the index into HEIGHTS it met at (`at`), `feet` for 0. An
 * underside (a face looking down) counts only for the head: under the body's head it is a flat base's lip lifted off
 * the curve, over feet beside its side, and a jump pressed against that side was held there (2027-01-01).
 */
function bodyFirst(walls: readonly ShardWall[], a: V, p: V): { s: number; n: [number, number, number]; feet: boolean; at: number } | null {
  let best: { s: number; n: [number, number, number]; feet: boolean; at: number } | null = null
  upAt(a)
  const u0 = UP[0], u1 = UP[1], u2 = UP[2]
  for (let q = 0; q < HEIGHTS.length; q++) {
    const h = bodyHit(walls, a, p, HEIGHTS[q])
    if (!h || (best && h.s >= best.s)) continue
    if (q < HEIGHTS.length - 1 && h.n[0] * u0 + h.n[1] * u1 + h.n[2] * u2 <= -GROUND) continue
    best = { ...h, feet: q === 0, at: q }
  }
  return best
}

const DN = [0, 0, 0]
/** The ground face under `p` within `reach` gibsons of the feet ray's height: how far under the feet it is (negative: over them), or NaN. */
function groundUnder(walls: readonly ShardWall[], p: V, reach: number, n?: V): number {
  if (!upAt(p)) return NaN
  const top = FOOT + 0.3
  SO[0] = p[0] + UP[0] * top; SO[1] = p[1] + UP[1] * top; SO[2] = p[2] + UP[2] * top
  DN[0] = -UP[0] * (top + reach); DN[1] = -UP[1] * (top + reach); DN[2] = -UP[2] * (top + reach)
  const hit = firstShardWall(walls, SO, DN)
  if (!hit) return NaN
  if (hit.n[0] * UP[0] + hit.n[1] * UP[1] + hit.n[2] * UP[2] < GROUND) return NaN
  if (n) { n[0] = UP[0]; n[1] = UP[1]; n[2] = UP[2] }
  return hit.s * (top + reach) - top
}

/**
 * The walker's feet moved from `p0` to `p` (well frame, gibsons): `p` and `v` are changed so its body goes through no
 * face of `walls`, stepping up one edge no higher than `step` while `grounded`. True when it ends standing on a face
 * mostly along up; `n` is then its up there (out of the centre, as on a build's top).
 */
export function sweepShardWalls(walls: readonly ShardWall[], p0: V, p: V, v: V, grounded: boolean, n: V, step: number, floor = 0): boolean {
  if (walls.length === 0) return false
  // Swept where the move ends up: the core holds the walker on its surface after this (lib/gravityWell/wellWalk.ts), so a
  // move pressed down into the core is swept along the surface. Swept down there, the feet's ray passed under a base's
  // lip (a flat base is a plane on the curve, over the ground at its edge) and the core then lifted the walker up inside
  // the shard: walking into a shard for a second or so got you in (owner, 2027-01-02).
  atLeast(p0, floor)
  atLeast(p, floor)
  const a = [p0[0], p0[1], p0[2]]
  // Already in a shard where it starts (one placed round you): let it walk out.
  const startIn = insideShardWalls(walls, a)
  let standing = false
  let stepped = false
  let met = false
  const dir = [0, 0, 0]
  for (let s = 0; s < SLIDES; s++) {
    const dx = p[0] - a[0], dy = p[1] - a[1], dz = p[2] - a[2]
    const L = len3(dx, dy, dz)
    met = false
    if (L < 1e-9) break
    dir[0] = dx / L; dir[1] = dy / L; dir[2] = dz / L
    const hit = bodyFirst(walls, a, p)
    if (!hit) break
    met = true
    upAt(a)
    const along = hit.n[0] * UP[0] + hit.n[1] * UP[1] + hit.n[2] * UP[2]
    const ground = along >= GROUND
    if (hit.at < HEIGHTS.length - 1 && !ground && (grounded || standing) && !stepped) {
      // A low edge in the way: the same move a step up, when nothing of the body meets a face there and on the way up,
      // and a top to stand on no higher than the step. Met anywhere under the head: a flat base is a plane on the curve,
      // so near its edge the ground falls away under it and the feet can pass under its lip while higher up meets it.
      const ua = [UP[0], UP[1], UP[2]]
      const a2 = [a[0] + ua[0] * step, a[1] + ua[1] * step, a[2] + ua[2] * step]
      upAt(p)
      const p2 = [p[0] + UP[0] * step, p[1] + UP[1] * step, p[2] + UP[2] * step]
      const head = [a[0] + ua[0] * HEAD, a[1] + ua[1] * HEAD, a[2] + ua[2] * HEAD]
      const clearUp = !firstShardWall(walls, head, [ua[0] * step, ua[1] * step, ua[2] * step])
      const clearOn = clearUp && !bodyFirst(walls, a2, p2)
      if (clearOn) {
        // Onto the top: down from the raised end to the face under it, which must be ground within the step.
        const under = groundUnder(walls, p2, step)
        if (!Number.isNaN(under) && under >= -EPS) {
          upAt(p2)
          const to = Math.max(0, under - EPS)
          p[0] = p2[0] - UP[0] * to; p[1] = p2[1] - UP[1] * to; p[2] = p2[2] - UP[2] * to
          a[0] = a2[0]; a[1] = a2[1]; a[2] = a2[2]
          standing = true
          stepped = true
          n[0] = UP[0]; n[1] = UP[1]; n[2] = UP[2]
          met = false
          break
        }
      }
    }
    const t = ground
      ? Math.max(0, hit.s * L - EPS / Math.max(-(dir[0] * hit.n[0] + dir[1] * hit.n[1] + dir[2] * hit.n[2]), 1e-3))
      : Math.max(0, hit.s * L - CLEAR / Math.max(-(dir[0] * hit.n[0] + dir[1] * hit.n[1] + dir[2] * hit.n[2]), 1e-6))
    const hx = a[0] + dir[0] * t, hy = a[1] + dir[1] * t, hz = a[2] + dir[2] * t
    const nn = hit.n
    // The speed into the face gone (on ground: the speed down), and the rest of the move along it.
    const vin = v[0] * nn[0] + v[1] * nn[1] + v[2] * nn[2]
    if (vin < 0) { v[0] -= vin * nn[0]; v[1] -= vin * nn[1]; v[2] -= vin * nn[2] }
    const left = 1 - t / L
    let rx = dx * left, ry = dy * left, rz = dz * left
    const rin = rx * nn[0] + ry * nn[1] + rz * nn[2]
    if (rin < 0) { rx -= rin * nn[0]; ry -= rin * nn[1]; rz -= rin * nn[2] }
    a[0] = hx; a[1] = hy; a[2] = hz
    if (ground && hit.feet) {
      standing = true
      upAt(a)
      n[0] = UP[0]; n[1] = UP[1]; n[2] = UP[2]
      // The face was met by the feet ray, a hair over the feet: the feet up that hair, onto the face.
      a[0] += UP[0] * (FOOT - EPS); a[1] += UP[1] * (FOOT - EPS); a[2] += UP[2] * (FOOT - EPS)
    }
    p[0] = a[0] + rx; p[1] = a[1] + ry; p[2] = a[2] + rz
  }
  // Out of slides while still meeting faces: the move ends where it was last held.
  if (met) { p[0] = a[0]; p[1] = a[1]; p[2] = a[2] }
  // Walking on along a top: still standing on it while a ground face is right under the feet. And coming down onto
  // one by less than the feet ray's hair in a step (a slow start of a fall), its top passed this move: stood on it.
  const drop = Math.max(0, len3(p0[0], p0[1], p0[2]) - len3(p[0], p[1], p[2]))
  if (!standing && (grounded || stepped || drop > 0)) {
    const under = groundUnder(walls, p, FOOT + EPS, n)
    if (!Number.isNaN(under) && under <= FOOT + EPS && under >= -FOOT - drop) {
      upAt(p)
      p[0] -= UP[0] * under; p[1] -= UP[1] * under; p[2] -= UP[2] * under
      standing = true
    }
  }
  // Never ending inside a shard: back where the move started, its speed across gone, as a block's cell holds it
  // (lib/wellGrid/collide.ts). A move the slides could not finish cleanly is lost, never let through a face.
  if (!startIn && insideShardWalls(walls, p)) {
    p[0] = p0[0]; p[1] = p0[1]; p[2] = p0[2]
    upAt(p)
    const vr = v[0] * UP[0] + v[1] * UP[1] + v[2] * UP[2]
    v[0] = vr * UP[0]; v[1] = vr * UP[1]; v[2] = vr * UP[2]
    if (!grounded) standing = false
  }
  if (standing) {
    upAt(p)
    const vr = v[0] * UP[0] + v[1] * UP[1] + v[2] * UP[2]
    if (vr < 0) { v[0] -= vr * UP[0]; v[1] -= vr * UP[1]; v[2] -= vr * UP[2] }
  }
  return standing
}

/** The point moved out from the centre to `r` when it is nearer than that. */
function atLeast(p: V, r: number): void {
  const rho = len3(p[0], p[1], p[2])
  if (rho >= r || rho < 1e-9) return
  p[0] *= r / rho; p[1] *= r / rho; p[2] *= r / rho
}

const IN = [0, 0, 0] as [number, number, number]
/** Whether the point `q` (the well's frame) is inside one of the closed solids of `walls`. */
export function inShardWalls(walls: readonly ShardWall[], q: ArrayLike<number>): boolean {
  for (const w of walls) {
    if (q[0] < w.min[0] - EPS || q[0] > w.max[0] + EPS || q[1] < w.min[1] - EPS || q[1] > w.max[1] + EPS || q[2] < w.min[2] - EPS || q[2] > w.max[2] + EPS) continue
    const v = w.inv
    for (let r = 0; r < 3; r++) IN[r] = v[r] * q[0] + v[4 + r] * q[1] + v[8 + r] * q[2] + v[12 + r]
    if (enclosed(w.mesh, IN)) return true
  }
  return false
}

const BODY_AT = [0, 0, 0]
/** Whether a body standing at `p` (its feet a hair over it, up to its head) is inside a shard of `walls`. */
export function insideShardWalls(walls: readonly ShardWall[], p: V): boolean {
  if (!upAt(p)) return false
  for (const h of HEIGHTS) {
    BODY_AT[0] = p[0] + UP[0] * h; BODY_AT[1] = p[1] + UP[1] * h; BODY_AT[2] = p[2] + UP[2] * h
    if (inShardWalls(walls, BODY_AT)) return true
  }
  return false
}

/**
 * Whether a walker standing at `p` could step onto the shard face it meets `t` gibsons along the level way `d` (a unit
 * vector): its body raised by `step` and moved just past that face meets nothing on the way, nothing is over its head,
 * and there is a top to stand on within the step (as sweepShardWalls steps up). Such a face is a stair's riser, not a wall.
 */
export function shardStepOnto(walls: readonly ShardWall[], p: V, d: ArrayLike<number>, t: number, step: number): boolean {
  if (!upAt(p)) return false
  const u = [UP[0], UP[1], UP[2]]
  const head = [p[0] + u[0] * HEAD, p[1] + u[1] * HEAD, p[2] + u[2] * HEAD]
  if (firstShardWall(walls, head, [u[0] * step, u[1] * step, u[2] * step])) return false
  const a2 = [p[0] + u[0] * step, p[1] + u[1] * step, p[2] + u[2] * step]
  const past = t + 0.1
  const p2 = [a2[0] + d[0] * past, a2[1] + d[1] * past, a2[2] + d[2] * past]
  if (bodyFirst(walls, a2, p2)) return false
  const under = groundUnder(walls, p2, step)
  return !Number.isNaN(under) && under >= -EPS
}

/**
 * A walker that stood on a shard's top walking on: put back on the ground face under it when that is within `gap` below
 * its feet (down a slope, off a lip). True when it was; `n` is its up.
 */
export function snapShardWalls(walls: readonly ShardWall[], p: V, gap: number, n: V): boolean {
  if (walls.length === 0) return false
  const under = groundUnder(walls, p, gap, n)
  if (Number.isNaN(under) || under < -1e-3 || under > gap) return false
  upAt(p)
  p[0] -= UP[0] * under; p[1] -= UP[1] * under; p[2] -= UP[2] * under
  return true
}
