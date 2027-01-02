/**
 * surface.ts - a point on a laid piece (lib/track/course.ts Placed) from two numbers, how far along and how far across
 * (TRACK-KIT.md section 7: "the bike's place on it is two numbers ... no rays, no collision mesh"), and the reverse for
 * a rider coming down out of the air. Plain numbers in course space; nothing allocated on the way.
 *
 * The four faces of the slab, as a rider goes round its section:
 *
 * | Face | Where | Across |
 * |---|---|---|
 * | top | the deck, walls and roof included | `w` is u: 0 the middle, + your right as you ride, from the left edge to the right |
 * | capR, capL | the round edge (radius half the slab's thickness), when you run off the side | `w` is the angle round it: 0 at the top, pi at the bottom |
 * | under | the underside, a road too (TRACK-KIT section 4) | `w` is u again, measured as on the top |
 */

import { sectionOf, sectionPoint, edgeL, edgeR, type Section } from './pieces'
import type { Placed } from './course'

export type Face = 'top' | 'under' | 'capL' | 'capR'
export type V3 = [number, number, number]

/** The frame at `s` along a piece, lerped between its two nearest frames. */
export interface FrameAt { p: V3; T: V3; U: V3; R: V3; dir: V3; sec: Section; i: number }

export const freshFrame = (): FrameAt => ({ p: [0, 0, 0], T: [0, 0, -1], U: [0, 1, 0], R: [1, 0, 0], dir: [0, 0, -1], sec: { aL: 11, aR: 11, lL: 0, lR: 0, rL: 12, rR: 12, tL: 90, tR: 90, th: 2 }, i: 0 })

const secA: Section = { aL: 0, aR: 0, lL: 0, lR: 0, rL: 0, rR: 0, tL: 0, tR: 0, th: 0 }
const secB: Section = { aL: 0, aR: 0, lL: 0, lR: 0, rL: 0, rR: 0, tL: 0, tR: 0, th: 0 }

function lerp3(src: Float64Array, i: number, k: number, out: V3, unit: boolean): void {
  const a = i * 3, b = a + 3
  out[0] = src[a] + (src[b] - src[a]) * k
  out[1] = src[a + 1] + (src[b + 1] - src[a + 1]) * k
  out[2] = src[a + 2] + (src[b + 2] - src[a + 2]) * k
  if (unit) { const l = Math.hypot(out[0], out[1], out[2]) || 1; out[0] /= l; out[1] /= l; out[2] /= l }
}

export function frameAt(pl: Placed, s: number, out: FrameAt): FrameAt {
  const x = Math.min(pl.n - 1, Math.max(0, s / pl.step))
  const i = Math.min(pl.n - 2, Math.floor(x)), k = x - i
  lerp3(pl.p, i, k, out.p, false)
  lerp3(pl.T, i, k, out.T, true)
  lerp3(pl.U, i, k, out.U, true)
  lerp3(pl.R, i, k, out.R, true)
  lerp3(pl.dir, i, k, out.dir, true)
  sectionOf(pl.sec, i, secA); sectionOf(pl.sec, i + 1, secB)
  const o = out.sec
  o.aL = secA.aL + (secB.aL - secA.aL) * k; o.aR = secA.aR + (secB.aR - secA.aR) * k
  o.lL = secA.lL + (secB.lL - secA.lL) * k; o.lR = secA.lR + (secB.lR - secA.lR) * k
  o.rL = secA.rL + (secB.rL - secA.rL) * k; o.rR = secA.rR + (secB.rR - secA.rR) * k
  o.tL = secA.tL + (secB.tL - secA.tL) * k; o.tR = secA.tR + (secB.tR - secA.tR) * k
  o.th = secA.th + (secB.th - secA.th) * k
  out.i = i
  return out
}

/** A point on a face: where, its outward normal (your up), and the section there. */
export interface SurfAt { p: V3; n: V3; sec: Section }
export const freshSurf = (): SurfAt => ({ p: [0, 0, 0], n: [0, 1, 0], sec: { aL: 11, aR: 11, lL: 0, lR: 0, rL: 12, rR: 12, tL: 90, tR: 90, th: 2 } })

const fr = freshFrame()
const sp = new Float64Array(6)

/** The deck's top at `u` across: point, normal, and the way outward across it (toward the nearer edge), into the arrays. */
function deck(f: FrameAt, u: number, p: V3, n: V3, out?: V3): void {
  sectionPoint(f.sec, u, sp)
  const [x, y, nx, ny, dx, dy] = sp
  for (let k = 0; k < 3; k++) {
    p[k] = f.p[k] + f.R[k] * x + f.U[k] * y
    n[k] = f.R[k] * nx + f.U[k] * ny
    if (out) out[k] = f.R[k] * dx + f.U[k] * dy
  }
}

const eP: V3 = [0, 0, 0], eN: V3 = [0, 0, 0], eA: V3 = [0, 0, 0]

/** Where `face` is at `s` along and `w` across (lib/track/surface.ts table), into `out`. */
export function surfAt(pl: Placed, face: Face, s: number, w: number, out: SurfAt): SurfAt {
  const f = frameAt(pl, s, fr)
  const sec = f.sec
  const o = out.sec
  o.aL = sec.aL; o.aR = sec.aR; o.lL = sec.lL; o.lR = sec.lR; o.rL = sec.rL; o.rR = sec.rR; o.tL = sec.tL; o.tR = sec.tR; o.th = sec.th
  if (face === 'top' || face === 'under') {
    deck(f, w, out.p, out.n)
    if (face === 'under') for (let k = 0; k < 3; k++) { out.p[k] -= out.n[k] * sec.th; out.n[k] = -out.n[k] }
    return out
  }
  // Round the edge: about a line half the slab's thickness under the edge's top.
  deck(f, face === 'capR' ? edgeR(sec) : edgeL(sec), eP, eN, eA)
  const r = sec.th / 2, c = Math.cos(w), sn = Math.sin(w)
  for (let k = 0; k < 3; k++) {
    const radial = eN[k] * c + eA[k] * sn
    out.p[k] = eP[k] - eN[k] * r + radial * r
    out.n[k] = radial
  }
  return out
}

/** Whether a section's two edges meet (a tunnel closed overhead): crossing one edge comes out at the other. */
export function edgesMeet(pl: Placed, s: number): boolean {
  const f = frameAt(pl, s, fr)
  if (f.sec.lL < 1 || f.sec.lR < 1) return false
  deck(f, edgeL(f.sec), eP, eN)
  const x = eP[0], y = eP[1], z = eP[2]
  deck(f, edgeR(f.sec), eP, eN)
  return Math.hypot(eP[0] - x, eP[1] - y, eP[2] - z) < 1.2
}

/**
 * Where a point in the air stands against the course: the nearest laid piece's deck under it, as how far along, how far
 * across and how high over the top (negative: through it), or null when no piece is near. Asked only in the air and on
 * getting on, through a table of every frame by 32 g cell (TRACK-KIT section 7, "getting on"), each frame listed in
 * every cell its section reaches (a barrel's underside, a catch road 192 wide, a tube), so the track near a point is
 * found by segment, wherever the piece's anchor is (owner, 2026-12-31: a piece is one shard whatever its size).
 */
export interface Over { piece: number; s: number; u: number; h: number }

/** The nearest point of a deck's top to a point (CourseIndex.near): where along and across, how far over it along its normal, the distance, the normal and the point (course space). */
export interface Near { piece: number; s: number; u: number; h: number; d: number; n: V3; p: V3 }
export const freshNear = (): Near => ({ piece: 0, s: 0, u: 0, h: 0, d: 0, n: [0, 1, 0], p: [0, 0, 0] })

/** How far past a section's reach a frame is listed, gibsons. */
const PAD = 8
const nsp = new Float64Array(6)
const fr2 = freshFrame()

/** The nearest point of a section's top to (x, y) in its own plane, into `out`: [u, x, y, nx, ny]. */
function sectionNearest(sec: Section, x: number, y: number, out: number[]): void {
  const eL = edgeL(sec), eR = edgeR(sec)
  const N = Math.max(8, Math.min(160, Math.ceil((eR - eL) / 1.5)))
  let bu = 0, bd = Infinity
  for (let j = 0; j <= N; j++) {
    const u = eL + ((eR - eL) * j) / N
    sectionPoint(sec, u, nsp)
    const d = (nsp[0] - x) ** 2 + (nsp[1] - y) ** 2
    if (d < bd) { bd = d; bu = u }
  }
  let lo = Math.max(eL, bu - (eR - eL) / N), hi = Math.min(eR, bu + (eR - eL) / N)
  for (let it = 0; it < 18; it++) {
    const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3
    sectionPoint(sec, a, nsp); const da = (nsp[0] - x) ** 2 + (nsp[1] - y) ** 2
    sectionPoint(sec, b, nsp); const db = (nsp[0] - x) ** 2 + (nsp[1] - y) ** 2
    if (da < db) hi = b; else lo = a
  }
  const u = (lo + hi) / 2
  sectionPoint(sec, u, nsp)
  out[0] = u; out[1] = nsp[0]; out[2] = nsp[1]; out[3] = nsp[2]; out[4] = nsp[3]
}
const nOut = [0, 0, 0, 0, 0]

export class CourseIndex {
  private cells = new Map<string, number[]>()
  private cand = new Map<number, number>()
  private best = new Map<number, number>()
  private tmpNear = freshNear()
  constructor(private placed: readonly Placed[], private cell = 32) {
    const lo = [0, 0, 0], hi = [0, 0, 0]
    for (const pl of placed) for (let i = 0; i < pl.n; i++) {
      // The frame's section: its box in course space, padded by the slab and PAD.
      const f = frameAt(pl, Math.min(pl.L, i * pl.step), fr2)
      const eL = edgeL(f.sec), eR = edgeR(f.sec)
      lo[0] = lo[1] = lo[2] = Infinity; hi[0] = hi[1] = hi[2] = -Infinity
      for (let j = 0; j <= 12; j++) {
        sectionPoint(f.sec, eL + ((eR - eL) * j) / 12, nsp)
        for (let k = 0; k < 3; k++) {
          const v = f.p[k] + f.R[k] * nsp[0] + f.U[k] * nsp[1]
          lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v)
        }
      }
      const pad = PAD + f.sec.th
      const c0 = lo.map((v) => Math.floor((v - pad) / cell)), c1 = hi.map((v) => Math.floor((v + pad) / cell))
      for (let x = c0[0]; x <= c1[0]; x++) for (let y = c0[1]; y <= c1[1]; y++) for (let z = c0[2]; z <= c1[2]; z++) {
        const key = `${x},${y},${z}`
        let list = this.cells.get(key)
        if (!list) this.cells.set(key, (list = []))
        list.push(pl.index * 65536 + i)
      }
    }
  }
  private key(x: number, y: number, z: number): string { return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)},${Math.floor(z / this.cell)}` }

  /** Each piece listed in `p`'s cell, with its frame nearest to `p`: piece -> frame index. */
  private candidates(p: V3): Map<number, number> {
    const out = this.cand, best = this.best
    out.clear(); best.clear()
    const list = this.cells.get(this.key(p[0], p[1], p[2]))
    if (!list) return out
    for (const code of list) {
      const pi = Math.floor(code / 65536), i = code % 65536, pl = this.placed[pi]
      const d = (pl.p[i * 3] - p[0]) ** 2 + (pl.p[i * 3 + 1] - p[1]) ** 2 + (pl.p[i * 3 + 2] - p[2]) ** 2
      const was = best.get(pi)
      if (was === undefined || d < was) { best.set(pi, d); out.set(pi, i) }
    }
    return out
  }

  /** The nearest frame to `p` listed in its cell: [piece, frame index], or null. */
  nearest(p: V3): [number, number] | null {
    let bd = Infinity, at: [number, number] | null = null
    for (const [pi, i] of this.candidates(p)) {
      const d = this.best.get(pi) ?? Infinity
      if (d < bd) { bd = d; at = [pi, i] }
    }
    return at
  }

  /** `p` against one piece from its frame `i`: how far along, then the nearest point of its top across the section there. */
  private against(pl: Placed, i: number, p: V3, out: Near): Near {
    let s = i * pl.step
    for (let it = 0; it < 4; it++) {
      const f = frameAt(pl, Math.max(0, Math.min(pl.L, s)), fr)
      const d = (p[0] - f.p[0]) * f.T[0] + (p[1] - f.p[1]) * f.T[1] + (p[2] - f.p[2]) * f.T[2]
      s += d
      if (Math.abs(d) < 1e-3) break
    }
    const sc = Math.max(0, Math.min(pl.L, s))
    const f = frameAt(pl, sc, fr)
    const rx = p[0] - f.p[0], ry = p[1] - f.p[1], rz = p[2] - f.p[2]
    const x = rx * f.R[0] + ry * f.R[1] + rz * f.R[2], y = rx * f.U[0] + ry * f.U[1] + rz * f.U[2]
    sectionNearest(f.sec, x, y, nOut)
    out.piece = pl.index; out.s = s; out.u = nOut[0]
    out.h = (x - nOut[1]) * nOut[3] + (y - nOut[2]) * nOut[4]
    out.d = Math.hypot(x - nOut[1], y - nOut[2], s - sc)
    for (let k = 0; k < 3; k++) {
      out.n[k] = f.R[k] * nOut[3] + f.U[k] * nOut[4]
      out.p[k] = f.p[k] + f.R[k] * nOut[1] + f.U[k] * nOut[2]
    }
    return out
  }

  /** How thick a piece's deck is `s` along it (its section's slab, under the top), gibsons. */
  thickAt(piece: number, s: number): number {
    const pl = this.placed[piece]
    return pl ? frameAt(pl, Math.max(0, Math.min(pl.L, s)), fr).sec.th : 0
  }

  /** The nearest point of any piece's top to `p` (curls, walls and tubes too), or null where no piece is near. */
  near(p: V3, out: Near): Near | null {
    let bd = Infinity, got = false
    for (const [pi, i] of [...this.candidates(p)]) {
      const n = this.against(this.placed[pi], i, p, this.tmpNear)
      if (n.d < bd) { bd = n.d; got = true; out.piece = n.piece; out.s = n.s; out.u = n.u; out.h = n.h; out.d = n.d; for (let k = 0; k < 3; k++) { out.n[k] = n.n[k]; out.p[k] = n.p[k] } }
    }
    return got ? out : null
  }

  /** `p` against the nearest piece's frame there: along, across, and over its deck's middle plane. */
  over(p: V3, out: Over): Over | null {
    const near = this.nearest(p)
    if (!near) return null
    const pl = this.placed[near[0]]
    let s = near[1] * pl.step
    for (let it = 0; it < 3; it++) {
      const f = frameAt(pl, s, fr)
      const d = (p[0] - f.p[0]) * f.T[0] + (p[1] - f.p[1]) * f.T[1] + (p[2] - f.p[2]) * f.T[2]
      s += d
      if (Math.abs(d) < 1e-3) break
    }
    const f = frameAt(pl, Math.max(0, Math.min(pl.L, s)), fr)
    const rx = p[0] - f.p[0], ry = p[1] - f.p[1], rz = p[2] - f.p[2]
    out.piece = pl.index
    out.s = s
    out.u = rx * f.R[0] + ry * f.R[1] + rz * f.R[2]
    out.h = rx * f.U[0] + ry * f.U[1] + rz * f.U[2]
    return out
  }
}
