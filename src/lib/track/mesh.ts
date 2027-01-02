/**
 * mesh.ts - a laid course drawn (TRACK-KIT.md section 4, "The look", and section 8, "Performance on phones"). NOT BLOCK
 * WORLD: every piece one smooth swept surface with round edges, walls curling up out of the edge like a wave, blade lips,
 * pointed steel fins at the joints. The marks are drawn by the road's own shader from how far along and how far across,
 * so they cost no geometry and never shimmer from tiny triangles far away: one material for the whole kit.
 *
 * | Level | Distance from the camera to a piece | What is drawn |
 * |---|---|---|
 * | near | up to 256 g (128 on a phone) | the whole piece: deck with its marks, the round edges and the underside, the fins, the gate's arches and the checkpoint's ring |
 * | mid | to 1024 g | the deck only, four points across and only where the road bends, plus the far lines |
 * | far | past that | two edge lines, cyan on the left and amber on the right, never thinner than about 1.5 pixels |
 *
 * Each piece's every level is one mesh, built once; a course of 30 pieces is at most 30 draw calls near.
 */

import {
  BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, Group, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector3, type IUniform,
} from 'three'
import type { Placed } from './course'
import { TUNNEL_CURL, edgeL, edgeR, glassAt, sectionOf, sectionPoint, type Section } from './pieces'
import { frameAt, freshFrame, type FrameAt } from './surface'
import { sectionClosed } from './laneData'

/** The kit's fixed colours (TRACK-KIT section 4): cyan on your left, amber on your right. */
export const TRACK_COLOURS = {
  deck: '#474e5b', shoulder: '#69727f', left: '#35e8f0', right: '#ffb400', dash: '#f3d57a', white: '#eaf2ff',
  under: '#8d6bff', warn: '#ff3d6e', boost: '#ffcc2e', pace: '#ff6a3a', hull: '#15171d', steel: '#aeb6c2', glass: '#141b28',
}

/** What a vertex is, for the shader. */
export const KIND = { deck: 0, hull: 1, capL: 2, capR: 3, steel: 4, glass: 5, glassDeck: 6, glassUnder: 7, column: 8, glassBare: 9, glowWhite: 10, glowYellow: 11, glowCyan: 12 } as const

/** Added to a glass tube's marks (lib/track/glassTubes.ts) on its glass: the glass shader draws the set's filaments. */
export const TUBE_MARK = 16

/** Which marks a piece carries, for the shader. */
export const MARKS = { plain: 0, gate: 1, check: 2, boost: 3, pace: 4, kicker: 5, landing: 6, tunnel: 7, wall: 8, wide: 9, wideMirror: 10, lip: 11 } as const

export function marksOf(pl: Placed): number {
  const d = pl.def
  if (d.gate === 'start') return MARKS.gate
  if (d.gate === 'check') return MARKS.check
  if (d.strip === 'boost') return MARKS.boost
  if (d.strip === 'pace') return MARKS.pace
  if (d.kicker) return pl.rev ? MARKS.landing : MARKS.kicker
  if (d.landing) return pl.rev ? MARKS.kicker : MARKS.landing
  if (d.tunnel) return MARKS.tunnel
  if (d.wallLines) return MARKS.wall
  if (d.lanesAt) return pl.mirror !== pl.rev ? MARKS.wideMirror : MARKS.wide
  if (d.lipRing) return MARKS.lip
  return MARKS.plain
}

/** The near level's distance, gibsons: halved on a phone (TRACK-KIT section 8, "Weak phones"). */
export const NEAR_G = 256
export const MID_G = 1024

// ---------------------------------------------------------------- a mesh in the making

class Build {
  pos: number[] = []; nor: number[] = []; su: number[] = []; edge: number[] = []; kind: number[] = []; idx: number[] = []
  get count(): number { return this.pos.length / 3 }
  vert(p: ArrayLike<number>, n: ArrayLike<number>, s: number, u: number, toEnd: number, marks: number, sec: Section | null, kind: number): number {
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2])
    this.su.push(s, u, toEnd, marks)
    if (sec) this.edge.push(sec.aL, sec.aR, edgeL(sec), edgeR(sec)); else this.edge.push(0, 0, 0, 0)
    this.kind.push(kind)
    return this.count - 1
  }
  grid(rows: number[][], close = false): void {
    for (let i = 0; i < rows.length - 1; i++) {
      const a = rows[i], b = rows[i + 1], m = a.length
      for (let j = 0; j < (close ? m : m - 1); j++) {
        const j2 = (j + 1) % m
        this.idx.push(a[j], b[j], a[j2], a[j2], b[j], b[j2])
      }
    }
  }
  tri(a: number, b: number, c: number): void { this.idx.push(a, b, c) }
  geometry(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3))
    g.setAttribute('aSU', new BufferAttribute(new Float32Array(this.su), 4))
    g.setAttribute('aEdge', new BufferAttribute(new Float32Array(this.edge), 4))
    g.setAttribute('aKind', new BufferAttribute(new Float32Array(this.kind), 1))
    g.setIndex(this.count > 65535 ? new BufferAttribute(new Uint32Array(this.idx), 1) : new BufferAttribute(new Uint16Array(this.idx), 1))
    g.computeBoundingSphere()
    return g
  }
}

const fa = freshFrame()
const sp = new Float64Array(6)
const secTmp: Section = { aL: 0, aR: 0, lL: 0, lR: 0, rL: 0, rR: 0, tL: 0, tR: 0, th: 0 }

/** The rows along a piece, where it bends, rolls or changes its section, and at least every `most` gibsons. */
function rowsAlong(pl: Placed, bendDeg: number, most: number): number[] {
  const out = [0]
  let last = 0
  const a = new Vector3(), b = new Vector3(), ua = new Vector3(), ub = new Vector3()
  const sa: Section = { ...secTmp }, sb: Section = { ...secTmp }
  for (let i = 1; i < pl.n - 1; i++) {
    a.fromArray(pl.dir, last * 3); b.fromArray(pl.dir, i * 3); ua.fromArray(pl.U, last * 3); ub.fromArray(pl.U, i * 3)
    sectionOf(pl.sec, last, sa); sectionOf(pl.sec, i, sb)
    const bend = Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * (180 / Math.PI)
    const roll = Math.acos(Math.max(-1, Math.min(1, ua.dot(ub)))) * (180 / Math.PI)
    const sec = Math.max(Math.abs(sa.aL - sb.aL), Math.abs(sa.aR - sb.aR), Math.abs(sa.lL - sb.lL) * 0.5, Math.abs(sa.lR - sb.lR) * 0.5, Math.abs(sa.th - sb.th) * 4)
    if (bend > bendDeg || roll > bendDeg || sec > 0.6 || (i - last) * pl.step >= most) { out.push(i); last = i }
  }
  out.push(pl.n - 1)
  return out
}

/** The u's across a section: the left curl, the flat's edges, the right curl. `per` gibsons a sample along a curl. */
function acrossUs(sec: Section, nL: number, nR: number): number[] {
  const us: number[] = []
  for (let j = 0; j < nL; j++) us.push(-sec.aL - sec.lL * (1 - j / nL))
  us.push(-sec.aL)
  us.push(sec.aR)
  for (let j = 1; j <= nR; j++) us.push(sec.aR + (sec.lR * j) / nR)
  if (nL === 0 && nR === 0) us.splice(1, 0, 0)
  return us
}

function point(f: FrameAt, u: number, p: number[], n: number[]): void {
  sectionPoint(f.sec, u, sp)
  for (let k = 0; k < 3; k++) {
    p[k] = f.p[k] + f.R[k] * sp[0] + f.U[k] * sp[1]
    n[k] = f.R[k] * sp[2] + f.U[k] * sp[3]
  }
}

function maxCurl(pl: Placed): [number, number] {
  let l = 0, r = 0
  for (let i = 0; i < pl.n; i++) { sectionOf(pl.sec, i, secTmp); l = Math.max(l, secTmp.lL); r = Math.max(r, secTmp.lR) }
  return [l, r]
}

/** Whether a laid piece's road is glass at `s` (ridden along; the piece's own `s` the other way when it is turned round). */
export const glassOn = (pl: Placed, s: number): boolean => glassAt(pl.def, pl.rev ? pl.L - s : s, pl.L)

/**
 * The rows of a piece between `s0` and `s1` (gibsons along), split into runs of road and runs of glass: each run's
 * rows, in s, sharing its end rows with the next.
 */
function runs(pl: Placed, s0: number, s1: number, near: boolean): Array<{ glass: boolean; rows: number[] }> {
  const all = rowsAlong(pl, near ? 2.5 : 6, near ? 48 : 128).map((i) => i * pl.step).filter((s) => s > s0 + 1e-6 && s < s1 - 1e-6)
  const rows = [s0, ...all, s1]
  // Where glass begins or ends between two rows, a row there too, so the change is crisp.
  const out: Array<{ glass: boolean; rows: number[] }> = []
  for (let k = 0; k + 1 < rows.length; k++) {
    const a = rows[k], b2 = rows[k + 1], g = glassOn(pl, (a + b2) / 2)
    const last = out[out.length - 1]
    if (last && last.glass === g) last.rows.push(b2)
    else out.push({ glass: g, rows: [a, b2] })
  }
  return out
}

/** The plain road at an end: a connector with its fins (never a tube's end, nor half a road). */
function plainEnd(pl: Placed, s: number): boolean {
  const f = frameAt(pl, s, fa)
  return Math.abs(f.sec.aL - 11) < 0.5 && Math.abs(f.sec.aR - 11) < 0.5 && f.sec.lL < 0.5 && f.sec.lR < 0.5
}

/**
 * The deck (and, near, the round edges, the underside and the fins) of one laid piece, from `s0` to `s1`, the rows
 * where its road is not glass.
 * the deck runs round as one surface (the kit's own TUNNEL's roof is the Hornet builder's: hornet-1).
 */
function sweep(b: Build, pl: Placed, near: boolean, s0 = 0, s1 = pl.L): void {
  const marks = marksOf(pl)
  const [cl, cr] = maxCurl(pl)
  const per = near ? 1.6 : 5
  const nL = cl > 0.01 ? Math.max(near ? 6 : 2, Math.min(28, Math.ceil(cl / per))) : 0
  const nR = cr > 0.01 ? Math.max(near ? 6 : 2, Math.min(28, Math.ceil(cr / per))) : 0
  const NC = 4
  const tunnel = !!pl.def.tunnel
  const p = [0, 0, 0], n = [0, 0, 0], q = [0, 0, 0], m = [0, 0, 0]
  for (const run of runs(pl, s0, s1, near)) {
    if (run.glass) continue
    const deck: number[][] = [], hull: number[][] = []
    for (const s of run.rows) {
      const f = frameAt(pl, s, fa)
      const sec = f.sec
      const us = acrossUs(sec, nL, nR)
      const row: number[] = []
      for (const u of us) { point(f, u, p, n); row.push(b.vert(p, n, s, u, pl.L - s, marks, sec, KIND.deck)) }
      deck.push(row)
      if (!near) continue
      // The hull: round the right edge, back along the underside, round the left edge.
      const ring: number[] = []
      const r = sec.th / 2
      const cap = (u: number, kind: number, from: number, to: number): void => {
        sectionPoint(sec, u, sp)
        const out = [f.R[0] * sp[4] + f.U[0] * sp[5], f.R[1] * sp[4] + f.U[1] * sp[5], f.R[2] * sp[4] + f.U[2] * sp[5]]
        point(f, u, p, n)
        for (let j = 0; j <= NC; j++) {
          const a = from + ((to - from) * j) / NC
          const c = Math.cos(a), sn = Math.sin(a)
          for (let k = 0; k < 3; k++) { m[k] = n[k] * c + out[k] * sn; q[k] = p[k] - n[k] * r + m[k] * r }
          ring.push(b.vert(q, m, s, u, pl.L - s, marks, sec, kind))
        }
      }
      cap(us[us.length - 1], KIND.capR, 0.15, Math.PI)
      for (let j = us.length - 2; j >= 1; j--) {
        point(f, us[j], p, n)
        for (let k = 0; k < 3; k++) { q[k] = p[k] - n[k] * sec.th; m[k] = -n[k] }
        ring.push(b.vert(q, m, s, us[j], pl.L - s, marks, sec, tunnel ? KIND.glass : KIND.hull))
      }
      cap(us[0], KIND.capL, Math.PI, 0.15)
      hull.push(ring)
    }
    b.grid(deck)
    if (near) b.grid(hull)
  }
  if (!near) return
  // The joints: a pointed steel fin on each edge, pointing back along the piece (TRACK-KIT section 3).
  const fin = (s: number, back: number): void => {
    const f = frameAt(pl, s, fa)
    for (const sg of [-1, 1]) {
      const at = (x: number, y: number, z: number): number[] => [0, 1, 2].map((k) => f.p[k] + f.R[k] * sg * x + f.U[k] * y + f.T[k] * z * back)
      const nrm = [f.U[0], f.U[1], f.U[2]]
      const pts = [at(12, -1, 0), at(15.2, -1, 0), at(12, -1, 9), at(12.3, -0.55, 0), at(12.3, -1.45, 0)]
      const ids = pts.map((pp) => b.vert(pp, nrm, s, 0, 0, 0, null, KIND.steel))
      b.tri(ids[0], ids[1], ids[2]); b.tri(ids[3], ids[1], ids[2]); b.tri(ids[4], ids[2], ids[1])
    }
  }
  if (s0 <= 0 && !pl.openStart && plainEnd(pl, 0.01)) fin(0.01, 1)
  if (s1 >= pl.L && !pl.openEnd && plainEnd(pl, pl.L - 0.01)) fin(pl.L - 0.01, -1)
}

/**
 * The glass of one laid piece, from `s0` to `s1`, the rows where its road is glass: one clear sheet, the deck's top
 * (and, on a sheet with two faces, its underside too), marks and lit ribs drawn by the glass shader from how far along
 * and across. Where the section is closed its edges are given as out of reach, so no edge is lit: one surface.
 */
function sweepGlass(b: Build, pl: Placed, near: boolean, s0 = 0, s1 = pl.L): void {
  const marks = marksOf(pl)
  const [cl, cr] = maxCurl(pl)
  const per = near ? 1.6 : 4
  const nL = cl > 0.01 ? Math.max(near ? 8 : 4, Math.min(near ? 28 : 12, Math.ceil(cl / per))) : 0
  const nR = cr > 0.01 ? Math.max(near ? 8 : 4, Math.min(near ? 28 : 12, Math.ceil(cr / per))) : 0
  const p = [0, 0, 0], n = [0, 0, 0], q = [0, 0, 0], m = [0, 0, 0]
  // A glass tube's two faces are both drawn (its inside and its skin); the lane's dashes only on the faces it is ridden
  // on (glassTube.faces: both, or the top alone), the other bare.
  const gt = pl.def.glassTube
  const two = !!pl.def.twoFace || !!gt
  const underKind = gt && gt.faces !== 'both' ? KIND.glassBare : KIND.glassUnder
  const gm = gt ? marks + TUBE_MARK : marks
  for (const run of runs(pl, s0, s1, near)) {
    if (!run.glass) continue
    const top: number[][] = [], under: number[][] = []
    for (const s of run.rows) {
      const f = frameAt(pl, s, fa)
      const sec = f.sec
      const closed = sectionClosed(sec)
      const edges = closed ? { ...sec, aL: sec.aL, aR: sec.aR, lL: 1e4 - sec.aL, lR: 1e4 - sec.aR } : sec
      const us = acrossUs(sec, nL, nR)
      const row: number[] = [], row2: number[] = []
      for (const u of us) {
        point(f, u, p, n)
        row.push(b.vert(p, n, s, u, pl.L - s, gm, edges, KIND.glassDeck))
        if (two) {
          for (let k = 0; k < 3; k++) { q[k] = p[k] - n[k] * sec.th; m[k] = -n[k] }
          row2.push(b.vert(q, m, s, u, pl.L - s, gm, edges, underKind))
        }
      }
      top.push(row)
      if (two) under.push(row2)
    }
    b.grid(top)
    if (two) b.grid(under)
  }
}

/** The Pillar Wrap's column: one smooth turned shape of dark glass, a point below and a dome on top, lit rings round it. */
function column(b: Build, pl: Placed, near: boolean): void {
  const col = pl.def.column
  if (!col) return
  const M = pl.M.elements
  const at = (x: number, y: number, z: number): number[] => [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]]
  const dir = (x: number, y: number, z: number): number[] => { const v = [M[0] * x + M[4] * y + M[8] * z, M[1] * x + M[5] * y + M[9] * z, M[2] * x + M[6] * y + M[10] * z], l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }
  const r = col.r, prof: Array<[number, number]> = [[0.01, -72], [r * 0.5, -8], [r * 0.88, 26], [r, 50], [r, col.top]]
  for (let i = 1; i <= 12; i++) { const a = (Math.PI / 2) * (i / 12); prof.push([Math.max(0.01, r * Math.cos(a)), col.top + r * Math.sin(a)]) }
  const N = near ? 48 : 20
  const rows: number[][] = []
  for (let k = 0; k < prof.length; k++) {
    const [rr, y] = prof[k], nxt = prof[Math.min(prof.length - 1, k + 1)], prv = prof[Math.max(0, k - 1)]
    const dy = nxt[1] - prv[1], dr = nxt[0] - prv[0], l = Math.hypot(dy, dr) || 1
    const row: number[] = []
    for (let j = 0; j < N; j++) {
      const a = (j / N) * 2 * Math.PI, c = Math.cos(a), sn = Math.sin(a)
      row.push(b.vert(at(rr * c, y, -col.z + rr * sn), dir((dy / l) * c, -dr / l, (dy / l) * sn), y, 0, 0, 0, null, KIND.column))
    }
    rows.push(row)
  }
  b.grid(rows, true)
}

/** A blade along a line of points: a thin diamond section, its long side pointing out from `centre`. */
function blade(b: Build, pts: number[][], w: number, t: number, centre: number[], kind: number, closed: boolean): void {
  const rows: number[][] = []
  const n = pts.length
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], c = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]
    const T = new Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]).normalize()
    const O = new Vector3(pts[i][0] - centre[0], pts[i][1] - centre[1], pts[i][2] - centre[2])
    O.addScaledVector(T, -O.dot(T)).normalize()
    const S = new Vector3().crossVectors(T, O).normalize(), P = new Vector3().fromArray(pts[i])
    const ring = [P.clone().addScaledVector(O, w * 0.62), P.clone().addScaledVector(S, t / 2), P.clone().addScaledVector(O, -w * 0.38), P.clone().addScaledVector(S, -t / 2)]
    const nrm = [O, S, O.clone().negate(), S.clone().negate()]
    rows.push(ring.map((v, k) => b.vert([v.x, v.y, v.z], [nrm[k].x, nrm[k].y, nrm[k].z], 0, 0, 0, 0, null, kind)))
  }
  if (closed) rows.push(rows[0])
  b.grid(rows, true)
}

/** The start gate's two pointed arches (white, then yellow), and a checkpoint's one thin cyan ring. */
function gates(b: Build, pl: Placed): void {
  const arch = (s: number, half: number, h: number, glow: number): void => {
    const f = frameAt(pl, s, fa), pts: number[][] = []
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, a = Math.PI * t, k = Math.pow(Math.abs(Math.cos(a)), 0.8) * Math.sign(Math.cos(a))
      pts.push([0, 1, 2].map((j) => f.p[j] + f.R[j] * k * half + f.U[j] * (-3 + (h + 3) * Math.pow(Math.sin(a), 0.75)) + f.dir[j] * -5 * (1 - Math.sin(a))))
    }
    const c = [0, 1, 2].map((j) => f.p[j] + f.U[j] * 6)
    blade(b, pts, 2.6, 0.8, c, KIND.steel, false)
    const inner = pts.map((pp) => { const o = [pp[0] - c[0], pp[1] - c[1], pp[2] - c[2]], l = Math.hypot(o[0], o[1], o[2]) || 1; return [pp[0] - (o[0] / l) * 1.1, pp[1] - (o[1] / l) * 1.1, pp[2] - (o[2] / l) * 1.1] })
    blade(b, inner, 0.3, 0.5, c, glow, false)
  }
  const ring = (s: number, R: number, lift: number): void => {
    const f = frameAt(pl, s, fa), pts: number[][] = []
    const c = [0, 1, 2].map((j) => f.p[j] + f.U[j] * lift)
    for (let i = 0; i < 48; i++) { const a = (i / 48) * 2 * Math.PI; pts.push([0, 1, 2].map((j) => c[j] + f.R[j] * Math.cos(a) * R + f.U[j] * Math.sin(a) * R)) }
    blade(b, pts, 2.2, 0.9, c, KIND.steel, true)
    const inner = pts.map((pp) => { const o = [pp[0] - c[0], pp[1] - c[1], pp[2] - c[2]], l = Math.hypot(o[0], o[1], o[2]) || 1; return [pp[0] - (o[0] / l) * 0.9, pp[1] - (o[1] / l) * 0.9, pp[2] - (o[2] / l) * 0.9] })
    blade(b, inner, 0.28, 0.5, c, KIND.glowCyan, true)
  }
  // Sized to the road: the Hornet kit's 24 wide road as drawn; a wider one with deep walls (the hovercraft kit,
  // lib/track/hoverKit.ts) gets arches standing over its walls and a ring round its whole channel.
  const k = pl.sec[0] > 12 ? 2.6 : 1
  if (pl.def.gate === 'start') { arch(pl.rev ? pl.L - 58 : 58, 15.5 * k, 22 * k, KIND.glowWhite); arch(pl.rev ? pl.L - 66 : 66, 17 * k, 25 * k, KIND.glowYellow) }
  if (pl.def.gate === 'check') ring(pl.L / 2, k > 1 ? 44 : 17.5, k > 1 ? 20 : 4)
}

/** The middle of a glass ring at `s` along a laid piece and the radius of its outer skin, or null where its section is open or it has no curl. */
function ringAt(pl: Placed, s: number): { c: number[]; r: number; f: FrameAt } | null {
  const f = frameAt(pl, s, fa)
  const sec = f.sec
  if (sec.lL < 1 || sec.lR < 1) return null
  sectionPoint(sec, edgeR(sec), sp)
  const yTop = sp[1]
  if (Math.abs(sp[0]) > 1 || Math.abs(yTop) < 4) return null
  const rt = Math.abs(yTop) / 2
  return { c: [0, 1, 2].map((k) => f.p[k] + f.U[k] * (yTop / 2)), r: yTop > 0 ? rt + sec.th : rt, f }
}

/**
 * A glass tube's lit edges (lib/track/glassTubes.ts): where its ring is open (the channel, the arch, the drain's inner
 * wall, INSIDE OUT's sheet) a round lip along each edge, cyan on your left and amber on your right; and at each ring end
 * a collar, a thin steel blade round the skin with a lit hairline and four pointed fins reaching back along the glass.
 */
function tubeEdges(b: Build, pl: Placed, near: boolean, s0: number, s1: number): void {
  if (!pl.def.glassTube) return
  const marks = marksOf(pl)
  const NC = near ? 5 : 3
  const p = [0, 0, 0], n = [0, 0, 0], q = [0, 0, 0], m = [0, 0, 0]
  for (const side of [-1, 1] as const) {
    const rows: number[][] = []
    const flush = (): void => { if (rows.length > 1) b.grid(rows); rows.length = 0 }
    const step = near ? 2 : 6
    const k0 = Math.floor(s0 / step), k1 = Math.ceil(s1 / step)
    for (let k = k0; k <= k1; k++) {
      const s = Math.min(s1, Math.max(s0, k * step))
      const f = frameAt(pl, s, fa)
      const sec = f.sec
      if (sectionClosed(sec) || (side < 0 ? sec.lL : sec.lR) < 0.5) { flush(); continue }
      const u = side < 0 ? edgeL(sec) : edgeR(sec)
      sectionPoint(sec, u, sp)
      const out = [f.R[0] * sp[4] + f.U[0] * sp[5], f.R[1] * sp[4] + f.U[1] * sp[5], f.R[2] * sp[4] + f.U[2] * sp[5]]
      point(f, u, p, n)
      const r = sec.th / 2
      const ring: number[] = []
      for (let j = 0; j <= NC * 2; j++) {
        const a = (Math.PI * j) / NC
        const c = Math.cos(a), sn = Math.sin(a)
        for (let t = 0; t < 3; t++) { m[t] = n[t] * c + out[t] * sn; q[t] = p[t] - n[t] * r + m[t] * r * 1.15 }
        ring.push(b.vert(q, m, s, u, pl.L - s, marks, sec, side < 0 ? KIND.capL : KIND.capR))
      }
      rows.push(ring)
    }
    flush()
  }
  if (!near) return
  const collar = (s: number, back: number): void => {
    const at = ringAt(pl, s)
    if (!at) return
    const { c, r, f } = at
    const pts: number[][] = [], lit: number[][] = []
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a)
      pts.push([0, 1, 2].map((k) => c[k] + (f.R[k] * ca + f.U[k] * sa) * (r + 0.45)))
      lit.push([0, 1, 2].map((k) => c[k] + (f.R[k] * ca + f.U[k] * sa) * (r + 0.95) + f.T[k] * back * 0.35))
    }
    blade(b, pts, 1.5, 0.7, c, KIND.steel, true)
    blade(b, lit, 0.22, 0.5, c, KIND.glowCyan, true)
    // Four pointed fins on the diagonals, along the glass away from the joint.
    for (let j = 0; j < 4; j++) {
      const a = Math.PI / 4 + (j * Math.PI) / 2, ca = Math.cos(a), sa = Math.sin(a)
      const o = [0, 1, 2].map((k) => f.R[k] * ca + f.U[k] * sa)
      const P = (rr: number, z: number, w: number): number[] => [0, 1, 2].map((k) => c[k] + o[k] * rr + f.T[k] * z * back + (f.R[k] * -sa + f.U[k] * ca) * w)
      const pp = [P(r + 0.2, 0, -0.9), P(r + 0.2, 0, 0.9), P(r + 0.15, 7, 0), P(r + 1.6, 0.6, 0)]
      const ids = pp.map((v) => b.vert(v, o, s, 0, 0, 0, null, KIND.steel))
      b.tri(ids[0], ids[1], ids[3]); b.tri(ids[0], ids[3], ids[2]); b.tri(ids[1], ids[2], ids[3])
    }
  }
  if (s0 <= 0 && !pl.openStart) collar(0.01, 1)
  if (s1 >= pl.L && !pl.openEnd) collar(pl.L - 0.01, -1)
}

/** A glass tube's gate and checkpoint: lit rings round its skin where the line is (the road's arches would stand inside the glass). */
function tubeGates(b: Build, pl: Placed): void {
  const ring = (s: number, grow: number, glow: number): void => {
    const at = ringAt(pl, s)
    if (!at) return
    const { c, r, f } = at
    const pts: number[][] = []
    for (let i = 0; i < 64; i++) { const a = (i / 64) * 2 * Math.PI; pts.push([0, 1, 2].map((k) => c[k] + (f.R[k] * Math.cos(a) + f.U[k] * Math.sin(a)) * (r + grow))) }
    blade(b, pts, 2.4, 0.9, c, KIND.steel, true)
    blade(b, pts.map((q) => q.map((v, k) => v + (q[k] - c[k]) / (r + grow) * 1.15)), 0.32, 0.55, c, glow, true)
  }
  if (pl.def.gate === 'start') { ring(pl.rev ? pl.L - 58 : 58, 1.2, KIND.glowWhite); ring(pl.rev ? pl.L - 66 : 66, 2.2, KIND.glowYellow) }
  if (pl.def.gate === 'check') ring(pl.L / 2, 1.4, KIND.glowCyan)
}

/** One laid piece's road (not its glass) at a level, from `s0` to `s1` along it. */
export function pieceGeometry(pl: Placed, level: 'near' | 'mid', s0 = 0, s1 = pl.L): BufferGeometry {
  const b = new Build()
  sweep(b, pl, level === 'near', s0, s1)
  tubeEdges(b, pl, level === 'near', s0, s1)
  if (pl.def.glassTube) {
    if (level === 'near' && s0 <= 0) tubeGates(b, pl)
    return b.geometry()
  }
  // The gates' arches and rings: on short pieces, always one stretch.
  if (level === 'near' && s0 <= 0) gates(b, pl)
  return b.geometry()
}

/** One laid piece's glass at a level, from `s0` to `s1` (and its column, in the first stretch), or null where it has none. */
export function glassGeometry(pl: Placed, level: 'near' | 'mid', s0 = 0, s1 = pl.L): BufferGeometry | null {
  const b = new Build()
  sweepGlass(b, pl, level === 'near', s0, s1)
  if (s0 <= 0) column(b, pl, level === 'near')
  return b.count ? b.geometry() : null
}

// ---------------------------------------------------------------- the far lines

/** Two edge lines along a piece (from `s0` to `s1`), lifted a little off the deck: points, which way across, and which colour. */
export function farGeometry(pl: Placed, s0 = 0, s1 = pl.L): BufferGeometry {
  const i0 = Math.floor(s0 / pl.step), i1 = Math.ceil(s1 / pl.step)
  const rows = rowsAlong(pl, 4, 64).filter((i) => i >= i0 && i <= i1)
  if (rows[0] !== i0) rows.unshift(i0)
  if (rows[rows.length - 1] !== Math.min(pl.n - 1, i1)) rows.push(Math.min(pl.n - 1, i1))
  const pos: number[] = [], off: number[] = [], col: number[] = [], idx: number[] = []
  const p = [0, 0, 0], n = [0, 0, 0], p2 = [0, 0, 0], n2 = [0, 0, 0]
  for (const side of [0, 1]) {
    const first = pos.length / 3
    for (const i of rows) {
      const f = frameAt(pl, i * pl.step, fa)
      const e = side === 0 ? edgeL(f.sec) : edgeR(f.sec)
      point(f, e, p, n)
      point(f, e + (side === 0 ? 0.5 : -0.5), p2, n2)
      const ax = [p[0] - p2[0], p[1] - p2[1], p[2] - p2[2]], l = Math.hypot(ax[0], ax[1], ax[2]) || 1
      for (const sg of [-1, 1]) {
        pos.push(p[0] + n[0] * 0.35, p[1] + n[1] * 0.35, p[2] + n[2] * 0.35)
        off.push((ax[0] / l) * sg, (ax[1] / l) * sg, (ax[2] / l) * sg)
        col.push(side)
      }
    }
    for (let r = 0; r < rows.length - 1; r++) { const a = first + r * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('aOff', new BufferAttribute(new Float32Array(off), 3))
  g.setAttribute('aSide', new BufferAttribute(new Float32Array(col), 1))
  g.setIndex(idx)
  g.computeBoundingSphere()
  return g
}

// ---------------------------------------------------------------- the materials

const lin = (hex: string): Color => new Color(hex)

/** Uniforms every piece shares: the camera in course space (for the sheen), and a pixel's size at a distance of one. */
export interface TrackUniforms { [k: string]: IUniform; uCam: IUniform<Vector3>; uPix: IUniform<number> }

export function trackUniforms(): TrackUniforms {
  return { uCam: { value: new Vector3() }, uPix: { value: 0.002 } }
}

const VERT = /* glsl */ `
attribute vec4 aSU;
attribute vec4 aEdge;
attribute float aKind;
varying vec4 vSU;
varying vec4 vEdge;
varying float vKind;
varying vec3 vN;
varying vec3 vP;
void main() {
  vSU = aSU; vEdge = aEdge; vKind = aKind; vN = normal; vP = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const FRAG = /* glsl */ `
uniform vec3 uCam;
uniform vec3 cDeck, cShoulder, cLeft, cRight, cDash, cWhite, cUnder, cWarn, cBoost, cPace, cHull, cSteel, cGlass;
varying vec4 vSU;
varying vec4 vEdge;
varying float vKind;
varying vec3 vN;
varying vec3 vP;

// 1 inside [a, b], softened by a pixel's width.
float band(float x, float a, float b) {
  float w = max(fwidth(x), 1e-4);
  return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0);
}
// 1 on the first 'on' of every 'period' along x, faded to its average where a period is under a few pixels.
float dashes(float x, float on, float period) {
  float w = fwidth(x);
  float f = fract(x / period) * period;
  float d = clamp((f) / max(w, 1e-4) + 0.5, 0.0, 1.0) * clamp((on - f) / max(w, 1e-4) + 0.5, 0.0, 1.0);
  return mix(d, on / period, clamp(w / period * 2.0 - 0.5, 0.0, 1.0));
}

vec3 lit(vec3 base, vec3 n, float metal, float rough) {
  vec3 L = normalize(vec3(0.35, 1.0, 0.25));
  vec3 V = normalize(uCam - vP);
  float diff = 0.38 + 0.62 * max(dot(n, L), 0.0);
  float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  float spec = pow(max(dot(reflect(-L, n), V), 0.0), mix(80.0, 10.0, rough));
  vec3 sky = vec3(0.10, 0.14, 0.22);
  return base * diff * (1.0 - 0.5 * metal) + sky * fres * (0.4 + metal) + vec3(1.0) * spec * (0.12 + 0.5 * metal) * (1.0 - rough);
}

void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  float kind = vKind;
  vec3 col;
  if (kind > 9.5) {
    col = kind < 10.5 ? cWhite : kind < 11.5 ? cBoost : cLeft;
    col *= 1.5;
  } else if (kind > 3.5) {
    col = kind < 4.5 ? lit(cSteel, n, 1.0, 0.3) : lit(cGlass, n, 1.0, 0.1);
  } else if (kind > 1.5) {
    col = (kind < 2.5 ? cLeft : cRight) * 0.95;
  } else if (kind > 0.5) {
    // The underside: dark polished metal, one quiet dashed violet line down its middle.
    float s = vSU.x, u = vSU.y, aL = vEdge.x, aR = vEdge.y;
    col = lit(cHull, n, 1.0, 0.34);
    float mid = (aR - aL) * 0.5;
    if (aL + aR > 12.0) col = mix(col, cUnder * 0.9, band(u, mid - 0.25, mid + 0.25) * dashes(s, 6.4, 12.8));
  } else {
    float s = vSU.x, u = vSU.y, toEnd = vSU.z, marks = vSU.w;
    float aL = vEdge.x, aR = vEdge.y, eL = vEdge.z, eR = vEdge.w;
    float lL = -eL - aL, lR = eR - aR;
    col = lit(cDeck, n, 0.15, 0.7);
    // The lighter shoulder inside each edge, a white hairline, and a short white tick every 32 g.
    float sh = band(u, -aL, -aL + 1.0) + band(u, aR - 1.0, aR);
    col = mix(col, lit(cShoulder * 0.8, n, 0.15, 0.7), min(sh, 1.0));
    float hair = band(u, -aL + 1.0, -aL + 1.12) + band(u, aR - 1.12, aR - 1.0);
    float tick = band(mod(s + 16.0, 32.0), 15.85, 16.15) * (band(u, -aL + 0.1, -aL + 1.6) + band(u, aR - 1.6, aR - 0.1));
    col = mix(col, cWhite * 0.75, min(hair * 0.8 + tick, 1.0));
    // The lane marks: two dashed yellow lines, 3.2 on and 3.2 off.
    float dash = (band(u, -3.7, -3.3) + band(u, 3.3, 3.7)) * dashes(s - 1.6, 3.2, 6.4);
    if (marks < 0.5 || marks > 6.5 || marks == 2.0 || marks == 3.0) col = mix(col, cDash, dash);
    // Walls: a white hairline where floor turns to wall, a dashed line half way up in the edge's colour.
    if (lL > 1.0) col = mix(col, cWhite * 0.7, band(u, -aL - 0.12, -aL + 0.12));
    if (lR > 1.0) col = mix(col, cWhite * 0.7, band(u, aR - 0.12, aR + 0.12));
    if (lL > 6.0) { float m = -(aL + lL * 0.55); col = mix(col, cLeft * 1.1, band(u, m - 0.2, m + 0.2) * dashes(s, 6.4, 12.8)); }
    if (lR > 6.0) { float m = aR + lR * 0.55; col = mix(col, cRight * 1.1, band(u, m - 0.2, m + 0.2) * dashes(s, 6.4, 12.8)); }
    // A wide deck's more lanes (the Saucer's), on its flat only, the same way round as the deck when it is mirrored.
    if (marks > 8.5 && marks < 10.5) {
      float uu = marks > 9.5 ? -u : u;
      float w = band(uu, -17.7, -17.3) + band(uu, -10.7, -10.3) + band(uu, 10.3, 10.7) + band(uu, 17.3, 17.7) + band(uu, 24.3, 24.7) + band(uu, 31.3, 31.7);
      col = mix(col, cDash * 0.85, min(w, 1.0) * dashes(s - 1.6, 3.2, 6.4) * band(u, -aL + 1.4, aR - 0.4));
    }
    // Inside a tube (a tunnel, the hovercraft's pipe): the walls darken to the hull's dark metal as they curl round
    // over you, so the floor stays the light way on and the tube reads as a tube, not one wash of deck (owner's frames,
    // 2027-01-01); a lit rib round the wall every 32 g, cyan on your left and amber on your right, as the glass has.
    if (marks > 6.5 && marks < 7.5) {
      float rl = clamp((-u - aL) / max(lL, 1.0), 0.0, 1.0), rr = clamp((u - aR) / max(lR, 1.0), 0.0, 1.0);
      float round = max(rl, rr);
      // Flat, not lit: seen edge on from inside, a lit wall's sky sheen was the wash itself.
      col = mix(col, cHull * 1.6, smoothstep(0.04, 0.45, round) * 0.94);
      float rib = band(mod(s + 16.0, 32.0), 15.75, 16.25) * smoothstep(0.02, 0.08, round);
      col = mix(col, (u < 0.0 ? cLeft : cRight) * 1.25, rib);
    }
    // A tunnel's roof seam.
    if (marks > 6.5 && marks < 7.5 && lL > ${(TUNNEL_CURL * 0.97).toFixed(2)}) col = mix(col, cWhite * 1.2, band(u, eL + 0.9, eL + 1.4) * dashes(s, 12.0, 32.0));
    // The lit edge on each side: cyan on your left, amber on your right.
    col = mix(col, cLeft * 1.35, band(u, eL - 1.0, eL + 0.55));
    col = mix(col, cRight * 1.35, band(u, eR - 0.55, eR + 1.0));
    float inside = band(u, -aL + 1.6, aR - 1.6);
    float across = abs(u);
    if (marks == 1.0) {
      // The start gate: a white line across, three start bays, chevrons out of it.
      col = mix(col, cWhite * 1.5, band(s, 60.0, 62.4) * inside);
      for (int b = 0; b < 3; b++) {
        float x = float(b - 1) * 7.0;
        for (int z = 0; z < 2; z++) {
          float s0 = 30.0 + float(z) * 14.0 + (b == 1 ? 0.0 : 5.0);
          col = mix(col, cWhite * 0.9, band(s, s0, s0 + 0.5) * band(u, x - 2.6, x + 2.6));
          col = mix(col, cWhite * 0.9, band(s, s0 - 4.0, s0) * (band(u, x - 2.6, x - 2.35) + band(u, x + 2.35, x + 2.6)));
        }
      }
      for (int i = 0; i < 3; i++) { float c0 = 76.0 + float(i) * 12.0; float k = s + across * 0.7; col = mix(col, cBoost * (0.9 - float(i) * 0.2), band(k, c0, c0 + 2.0) * band(across, 0.0, 9.2)); }
    } else if (marks == 2.0) {
      col = mix(col, cLeft * 1.2, band(s, 31.0, 33.0) * inside);
    } else if (marks == 3.0) {
      // Boost: a yellow chevron every 16 g, its point toward travel.
      float k = s + across * 0.75 - 12.0;
      col = mix(col, cBoost * 1.25, band(mod(k, 16.0), 0.0, 3.0) * band(across, 0.0, 9.2) * band(s, 8.0, 124.0));
    } else if (marks == 4.0) {
      // Pace: orange bars that close up.
      float p = 6.0, gap = 26.0, on = 0.0;
      for (int i = 0; i < 14; i++) { on = max(on, band(s, p, p + 1.6)); p += gap; gap = max(5.0, gap * 0.8); }
      col = mix(col, cPace * 1.25, on * inside);
    } else if (marks == 5.0) {
      // A kicker: a hot line on its lip, yellow chevrons brightening toward it.
      col = mix(col, cWarn * 1.4, band(toEnd, 0.0, 1.3));
      for (int i = 0; i < 4; i++) { float c0 = 34.0 - float(i) * 8.0; float k = toEnd - across * 0.5; col = mix(col, cBoost * (0.5 + float(i) * 0.25), band(k, c0 - 1.6, c0) * band(across, 0.0, 9.0)); }
    } else if (marks == 6.0) {
      // A landing's mouth: a white line, white bars that fade as you roll in.
      col = mix(col, cWhite * 1.3, band(s, 0.0, 1.2));
      for (int i = 0; i < 5; i++) { float s0 = 10.0 + float(i) * 14.0; col = mix(col, cWhite * (0.55 - float(i) * 0.08), band(s, s0, s0 + 1.2) * band(u, -aL + 2.2, aR - 2.2)); }
    }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`

/**
 * THE GLASS (round 2b): clear tinted glass, cheap on a phone (no transmission pass: the Hornet's own game glass, one
 * draw, premultiplied): a faint tint that brightens where the sheet turns away from the eye, so a tube reads as a
 * tube, and through it the riders on the far side and the other tubes. Marked by how far along and across, as the road
 * is: a lit rib every 32 g, cyan on the left half and amber on the right, so you always know which way is round; the two
 * yellow lane lines carried on along the floor; a lit line on each edge where there is one (none where the section is
 * closed: one surface); a hot ring round the Drop's open end. The Pillar Wrap's column is darker glass with lit rings.
 */
const GLASS_FRAG = /* glsl */ `
uniform vec3 uCam;
uniform float uDim;
uniform vec3 cLeft, cRight, cDash, cWarn, cWhite;
varying vec4 vSU;
varying vec4 vEdge;
varying float vKind;
varying vec3 vN;
varying vec3 vP;
float band(float x, float a, float b) {
  float w = max(fwidth(x), 1e-4);
  return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0);
}
float dashes(float x, float on, float period) {
  float w = fwidth(x);
  float f = fract(x / period) * period;
  float d = clamp((f) / max(w, 1e-4) + 0.5, 0.0, 1.0) * clamp((on - f) / max(w, 1e-4) + 0.5, 0.0, 1.0);
  return mix(d, on / period, clamp(w / period * 2.0 - 0.5, 0.0, 1.0));
}
void main() {
  vec3 n = normalize(vN);
  vec3 V = normalize(uCam - vP);
  float nv = abs(dot(n, V));
  float s = vSU.x, u = vSU.y, toEnd = vSU.z, marks = vSU.w;
  float aL = vEdge.x, aR = vEdge.y, eL = vEdge.z, eR = vEdge.w;
  // A glass tube's glass carries TUBE_MARK over its marks (lib/track/glassTubes.ts).
  float tube = step(${(TUBE_MARK - 0.5).toFixed(1)}, marks);
  marks -= ${TUBE_MARK.toFixed(1)} * tube;
  vec3 add;
  float a;
  // The plain glass before its lines, for when it is drawn quiet (uDim).
  vec3 baseAdd;
  float baseA;
  if (vKind > 7.5 && vKind < 8.5) {
    // The column: dark glass, a rim where it turns away, four lit rings up it (s is the height here).
    float fr = pow(1.0 - nv, 3.0);
    a = 0.42 + 0.4 * fr;
    add = vec3(0.03, 0.045, 0.07) * a + vec3(0.55, 0.75, 1.0) * fr * 0.35;
    baseAdd = add; baseA = a;
    float h = s - 50.0, ring = 0.0;
    for (int i = 0; i < 4; i++) ring += band(h, float(i) * 95.33 - 0.25, float(i) * 95.33 + 0.25);
    add += cWhite * ring * 0.9;
    a = max(a, ring * 0.8);
  } else {
    // Clear, a little tinted, brighter only well edge on: the Hornet's chase camera rides low over the deck, so the
    // glass near it is nearly always seen at a grazing angle, and a strong edge glow there turned the whole deck white.
    // (Linear light: the screen shows about three times these, and a deck is two faces, so a dark teal over space as
    // drawn in round 2b, the stars still through it.)
    float fr = pow(1.0 - nv, 6.0);
    vec3 tint = vec3(0.34, 0.78, 0.88);
    a = 0.04 + 0.12 * fr;
    add = tint * (0.012 + 0.035 * fr);
    baseAdd = add; baseA = a;
    // The ribs: where the road has opened into a barrel (its curls more than 8 across).
    if (-eL - aL > 8.0 || eR - aR > 8.0) {
      float rib = band(mod(s + 16.0, 32.0), 15.66, 16.34);
      add += (u < 0.0 ? cLeft : cRight) * rib * 1.25;
      a = max(a, rib * 0.85);
    }
    // The lane's two dashed lines, on a face that is ridden (a glass tube's bare face has none).
    float dash = (band(u, -3.7, -3.3) + band(u, 3.3, 3.7)) * dashes(s - 1.6, 3.2, 6.4) * (vKind < 8.5 ? 1.0 : 0.0);
    add += cDash * dash * 0.95;
    a = max(a, dash * 0.8);
    if (tube > 0.5) {
      // The glass tubes: a fine white filament down each side and along the top seam where the ring closes, and a faint
      // glow toward the skin's edge on, so the ring reads as thick clear glass: the set's own look (TRACK-KIT glass).
      float au = abs(u);
      float fil = band(au, ${(Math.PI * 10 - 0.16).toFixed(2)}, ${(Math.PI * 10 + 0.16).toFixed(2)}) * 0.75 + band(au, ${(Math.PI * 20 - 0.22).toFixed(2)}, ${(Math.PI * 20 + 0.22).toFixed(2)}) * 0.6;
      add += cWhite * fil * 0.9;
      a = max(a, fil * 0.7);
      // Fine cross hairlines between the ribs, every 8 g, for the glass's grain.
      float grain = band(mod(s + 4.0, 8.0), 3.93, 4.07) * 0.18;
      add += vec3(0.55, 0.9, 1.0) * grain * 0.5;
      a = max(a, grain * 0.5);
      // The marks, in light on the glass: the start line, the checkpoint's, a boost's chevrons.
      float inside = band(u, -9.0, 9.0);
      float line = 0.0;
      if (marks > 0.5 && marks < 1.5) line = band(s, 60.0, 62.4) * inside;
      if (marks > 1.5 && marks < 2.5) line = band(s, 31.0, 33.0) * inside;
      if (marks > 2.5 && marks < 3.5) { float k = s + abs(u) * 0.75 - 12.0; line = band(mod(k, 16.0), 0.0, 3.0) * band(abs(u), 0.0, 9.2) * band(s, 8.0, 124.0); }
      add += (marks < 2.5 ? cWhite : vec3(1.0, 0.8, 0.18)) * line * 1.4;
      a = max(a, line * 0.85);
    }
    float le = band(u, eL - 0.2, eL + 0.9), re = band(u, eR - 0.9, eR + 0.2);
    add += cLeft * le * 1.35 + cRight * re * 1.35;
    a = max(a, max(le, re) * 0.9);
    if (marks > 10.5) { float lip = band(toEnd, 0.0, 1.4); add += cWarn * lip * 1.6; a = max(a, lip); }
  }
  // Drawn quiet while you ride a closed ring and this glass is not yours (lib/track/tubeDim.ts): grey, faint, its lines
  // all but gone, so your own tube reads clearly.
  float dm = clamp(uDim, 0.0, 1.0);
  vec3 lum = vec3(0.2126, 0.7152, 0.0722);
  float lines = max(dot(add - baseAdd, lum), 0.0), lineA = max(a - baseA, 0.0);
  add = mix(add, vec3(dot(baseAdd, lum) * 0.45 + lines * 0.06), dm);
  a = mix(a, baseA * 0.45 + lineA * 0.06, dm);
  add = clamp(add, 0.0, 64.0);
  gl_FragColor = vec4(add, clamp(a, 0.0, 0.95));
  #include <colorspace_fragment>
}`

const FAR_VERT = /* glsl */ `
uniform float uPix;
attribute vec3 aOff;
attribute float aSide;
varying float vSide;
void main() {
  vSide = aSide;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float w = max(0.28, -mv.z * uPix * 0.8);
  vec3 p = position + aOff * w;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`

const FAR_FRAG = /* glsl */ `
uniform vec3 cLeft, cRight;
varying float vSide;
void main() {
  gl_FragColor = vec4((vSide < 0.5 ? cLeft : cRight) * 1.3, 1.0);
  #include <colorspace_fragment>
}`

function colourUniforms(): Record<string, IUniform> {
  const c = TRACK_COLOURS
  return {
    cDeck: { value: lin(c.deck) }, cShoulder: { value: lin(c.shoulder) }, cLeft: { value: lin(c.left) }, cRight: { value: lin(c.right) },
    cDash: { value: lin(c.dash) }, cWhite: { value: lin(c.white) }, cUnder: { value: lin(c.under) }, cWarn: { value: lin(c.warn) },
    cBoost: { value: lin(c.boost) }, cPace: { value: lin(c.pace) }, cHull: { value: lin(c.hull) }, cSteel: { value: lin(c.steel) }, cGlass: { value: lin(c.glass) },
  }
}

export function trackMaterial(shared: TrackUniforms): ShaderMaterial {
  return new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...colourUniforms(), uCam: shared.uCam }, side: DoubleSide, toneMapped: false })
}

export function glassMaterial(shared: TrackUniforms): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERT, fragmentShader: GLASS_FRAG, uniforms: { ...colourUniforms(), uCam: shared.uCam, uDim: { value: 0 } }, side: DoubleSide, toneMapped: false,
    transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  })
}

export function farMaterial(shared: TrackUniforms): ShaderMaterial {
  return new ShaderMaterial({ vertexShader: FAR_VERT, fragmentShader: FAR_FRAG, uniforms: { ...colourUniforms(), uPix: shared.uPix }, side: DoubleSide, toneMapped: false })
}

/** A piece longer than this is drawn in stretches of at most STRETCH_G, each with its own level (the Braid, the Drop, a Spire 512). */
export const STRETCH_FROM = 384
export const STRETCH_G = 256

/**
 * One stretch of a laid piece as drawn: its three levels, only one shown at a time (setLevels), its glass at the near
 * and mid levels where it has any, and the sphere round it its level is chosen by.
 */
export interface PieceView {
  pl: Placed
  s0: number
  s1: number
  centre: [number, number, number]
  radius: number
  near: Mesh
  mid: Mesh
  far: Mesh
  glassNear: Mesh | null
  glassMid: Mesh | null
  level: 'near' | 'mid' | 'far' | null
  /** How quiet its glass is drawn, 0 (full) to 1, while you ride a closed ring (lib/track/tubeDim.ts). */
  dim: number
}

/** A stretch's level shown: its road and its glass at that level, the far lines past near. */
export function showLevel(v: PieceView, level: 'near' | 'mid' | 'far'): void {
  v.level = level
  v.near.visible = level === 'near'
  v.mid.visible = level === 'mid'
  v.far.visible = level !== 'near'
  if (v.glassNear) v.glassNear.visible = level === 'near'
  if (v.glassMid) v.glassMid.visible = level === 'mid'
}

const secR: Section = { ...secTmp }
/** The sphere round a stretch of a piece: its line's points, and the most its section reaches off the line. */
function stretchSphere(pl: Placed, s0: number, s1: number): { centre: [number, number, number]; radius: number } {
  const i0 = Math.max(0, Math.floor(s0 / pl.step)), i1 = Math.min(pl.n - 1, Math.ceil(s1 / pl.step))
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  let reach = 0
  for (let i = i0; i <= i1; i++) {
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pl.p[i * 3 + k]); hi[k] = Math.max(hi[k], pl.p[i * 3 + k]) }
    sectionOf(pl.sec, i, secR)
    reach = Math.max(reach, -edgeL(secR), edgeR(secR))
  }
  const centre: [number, number, number] = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]
  let radius = 0
  for (let i = i0; i <= i1; i++) radius = Math.max(radius, Math.hypot(pl.p[i * 3] - centre[0], pl.p[i * 3 + 1] - centre[1], pl.p[i * 3 + 2] - centre[2]))
  const col = pl.def.column && s0 <= 0 ? pl.def.column.top + 2 * pl.def.column.r : 0
  return { centre, radius: radius + Math.max(28, reach + 4, col) }
}

/**
 * Every course's meshes in one group (course space): each piece, or each stretch of a long one, its levels built once.
 * The road is one material for the whole kit, the glass another (glassMaterial), the far lines a third.
 */
/** The kit's three materials: the road, the far lines and the glass. */
export interface TrackMaterials { mat: ShaderMaterial; far: ShaderMaterial; glass: ShaderMaterial }

export function trackMaterials(shared: TrackUniforms): TrackMaterials {
  return { mat: trackMaterial(shared), far: farMaterial(shared), glass: glassMaterial(shared) }
}

/** One laid piece's stretches, each its levels built (hidden until setLevels shows one), added to `group`. */
export function pieceViews(pl: Placed, m: TrackMaterials, group: Group): PieceView[] {
  const out: PieceView[] = []
  const k = pl.L > STRETCH_FROM ? Math.ceil(pl.L / STRETCH_G) : 1
  for (let j = 0; j < k; j++) {
    const s0 = (pl.L * j) / k, s1 = (pl.L * (j + 1)) / k
    const near = new Mesh(pieceGeometry(pl, 'near', s0, s1), m.mat)
    const mid = new Mesh(pieceGeometry(pl, 'mid', s0, s1), m.mat)
    const fl = new Mesh(farGeometry(pl, s0, s1), m.far)
    const gn = glassGeometry(pl, 'near', s0, s1), gm = glassGeometry(pl, 'mid', s0, s1)
    const glassNear = gn ? new Mesh(gn, m.glass) : null, glassMid = gm ? new Mesh(gm, m.glass) : null
    for (const x of [near, mid, fl, glassNear, glassMid]) { if (!x) continue; x.visible = false; x.matrixAutoUpdate = false; group.add(x) }
    fl.renderOrder = 1
    const v: PieceView = { pl, s0, s1, ...stretchSphere(pl, s0, s1), near, mid, far: fl, glassNear, glassMid, level: null, dim: 0 }
    // The glass is one material for the kit: each stretch sets its own quiet just before it is drawn (one float).
    for (const g of [glassNear, glassMid]) {
      if (!g) continue
      g.renderOrder = 3
      g.onBeforeRender = () => { const u = m.glass.uniforms.uDim; if (u.value !== v.dim) { u.value = v.dim; m.glass.uniformsNeedUpdate = true } }
    }
    out.push(v)
  }
  return out
}

/** A piece's stretches taken out of their group and their geometry freed (the materials are shared and stay). */
export function dropPieceViews(views: readonly PieceView[]): void {
  for (const v of views) for (const x of [v.near, v.mid, v.far, v.glassNear, v.glassMid]) { if (!x) continue; x.removeFromParent(); x.geometry.dispose() }
}

export function buildCourseView(course: { placed: readonly Placed[] }, shared: TrackUniforms): { group: Group; pieces: PieceView[]; dispose: () => void } {
  const group = new Group()
  group.name = 'track-course'
  const m = trackMaterials(shared)
  const pieces: PieceView[] = []
  for (const pl of course.placed) pieces.push(...pieceViews(pl, m, group))
  return {
    group, pieces,
    dispose: () => { for (const v of pieces) for (const x of [v.near, v.mid, v.far, v.glassNear, v.glassMid]) x?.geometry.dispose(); m.mat.dispose(); m.far.dispose(); m.glass.dispose() },
  }
}

/**
 * The track builder's ghost (lib/track/builder/): the kit's own road drawn see-through and lit in `tint`, one draw,
 * premultiplied. `uGhost` is how strongly it shows (the builder breathes it), 0 to 1.
 */
export function ghostMaterial(shared: TrackUniforms, tint: string): ShaderMaterial {
  const frag = FRAG.replace(
    '  gl_FragColor = vec4(col, 1.0);\n  #include <colorspace_fragment>',
    `  float ga = clamp(uGhost, 0.0, 1.0);
  vec3 gc = clamp(mix(col, uTint, 0.55) * (0.7 + 0.6 * ga), 0.0, 64.0);
  float a = 0.28 + 0.34 * ga;
  gl_FragColor = vec4(gc * a, a);
  #include <colorspace_fragment>`,
  ).replace('uniform vec3 uCam;', 'uniform vec3 uCam;\nuniform vec3 uTint;\nuniform float uGhost;')
  return new ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag, uniforms: { ...colourUniforms(), uCam: shared.uCam, uTint: { value: lin(tint) }, uGhost: { value: 0.5 } }, side: DoubleSide, toneMapped: false,
    transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  })
}

/**
 * The ghost of a piece's glass (a tube, the Pane, the Drop): the glass's own marks, lit in `tint` and breathing with
 * `uGhost` as the road's ghost is, with a floor of tint so a clear sheet still shows before it is laid. One draw,
 * premultiplied, as the glass is.
 */
export function ghostGlassMaterial(shared: TrackUniforms, tint: string): ShaderMaterial {
  const frag = GLASS_FRAG.replace('  float nv = abs(dot(n, V));', '  float nv = clamp(abs(dot(n, V)), 0.0, 1.0);').replace(
    '  gl_FragColor = vec4(add, clamp(a, 0.0, 0.95));\n  #include <colorspace_fragment>',
    `  float ga = clamp(uGhost, 0.0, 1.0);
  float ea = clamp(a, 0.0, 0.95);
  float ta = 0.16 + 0.14 * ga;
  vec3 gc = clamp(add * (0.8 + 0.5 * ga) + uTint * ta * (0.45 + 0.55 * (1.0 - nv)), 0.0, 64.0);
  gl_FragColor = vec4(gc, clamp(max(ea, ta), 0.0, 0.95));
  #include <colorspace_fragment>`,
  ).replace('uniform vec3 uCam;', 'uniform vec3 uCam;\nuniform vec3 uTint;\nuniform float uGhost;')
  return new ShaderMaterial({
    vertexShader: VERT, fragmentShader: frag, uniforms: { ...colourUniforms(), uCam: shared.uCam, uTint: { value: lin(tint) }, uGhost: { value: 0.5 }, uDim: { value: 0 } }, side: DoubleSide, toneMapped: false,
    transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  })
}

/** Each stretch's level for a camera at `cam` (course space): near, mid or far by its distance (TRACK-KIT section 8). */
export function setLevels(pieces: readonly PieceView[], cam: Vector3, nearG: number = NEAR_G): void {
  for (const v of pieces) {
    const c = v.centre
    const d = Math.max(0, Math.hypot(cam.x - c[0], cam.y - c[1], cam.z - c[2]) - v.radius)
    const level = d < nearG ? 'near' : d < MID_G ? 'mid' : 'far'
    if (level !== v.level) showLevel(v, level)
  }
}
