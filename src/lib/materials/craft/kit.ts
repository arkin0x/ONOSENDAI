/**
 * kit.ts - the flat facets the crafted materials are made of, written straight into the arrays the GPU reads
 * (terrain/craftMaterial.ts names them). Pure: runs in the blocks worker.
 *
 * A corner is 48 bytes in three lists, one a number type. FLOATS: its place in the chunk's own frame, and where it is in
 * its pattern (2). SIGNED: the facet's normal and the ways to its two lamps, four each (the fourth unused), a lamp's way
 * in LAMP_REACH-ths. BYTES: its colour and how rough it is; how much it glows, its pattern and drop group, and how
 * coloured its mirror is; each lamp's colour and strength. The two lamps are the ones that light the facet most, chosen
 * here when the piece is built, so the shader looks at two and never at a list.
 */

export type V = [number, number, number]

export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s]
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const len = (a: V): number => Math.hypot(a[0], a[1], a[2])
export const norm = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
export const neg = (a: V): V => [-a[0], -a[1], -a[2]]
export const AX: readonly V[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
export const DIRS: readonly V[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
/** The axis a unit step runs along. */
export const axisOf = (d: V): number => (d[0] !== 0 ? 0 : d[1] !== 0 ? 1 : 2)

/** A number from 0 to 1 that depends only on where. */
export function H(x: number, y: number, z: number, s = 0): number {
  let h = Math.imul((Math.round(x * 8) * 374761393 + Math.round(y * 8) * 668265263 + Math.round(z * 8) * 2147483647 + s * 1442695041) | 0, 1274126177); h ^= h >>> 13; h = Math.imul(h, 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** The patterns the shader draws (terrain/craftMaterial.ts): none, hull panels, diamond cut, glass facets, a coil's turns, a ridge along u, a ridge along v. */
export const PLAIN = 0, PANELS = 1, DIAMOND = 2, FACETS = 3, WINDING = 4, RIDGE_U = 5, RIDGE_V = 6
/** In the metal only (glass facets are the glass's 3): Mossweave's pile, fine needles brushed one way, drawn on flat panels. */
export const VELVET = 3
/** A curve on flat facets: a corner's two pattern numbers are how far the true surface leans from the facet there, along the way each grows; 4 is added where it falls instead (forms.ts sq). */
export const SMOOTH = 7
/** In the glass only: a face of the lone Darkglass cube, and the dusk it throws on the rock under it. Their colour bytes carry the cell (forms.ts glassCube). */
export const CUBE = 5, SHADE = 6

export interface Mat { c: V; rough: number; emit?: number; mode?: number; sat?: number }
export const BLACK: Mat = { c: [0.62, 0.64, 0.68], rough: 0.14 }
export const STEEL: Mat = { c: [0.92, 0.93, 0.95], rough: 0.3 }
export const GUN: Mat = { c: [0.3, 0.31, 0.34], rough: 0.42 }
export const DULL: Mat = { c: [0.19, 0.2, 0.22], rough: 0.55 }
export const MATTE: Mat = { c: [0.03, 0.032, 0.036], rough: 0.9 }
export const MIRROR: Mat = { c: [0.97, 0.98, 1.0], rough: 0.02, sat: 0.8 }
export const GLASSM: Mat = { c: [0.25, 0.4, 0.75], rough: 0.03, sat: 0.6 }
export const AMBER: V = [1.0, 0.5, 0.06], FIRE: V = [1.0, 0.36, 0.05]
export const light = (c: V, emit = 1.2): Mat => ({ c, rough: 0.5, emit })
/** The Skiff's mix: most facets black chrome of some shade, one in ten bare satin steel, one in ten dull and dark. */
export function vary(seed: number, base: Mat = BLACK): Mat {
  const a = H(seed, 1, 2, 7), b = H(seed, 3, 5, 11), c = H(seed, 7, 1, 13)
  if (c > 0.9) return { ...STEEL, c: mul(STEEL.c, 0.95) }
  if (c < 0.1) return DULL
  return { ...base, c: mul(base.c, 0.42 + 0.58 * a * a), rough: 0.035 + 0.2 * b }
}

/** Something that lights the pieces round it: where, its colour, how strongly. */
export interface Lamp { p: V; c: V; k: number; /** Its cell's place in the field: the order lamps are looked at in. */ at: number }

/** How far a lamp's light is taken, in blocks, and what a signed byte of a corner's way to its lamp is a 127th of. */
export const LAMP_REACH = 6
/** A lamp's strength in a byte: this many to 1. */
export const LAMP_SCALE = 150
/** What glows, in a byte: this many to 1. */
export const EMIT_SCALE = 160
export const FLOATS = 5, SIGNED = 12, BYTES = 16

/** One drawn piece's facets, as the GPU takes them. */
export interface CraftFacets { floats: Float32Array<ArrayBuffer>; signed: Int8Array<ArrayBuffer>; bytes: Uint8Array<ArrayBuffer>; indices: Uint32Array<ArrayBuffer> }

export interface Frame { o: V; x: V; y: V; z: V }

/**
 * Which way the facets drawn next face, so the field can draw front faces only (terrain/craftMaterial.ts). Away from a
 * point inside the piece (`at`), or from the nearest point of a line through it (`line`, a point and its direction);
 * `inward` turns toward it instead (the inside of a bell). `both`: a thin thing seen from either side, drawn twice.
 * Winding does not change a pixel otherwise: the shader turns every normal to the eye.
 */
export interface Facing { at?: V; line?: [V, V]; inward?: boolean; both?: boolean }
const WORLD: Frame = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }

export class Kit {
  private room = 256
  private f32: Float32Array<ArrayBuffer> = new Float32Array(FLOATS * 256)
  private i8: Int8Array<ArrayBuffer> = new Int8Array(SIGNED * 256)
  private u8: Uint8Array<ArrayBuffer> = new Uint8Array(BYTES * 256)
  private idx: Uint32Array<ArrayBuffer> = new Uint32Array(1024)
  private nv = 0
  private ni = 0
  private f: Frame = WORLD
  private group = 0
  private near: readonly Lamp[] = []
  private faces: (Facing | null)[] = []

  /** `lampsNear` gives the lamps that light a cell (LampField). */
  constructor(private readonly lampsNear: (cell: V) => readonly Lamp[] = () => []) {}

  get corners(): number { return this.nv }

  /** The cell the next facets belong to: they drop at the field's edge with its group, and are lit by the lamps near it. */
  cell(c: V, lit = true): void {
    const g = (v: number): number => Math.min(7, Math.max(0, v >> 2))
    this.group = g(c[0]) | (g(c[1]) << 3) | (g(c[2]) << 6)
    this.near = lit ? this.lampsNear(c) : []
  }

  in(f: Frame, fn: () => void): void { const was = this.f; this.f = f; fn(); this.f = was }

  /** The facets `fn` draws face as `fc` says (in the frame they are drawn in); null leaves them as they are wound. */
  facing(fc: Facing | null, fn: () => void): void { this.face(fc); fn(); this.unface() }
  face(fc: Facing | null): void {
    const f = this.f, r = (d: V): V => [f.x[0] * d[0] + f.y[0] * d[1] + f.z[0] * d[2], f.x[1] * d[0] + f.y[1] * d[1] + f.z[1] * d[2], f.x[2] * d[0] + f.y[2] * d[1] + f.z[2] * d[2]]
    this.faces.push(fc && { ...fc, at: fc.at && this.w(fc.at), line: fc.line && [this.w(fc.line[0]), norm(r(fc.line[1]))] })
  }
  unface(): void { this.faces.pop() }

  private w(p: V): V {
    const f = this.f
    return f === WORLD ? p : [f.o[0] + f.x[0] * p[0] + f.y[0] * p[1] + f.z[0] * p[2], f.o[1] + f.x[1] * p[0] + f.y[1] * p[1] + f.z[1] * p[2], f.o[2] + f.x[2] * p[0] + f.y[2] * p[1] + f.z[2] * p[2]]
  }

  /** A flat facet: its corners in order, one normal; turned the way the facing says. */
  private facet(P: V[], n: V, m: Mat, uvs?: [number, number][]): void {
    const fc = this.faces.length ? this.faces[this.faces.length - 1] : null
    if (fc) {
      const flip = (): void => { P = [...P].reverse(); n = neg(n); if (uvs) uvs = [...uvs].reverse() }
      if (fc.both) { this.put(P, n, m, uvs); flip(); this.put(P, n, m, uvs); return }
      const k = P.length, mid: V = [0, 0, 0]
      for (const p of P) for (let a = 0; a < 3; a++) mid[a] += p[a] / k
      let ref = fc.at ?? mid
      if (fc.line) { const [o, d] = fc.line, t = (mid[0] - o[0]) * d[0] + (mid[1] - o[1]) * d[1] + (mid[2] - o[2]) * d[2]; ref = add(o, mul(d, t)) }
      const w = sub(mid, ref), s = n[0] * w[0] + n[1] * w[1] + n[2] * w[2]
      if (fc.inward ? s > 0 : s < 0) flip()
    }
    this.put(P, n, m, uvs)
  }

  private put(P: V[], n: V, m: Mat, uvs?: [number, number][]): void {
    const k = P.length
    if (this.nv + k > this.room) {
      this.room *= 2
      const f = new Float32Array(FLOATS * this.room), s = new Int8Array(SIGNED * this.room), u = new Uint8Array(BYTES * this.room)
      f.set(this.f32); s.set(this.i8); u.set(this.u8)
      this.f32 = f; this.i8 = s; this.u8 = u
    }
    if (this.ni + 3 * (k - 2) > this.idx.length) { const b = new Uint32Array(this.idx.length * 2); b.set(this.idx); this.idx = b }
    const mid: V = [0, 0, 0]
    for (const p of P) for (let a = 0; a < 3; a++) mid[a] += p[a] / k
    // The two lamps that count most at the facet's middle.
    let l1: Lamp | null = null, l2: Lamp | null = null, s1 = 0.004, s2 = 0.004
    for (const l of this.near) {
      const d = sub(l.p, mid), s = l.k / (1 + 2 * (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]))
      if (s > s1) { l2 = l1; s2 = s1; l1 = l; s1 = s } else if (s > s2) { l2 = l; s2 = s }
    }
    const byte = (v: number): number => Math.min(255, Math.max(0, Math.round(v)))
    const s8 = (v: number): number => Math.min(127, Math.max(-127, Math.round(v * 127)))
    const base = this.nv
    P.forEach((p, i) => {
      const at = this.nv++, f = at * FLOATS, si = at * SIGNED, o = at * BYTES, b = this.u8, s = this.i8, u = uvs ? uvs[i] : null
      this.f32[f] = p[0]; this.f32[f + 1] = p[1]; this.f32[f + 2] = p[2]; this.f32[f + 3] = u ? u[0] : 0; this.f32[f + 4] = u ? u[1] : 0
      s[si] = s8(n[0]); s[si + 1] = s8(n[1]); s[si + 2] = s8(n[2])
      b[o] = byte(m.c[0] * 255); b[o + 1] = byte(m.c[1] * 255); b[o + 2] = byte(m.c[2] * 255); b[o + 3] = byte(m.rough * 255)
      // The drop group's nine bits: six in a byte of their own, three over the pattern's.
      b[o + 4] = byte((m.emit ?? 0) * EMIT_SCALE); b[o + 5] = (m.mode ?? 0) + 8 * (this.group >> 6); b[o + 6] = byte((m.sat ?? 0.3) * 255); b[o + 7] = this.group & 63
      ;[l1, l2].forEach((l, j) => {
        if (!l) return
        const d = sub(l.p, p)
        for (let a = 0; a < 3; a++) { s[si + 4 + 4 * j + a] = s8(d[a] / LAMP_REACH); b[o + 8 + 4 * j + a] = byte(l.c[a] * 255) }
        b[o + 11 + 4 * j] = byte(l.k * LAMP_SCALE)
      })
    })
    for (let i = 1; i < k - 1; i++) { this.idx[this.ni++] = base; this.idx[this.ni++] = base + i; this.idx[this.ni++] = base + i + 1 }
  }

  tri(a: V, b: V, c: V, m: Mat, uvs?: [number, number][]): void {
    const P = [this.w(a), this.w(b), this.w(c)], n = cross(sub(P[1], P[0]), sub(P[2], P[0])), l = len(n)
    if (l < 1e-9) return
    this.facet(P, mul(n, 1 / l), m, uvs)
  }

  quad(a: V, b: V, c: V, d: V, m: Mat, uvs?: [number, number][]): void {
    const P = [this.w(a), this.w(b), this.w(c), this.w(d)], ac = sub(P[2], P[0])
    const n1 = cross(sub(P[1], P[0]), ac), n2 = cross(ac, sub(P[3], P[0])), l1 = len(n1), l2 = len(n2)
    // A flat one is one facet of four corners; a bent one, or one folded to a triangle, is two.
    if (l1 > 1e-9 && l2 > 1e-9 && (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]) / (l1 * l2) > 0.99995) { this.facet(P, mul(n1, 1 / l1), m, uvs); return }
    if (l1 > 1e-9) this.facet([P[0], P[1], P[2]], mul(n1, 1 / l1), m, uvs && [uvs[0], uvs[1], uvs[2]])
    if (l2 > 1e-9) this.facet([P[0], P[2], P[3]], mul(n2, 1 / l2), m, uvs && [uvs[0], uvs[2], uvs[3]])
  }

  /** A flat polygon with no dents. */
  fan(p: V[], m: Mat, uvs?: [number, number][]): void {
    if (p.length < 3) return
    const P = p.map((q) => this.w(q))
    const n: V = [0, 0, 0]
    for (let i = 1; i < P.length - 1; i++) { const c = cross(sub(P[i], P[0]), sub(P[i + 1], P[0])); n[0] += c[0]; n[1] += c[1]; n[2] += c[2] }
    const l = len(n)
    if (l > 1e-9) this.facet(P, mul(n, 1 / l), m, uvs)
  }

  /** Rings of the same count joined by flat faces; an end may close to a point. */
  loft(rings: V[][], m: Mat | ((ring: number, side: number) => Mat), capA?: V | null, capB?: V | null, closed = true): void {
    const mm = (r: number, s: number): Mat => (typeof m === 'function' ? m(r, s) : m)
    const n = rings[0].length, last = closed ? n : n - 1
    for (let r = 0; r < rings.length - 1; r++) for (let s = 0; s < last; s++) this.quad(rings[r][s], rings[r][(s + 1) % n], rings[r + 1][(s + 1) % n], rings[r + 1][s], mm(r, s))
    if (capA) for (let s = 0; s < last; s++) this.tri(capA, rings[0][(s + 1) % n], rings[0][s], mm(-1, s))
    if (capB) { const R = rings[rings.length - 1]; for (let s = 0; s < last; s++) this.tri(capB, R[s], R[(s + 1) % n], mm(rings.length - 1, s)) }
  }

  done(): CraftFacets { return { floats: this.f32.slice(0, this.nv * FLOATS), signed: this.i8.slice(0, this.nv * SIGNED), bytes: this.u8.slice(0, this.nv * BYTES), indices: this.idx.slice(0, this.ni) } }
}

/** A frame whose y points along d (a unit axis), about o. */
export function toward(o: V, d: V): Frame { const x: V = d[2] !== 0 ? [0, 1, 0] : [0, 0, 1]; return { o, x, y: d, z: cross(x, d) } }
/** A frame whose z runs along axis a, y up where it can. */
export function along(o: V, a: number): Frame { return a === 0 ? { o, x: [0, 0, -1], y: [0, 1, 0], z: [1, 0, 0] } : a === 2 ? { o, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } : { o, x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] } }
export const ringXY = (pts: [number, number][], z: number, s = 1, cy = 0, slant = 0): V[] => pts.map(([x, y]) => [x * s, cy + (y - cy) * s, z + x * s * slant])
export const ngon = (n: number, r: number, z: number, turn = 0): V[] => Array.from({ length: n }, (_, i) => { const a = ((i + turn) / n) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r, z] })

/** Two directions square to the way from a to b. */
export function perp(a: V, b: V): [V, V] { const d = norm(sub(b, a)), up: V = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], x = norm(cross(d, up)); return [x, cross(d, x)] }
/** A thin four-sided spar from a to b. */
export function spar(k: Kit, a: V, b: V, w: number, m: Mat, w2 = w): void { const [x, y] = perp(a, b); const r = (p: V, ww: number): V[] => [add(p, mul(x, ww)), add(p, mul(y, ww)), add(p, mul(x, -ww)), add(p, mul(y, -ww))]; k.loft([r(a, w), r(b, w2)], m) }
/** A spike from a to a point. */
export function spike(k: Kit, a: V, tip: V, w: number, m: Mat): void { const [x, y] = perp(a, tip); k.loft([[add(a, mul(x, w)), add(a, mul(y, w)), add(a, mul(x, -w)), add(a, mul(y, -w))]], m, null, tip) }
export function bead(k: Kit, c: V, axis: V, r: number, l: number, m: Mat): void { const a = add(c, mul(axis, -l)), b = add(c, mul(axis, l)); const [x, y] = perp(a, b); k.loft([[add(c, mul(x, r)), add(c, mul(y, r)), add(c, mul(x, -r)), add(c, mul(y, -r))]], m, a, b) }
