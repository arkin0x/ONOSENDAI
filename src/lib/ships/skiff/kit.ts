/**
 * kit.ts - the small modelling kit the Skiff is built with (skiff/model.ts): smooth and crystal-cut skins through
 * stations, beams swept along a path, bevelled plates, and one buffer they are all gathered into, each corner carrying
 * what its surface is made of. Crafted things are never blocks (owner, 2026-12-21: "pointy and sleek and intricate").
 *
 * A corner carries: its colour (how it mirrors), `aFx` (how much it glows, how rough, how fine its panels, a seed) and
 * `aUv` (how far round the part, how far along it, the part's girth), which the metal's panels and seams are laid by.
 */

import { BoxGeometry, BufferGeometry, CatmullRomCurve3, ExtrudeGeometry, Float32BufferAttribute, Matrix4, Shape, Vector3 } from 'three'

export type V3 = [number, number, number]

/** What a surface is made of: how much it mirrors (and in what tint), how rough, how fine its panels (0 none), a seed. */
export interface Mat { c: V3; rough: number; panel?: number; seed?: number; emit?: number }

export interface Opt { m?: Matrix4; mirror?: boolean }
export class Kit {
  pos: number[] = []; nor: number[] = []; col: number[] = []; fx: number[] = []; uv: number[] = []
  add(g0: BufferGeometry, mat: Mat, o: Opt = {}): this {
    const put = (flip: boolean): void => {
      const g = g0.index ? g0.toNonIndexed() : g0.clone()
      if (o.m) g.applyMatrix4(o.m)
      if (flip) g.applyMatrix4(new Matrix4().makeScale(-1, 1, 1))
      if (!g.getAttribute('normal')) g.computeVertexNormals()
      const p = g.getAttribute('position'), n = g.getAttribute('normal'), u = g.getAttribute('aUv')
      for (let i = 0; i < p.count; i++) {
        this.pos.push(p.getX(i), p.getY(i), p.getZ(i)); this.nor.push(n.getX(i), n.getY(i), n.getZ(i))
        this.col.push(mat.c[0], mat.c[1], mat.c[2]); this.fx.push(mat.emit ?? 0, mat.rough, mat.panel ?? 0, (mat.seed ?? 0) + (flip ? 31 : 0))
        // Where there is no wrap of its own (plates, boxes): laid out flat from above.
        if (u) this.uv.push(u.getX(i), u.getY(i), u.getZ(i)); else this.uv.push(p.getX(i) * 0.25, p.getZ(i), 4)
      }
    }
    put(false); if (o.mirror) put(true)
    return this
  }
  /** How many triangles so far. */
  get triangles(): number { return this.pos.length / 9 }
  geometry(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3))
    g.setAttribute('aCol', new Float32BufferAttribute(this.col, 3)); g.setAttribute('aFx', new Float32BufferAttribute(this.fx, 4)); g.setAttribute('aUv', new Float32BufferAttribute(this.uv, 3))
    return g
  }
}
export const at = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeTranslation(x, y, z)
export const rot = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeRotationZ(z).multiply(new Matrix4().makeRotationY(y)).multiply(new Matrix4().makeRotationX(x))
export const mul = (...m: Matrix4[]): Matrix4 => m.reduce((a, b) => a.clone().multiply(b))
export const cr = (a: number, b: number, c: number, d: number, t: number): number => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)

/** Rings of points into a skin, with its own wrap (how far round, how far along, the ring's girth) and smooth normals across the join. */
export function skin(ringsPts: Vector3[][], along: number[], girth: number[], caps: (Vector3 | null)[], facet = false): BufferGeometry {
  if (facet) return facets(ringsPts, along, girth, caps)
  const seg = ringsPts[0].length, cols = seg + 1
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  const capAt: [number, Vector3][] = []
  ringsPts.forEach((ring, r) => { for (let s = 0; s <= seg; s++) { const p = ring[s % seg]; pos.push(p.x, p.y, p.z); uv.push(s / seg, along[r], girth[r]) } })
  for (let r = 0; r < ringsPts.length - 1; r++) for (let s = 0; s < seg; s++) { const a = r * cols + s, b = a + 1, c = a + cols, d = c + 1; idx.push(a, b, c, b, d, c) }
  caps.forEach((P, k) => {
    if (!P) return
    capAt.push([k === 0 ? 0 : ringsPts.length - 1, P])
  })
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('aUv', new Float32BufferAttribute(uv, 3)); g.setIndex(idx); g.computeVertexNormals()
  const n = g.getAttribute('normal')
  for (let r = 0; r < ringsPts.length; r++) {
    const a = r * cols, b = a + seg
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l)
  }
  if (!capAt.length) return g
  // The ends: flat faces with corners of their own, so an end is a clean cut and not a smear of the sides.
  const out = g.toNonIndexed(), P2 = Array.from(out.getAttribute('position').array as Float32Array), N2 = Array.from(out.getAttribute('normal').array as Float32Array), U2 = Array.from(out.getAttribute('aUv').array as Float32Array)
  for (const [r, P] of capAt) {
    const ring = ringsPts[r], nn = new Vector3()
    for (let s = 0; s < seg; s++) nn.add(new Vector3().subVectors(ring[s], P).cross(new Vector3().subVectors(ring[(s + 1) % seg], P)))
    nn.normalize()
    for (let s = 0; s < seg; s++) for (const q2 of [P, ring[s], ring[(s + 1) % seg]]) { P2.push(q2.x, q2.y, q2.z); N2.push(nn.x, nn.y, nn.z); U2.push(0.5, along[r], girth[r]) }
  }
  const g2 = new BufferGeometry(); g2.setAttribute('position', new Float32BufferAttribute(P2, 3)); g2.setAttribute('normal', new Float32BufferAttribute(N2, 3)); g2.setAttribute('aUv', new Float32BufferAttribute(U2, 3))
  return g2
}
/** The same skin cut like a crystal: each strip along the part is one flat run, smooth along its length, hard against its neighbours. */
export function facets(ringsPts: Vector3[][], along: number[], girth: number[], caps: (Vector3 | null)[]): BufferGeometry {
  const seg = ringsPts[0].length, R = ringsPts.length
  const pos: number[] = [], nor: number[] = [], uv: number[] = []
  const tri = (a: Vector3, b: Vector3, c: Vector3): Vector3 => new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a))
  for (let s = 0; s < seg; s++) {
    const s1 = (s + 1) % seg
    // One normal a ring for this strip: the mean of the quads either side of the ring.
    const qn: Vector3[] = []
    for (let r = 0; r < R - 1; r++) qn.push(tri(ringsPts[r][s], ringsPts[r][s1], ringsPts[r + 1][s]).add(tri(ringsPts[r][s1], ringsPts[r + 1][s1], ringsPts[r + 1][s])).normalize())
    const rn = (r: number): Vector3 => new Vector3().addVectors(qn[Math.max(0, r - 1)], qn[Math.min(R - 2, r)]).normalize()
    for (let r = 0; r < R - 1; r++) {
      const quad: [number, number][] = [[r, s], [r, s1], [r + 1, s], [r, s1], [r + 1, s1], [r + 1, s]]
      for (const [rr, ss] of quad) {
        const p = ringsPts[rr][ss], n = rn(rr)
        pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push((ss === s ? s : s + 1) / seg, along[rr], girth[rr])
      }
    }
  }
  caps.forEach((P, k) => {
    if (!P) return
    const r = k === 0 ? 0 : R - 1
    for (let s = 0; s < seg; s++) {
      const a = ringsPts[r][s], b = ringsPts[r][(s + 1) % seg], n = tri(P, a, b).normalize()
      for (const p of [P, a, b]) { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(0.5, along[r], girth[r]) }
    }
  })
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(nor, 3)); g.setAttribute('aUv', new Float32BufferAttribute(uv, 3))
  return g
}
export const superPt = (a: number, w: number, h: number, e: number, fb = 1): [number, number] => {
  const c = Math.cos(a), s = Math.sin(a)
  let y = (h / 2) * Math.sign(s) * Math.pow(Math.abs(s), 2 / e)
  if (y < 0) y *= fb
  return [(w / 2) * Math.sign(c) * Math.pow(Math.abs(c), 2 / e), y]
}
export interface St { z: number; w: number; h: number; y?: number; x?: number; e?: number; fb?: number }
/** A smooth hull through its stations (nose is -z). */
export function loft(sts: St[], rings = 44, seg = 32, facet = false, turn = 0, straight = false): BufferGeometry {
  const get = (i: number, k: keyof St, d: number): number => (sts[Math.max(0, Math.min(sts.length - 1, i))][k] ?? d) as number
  const out: Vector3[][] = [], along: number[] = [], girth: number[] = [], centres: Vector3[] = []
  for (let r = 0; r <= rings; r++) {
    const u = (r / rings) * (sts.length - 1), i = Math.min(sts.length - 2, Math.floor(u)), t = u - i
    const v = (k: keyof St, d: number): number => (straight ? get(i, k, d) + (get(i + 1, k, d) - get(i, k, d)) * t : cr(get(i - 1, k, d), get(i, k, d), get(i + 1, k, d), get(i + 2, k, d), t))
    const w = Math.max(0.001, v('w', 1)), h = Math.max(0.001, v('h', 1)), e = Math.max(1.6, v('e', 2.6)), fb = v('fb', 1), x0 = v('x', 0), y0 = v('y', 0), z = v('z', 0)
    const ring: Vector3[] = []
    for (let s = 0; s < seg; s++) { const [px, py] = superPt(((s + turn) / seg) * Math.PI * 2, w, h, e, fb); ring.push(new Vector3(x0 + px, y0 + py, z)) }
    out.push(ring); along.push(z); girth.push(Math.max(0.2, 1.7 * (w + h))); centres.push(new Vector3(x0, y0, z))
  }
  return skin(out, along, girth, [centres[0], centres[rings]], facet)
}
/** A beam swept along a path: `w` across, `h` up, squareness `e`. */
export function sweep(pts: V3[], w: number | ((t: number) => number), h: number | ((t: number) => number), e = 4, n = 40, seg = 16, up: V3 = [0, 1, 0]): BufferGeometry {
  const curve = new CatmullRomCurve3(pts.map((p) => new Vector3(...p)), false, 'centripetal')
  const U = new Vector3(...up), out: Vector3[][] = [], along: number[] = [], girth: number[] = [], centres: Vector3[] = []
  const len = curve.getLength()
  for (let r = 0; r <= n; r++) {
    const t = r / n, P = curve.getPoint(t), T = curve.getTangent(t).normalize()
    const B = new Vector3().crossVectors(T, U).normalize(), N = new Vector3().crossVectors(B, T).normalize()
    const ww = typeof w === 'function' ? w(t) : w, hh = typeof h === 'function' ? h(t) : h
    const ring: Vector3[] = []
    for (let s = 0; s < seg; s++) { const [px, py] = superPt((s / seg) * Math.PI * 2, ww, hh, e); ring.push(new Vector3(P.x + B.x * px + N.x * py, P.y + B.y * px + N.y * py, P.z + B.z * px + N.z * py)) }
    out.push(ring); along.push(t * len); girth.push(Math.max(0.1, 1.7 * (ww + hh))); centres.push(P)
  }
  return skin(out, along, girth, [centres[0], centres[n]])
}
/** A flat bevelled plate from an outline seen from above: points are (x, forward). */
export function plate(outline: [number, number][], thick: number, bevel = 0.03, steps = 2): BufferGeometry {
  const s = new Shape(); outline.forEach(([x, f], i) => (i ? s.lineTo(x, f) : s.moveTo(x, f))); s.closePath()
  const g = new ExtrudeGeometry(s, { depth: Math.max(0.001, thick - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: steps, curveSegments: 4 })
  g.translate(0, 0, -(thick - bevel * 2) / 2); g.rotateX(-Math.PI / 2); g.deleteAttribute('uv')
  return g
}
export const box = (w: number, h: number, d: number): BufferGeometry => { const g = new BoxGeometry(w, h, d); g.deleteAttribute('uv'); return g }
export const bare = (g: BufferGeometry): BufferGeometry => { g.deleteAttribute('uv'); return g }
