/**
 * model.ts: the Voidsiren's shape, made here and not loaded: the owner's approved design, point for point. A dark
 * stone bed with nineteen crystal tines hung off its near end, a flowering pearl vine up each side, three pearls in
 * open blossoms across the head, and a carved stone yoke to hold it by.
 *
 * In its own lengths it is about 6 long: the yoke at -z, the tines' points at +z, up is +y. It is one mesh. Each
 * corner says what it is made of (material.ts reads it):
 *
 * | Attribute | What it says |
 * |---|---|
 * | aCol | its colour |
 * | aFx | how much it glows, how rough, its kind (0 stone and metal, 1 pearl, 2 crystal, 3 the void), its phase |
 * | aId | which part moves or lights (PART), and how far along it |
 * | aB | how far from its face's edges, for the silver worn into them |
 *
 * The tines stand as they are played, a quarter further apart than at rest; material.ts draws them in when it is only held.
 */

import { BufferAttribute, BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Matrix4, SphereGeometry, Vector3 } from 'three'

type V3 = [number, number, number]
/** x and z. */
type P2 = [number, number]

/** aId's first number: a tine is its own index, 0 to 18. */
export const PART = { none: -1, bridge: -2, pearl: 20 } as const
/** The nineteen notes from B4, each a semitone up; these are the sharps. */
export const TINES = 19
const SHARPS = new Set([2, 4, 7, 9, 11, 14, 16])
export const isSharp = (tine: number): boolean => SHARPS.has(tine)
/** How much further apart the tines stand when it is played, and how much wider the bridge is then. */
export const TINE_SPREAD = 1.25
export const BRIDGE_SPREAD = 1 + (TINE_SPREAD - 1) * 0.8

interface Mat { c: V3; rough: number; kind: number; emit?: number; phase?: number }
const DARK: Mat = { c: [0.05, 0.05, 0.065], rough: 0.2, kind: 0 }
const GUN: Mat = { c: [0.16, 0.165, 0.19], rough: 0.28, kind: 0 }
const CHROME: Mat = { c: [0.95, 0.96, 1.0], rough: 0.06, kind: 0 }
const CYAN: V3 = [0.08, 0.82, 1.0], ICE: V3 = [0.72, 0.95, 1.0]
const DECK = 0.12
/** How many numbers a corner has. */
const STRIDE = 19
class Kit {
  /** Every corner's numbers in a row, STRIDE each: position, normal, aCol, aFx, aId, aB. */
  data = new Float32Array(STRIDE * 3 * 36_000)
  corners = 0
  /** Where a small light sits that shines past its own edges: its middle and how far it reaches. */
  glows: { x: number; y: number; z: number; r: number }[] = []
  /** One corner. */
  put(px: number, py: number, pz: number, nx: number, ny: number, nz: number, m: Mat, part: number, t: number, e0: number, e1: number, e2: number, e3: number): void {
    let i = this.corners++ * STRIDE
    if (i + STRIDE > this.data.length) { const more = new Float32Array(this.data.length * 2); more.set(this.data); this.data = more }
    const d = this.data
    d[i++] = px; d[i++] = py; d[i++] = pz; d[i++] = nx; d[i++] = ny; d[i++] = nz
    d[i++] = m.c[0]; d[i++] = m.c[1]; d[i++] = m.c[2]
    d[i++] = m.emit ?? 0; d[i++] = m.rough; d[i++] = m.kind; d[i++] = m.phase ?? 0
    d[i++] = part; d[i++] = t; d[i++] = e0; d[i++] = e1; d[i++] = e2; d[i] = e3
  }
  /** One flat triangle. `tine` is which tine it belongs to (-1 none), `t` how far along it, `e` how far each corner is from its face's edges. */
  tri(a: Vector3, b: Vector3, c: Vector3, m: Mat, tine: number = PART.none, t: V3 = NO_T, e?: number[][]): void {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
    const l = Math.sqrt(x * x + y * y + z * z)
    // A sliver with no area draws nothing: it still gets a real normal, never a nothing one.
    if (l > 0) { x /= l; y /= l; z /= l } else { x = 0; y = 1; z = 0 }
    const ea = e?.[0] ?? FAR, eb = e?.[1] ?? FAR, ec = e?.[2] ?? FAR
    this.put(a.x, a.y, a.z, x, y, z, m, tine, t[0], ea[0], ea[1], ea[2], ea[3])
    this.put(b.x, b.y, b.z, x, y, z, m, tine, t[1], eb[0], eb[1], eb[2], eb[3])
    this.put(c.x, c.y, c.z, x, y, z, m, tine, t[2], ec[0], ec[1], ec[2], ec[3])
  }
  /** One triangle with a normal at each corner: for rounded things. */
  triN(p: Vector3[], n: Vector3[], m: Mat, e: number[] = FAR): void {
    for (let i = 0; i < 3; i++) this.put(p[i].x, p[i].y, p[i].z, n[i].x, n[i].y, n[i].z, m, PART.none, 0, e[i], 9, 9, 9)
  }
  /** A smooth-shaded geometry, as it is. */
  add(g0: BufferGeometry, m: Mat, at?: Matrix4, part: number = PART.none): void {
    const g = g0.index ? g0.toNonIndexed() : g0.clone()
    if (at) g.applyMatrix4(at)
    const p = g.getAttribute('position'), n = g.getAttribute('normal')
    for (let i = 0; i < p.count; i++) this.put(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), m, part, 0, 9, 9, 9, 9)
  }
}
/** Far from every edge: no silver worn there. */
const FAR = [9, 9, 9, 9]
const NO_T: V3 = [0, 0, 0]
const T = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeTranslation(x, y, z)
const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z)

/** Rings of points joined by flat facets, each four-sided cell split corner to corner, each with its own material. */
function gem(k: Kit, rings: Vector3[][], matAt: (r: number, s: number) => Mat, closed = true, ridge = false): void {
  const seg = rings[0].length
  for (let r = 0; r < rings.length - 1; r++) for (let s = 0; s < (closed ? seg : seg - 1); s++) {
    const a = rings[r][s], b = rings[r][(s + 1) % seg], c = rings[r + 1][s], d = rings[r + 1][(s + 1) % seg], m = matAt(r, s)
    // How far each corner is from the cell's four edges, so the shader can wear those edges to silver. A bar keeps only the two that run along it.
    const Wd = (a.distanceTo(b) + c.distanceTo(d)) / 2, Hd = ridge ? 9 : (a.distanceTo(c) + b.distanceTo(d)) / 2, z9 = ridge ? 9 : 0
    const ea = [0, Wd, z9, Hd], eb = [Wd, 0, z9, Hd], ec = [0, Wd, Hd, z9], ed = [Wd, 0, Hd, z9]
    k.tri(a, b, c, m, -1, [0, 0, 0], [ea, eb, ec]); k.tri(b, d, c, m, -1, [0, 0, 0], [eb, ed, ec])
  }
}
/** A flat face from an outline, fanned from a point inside it. */
function fan(k: Kit, ring: Vector3[], m: Mat): void {
  const mid = ring.reduce((a, p) => a.add(p), new Vector3()).multiplyScalar(1 / ring.length)
  for (let s = 0; s < ring.length; s++) k.tri(mid, ring[s], ring[(s + 1) % ring.length], m, -1, [0, 0, 0], [[mid.distanceTo(ring[s]) * 0.8, 9, 9, 9], [0, 9, 9, 9], [0, 9, 9, 9]])
}
/** An outline moved inward by d (outward when negative), corners kept sharp. */
function inset(o: P2[], d: number): P2[] {
  let area = 0
  for (let i = 0; i < o.length; i++) { const a = o[i], b = o[(i + 1) % o.length]; area += a[0] * b[1] - b[0] * a[1] }
  const sg = area > 0 ? 1 : -1
  return o.map((c, i) => {
    const p = o[(i + o.length - 1) % o.length], n = o[(i + 1) % o.length]
    const e1: P2 = [c[0] - p[0], c[1] - p[1]], e2: P2 = [n[0] - c[0], n[1] - c[1]]
    const l1 = Math.hypot(...e1), l2 = Math.hypot(...e2)
    const n1: P2 = [-e1[1] / l1 * sg, e1[0] / l1 * sg], n2: P2 = [-e2[1] / l2 * sg, e2[0] / l2 * sg]
    // Where the two moved edges meet.
    const a: P2 = [p[0] + n1[0] * d, p[1] + n1[1] * d], b: P2 = [c[0] + n2[0] * d, c[1] + n2[1] * d]
    const den = e1[0] * e2[1] - e1[1] * e2[0]
    if (Math.abs(den) < 1e-9) return [c[0] + n1[0] * d, c[1] + n1[1] * d] as P2
    const t = ((b[0] - a[0]) * e2[1] - (b[1] - a[1]) * e2[0]) / den
    return [a[0] + e1[0] * t, a[1] + e1[1] * t] as P2
  })
}
const at = (o: P2[], y: number): Vector3[] => o.map(([x, z]) => V(x, y, z))
/** A long rectangle with its four corners cut. z0 is the near end, z1 the far. */
const cutRect = (hx: number, z0: number, z1: number, cut: number): P2[] => cut > 0
  ? [[hx - cut, z0], [hx, z0 - cut], [hx, z1 + cut], [hx - cut, z1], [-(hx - cut), z1], [-hx, z1 + cut], [-hx, z0 - cut], [-(hx - cut), z0]]
  : [[hx, z0], [hx, z1], [-hx, z1], [-hx, z0]]

/** A small pointed metal shard lying along x: a finial. */
function finial(k: Kit, c: Vector3, sx: number, len: number, r: number, m: Mat): void {
  const tip = V(c.x + sx * len, c.y, c.z), back = V(c.x - sx * len * 0.3, c.y, c.z)
  const ring = [V(c.x, c.y + r, c.z), V(c.x, c.y, c.z + r), V(c.x, c.y - r, c.z), V(c.x, c.y, c.z - r)]
  for (let s = 0; s < 4; s++) { k.tri(ring[s], ring[(s + 1) % 4], tip, m); k.tri(ring[(s + 1) % 4], ring[s], back, m) }
}

// ---------------------------------------------------------------------------------------------------------------
const IRON: Mat = { c: [0.05, 0.052, 0.064], rough: 0.36, kind: 0 }
const EMBER: Mat = { c: [0.03, 0.42, 0.56], rough: 0.5, kind: 2, emit: 0.9 }
const GEM: Mat = { c: CYAN, rough: 0.08, kind: 2, emit: 0.7 }
const NACRE: Mat = { c: [0.9, 0.87, 0.82], rough: 0.06, kind: 1, phase: 0.15 }

/** A bar swept along a path: the coils, claws, struts and the handle are all this. Flat-faced by default; `round`
 *  gives it a rounded section with a raised crest along its back, `flat` squashes it into a blade. For dark metal
 *  the material's `phase` says how worn it is (0 none, 1 rubbed bright). */
function tube(k: Kit, pts: Vector3[], rad: (t: number) => number, sides: number, mat: Mat | ((seg: number, s: number) => Mat), ref: Vector3, closed = false, opt: { round?: boolean; flat?: number; crest?: number } = {}): void {
  const n = pts.length, rings: Vector3[][] = [], nors: Vector3[][] = [], fl = opt.flat ?? 1, cr = opt.crest ?? 1
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]
    const tan = new Vector3().subVectors(b, a).normalize()
    let bin = new Vector3().crossVectors(tan, ref)
    if (bin.lengthSq() < 1e-6) bin = new Vector3().crossVectors(tan, V(0.31, 0.77, 0.55))
    bin.normalize()
    const nrm = new Vector3().crossVectors(bin, tan).normalize(), r = rad(i / (n - 1)), ring: Vector3[] = [], nor: Vector3[] = []
    for (let s2 = 0; s2 < sides; s2++) {
      const an = (s2 / sides) * Math.PI * 2 + (opt.round ? 0 : Math.PI / sides), c = Math.cos(an), sn = Math.sin(an)
      ring.push(pts[i].clone().addScaledVector(nrm, c * r * fl * (s2 === 0 ? cr : 1)).addScaledVector(bin, sn * r))
      nor.push(new Vector3().addScaledVector(nrm, c / fl).addScaledVector(bin, sn).normalize())
    }
    rings.push(ring); nors.push(nor)
  }
  if (closed) { rings.push(rings[0]); nors.push(nors[0]) }
  const mf = typeof mat === 'function' ? mat : () => mat
  if (opt.round) {
    // The crest is a keel: a hard ridge along the bar's back, each flank keeping its own light. Each point knows how
    // far it is from the keel, so wear can sit on it and nowhere else.
    const keel = cr > 1.01
    for (let r = 0; r < rings.length - 1; r++) for (let s2 = 0; s2 < sides; s2++) {
      const t2 = (s2 + 1) % sides, m = mf(r, s2)
      const nA = (rr: number, i: number): Vector3 => (keel && i === 0 ? nors[rr][s2 === 0 ? 1 : sides - 1].clone().add(nors[rr][0]).normalize() : nors[rr][i])
      const eA = (rr: number, i: number): number => (!keel ? 9 : i === 0 ? 0 : s2 === 0 || t2 === 0 ? rings[rr][i].distanceTo(rings[rr][0]) : 9)
      k.triN([rings[r][s2], rings[r][t2], rings[r + 1][s2]], [nA(r, s2), nA(r, t2), nA(r + 1, s2)], m, [eA(r, s2), eA(r, t2), eA(r + 1, s2)])
      k.triN([rings[r][t2], rings[r + 1][t2], rings[r + 1][s2]], [nA(r, t2), nA(r + 1, t2), nA(r + 1, s2)], m, [eA(r, t2), eA(r + 1, t2), eA(r + 1, s2)])
    }
  } else gem(k, rings, mf, true, true)
  if (!closed) { const m0 = mf(0, 0); if (rad(0) > 0.004) fan(k, rings[0], m0); if (rad(1) > 0.004) fan(k, rings[n - 1], m0) }
}
/** A spiral in a plane, from radius r0 to r1. */
/** A cut stud: a low pyramid on a square or lozenge foot, standing along `up`. */
function stud(k: Kit, c: Vector3, ax: Vector3, bx: Vector3, up: Vector3, h: number, m: Mat, bezel?: Mat): void {
  const foot = [c.clone().add(ax), c.clone().add(bx), c.clone().sub(ax), c.clone().sub(bx)], tip = c.clone().addScaledVector(up, h)
  const mid = foot.map((p) => p.clone().lerp(c, 0.45).addScaledVector(up, h * 0.72))
  gem(k, [foot, mid], () => m); for (let s2 = 0; s2 < 4; s2++) { const S = mid[s2].distanceTo(tip) * 0.7; k.tri(mid[s2], mid[(s2 + 1) % 4], tip, m, -1, [0, 0, 0], [[S, 0, 0, 9], [0, S, 0, 9], [0, 0, S, 9]]) }
  if (bezel) { const out = foot.map((p) => p.clone().lerp(c, -0.32)), top = foot.map((p) => p.clone().lerp(c, -0.1).addScaledVector(up, h * 0.3)); gem(k, [out, top, foot.map((p) => p.clone().addScaledVector(up, h * 0.12))], () => bezel) }
}

function bspline(c: Vector3[], per = 6): Vector3[] {
  const p = [c[0], c[0], ...c, c[c.length - 1], c[c.length - 1]], out: Vector3[] = []
  for (let i = 0; i + 3 < p.length; i++) for (let j = 0; j < per; j++) {
    const t = j / per, t2 = t * t, t3 = t2 * t
    out.push(V(0, 0, 0).addScaledVector(p[i], (1 - 3 * t + 3 * t2 - t3) / 6).addScaledVector(p[i + 1], (4 - 6 * t2 + 3 * t3) / 6).addScaledVector(p[i + 2], (1 + 3 * t + 3 * t2 - 3 * t3) / 6).addScaledVector(p[i + 3], t3 / 6))
  }
  out.push(c[c.length - 1].clone()); return out
}
/** Control points of a logarithmic spiral that leaves `p` along `dir` (flat) and winds in to its eye. */
function coilTail(p: Vector3, dir: Vector3, turn: number, r0: number, turns: number, shrink: number, rise: number): Vector3[] {
  const cx = p.x - turn * dir.z * r0, cz = p.z + turn * dir.x * r0, ux = p.x - cx, uz = p.z - cz
  const total = turns * Math.PI * 2, n = Math.ceil(total / 0.78), out: Vector3[] = []
  for (let i = 1; i <= n; i++) { const t = i / n, a = turn * total * t, r = Math.pow(shrink, t), co = Math.cos(a), si = Math.sin(a); out.push(V(cx + (ux * co - uz * si) * r, p.y + rise * t, cz + (ux * si + uz * co) * r)) }
  return out
}
/** One stem: a round body swept along a smooth curve, its thickness given all along. Returns the curve. */
function vine(k: Kit, ctrl: Vector3[], rad: (t: number) => number, sides: number, m: Mat, per: number): Vector3[] {
  const pts = bspline(ctrl, per)
  tube(k, pts, rad, sides, m, V(0, 1, 0), false, { round: true })
  return pts
}
/** A smooth sheet through a grid of points, its colour given at each point. `hint` says which way it faces. */
function skin(k: Kit, g: Vector3[][], m: (i: number, j: number) => Mat, hint: (p: Vector3) => Vector3): void {
  const R = g.length, C = g[0].length, nor = g.map((row) => row.map(() => V(0, 0, 0)))
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) {
    const n = new Vector3().subVectors(g[i + 1][j], g[i][j]).cross(new Vector3().subVectors(g[i][j + 1], g[i][j]))
    const n2 = new Vector3().subVectors(g[i][j + 1], g[i + 1][j + 1]).cross(new Vector3().subVectors(g[i + 1][j], g[i + 1][j + 1]))
    if (n.dot(hint(g[i][j])) < 0) n.negate(); if (n2.dot(hint(g[i][j])) < 0) n2.negate()
    n.add(n2); nor[i][j].add(n); nor[i + 1][j].add(n); nor[i][j + 1].add(n); nor[i + 1][j + 1].add(n)
  }
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) { const n = nor[i][j]; if (n.lengthSq() < 1e-14) n.copy(hint(g[i][j])); n.normalize() }
  const put = (i: number, j: number): void => { const p = g[i][j], n = nor[i][j]; k.put(p.x, p.y, p.z, n.x, n.y, n.z, m(i, j), PART.none, 0, 9, 9, 9, 9) }
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) { put(i, j); put(i + 1, j); put(i, j + 1); put(i + 1, j); put(i + 1, j + 1); put(i, j + 1) }
}
/** A slim leaf: two halves folded along a centre vein, widest a third of the way out, bending as it goes to a fine tip. */
function leaf(k: Kit, base: Vector3, dir: Vector3, len: number, wid: number, lift: number, bend: number, m: Mat, N = 6, up: Vector3 = V(0, 1, 0)): void {
  const side = new Vector3().crossVectors(dir, up).normalize(), UPH = (): Vector3 => up.clone()
  for (const sg of [-1, 1]) {
    const g: Vector3[][] = []
    for (let i = 0; i <= N; i++) {
      const u = i / N, w = wid * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, 0.62))), 1.25)
      const c = base.clone().addScaledVector(dir, len * u).addScaledVector(side, bend * len * u * u).addScaledVector(up, lift * Math.sin(Math.PI * u * 0.85))
      const d = dir.clone().addScaledVector(side, 2 * bend * u).normalize(), sd = new Vector3().crossVectors(d, up).normalize()
      g.push([0, 1].map((v) => c.clone().addScaledVector(sd, sg * w * v).addScaledVector(up, w * (0.6 * v - 0.36 * v * v))))
    }
    skin(k, g, () => m, UPH)
  }
}
/** An open blossom that holds a pearl: petals that hold close under it, then peel away below its middle and open out
 *  long and low to soft points, like a lily. Every second petal is shorter and sits just inside its neighbours.
 *  Returns the height of the pearl's centre. */
function blossom(k: Kit, c: Vector3, R: number, n: number, open: number, phase: number, spin: number): number {
  const py = c.y + R * 1.05, NU = 10, top = V(c.x, py + R * 2.6, c.z), A0 = -1.4, A1 = -0.5, m: Mat = { ...NACRE, phase }
  const r1 = 1.06 * R * Math.cos(A1), y1 = py + 1.06 * R * Math.sin(A1)
  for (let j = 0; j < n; j++) {
    const big = j % 2 === 0, ph = (j / n) * Math.PI * 2 + Math.PI / 2 + spin, Lp = big ? 1.15 : 0.8, off = big ? 1.03 : 1.0, len = 0.85 * R * Lp, g: Vector3[][] = []
    for (let i = 0; i <= NU; i++) {
      const u = i / NU; let rho: number, y: number
      if (u < 0.35) { const a = A0 + (A1 - A0) * (u / 0.35); rho = 1.06 * R * Math.cos(a); y = py + 1.06 * R * Math.sin(a) } else { const t = (u - 0.35) / 0.65; rho = r1 - Math.sin(A1) * len * t + open * R * Lp * t * t; y = y1 + Math.cos(A1) * len * t - 0.62 * R * Lp * t * t }
      const h = (Math.PI / n) * (u < 0.5 ? 0.45 + 0.67 * Math.sin((Math.PI / 2) * (u / 0.5)) : 1.12 * (1 - Math.pow((u - 0.5) / 0.5, 1.6)))
      g.push([-1, 0, 1].map((v) => { const a = ph + v * h, rr = rho * off - 0.06 * R * v * v * Math.min(1, u * 2); return V(c.x + Math.cos(a) * rr, y + 0.1 * R * v * v * Math.min(1, u * 2), c.z + Math.sin(a) * rr) }))
    }
    skin(k, g, () => m, (p) => new Vector3().subVectors(top, p))
  }
  return py
}

const STONE: Mat = { c: [0.06, 0.062, 0.082], rough: 0.17, kind: 0 }
const STONE2: Mat = { c: [0.1, 0.103, 0.13], rough: 0.24, kind: 0 }
const STONE3: Mat = { c: [0.15, 0.155, 0.19], rough: 0.2, kind: 0 }
const HEART: Mat = { c: [0.92, 0.89, 0.84], rough: 0.06, kind: 1, phase: 0.4, emit: 0.14 }
/** Stone cut to a perfect line: a squared bar with chamfered corners swept along a smooth curve, every face flat.
 *  `ref` is the way its face looks; `w` is its width across, `h` its depth along `ref`. With `inlay`, a fine ridge of
 *  pearl is set along the middle of that face. */
function stoneBar(k: Kit, pts: Vector3[], ref: Vector3, w: (t: number) => number, h: (t: number) => number, m: Mat, inlay?: Mat, i0 = 0.1, i1 = 0.97): void {
  const n = pts.length, rings: Vector3[][] = [], tans: Vector3[] = [], lay: Vector3[][] = [], ltan: Vector3[] = []
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), tan = new Vector3().subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize()
    const bin = new Vector3().crossVectors(tan, ref).normalize(), nrm = new Vector3().crossVectors(bin, tan).normalize()
    const W = w(t) / 2, H = h(t) / 2, c = Math.min(W, H) * 0.3
    const P = (a: number, b: number): Vector3 => pts[i].clone().addScaledVector(bin, a).addScaledVector(nrm, b)
    rings.push([P(W - c, H), P(W, H - c), P(W, -H), P(-W, -H), P(-W, H - c), P(-W + c, H)]); tans.push(tan)
    if (inlay && t >= i0 && t <= i1) { const f = Math.min(1, (t - i0) / 0.22, (i1 - t) / 0.3), a = W * 0.3 * f * f * (3 - 2 * f); if (a > 0.0025) { lay.push([P(0, H + a * 0.9 - 0.004), P(a, H - 0.006), P(-a, H - 0.006)]); ltan.push(tan) } }
  }
  // Each face is smooth along the curve and meets its neighbour in a crisp edge.
  const sweep = (R: Vector3[][], T2: Vector3[], mat: Mat): void => {
    const nf = R[0].length
    const nor = R.map((ring, i) => { const cen = ring.reduce((acc, p) => acc.add(p), V(0, 0, 0)).multiplyScalar(1 / nf); return ring.map((p, f) => { const q = ring[(f + 1) % nf], out = p.clone().add(q).multiplyScalar(0.5).sub(cen), nn = new Vector3().crossVectors(T2[i], new Vector3().subVectors(q, p)); if (nn.lengthSq() < 1e-12) nn.copy(out); if (nn.lengthSq() < 1e-12) nn.set(0, 1, 0); nn.normalize(); if (nn.dot(out) < 0) nn.negate(); return nn }) })
    for (let i = 0; i < R.length - 1; i++) for (let f = 0; f < nf; f++) { const f1 = (f + 1) % nf; k.triN([R[i][f], R[i][f1], R[i + 1][f]], [nor[i][f], nor[i][f], nor[i + 1][f]], mat); k.triN([R[i][f1], R[i + 1][f1], R[i + 1][f]], [nor[i][f], nor[i + 1][f], nor[i + 1][f]], mat) }
  }
  sweep(rings, tans, m); fan(k, rings[0], m); fan(k, rings[n - 1], m)
  if (inlay && lay.length > 1) sweep(lay, ltan, inlay)
}
/** The handle: a carved stone yoke. One beam across, nearly straight on top, bending down at both ends along the pearl
 *  stems. The rock sits at the two elbows, deep and angular, so the grip between them is small in the hand. The
 *  underside is cut up into the grip in fine facets. One ridge runs along the top from volute to volute and curls
 *  outward and down at each corner, as the foot's volutes do. Each elbow carries a deep net on its front, long pearl
 *  facets down its leg, and ends in pointed roots that hold the pearl stem. With `plain`, only the cut stone. */
function stoneHandle(k: Kit, H: number, Z: number, stems: Vector3[][], plain = false): void {
  const BN = V(0, 0.84, 0.54).normalize(), PU = V(0, 0.54, -0.84).normalize(), TOP = 0.6
  const cum = stems.map((sm) => { const c = [0]; for (let i = 1; i < sm.length; i++) c.push(c[i - 1] + sm[i].distanceTo(sm[i - 1])); return c })
  const idxAt = (side: number, arc: number): number => { const c = cum[side]; let i = 0; while (i < c.length - 2 && c[i + 1] < arc) i++; return i }
  const frame = (side: number, sArc: number): { c: Vector3; n: Vector3; b: Vector3; t: Vector3 } => {
    const sg = side ? 1 : -1
    if (sArc <= TOP) return { c: V(sg * sArc, H, Z), n: PU.clone(), b: BN.clone(), t: V(sg, 0, 0) }
    const sm = stems[side], cc = cum[side], i = idxAt(side, sArc - TOP), f = Math.min(1, Math.max(0, (sArc - TOP - cc[i]) / Math.max(1e-6, cc[i + 1] - cc[i])))
    const c = sm[i].clone().lerp(sm[i + 1], f), t = new Vector3().subVectors(sm[Math.min(sm.length - 1, i + 2)], sm[Math.max(0, i - 1)]).normalize()
    const n = new Vector3().crossVectors(BN, t).normalize(); if (n.dot(PU.clone().add(V(sg, 0, 0))) < 0) n.negate()
    const b = new Vector3().crossVectors(t, n).normalize(); if (b.dot(BN) < 0) b.negate()
    return { c, n, b, t }
  }
  // from the middle out: [distance along the beam, reach up and out, reach down and in, half depth, ridges]
  const half: [number, number, number, number, number][] = [[0.075, 0.05, 0.045, 0.045, 8], [0.15, 0.05, 0.048, 0.045, 8], [0.2, 0.052, 0.054, 0.048, 16], [0.26, 0.055, 0.064, 0.052, 16], [0.33, 0.06, 0.078, 0.06, 16], [0.42, 0.068, 0.11, 0.09, 8], [0.52, 0.08, 0.16, 0.14, 8], [0.64, 0.095, 0.2, 0.185, 8], [0.8, 0.12, 0.22, 0.22, 8], [0.94, 0.125, 0.19, 0.225, 8], [1.08, 0.115, 0.15, 0.185, 8], [1.22, 0.095, 0.11, 0.135, 8], [1.38, 0.072, 0.074, 0.082, 8]]
  const NH = half.length, END = half[NH - 1][0]
  type St = { x: number; s: number; out: number; inn: number; th: number; n: number; side: number; h: number }
  const st: St[] = [...half.slice().reverse().map(([s2, out, inn, th, n], i) => ({ x: -s2, s: s2, out, inn, th, n, side: 0, h: NH - i })), { x: 0, s: 0, out: 0.05, inn: 0.045, th: 0.045, n: 8, side: 0, h: 0 }, ...half.map(([s2, out, inn, th, n], i) => ({ x: s2, s: s2, out, inn, th, n, side: 1, h: i + 1 }))]
  const frames = st.map((s2) => frame(s2.side, s2.s))
  // Inside the bend the underside must not fold over itself: draw it in until it runs forward everywhere.
  for (let pass = 0; pass < 24; pass++) {
    let bad = false
    for (let i = 0; i < st.length - 1; i++) {
      const a = frames[i].c.clone().addScaledVector(frames[i].n, -st[i].inn * 1.2), b = frames[i + 1].c.clone().addScaledVector(frames[i + 1].n, -st[i + 1].inn * 1.2), d = new Vector3().subVectors(frames[i + 1].c, frames[i].c)
      if (new Vector3().subVectors(b, a).dot(d) < 0.3 * d.lengthSq()) { st[i].inn *= 0.93; st[i + 1].inn *= 0.93; bad = true }
    }
    if (!bad) break
  }
  const ring = st.map((s2, i) => Array.from({ length: s2.n }, (_, c) => {
    const a = (c / s2.n) * Math.PI * 2 - Math.PI / 8, u = Math.cos(a), v = Math.sin(a), q = Math.pow(1 / Math.max(Math.abs(u), Math.abs(v)), 0.7) * (s2.n === 16 && c % 2 ? 0.95 : 1)
    const fr = frames[i]; return fr.c.clone().addScaledVector(fr.n, u * q * (u > 0 ? s2.out : s2.inn)).addScaledVector(fr.b, v * q * s2.th)
  }))
  const face = (a: Vector3, b: Vector3, c: Vector3, m: Mat, from: Vector3): void => {
    const nn = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)), mid = a.clone().add(b).add(c).multiplyScalar(1 / 3)
    if (nn.lengthSq() < 1e-14) return
    if (nn.dot(mid.sub(from)) < 0) k.tri(a, c, b, m); else k.tri(a, b, c, m)
  }
  const sI = (side: number, hh: number): number => st.findIndex((s2) => s2.h === hh && (hh === 0 || s2.side === side))
  const NET0 = 6, NET1 = 10   // the net lies on the front and inner faces between these stations
  for (let i = 0; i < ring.length - 1; i++) {
    const A = ring[i], B = ring[i + 1], sa = st[i], sb = st[i + 1], hOut = Math.max(sa.h, sb.h), ax = frames[i].c.clone().lerp(frames[i + 1].c, 0.5)
    if (A.length === B.length) for (let j = 0; j < A.length; j++) {
      const j1 = (j + 1) % A.length, o = sa.x < 0 ? [B[j], B[j1], A[j1], A[j]] : [A[j], A[j1], B[j1], B[j]]
      if (!plain && j >= 2 && j <= 4 && hOut > NET0 && hOut <= NET1) continue
      if (hOut >= 6) { const tone = j === 0 ? STONE2 : STONE; face(o[0], o[1], o[2], tone, ax); face(o[0], o[2], o[3], tone, ax); continue }
      const tone = A.length === 16 ? ((j + i) % 2 ? STONE : STONE2) : (j + i) % 2 ? STONE : STONE2
      if ((j + i) % 2) { face(o[0], o[1], o[2], tone, ax); face(o[0], o[2], o[3], STONE, ax) } else { face(o[0], o[1], o[3], tone, ax); face(o[1], o[2], o[3], STONE, ax) }
    } else {
      const fine = A.length > B.length ? A : B, coarse = A.length > B.length ? B : A
      for (let c = 0; c < 8; c++) { const c1 = (c + 1) % 8, f0 = fine[2 * c], f1 = fine[2 * c + 1], f2 = fine[(2 * c + 2) % 16]
        face(coarse[c], f0, f1, STONE2, ax); face(coarse[c], f1, coarse[c1], STONE, ax); face(coarse[c1], f1, f2, STONE2, ax) }
    }
  }
  for (let side = 0; side < 2; side++) {
    const iEnd = sI(side, NH), endC = frames[iEnd].c
    // The stone does not stop in a sleeve: it runs out in pointed roots of different lengths that grip the pearl.
    const groups: [number[], number][] = side ? [[[0, 1, 2, 3], 0.36], [[3, 4, 5], 0.17], [[5, 6, 7, 0], 0.26]] : [[[1, 2, 3, 4], 0.3], [[4, 5, 6], 0.38], [[6, 7, 0, 1], 0.19]]
    for (const [vs, len] of groups) {
      const fr = frame(side, END + len), mean = vs.reduce((acc, v) => acc.add(ring[iEnd][v]), V(0, 0, 0)).multiplyScalar(1 / vs.length).sub(endC)
      mean.addScaledVector(fr.t, -mean.dot(fr.t)).normalize()
      const tip = fr.c.clone().addScaledVector(mean, 0.066), from = endC.clone().lerp(fr.c, 0.5)
      for (let q = 0; q < vs.length - 1; q++) {
        const a = ring[iEnd][vs[q]], b = ring[iEnd][vs[q + 1]], fa = frame(side, END + len * 0.5), mid = a.clone().lerp(b, 0.5).sub(endC); mid.addScaledVector(fa.t, -mid.dot(fa.t)).normalize()
        const knee = fa.c.clone().addScaledVector(mid, 0.074).lerp(fa.c.clone().addScaledVector(mean, 0.074), 0.45)
        face(a, b, knee, q % 2 ? STONE2 : STONE, from); face(a, knee, tip, STONE, from); face(knee, b, tip, q % 2 ? STONE : STONE2, from)
      }
    }
    if (plain) continue
    // The fine stonework: a net of hexagons over the front of the elbow and down its inside, large by the volute and
    // tiny toward the grip, each cut deep with a bevelled lip, and pearl glinting in the depth.
    const VS: Vector3[][] = [], AX: Vector3[] = []; for (let hh = NET0; hh <= NET1; hh++) { const i = sI(side, hh), r = ring[i]; VS.push([r[2], r[3], r[4], r[5]]); AX.push(frames[i].c) }
    const K = VS.length - 1, R = side ? 10 : 11, C = 6, NB = 3, db = NB / C, GR = 1.3, cl = (x: number, hi: number): number => Math.max(0, Math.min(hi, x))
    const aOf = (tau: number): number => K * Math.pow(cl(tau, 1), GR)
    const Pt = (a: number, b: number): Vector3 => { const m = Math.min(K - 1, Math.floor(a)), f = a - m, g = Math.min(NB - 1, Math.floor(b)), e = b - g; return VS[m][g].clone().lerp(VS[m][g + 1], e).lerp(VS[m + 1][g].clone().lerp(VS[m + 1][g + 1], e), f) }
    const axAt = (a: number): Vector3 => { const m = Math.min(K - 1, Math.floor(a)); return AX[m].clone().lerp(AX[m + 1], a - m) }
    const GLINT: Mat = { ...HEART, emit: 0.34 }
    const DEEP = 0.05
    for (let m = 0; m < K; m++) for (let g = 0; g < NB; g++) { const ax = axAt(m + 0.5), sk = (p: Vector3): Vector3 => p.clone().addScaledVector(new Vector3().subVectors(ax, p).normalize(), DEEP)
      const q = [sk(VS[m][g]), sk(VS[m][g + 1]), sk(VS[m + 1][g + 1]), sk(VS[m + 1][g])]; face(q[0], q[1], q[2], GLINT, ax); face(q[0], q[2], q[3], GLINT, ax) }
    for (let r = -1; r <= R; r++) for (let c = -1; c <= C; c++) {
      const ct = (r + 0.5) / R, cb = (c + 0.5 + (((r % 2) + 2) % 2) * 0.5) * db, dt = 1 / R
      const raw: [number, number][] = [[ct - dt * 2 / 3, cb], [ct - dt / 3, cb + db / 2], [ct + dt / 3, cb + db / 2], [ct + dt * 2 / 3, cb], [ct + dt / 3, cb - db / 2], [ct - dt / 3, cb - db / 2]]
      if (raw.every(([t2]) => t2 <= 0 || t2 >= 1) || raw.every(([, b2]) => b2 <= 0 || b2 >= NB)) continue
      const whole = raw.every(([t2, b2]) => t2 >= -1e-6 && t2 <= 1 + 1e-6 && b2 >= -1e-6 && b2 <= NB + 1e-6)
      const aC = aOf(ct), ax = axAt(aC), hv = raw.map(([t2, b2]) => Pt(aOf(t2), cl(b2, NB))), cen = Pt(aC, cl(cb, NB))
      if (!whole) { for (let e = 0; e < 6; e++) face(cen, hv[e], hv[(e + 1) % 6], STONE, ax); continue }
      const inw = new Vector3().subVectors(ax, cen).normalize(), sink = (p: Vector3, d: number): Vector3 => p.clone().addScaledVector(inw, d)
      const h1 = hv.map((p) => p.clone().lerp(cen, 0.16)), h2 = hv.map((p) => sink(p.clone().lerp(cen, 0.3), 0.016)), h3 = hv.map((p) => sink(p.clone().lerp(cen, 0.33), DEEP))
      for (let e = 0; e < 6; e++) { const f = (e + 1) % 6, away = cen.clone().lerp(hv[e].clone().lerp(hv[f], 0.5), 3)
        face(hv[e], hv[f], h1[f], STONE2, ax); face(hv[e], h1[f], h1[e], STONE2, ax)
        face(h1[e], h1[f], h2[f], STONE3, away); face(h1[e], h2[f], h2[e], STONE3, away)
        face(h2[e], h2[f], h3[f], STONE, away); face(h2[e], h3[f], h3[e], STONE, away) }
    }
    // Pearl let into the leg in long tapering facets that follow the cutting, each in a fine dark bezel, sitting a
    // little below its rim and very slightly rounded, so the light moves across it as it does on the stems.
    const PEARL: Mat = { ...NACRE, phase: 0.3 }
    const sliver = (j: number, hA: number, hB: number, wf: number, shift: number): void => {
      const rows: { c: Vector3; hw: Vector3; wd: Vector3; fn: Vector3; e: number; ax: Vector3 }[] = [], n = (hB - hA) * 2
      for (let m = 0; m <= n; m++) {
        const i0 = sI(side, hA + Math.floor(m / 2)), i1 = sI(side, Math.min(hB, hA + Math.floor(m / 2) + (m % 2))), f = m % 2 ? 0.5 : 0
        const a = ring[i0][j].clone().lerp(ring[i1][j], f), b = ring[i0][(j + 1) % 8].clone().lerp(ring[i1][(j + 1) % 8], f), ax = frames[i0].c.clone().lerp(frames[i1].c, f), t = m / n
        const c = a.clone().lerp(b, 0.5 + shift), wd = new Vector3().subVectors(b, a), wl = wd.length(); wd.normalize()
        const fn = c.clone().sub(ax); fn.addScaledVector(wd, -fn.dot(wd)).normalize()
        rows.push({ c, hw: wd.clone().multiplyScalar(wl * wf * Math.pow(Math.sin(Math.PI * t), 0.8)), wd, fn, e: Math.min(1, 5 * t, 5 * (1 - t)), ax })
      }
      const P = (r: typeof rows[0], sg2: number, extra: number, lift: number): Vector3 => r.c.clone().addScaledVector(r.hw, sg2).addScaledVector(r.wd, sg2 * extra * r.e).addScaledVector(r.fn, lift)
      for (let m = 0; m < n; m++) { const r0 = rows[m], r1 = rows[m + 1]
        for (const sg2 of [-1, 1]) {
          face(P(r0, sg2, 0.013, 0.001), P(r0, sg2, 0.004, 0.007), P(r1, sg2, 0.004, 0.007), STONE3, r0.ax); face(P(r0, sg2, 0.013, 0.001), P(r1, sg2, 0.004, 0.007), P(r1, sg2, 0.013, 0.001), STONE3, r0.ax)
          const e0 = P(r0, sg2, 0, 0.003), e1 = P(r1, sg2, 0, 0.003), m0 = r0.c.clone().addScaledVector(r0.fn, 0.003 + r0.hw.length() * 0.22), m1 = r1.c.clone().addScaledVector(r1.fn, 0.003 + r1.hw.length() * 0.22)
          const n0 = r0.fn.clone().addScaledVector(r0.wd, sg2 * 0.75).normalize(), n1 = r1.fn.clone().addScaledVector(r1.wd, sg2 * 0.75).normalize()
          k.triN([e0, m0, m1], [n0, r0.fn, r1.fn], PEARL); k.triN([e0, m1, e1], [n0, r1.fn, n1], PEARL)
        }
      }
    }
    if (side) { sliver(2, 10, 13, 0.3, 0); sliver(1, 9, 12, 0.3, 0.04); sliver(3, 10, 13, 0.28, 0); sliver(6, 9, 12, 0.3, 0) }
    else { sliver(2, 10, 13, 0.27, 0.06); sliver(1, 9, 13, 0.3, 0); sliver(3, 10, 12, 0.3, -0.04); sliver(6, 10, 13, 0.3, 0) }
  }
  // One ridge along the top from volute to volute. At each corner it runs out past the elbow and curls outward and
  // down into an open spiral: the foot's volute at two thirds of its size.
  const pC = V(1.1, 0, 0.052), right = [V(0, 0, 0.043), V(0.2, 0, 0.042), V(0.4, 0, 0.045), V(0.6, 0, 0.05), V(0.8, 0, 0.055), V(1.0, 0, 0.055), pC, ...coilTail(pC, V(1, 0, 0), -1, 0.2, 1.4, 0.16, 0)]
  const nTop = 6, nc = right.length - 1 - nTop, per = plain ? 2 : 5
  const flat = bspline([...right.slice(1).reverse().map((p) => V(-p.x, 0, p.z)), ...right], per), uTop = [0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.1]
  const dOf = (t: number): number => Math.abs((t * (flat.length - 1)) / per - 1 - (right.length - 1))
  const uOf = (d: number): number => { const i = Math.min(nTop - 1, Math.floor(d)); return uTop[i] + (uTop[i + 1] - uTop[i]) * Math.min(1, d - i) }
  const sm3 = (x: number): number => { const y = Math.max(0, Math.min(1, x)); return y * y * (3 - 2 * y) }
  const wBar = (t: number): number => { const d = dOf(t); return d <= nTop ? 0.045 + 0.085 * sm3(uOf(d)) : 0.1 * Math.pow(Math.max(0, 1 - (d - nTop) / nc), 0.9) + 0.03 }
  const hBar = (t: number): number => { const d = dOf(t); return d <= nTop ? 0.05 + 0.08 * sm3(uOf(d) / 0.9) : 0.13 - 0.06 * Math.min(1, (d - nTop) / nc) }
  stoneBar(k, flat.map((q) => V(q.x, H, Z).addScaledVector(PU, q.z)), BN, wBar, hBar, STONE2, plain ? undefined : NACRE, 0.03, 0.97)
}

/** Everything but the tines and what holds them. `far` is the approved plainer one, for a picture a few dozen pixels wide. */
function floral(k: Kit, far: boolean): void {
  const lush = !far
  const HX = 0.47, zf = -4.95, zn = -0.8
  const PV = (ph: number): Mat => ({ ...NACRE, phase: ph })
  // ---- what stays dark and calm: the bed behind the tines and the frame right round them ----
  const o = cutRect(HX, zn, zf, 0.02)
  gem(k, [at(inset(o, 0.03), -0.3), at(o, -0.26), at(o, 0.1), at(inset(o, 0.01), DECK)], () => DARK)
  fan(k, at(inset(o, 0.03), -0.3), DARK)
  // The deck, with a deep opening cut in it behind the pearls: the void, stars at three depths, under a carved lip.
  const win = cutRect(0.37, -3.96, -4.86, 0.11), BEDM: Mat = { c: [0.02, 0.022, 0.03], rough: 0.35, kind: 0 }
  gem(k, [at(inset(o, 0.01), DECK), at(inset(win, -0.075), DECK)], () => BEDM)
  gem(k, [at(inset(win, -0.075), DECK), at(inset(win, -0.055), DECK + 0.04), at(inset(win, -0.028), DECK + 0.04), at(inset(win, -0.028), DECK + 0.012), at(inset(win, -0.004), DECK + 0.012), at(inset(win, 0.03), DECK - 0.085)], (r) => (r === 1 || r === 3 ? STONE2 : STONE))
  fan(k, at(inset(win, 0.03), DECK - 0.085), { c: [0, -4.66, 0], rough: 0.5, kind: 3 })
  const xs = [0, 0.1, 0.12, 0.09, 0.03, 0], ys = [-0.33, -0.29, 0.04, 0.14, 0.16, 0.13]
  const N = 10, za = zf + 0.03, zb = zn - 0.03, Lr = (zb - za) / N
  for (const sx of [-1, 1]) for (let i = 0; i < N; i++) {
    const z0 = za + i * Lr, z1 = z0 + Lr
    const ring = (z: number, f: number): Vector3[] => xs.map((x, j) => V(sx * (HX + x + (x > 0.01 ? 0.018 * f : 0)), ys[j] + (j >= 2 && j <= 4 ? 0.022 * f : 0), z))
    const B = ring(z1, 1)
    gem(k, [ring(z0 - 0.03, 0), B], (_r, j) => (j === 0 ? DARK : IRON)); fan(k, B, i % 3 === 1 ? EMBER : DARK)
    if (i % 3 === 1) k.glows.push({ x: sx * (HX + 0.06), y: -0.06, z: z1 + 0.012, r: 0.17 })
  }

  // ---- the foot of the black frame: each rail breathes out into a heavy squared volute, and the bed ends in two
  // smaller ones turned in under the tines to a keystone. The tines still run on well past them ----
  for (const sx of [-1, 1]) {
    const r0 = V(sx * (HX + 0.06), -0.06, -1.75), r1 = V(sx * (HX + 0.08), -0.06, -1.0)
    const big = bspline([r0, r0.clone().lerp(r1, 0.5), r1, ...coilTail(r1, V(sx * 0.22, 0, 1).normalize(), -sx, 0.47, 1.4, 0.16, 0.03)], far ? 2 : 5)
    stoneBar(k, big, V(0, 1, 0), (t) => 0.17 * Math.pow(1 - t, 0.9) + 0.035, (t) => 0.15 - 0.07 * t, STONE2, far ? undefined : NACRE, 0.3, 0.98)
    if (far) continue
    const c0 = V(sx * 0.3, -0.13, -1.3), c1 = V(sx * 0.3, -0.13, -0.8)
    const small = bspline([c0, c0.clone().lerp(c1, 0.5), c1, ...coilTail(c1, V(0, 0, 1), sx, 0.15, 1.25, 0.22, 0.02)], 3)
    stoneBar(k, small, V(0, 1, 0), (t) => 0.1 * (1 - 0.5 * t), (t) => 0.16 - 0.06 * t, STONE)
  }
  { // The bed's end steps down and out in two cut tiers, to a keystone with pearl let into it.
    const t1 = cutRect(0.46, -0.64, -0.86, 0.06), t2 = cutRect(0.36, -0.55, -0.86, 0.08)
    gem(k, [at(t1, -0.3), at(t1, 0.05), at(inset(t1, 0.025), 0.075)], (r) => (r ? STONE2 : STONE)); fan(k, at(inset(t1, 0.025), 0.075), STONE)
    gem(k, [at(t2, -0.3), at(t2, -0.03), at(inset(t2, 0.025), -0.005)], (r) => (r ? STONE2 : STONE)); fan(k, at(inset(t2, 0.025), -0.005), STONE)
    const ks = (r: number, z: number, y: number): Vector3[] => [V(0, y, z + r * 1.5), V(r, y, z), V(0, y, z - r * 1.2), V(-r, y, z)]
    gem(k, [ks(0.13, -0.6, -0.3), ks(0.13, -0.6, -0.08), ks(0.09, -0.6, -0.04)], (r) => (r ? STONE2 : STONE)); fan(k, ks(0.09, -0.6, -0.04), STONE)
    stud(k, V(0, -0.042, -0.59), V(0.045, 0, 0), V(0, 0, 0.07), V(0, 1, 0), 0.03, NACRE) }

  // ---- the plant. One stem a side: it coils at the foot, runs up the long side in a slow wave, climbs past the head
  // and arches over to meet its twin in the middle, where the hand takes it ----
  const per = far ? 2 : lush ? 4 : 5, sides = far ? 4 : 6
  const R = 0.15, cz = -4.14, CY = 0.2
  // The three pearls stand as a triangle on its point, every side the same. The low notes light the left one, the middle ones the point, the high ones the right (the notes, not where they hang).
  const SIDE = 0.5, PZ = cz - SIDE * Math.sqrt(3) / 2, PEARLS: P2[] = [[-SIDE / 2, PZ], [0, cz], [SIDE / 2, PZ]]
  const stems: Vector3[][] = []
  for (const sx of [-1, 1]) {
    const P = (x: number, y: number, z: number): Vector3 => V(sx * x, y, z)
    const ctrl = [P(0.6, 0.98, -5.74), P(0.7, 0.98, -5.74), P(0.8, 0.95, -5.72), P(0.89, 0.8, -5.6), P(0.92, 0.57, -5.36), P(0.9, 0.34, -5.02), P(0.86, 0.16, -4.6), P(0.84, 0.07, -4.12), P(0.76, 0.05, -3.62), P(0.72, 0.05, -3.12), P(0.78, 0.05, -2.6), P(0.84, 0.05, -2.1), P(0.78, 0.05, -1.62), P(0.75, 0.05, -1.36)]
    ctrl.push(...coilTail(ctrl[ctrl.length - 1], V(sx * 0.2, 0, 1).normalize(), -sx, 0.2, 1.65, 0.16, 0.09))
    const pre = bspline(ctrl, per), cum = [0]
    for (let i = 1; i < pre.length; i++) cum.push(cum[i - 1] + pre[i].distanceTo(pre[i - 1]))
    const S = cum[cum.length - 1], n1 = pre.length - 1
    const stem = vine(k, ctrl, (t) => { const s2 = cum[Math.round(t * n1)], e = Math.max(0, S - s2); return (0.056 + 0.014 * Math.sin(s2 * 1.3 - 0.6)) * Math.min(1, Math.pow(e / 1.7, 0.8)) + 0.003 }, far ? 5 : 6, PV(0.1), per)
    stems.push(stem)
    const iAt = (z: number): number => Math.max(3, Math.min(stem.length - 4, stem.findIndex((q2) => q2.z >= z)))
    const head = (i: number): Vector3 => { const d = new Vector3().subVectors(stem[i - 2], stem[i + 2]); d.y = 0; return d.normalize() }
    /** A tendril: it leaves the stem along the stem's own line and winds away into a spiral, thinning to a fine tip. */
    const tendril = (z: number, r0: number, turns: number, rad: number, toHead = true, out = 1, rise = 0.05, sd = sides): void => {
      const i = iAt(z), h = head(i).multiplyScalar(toHead ? 1 : -1), p0 = stem[i].clone(), p1 = p0.clone().addScaledVector(h, r0 * 0.55)
      p1.x += sx * out * r0 * 0.06
      const c2 = [p0, p0.clone().addScaledVector(h, r0 * 0.25), p1, ...coilTail(p1, h, sx * out * (toHead ? 1 : -1), r0, turns, 0.14, rise)]
      vine(k, c2, (t) => rad * Math.pow(Math.max(0, 1 - t), 0.85) * (1 + 0.45 * Math.exp(-Math.pow((t - 0.24) / 0.16, 2))) + 0.003, sd, PV(0.3 + z * 0.21), sd < 6 ? 3 : per)
    }
    const archLeaf = (base: Vector3, i: number, ang: number, len: number, wid: number, out: number, m: Mat): void => {
      const j = Math.max(1, Math.min(stem.length - 2, i)), t = new Vector3().subVectors(stem[j - 1], stem[j + 1]).normalize()
      const n = V(0, 1, 0).addScaledVector(t, -t.y).add(V(sx * 0.5, 0, -0.35)); n.addScaledVector(t, -n.dot(t)).normalize()
      const sd = new Vector3().crossVectors(t, n).normalize(); if (sd.x * sx * out < 0) sd.negate()
      const d = t.clone().multiplyScalar(Math.cos(ang)).addScaledVector(sd, Math.sin(ang)).normalize()
      leaf(k, base.clone().addScaledVector(n, 0.012), d, len, wid, 0.05, (new Vector3().crossVectors(d, n).dot(sd) > 0 ? -1 : 1) * 0.3, m, 7, n)
    }
    const leafAt = (z: number, ang: number, len: number, wid: number, toHead = true, out = 1): void => {
      const i = iAt(z)
      if (stem.findIndex((q2) => q2.z >= z) < 0) return   // past the end of the stem: no leaf (these used to hide inside the handle)
      if (z < -4.7) { archLeaf(stem[i], i, ang, len, wid, out, PV(0.55 + z * 0.17)); return }
      const h = head(i).multiplyScalar(toHead ? 1 : -1), d = h.clone().multiplyScalar(Math.cos(ang)).add(V(sx * out * Math.sin(ang), 0, 0)).normalize()
      leaf(k, stem[i].clone().add(V(0, 0.02, 0)), d, len, wid, 0.07, -sx * out * (toHead ? 1 : -1) * 0.22, PV(0.55 + z * 0.17))
    }
    /** A bud on its own stalk: the stalk swells into a closed teardrop and comes to a point. */
    const bud = (z: number, ang: number, len: number, toHead = true): void => {
      const i = iAt(z), h = head(i).multiplyScalar(toHead ? 1 : -1), p0 = stem[i].clone(), d = h.clone().multiplyScalar(Math.cos(ang)).add(V(sx * Math.sin(ang), 0, 0)).normalize()
      const q3 = (f: number, g2: number, y: number): Vector3 => p0.clone().addScaledVector(h, len * f).addScaledVector(d, len * g2).add(V(0, y, 0))
      const c2 = [p0, q3(0.3, 0, 0), q3(0.5, 0.22, 0.02), q3(0.52, 0.5, 0.04), q3(0.46, 0.78, 0.06), q3(0.36, 1.05, 0.075), q3(0.24, 1.3, 0.085), q3(0.12, 1.5, 0.09)]
      vine(k, c2, (t) => { const x = (t - 0.42) / 0.58, f = x <= 0 ? 0 : x < 0.3 ? Math.pow(Math.sin((Math.PI / 2) * (x / 0.3)), 1.5) : Math.pow(Math.max(0, 1 - (x - 0.3) / 0.7), 1.15); return 0.014 * (1 - Math.max(0, x)) + 0.04 * f + 0.002 }, 6, PV(0.8 + z * 0.3), 3)
    }
    /** An open flower, set where it is told: petals round a bead of the tines' light. The big ones have two rows. */
    const bloom = (end: Vector3, size: number, spin: number): void => {
      const rows = size > 1.3 ? 2 : 1, np = size > 1.3 ? 6 : 5
      for (let r = 0; r < rows; r++) for (let j = 0; j < np; j++) { const a = (j / np) * Math.PI * 2 + spin + r * (Math.PI / np), L = size * (r ? 0.075 : 0.105); leaf(k, end.clone().add(V(Math.cos(a) * 0.012 * size, 0.012 + r * 0.014 * size, Math.sin(a) * 0.012 * size)), V(Math.cos(a), 0, Math.sin(a)), L, 0.036 * size, (r ? 0.05 : 0.03) * size, 0.25, PV(0.2 + j * 0.15 + r * 0.4), size > 1.3 ? 5 : 4) }
      k.add(new SphereGeometry(0.024 * size, 6, 4), GEM, T(end.x, end.y + 0.03 * size, end.z))
    }
    /** A flower on its own stalk off the stem. */
    const flower = (z: number, ang: number, len: number, toHead = true, size = 1): void => {
      const i = iAt(z), h = head(i).multiplyScalar(toHead ? 1 : -1), p0 = stem[i].clone(), d = h.clone().multiplyScalar(Math.cos(ang)).add(V(sx * Math.sin(ang), 0, 0)).normalize()
      const end = p0.clone().addScaledVector(h, len * 0.4).addScaledVector(d, len).add(V(0, 0.07, 0))
      vine(k, [p0, p0.clone().addScaledVector(h, len * 0.3), p0.clone().addScaledVector(h, len * 0.5).addScaledVector(d, len * 0.35).add(V(0, 0.03, 0)), end], () => 0.014 + 0.005 * size, 4, PV(0.4), 3)
      bloom(end, size, z)
    }
    /** Leaves, a flower or a bud set along any vine: where, which side, how big. */
    const along = (pts: Vector3[], f: number): { p: Vector3; h: Vector3 } => { const i = Math.max(1, Math.min(pts.length - 2, Math.round(f * (pts.length - 1)))); const h = new Vector3().subVectors(pts[i + 1], pts[i - 1]); h.y = 0; return { p: pts[i].clone(), h: h.normalize() } }
    const leafOn = (pts: Vector3[], f: number, side: number, len: number, wid: number): void => { const { p, h } = along(pts, f); leaf(k, p.add(V(0, 0.008, 0)), h.clone().multiplyScalar(0.72).add(V(-h.z * side * 0.7, 0, h.x * side * 0.7)).normalize(), len, wid, 0.05, side * 0.25, PV(0.5 + f * 2)) }

    // The same for both looks: three long tendrils a side, each a different size, and the first leaves.
    tendril(-1.5, 0.23, 1.6, 0.05)
    tendril(-2.72, 0.19, 1.45, 0.044)
    tendril(-3.72, 0.25, 1.7, 0.05)
    leafAt(-1.1, 0.7, 0.44, 0.05); leafAt(-2.25, 0.75, 0.5, 0.055); leafAt(-3.3, 0.7, 0.42, 0.05)
    if (!far) bud(-4.3, 0.95, 0.3)
    if (lush) {
      // Smaller tendrils going the other way, and some that turn in and lie on the rail's crown.
      tendril(-2.55, 0.14, 1.3, 0.034, false, 1, 0.05, 4)
      tendril(-3.58, 0.13, 1.25, 0.032, false, 1, 0.05, 4)
      tendril(-4.7, 0.15, 1.3, 0.034, true, 1, 0.1, 4)
      tendril(-2.0, 0.1, 1.3, 0.026, true, -1, 0.14, 4)
      tendril(-3.86, 0.095, 1.25, 0.025, true, -1, 0.14, 4)
      // Leaves in layers: at each node a long one and a shorter one over it.
      for (const [z, ang, len, wid, th] of [[-1.1, 1.2, 0.3, 0.045, 1], [-1.62, 0.6, 0.34, 0.042, 0], [-2.05, 0.95, 0.36, 0.045, 1], [-2.05, 0.45, 0.26, 0.04, 1], [-2.25, 1.25, 0.32, 0.05, 1], [-3.05, 0.55, 0.34, 0.042, 0], [-3.05, 1.1, 0.24, 0.04, 0], [-3.3, 1.2, 0.28, 0.045, 1], [-4.1, 0.9, 0.36, 0.045, 1], [-4.1, 0.4, 0.26, 0.04, 1], [-4.55, 0.6, 0.32, 0.04, 0], [-4.88, 0.8, 0.2, 0.036, 1]]) leafAt(z, ang, len, wid, th === 1)
      leafAt(-1.75, 0.42, 0.3, 0.034, true, -1); leafAt(-2.95, 0.42, 0.3, 0.034, true, -1); leafAt(-3.45, 0.42, 0.28, 0.034, true, -1)
      // Flowers of three sizes, and buds between them.
      flower(-1.98, 1.15, 0.26, true, 1); flower(-3.12, 1.15, 0.3, true, 1.55); flower(-2.48, 1.35, 0.2, true, 0.7); flower(-4.48, 1.25, 0.24, true, 1.1); flower(-1.3, 1.3, 0.2, true, 0.8)
      bud(-2.88, 1.25, 0.22); bud(-1.72, 1.25, 0.2, false)
      // A second, slighter vine weaves over the stem and the tendrils, out and back onto the rail, and ends in a coil there.
      const w0 = stem[iAt(-1.45)], wl = P(0.74, 0.18, -3.2)
      const weave = vine(k, [w0, P(0.86, 0.12, -1.7), P(0.93, 0.15, -2.0), P(0.8, 0.16, -2.3), P(0.62, 0.2, -2.6), P(0.6, 0.21, -2.9), wl, ...coilTail(wl, V(-sx * 0.4, 0, -1).normalize(), -sx, 0.1, 1.3, 0.2, 0.03)], (t) => 0.021 * Math.pow(Math.max(0, 1 - t), 0.5) + 0.003, 4, PV(0.7), 4)
      for (const [f, sd] of [[0.1, 1], [0.24, -1], [0.38, 1], [0.5, -1], [0.62, 1]]) leafOn(weave, f, sd * sx, 0.2, 0.03)
      for (const [f, sz] of [[0.44, 0.8]]) { const { p } = along(weave, f); bloom(p.add(V(0, 0.012, 0)), sz, f * 9) }
      // A climber winds round the arch and reaches the stone of the handle.
      const i1 = iAt(-4.9), i0 = Math.min(i1 - 4, (() => { let a2 = 0, q2 = 1; while (q2 < stem.length - 2 && a2 < 1.12) { a2 += stem[q2].distanceTo(stem[q2 - 1]); q2++ } return q2 })()), cl: Vector3[] = []
      for (let j = i1; j >= i0; j -= 1) {
        const t = (i1 - j) / (i1 - i0), a = t * Math.PI * 2 * 1.5 + 1, tan = new Vector3().subVectors(stem[j - 1], stem[j + 1]).normalize(), sd = new Vector3().crossVectors(tan, V(0, 1, 0)).normalize(), u2 = new Vector3().crossVectors(sd, tan), rr = 0.092
        cl.push(stem[j].clone().addScaledVector(sd, Math.cos(a) * rr).addScaledVector(u2, Math.sin(a) * rr))
      }
      const climb = vine(k, cl, (t) => 0.019 * Math.min(1, 8 * t + 0.2) * Math.pow(Math.max(0, 1 - t), 0.4) + 0.003, 4, PV(0.35), 3)
      for (const [f, sd] of [[0.2, 1], [0.5, -1], [0.78, 1]]) { const { p } = along(climb, f); let bi = 1, bd = 1e9; for (let q2 = 1; q2 < 60 && q2 < stem.length - 1; q2++) { const dd = stem[q2].distanceToSquared(p); if (dd < bd) { bd = dd; bi = q2 } }
        archLeaf(p, bi, 0.62, 0.17, 0.034, sd, PV(0.5 + f * 2)) }
      for (const [f, sz] of [[0.55, 0.9]]) { const { p } = along(climb, f); bloom(p.add(V(0, 0.02, 0)), sz, f * 7) }
    }
    // The garland: a branch leaves the stem beside the head, runs in under the blossom on its side and on down the
    // triangle's side to the one at the point, where it meets its twin.
    const g0 = stem[iAt(-4.75)], g1 = stem[iAt(-4.52)]
    vine(k, [g0, g1, P(0.76, 0.17, -4.32), P(0.56, CY - 0.03, -4.36), P(0.36, CY - 0.03, -4.5), P(0.2, CY - 0.03, -4.5), P(0.08, CY - 0.03, -4.36), P(0.02, CY - 0.03, -4.22), P(0, CY - 0.03, cz)], (t) => 0.04 - 0.008 * t, 7, PV(0.6), per)
  }
  stoneHandle(k, 0.98, -5.74, stems, far)

  // ---- the pearls belong to the plant: each sits in an open blossom on the garland ----
  PEARLS.forEach(([x, z], i) => {
    const c = V(x, CY, z), n = lush ? 10 : 6
    // Each blossom turns a short petal to the middle of the three, so the long ones never pile up there.
    const spin = Math.atan2(cz - SIDE / Math.sqrt(3) - z, -x) - Math.PI / 2 - (Math.PI * 2) / n
    const py = blossom(k, c, R, n, lush ? 0.6 : 0.5, 0.2 + i * 0.3, spin)
    k.add(new SphereGeometry(R, far ? 10 : 20, far ? 7 : 12), { c: [0.95, 0.925, 0.89], rough: 0.04, kind: 1, phase: 0.2 + i * 0.3, emit: 0.1 }, T(x, py, z), PART.pearl + i)
  })
}

/** Where one tine hangs: its middle, its length from under the tailpiece to its point, how wide it is. */
export interface Tine { x: number; root: number; len: number; w: number; sharp: boolean; y: number }

/** How long a sharp is beside its natural. */
const SHARP_LEN = 0.945
/** The bridge's place along the instrument, and where the tines start under the tailpiece behind it. */
const BRIDGE_Z = -3.55, ROOT_Z = BRIDGE_Z - 0.16

/**
 * Which note hangs where, from left to right: 0 is B4, the lowest, and each number a semitone up. As on a kalimba the
 * lowest hangs in the middle and they go up outward, one to the left, one to the right, so the longest are the lowest;
 * a sharp hangs beside its own natural, on the outer side. All else reads this: the shape, the strum, the light.
 */
export const HANG: readonly number[] = [17, 14, 13, 11, 10, 7, 6, 4, 3, 0, 1, 2, 5, 8, 9, 12, 15, 16, 18]

/** Every tine by its note. With the same clear space between any two, each has its share of the row for a thumb. */
export const TINE_ROW: readonly Tine[] = (() => {
  /** From a natural to a sharp's middle, and to the next natural's where none hangs between. */
  const WITH = 0.0566, PLAIN = 0.068
  const at: number[] = [0]
  for (let k = 1; k < TINES; k++) at.push(at[k - 1] + (isSharp(HANG[k]) || isSharp(HANG[k - 1]) ? WITH : PLAIN))
  const middle = at[TINES - 1] / 2, x = (i: number): number => at[HANG.indexOf(i)] - middle
  /** The naturals, the lowest first; a sharp is half way to the next, and ends a little short of its neighbours. */
  const lenOf = (n: number): number => 3.83 - n * 0.0545
  let plain = 0
  return Array.from({ length: TINES }, (_, i) => {
    if (isSharp(i)) return { x: x(i), root: ROOT_Z, len: lenOf(plain - 0.5) * SHARP_LEN, w: 0.02 * 1.15 * TINE_SPREAD, sharp: true, y: DECK + 0.085 }
    return { x: x(i), root: ROOT_Z, len: lenOf(plain++), w: 0.036 * 1.15 * TINE_SPREAD, sharp: false, y: DECK + 0.05 }
  })
})()
/** How high a tine is, `t` along it: it lifts a little toward its point. */
export const tineY = (tn: Tine, t: number): number => tn.y + 0.05 * t * t * (tn.len / 2.8) * 0.5

/** The dark bar the tines grow from, the bridge they cross, the chrome rod over it and the point at each end of the rod. */
function bridge(k: Kit): void {
  const first = k.corners, bw = 0.455 * BRIDGE_SPREAD, bz = BRIDGE_Z, tz = bz - 0.2
  const bar = (z: number, foot: number, top: number, high: number, low: number): Vector3[][] => [-bw, -bw + 0.03, bw - 0.03, bw].map((x) => {
    const h = Math.abs(x) > bw - 0.01 ? low : high
    return [V(x, DECK, z + foot), V(x, DECK + h, z + top), V(x, DECK + h, z - top), V(x, DECK, z - foot)]
  })
  gem(k, bar(tz, -0.075, -0.043, 0.098, 0.03), (_r, s) => (s === 1 ? GUN : DARK), false)
  gem(k, bar(bz, 0.07, 0.045, 0.045, 0.02), () => ({ c: [0.035, 0.035, 0.045], rough: 0.25, kind: 0 }), false)
  const seg = 10, ry = DECK + 0.06, A = -bw + 0.01, B = bw - 0.01, r = 0.016
  for (let s = 0; s < seg; s++) {
    const a0 = (s / seg) * Math.PI * 2, a1 = ((s + 1) / seg) * Math.PI * 2
    const p = (x: number, a: number): Vector3 => V(x, ry + Math.sin(a) * r, bz + Math.cos(a) * r), n = (a: number): Vector3 => V(0, Math.sin(a), Math.cos(a))
    k.triN([p(A, a0), p(B, a0), p(A, a1)], [n(a0), n(a0), n(a1)], CHROME)
    k.triN([p(B, a0), p(B, a1), p(A, a1)], [n(a0), n(a1), n(a1)], CHROME)
  }
  for (const sx of [-1, 1]) finial(k, V(sx * (bw - 0.01), ry, bz), sx, 0.085, 0.03, CHROME)
  // Its second number: which end each corner belongs to, so the bar draws in with the tines and its ends keep their shape.
  for (let i = first; i < k.corners; i++) { k.data[i * STRIDE + 13] = PART.bridge; k.data[i * STRIDE + 14] = Math.sign(k.data[i * STRIDE]) }
}

/** The tines: crystal, one width to a right-angle point, each cut a hair differently so each catches the light its own way. */
function tines(k: Kit): void {
  TINE_ROW.forEach((tn, i) => {
    const ridge = Math.sin(i * 2.399 + 0.7) * 0.1 * tn.w / 1.15, roll = Math.cos(i * 1.7 + 0.3) * 0.0035
    const m: Mat = { c: tn.sharp ? ICE : CYAN, rough: 0.08, kind: 2, emit: tn.sharp ? 0.62 : 0.8, phase: tn.x + ridge }
    // How far along, how wide, how high its ridge stands.
    const st: V3[] = [[0, 1, 0.02], [0.5, 1, 0.02], [1 - tn.w / TINE_SPREAD / 2 / tn.len, 1, 0.02], [1, 0, 0.004]]
    const rings = st.map(([t, on, h]) => {
      const z = tn.root + t * tn.len, y = tineY(tn, t), half = (tn.w / 2) * on
      return [V(tn.x + half, y + roll * on, z), V(tn.x + ridge * on, y + h, z), V(tn.x - half, y - roll * on, z), V(tn.x, y - h * 0.6, z)]
    })
    for (let r = 0; r < rings.length - 1; r++) for (let s = 0; s < 4; s++) {
      const a = rings[r][s], b = rings[r][(s + 1) % 4], c = rings[r + 1][s], d = rings[r + 1][(s + 1) % 4], t0 = st[r][0], t1 = st[r + 1][0]
      k.tri(a, b, c, m, i, [t0, t0, t1]); k.tri(b, d, c, m, i, [t0, t1, t1])
    }
  })
}

/** The whole instrument as numbers: what the worker hands the page (workers/voidsiren.worker.ts). */
export interface VoidsirenParts { data: Float32Array; index: Uint32Array; glows: { x: number; y: number; z: number; r: number }[] }

export function voidsirenParts(far = false): VoidsirenParts {
  const k = new Kit()
  floral(k, far)
  bridge(k)
  tines(k)
  return { ...drawnOnce(k.data.subarray(0, k.corners * STRIDE)), glows: k.glows }
}

/** Where the eye is as it is played (pose.ts), from the instrument, nearly: held, it is seen from much the same side. */
const EYE: V3 = [0, 1.15, 2.52]

/**
 * The same corners, each kept once, and the faces from the nearest to the eye to the furthest. What is in front is
 * then drawn first, and what it hides is never coloured in: it is only ever seen from about here, so once is enough.
 */
function drawnOnce(all: Float32Array): { data: Float32Array; index: Uint32Array } {
  const corners = all.length / STRIDE, faces = corners / 3, near = new Float32Array(faces)
  for (let f = 0; f < faces; f++) {
    let x = 0, y = 0, z = 0
    for (let i = f * 3 * STRIDE; i < (f + 1) * 3 * STRIDE; i += STRIDE) { x += all[i]; y += all[i + 1]; z += all[i + 2] }
    near[f] = Math.hypot(x / 3 - EYE[0], y / 3 - EYE[1], z / 3 - EYE[2])
  }
  const order = Uint32Array.from({ length: faces }, (_, f) => f).sort((a, b) => near[a] - near[b])
  const bits = new Uint32Array(all.buffer, all.byteOffset, all.length), size = 1 << 18, seat = new Int32Array(size).fill(-1)
  const data = new Float32Array(all.length), out = new Uint32Array(data.buffer), index = new Uint32Array(corners)
  let kept = 0, at = 0
  for (const f of order) for (let c = f * 3; c < f * 3 + 3; c++) {
    const from = c * STRIDE
    let h = 0
    for (let k = 0; k < STRIDE; k++) h = Math.imul(h ^ bits[from + k], 0x9e3779b1) ^ (h >>> 15)
    let s = h & (size - 1)
    for (; seat[s] >= 0; s = (s + 1) & (size - 1)) {
      const to = seat[s] * STRIDE
      let k = 0
      while (k < STRIDE && out[to + k] === bits[from + k]) k++
      if (k === STRIDE) break
    }
    if (seat[s] < 0) { seat[s] = kept; out.set(bits.subarray(from, from + STRIDE), kept * STRIDE); kept++ }
    index[at++] = seat[s]
  }
  return { data: data.slice(0, kept * STRIDE), index }
}

/** What a face can be of (material.ts), in the order they are drawn: what is mostly in front goes first. */
export const STUFFS = [2, 1, 0, 3] as const
const FX = 9

/** Those numbers as a mesh's shape: its faces in a run for each stuff, a group each, nearest first within it. */
export function voidsirenGeometry({ data, index }: Pick<VoidsirenParts, 'data' | 'index'>): BufferGeometry {
  const g = new BufferGeometry(), all = new InterleavedBuffer(data, STRIDE)
  const byStuff = new Uint32Array(index.length)
  let at = 0
  STUFFS.forEach((stuff, i) => {
    const start = at
    for (let f = 0; f < index.length; f += 3) if (Math.round(data[index[f] * STRIDE + FX + 2]) === stuff) { byStuff[at++] = index[f]; byStuff[at++] = index[f + 1]; byStuff[at++] = index[f + 2] }
    g.addGroup(start, at - start, i)
  })
  g.setIndex(new BufferAttribute(byStuff, 1))
  let from = 0
  for (const [name, size] of [['position', 3], ['normal', 3], ['aCol', 3], ['aFx', 4], ['aId', 2], ['aB', 4]] as const) { g.setAttribute(name, new InterleavedBufferAttribute(all, size, from)); from += size }
  return g
}
