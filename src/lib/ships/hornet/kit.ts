// @ts-nocheck
/**
 * kit.ts - the shape kit the Cyber Hornet was designed with (onosendai/cyber-hornet-2026-12-29, round 3, approved by the
 * owner in round 4), kept as it was drawn so the bike in the game is the bike he approved: lathes, lofts, prisms, rods,
 * a parts builder that joins pieces by material, the honeycomb and grille pictures, and the fan. Its own file, not
 * typed, as the study was written; model.ts is what the game calls. Nothing here is shared with any other ship.
 */
import * as THREE from 'three'
export { THREE }
export const D = Math.PI / 180

// ---------------------------------------------------------------- geometry plumbing
/** Non-indexed, with position, normal and uv only. */
export function flat(g) {
  if (g.index) g = g.toNonIndexed()
  if (!g.getAttribute('normal')) g.computeVertexNormals()
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2))
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k)
  return g
}
function flip(g) {
  for (const k of ['position', 'normal', 'uv']) {
    const a = g.getAttribute(k), n = a.itemSize, arr = a.array
    for (let f = 0; f < a.count; f += 3) for (let c = 0; c < n; c++) { const i = (f + 1) * n + c, j = (f + 2) * n + c, t = arr[i]; arr[i] = arr[j]; arr[j] = t }
  }
  return g
}
/** Apply a matrix; a mirror keeps the faces pointing out. */
export function xf(g, m) { g = flat(g); g.applyMatrix4(m); if (m.determinant() < 0) flip(g); return g }
export function put(g, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1, sx = 1, sy = 1, sz = 1, order = 'XYZ' } = {}) {
  return xf(g, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, order)), new THREE.Vector3(s * sx, s * sy, s * sz)))
}
export const mir = (g) => xf(flat(g).clone(), new THREE.Matrix4().makeScale(-1, 1, 1))
export const both = (g) => [g, mir(g)]
export function merge(list) {
  const fl = list.flat(Infinity).map(flat)
  let n = 0; for (const g of fl) n += g.getAttribute('position').count
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2)
  let o = 0
  for (const g of fl) { const c = g.getAttribute('position').count; P.set(g.getAttribute('position').array.subarray(0, c * 3), o * 3); N.set(g.getAttribute('normal').array.subarray(0, c * 3), o * 3); U.set(g.getAttribute('uv').array.subarray(0, c * 2), o * 2); o += c }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.BufferAttribute(N, 3)); out.setAttribute('uv', new THREE.BufferAttribute(U, 2))
  return out
}
/** Smooth normals across edges shallower than `deg`, keep sharper edges crisp. */
export function crease(g, deg = 38) {
  g = flat(g)
  const p = g.getAttribute('position'), n = p.count, cos = Math.cos(deg * D)
  const fn = new Float32Array(n * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (let f = 0; f < n; f += 3) {
    a.fromBufferAttribute(p, f); b.fromBufferAttribute(p, f + 1); c.fromBufferAttribute(p, f + 2)
    b.sub(a); c.sub(a); b.cross(c); const w = b.length() || 1; b.divideScalar(w)
    for (let i = f; i < f + 3; i++) { fn[i * 3] = b.x; fn[i * 3 + 1] = b.y; fn[i * 3 + 2] = b.z }
  }
  const map = new Map()
  for (let i = 0; i < n; i++) { const k = `${Math.round(p.getX(i) * 2e3)},${Math.round(p.getY(i) * 2e3)},${Math.round(p.getZ(i) * 2e3)}`; let l = map.get(k); if (!l) map.set(k, (l = [])); l.push(i) }
  const out = new Float32Array(n * 3)
  for (const l of map.values()) for (const i of l) {
    let x = 0, y = 0, z = 0
    for (const j of l) { const d = fn[i * 3] * fn[j * 3] + fn[i * 3 + 1] * fn[j * 3 + 1] + fn[i * 3 + 2] * fn[j * 3 + 2]; if (d >= cos) { x += fn[j * 3]; y += fn[j * 3 + 1]; z += fn[j * 3 + 2] } }
    const w = Math.hypot(x, y, z) || 1; out[i * 3] = x / w; out[i * 3 + 1] = y / w; out[i * 3 + 2] = z / w
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3))
  return g
}

// ---------------------------------------------------------------- primitives
export const circ = (cz, cy, r, n = 20, a0 = 0) => Array.from({ length: n }, (_, i) => [cz + r * Math.cos(a0 + (i / n) * 2 * Math.PI), cy + r * Math.sin(a0 + (i / n) * 2 * Math.PI)])
/** A plate: a side profile [[z, y]...] cut from x0 to x1, with bevelled edges and optional holes. */
export function prism(profile, x0, x1, bevel = 0.012, holes = [], sm = 30) {
  const sh = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)))
  for (const h of holes) sh.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))))
  const d = x1 - x0
  bevel = Math.min(bevel, d / 2 - 0.0005)
  const g = new THREE.ExtrudeGeometry(sh, { depth: d - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 10 })
  const m = new THREE.Matrix4().set(0, 0, 1, x0 + bevel, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1)
  return crease(xf(g, m), sm)
}
/** A plan plate: [[x, z]...] cut from y0 to y1. */
export function slab(profile, y0, y1, bevel = 0.012, holes = []) {
  const g = prism(profile.map(([x, z]) => [x, z]), y0, y1, bevel, holes) // gives x'=thick, y'=z, z'=x
  return xf(g, new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1))
}
/** A turned part about an axle that runs along X. pts = [[radius, x]...]; outside faces are drawn with x rising. at = [z, y]. */
export function lathe(pts, o = {}) {
  const { seg = 64, a0 = 0, a1 = Math.PI * 2, at = [0, 0], sm = 40, closed = false, x = 0 } = o
  let P = pts.map((q) => q.slice())
  if (closed) { let ar = 0; for (let i = 0; i < P.length; i++) { const [r1, x1] = P[i], [r2, x2] = P[(i + 1) % P.length]; ar += r1 * x2 - r2 * x1 } if (ar < 0) P.reverse(); P.push(P[0].slice()) }
  let g = new THREE.LatheGeometry(P.map(([r, ax]) => new THREE.Vector2(Math.max(r, 1e-4), ax)), seg, a0, a1 - a0)
  g = flat(g)
  // Keep the winding in step with the turned normals (out of the solid), then set the creases.
  const p = g.getAttribute('position'), nn = g.getAttribute('normal'), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3()
  let s = 0
  for (let f = 0; f < p.count; f += 3) { a.fromBufferAttribute(p, f); b.fromBufferAttribute(p, f + 1).sub(a); c.fromBufferAttribute(p, f + 2).sub(a); b.cross(c); n.fromBufferAttribute(nn, f); s += b.dot(n) }
  if (s < 0) flip(g)
  g = xf(g, new THREE.Matrix4().set(0, 1, 0, x, 0, 0, 1, at[1], 1, 0, 0, at[0], 0, 0, 0, 1))
  return crease(g, sm)
}
/** A round bar from p to q. */
export function rod(p, q, r = 0.03, seg = 12, r2 = r) {
  const a = new THREE.Vector3(...p), b = new THREE.Vector3(...q), d = b.clone().sub(a), L = d.length()
  const g = new THREE.CylinderGeometry(r2, r, L, seg, 1)
  const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1))
  return crease(xf(g, m), 50)
}
/** A bent pipe or cable through points. */
export function tube(pts, r = 0.02, seg = 8, k = 10, tension = 0.5) {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', tension)
  return flat(new THREE.TubeGeometry(c, pts.length * k, r, seg, false))
}
/** A coil spring from p to q. */
export function spring(p, q, R = 0.08, r = 0.016, turns = 8) {
  const a = new THREE.Vector3(...p), b = new THREE.Vector3(...q), d = b.clone().sub(a), L = d.length(), pts = []
  for (let i = 0; i <= turns * 14; i++) { const t = i / (turns * 14); pts.push(new THREE.Vector3(R * Math.cos(t * turns * 2 * Math.PI), t * L - L / 2, R * Math.sin(t * turns * 2 * Math.PI))) }
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 28, r, 6, false)
  return xf(g, new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)))
}
export const box = (w, h, d, o = {}) => put(new THREE.BoxGeometry(w, h, d), o)
/** A hex bolt head with a washer, its axis along X (dir +1 or -1), or along 'y'/'z'. */
export function bolt(x, y, z, r = 0.022, dir = 1, axis = 'x') {
  const h = r * 0.7
  const head = new THREE.CylinderGeometry(r * 0.8, r * 0.8, h, 6), wash = new THREE.CylinderGeometry(r * 1.25, r * 1.25, h * 0.3, 14)
  head.translate(0, h * 0.65, 0); wash.translate(0, h * 0.15, 0)
  const g = merge([head, wash])
  const rot = axis === 'x' ? { rz: -dir * Math.PI / 2 } : axis === 'z' ? { rx: dir * Math.PI / 2 } : { rx: dir < 0 ? Math.PI : 0 }
  return put(g, { x, y, z, ...rot })
}
/** A monotone curve through points (never overshoots). */
export function curve(xs, ys) {
  const n = xs.length, h = [], d = [], m = new Array(n)
  for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / h[i] }
  m[0] = d[0]; m[n - 1] = d[n - 2]
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])
  return (x) => {
    let i = 0; while (i < n - 2 && x > xs[i + 1]) i++
    const t = Math.min(1, Math.max(0, (x - xs[i]) / h[i])), t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1]
  }
}
/**
 * A smooth shell through keys [z, top, bot, halfWidth, squareness, mid]. Each section is a rounded super-ellipse.
 * t0..t1 (radians from the top centre, + toward the right side) cuts an open shell; `thick` gives an open shell an inner skin.
 * Returns { g, rail(t) } where rail(t) is the polyline along the shell at angle t.
 */
export function loft(keys, o = {}) {
  const { N = 56, M = 40, t0 = -Math.PI, t1 = Math.PI, cap = true, sm = 50, thick = 0 } = o
  const zs = keys.map((k) => k[0])
  const f = [1, 2, 3, 4, 5].map((c) => curve(zs, keys.map((k) => k[c] ?? (c === 4 ? 2.6 : 0.5))))
  const z0 = zs[0], z1 = zs[zs.length - 1], full = t1 - t0 >= Math.PI * 2 - 1e-6
  const pt = (z, t, inset = 0) => {
    const [top, bot, w, n, mid] = f.map((g) => g(z)), ym = bot + (top - bot) * mid, sn = Math.sin(t), cs = Math.cos(t)
    const ww = Math.max(0.001, w - inset), tt = top - inset, bb = bot + inset
    const cy = Math.sign(cs) * Math.pow(Math.abs(cs), 2 / n)
    return [ww * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n), cs >= 0 ? ym + (tt - ym) * cy : ym + (ym - bb) * cy, z]
  }
  const zAt = (i) => { const s = i / N, u = 0.5 * s + 0.5 * (0.5 - 0.5 * Math.cos(Math.PI * s)); return z0 + (z1 - z0) * u }
  const grid = (inset) => Array.from({ length: N + 1 }, (_, i) => Array.from({ length: M + 1 }, (_, j) => pt(zAt(i), t0 + ((t1 - t0) * j) / M, inset)))
  const pos = []
  const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d)
  const P = grid(0)
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) quad(P[i][j], P[i + 1][j], P[i + 1][j + 1], P[i][j + 1])
  if (thick && !full) {
    const Q = grid(thick)
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) quad(Q[i][j], Q[i][j + 1], Q[i + 1][j + 1], Q[i + 1][j])
    for (let i = 0; i < N; i++) { quad(P[i][0], Q[i][0], Q[i + 1][0], P[i + 1][0]); quad(P[i][M], P[i + 1][M], Q[i + 1][M], Q[i][M]) }
    for (let j = 0; j < M; j++) { quad(P[0][j], P[0][j + 1], Q[0][j + 1], Q[0][j]); quad(P[N][j], Q[N][j], Q[N][j + 1], P[N][j + 1]) }
  }
  if (cap && full) for (const [i, s] of [[0, 1], [N, -1]]) {
    const row = P[i], c = [0, 0, row[0][2]]; for (const q of row) c[1] += q[1] / row.length
    for (let j = 0; j < M; j++) s > 0 ? pos.push(...c, ...row[j], ...row[j + 1]) : pos.push(...c, ...row[j + 1], ...row[j])
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  return { g: crease(g, sm), rail: (t, lift = 0.004, ia = 0, ib = N) => { const l = []; for (let i = ia; i <= ib; i++) { const q = pt(zAt(i), t, -lift); l.push(q) } return l } }
}
/** Give a part the livery by projection: faces that look up take the plan picture, the rest the side they face. */
export function wear(g, spec, topAt = 0.8) {
  g = flat(g)
  const { z0, z1, yh, xw } = spec, p = g.getAttribute('position'), uv = g.getAttribute('uv')
  const cl = (v) => Math.min(0.999, Math.max(0.001, v)), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (let f = 0; f < p.count; f += 3) {
    a.fromBufferAttribute(p, f); b.fromBufferAttribute(p, f + 1).sub(a); c.fromBufferAttribute(p, f + 2).sub(a); b.cross(c).normalize()
    const top = b.y > topAt, right = Math.abs(b.x) > 0.05 ? b.x > 0 : p.getX(f) + p.getX(f + 1) + p.getX(f + 2) >= 0
    for (let i = f; i < f + 3; i++) uv.setXY(i, cl((p.getZ(i) - z0) / (z1 - z0)), top ? (2 + cl((p.getX(i) + xw) / (2 * xw))) / 3 : ((right ? 0 : 1) + cl(1 - p.getY(i) / yh)) / 3)
  }
  return g
}
/** Planar uv from two axes (for discs and blades). */
export function planar(g, fu, fv) { g = flat(g); const p = g.getAttribute('position'), uv = g.getAttribute('uv'); for (let i = 0; i < p.count; i++) uv.setXY(i, fu(p.getX(i), p.getY(i), p.getZ(i)), fv(p.getX(i), p.getY(i), p.getZ(i))); return g }
/** Move a polygon's edges inward by d (for a blade's edge line). */
export function inset(poly, d) {
  const n = poly.length; let ar = 0
  for (let i = 0; i < n; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % n]; ar += x1 * y2 - x2 * y1 }
  const s = ar > 0 ? 1 : -1, L = []
  for (let i = 0; i < n; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % n], dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy), nx = (-dy / l) * s * d, ny = (dx / l) * s * d; L.push([x1 + nx, y1 + ny, dx, dy]) }
  return L.map((e, i) => { const p = L[(i + n - 1) % n], den = p[2] * e[3] - p[3] * e[2]; if (Math.abs(den) < 1e-9) return [e[0], e[1]]; const t = ((e[0] - p[0]) * e[3] - (e[1] - p[1]) * e[2]) / den; return [p[0] + p[2] * t, p[1] + p[3] * t] })
}

// ---------------------------------------------------------------- textures
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')] }
const texOf = (c, srgb = true, rep = false) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t }
const FONT = "'Monaspace Argon', 'DejaVu Sans Mono', monospace"
/** A seamless honeycomb tile: [colour, height]. Cells are bright and raised, walls dark. */
export function honeycomb(cell = '#ffffff', wall = '#555555') {
  const r = 28, w = Math.round(3 * r), h = Math.round(Math.sqrt(3) * r)
  const [c, x] = canvas(w * 2, h * 2); x.scale(2, 2); x.fillStyle = wall; x.fillRect(0, 0, w, h)
  const hex = (cx, cy) => { x.beginPath(); for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; x.lineTo(cx + r * 0.8 * Math.cos(a), cy + r * 0.8 * Math.sin(a)) } x.closePath(); x.fillStyle = cell; x.fill() }
  for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h], [w / 2, h / 2]]) hex(cx, cy)
  for (const [cx, cy] of [[0, -h], [w, -h], [w / 2, -h / 2], [w / 2, h * 1.5], [0, 2 * h], [-w / 2, h / 2], [w * 1.5, h / 2]]) hex(cx, cy)
  return { tex: (srgb) => texOf(c, srgb, true), aspect: w / h }
}
/** A hex-mesh grille: holes are see-through. */
export function grilleTex() {
  const r = 20, w = 3 * r, h = Math.round(Math.sqrt(3) * r)
  const [c, x] = canvas(w * 2, h * 2); x.scale(2, 2); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h)
  x.fillStyle = '#000'
  for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h], [w / 2, h / 2]]) { x.beginPath(); for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; x.lineTo(cx + r * 0.78 * Math.cos(a), cy + r * 0.78 * Math.sin(a)) } x.closePath(); x.fill() }
  return texOf(c, false, true)
}
/** Tyre: a tread of swept grooves on the crown, raised lettering on both walls. Returns colour and height maps. */
export function tyreTex(words = 'ONOSENDAI   ///   HORNET-SPEC 128   ///   GRIP 7F   ///   ') {
  const W = 4096, H = 512, [cm, m] = canvas(W, H), [cb, b] = canvas(W, H)
  m.fillStyle = '#0c0c0e'; m.fillRect(0, 0, W, H); b.fillStyle = '#808080'; b.fillRect(0, 0, W, H)
  const c0 = H * 0.3, c1 = H * 0.7, mid = H / 2
  for (const [x, col, lw] of [[m, '#020203', 9], [b, '#101010', 9]]) {
    x.strokeStyle = col; x.lineWidth = lw; x.lineCap = 'round'
    for (let u = 0; u < W; u += 64) for (const s of [-1, 1]) { x.beginPath(); x.moveTo(u + 8, mid + s * 10); x.lineTo(u + 44, mid + s * (c1 - mid) * 0.62); x.lineTo(u + 52, mid + s * (c1 - mid) * 0.96); x.stroke() }
    x.lineWidth = 5; x.beginPath(); x.moveTo(0, mid); x.lineTo(W, mid); x.stroke()
  }
  for (const [y, sgn] of [[H * 0.14, 1], [H * 0.86, -1]]) {
    for (const [x, col] of [[m, '#3c3d44'], [b, '#e8e8e8']]) {
      x.save(); x.translate(0, y); x.scale(1, sgn); x.font = `700 46px ${FONT}`; x.textBaseline = 'middle'; x.fillStyle = col
      const wd = x.measureText(words).width, n = Math.max(1, Math.round(W / wd)); x.scale(W / (wd * n), 1)
      for (let i = 0; i < n; i++) x.fillText(words, i * wd, 0)
      x.restore()
      x.fillStyle = col; x.fillRect(0, y - 44 * sgn - 2, W, 4); x.fillRect(0, y + 40 * sgn - 1, W, 3)
    }
  }
  return { map: texOf(cm), bump: texOf(cb, false) }
}
/** A wheel disc's own decal: rings, lettering round the edge, bolt marks. Square picture, centre at the axle. */
export function discTex(accent, words, mirror = false, o = {}) {
  const S = 1024, [c, x] = canvas(S, S), [ce, e] = canvas(S, S)
  x.fillStyle = o.base ?? '#0b0b0d'; x.fillRect(0, 0, S, S); e.fillStyle = '#000'; e.fillRect(0, 0, S, S)
  x.translate(S / 2, S / 2); if (mirror) x.scale(-1, 1)
  const ring = (r, col, lw) => { x.beginPath(); x.arc(0, 0, r * S / 2, 0, 7); x.strokeStyle = col; x.lineWidth = lw; x.stroke() }
  ring(0.93, accent, 5); ring(0.66, 'rgba(210,220,235,0.5)', 2); ring(0.3, accent, 3); ring(0.5, '#000', 6)
  for (let i = 0; i < 72; i++) { const a = (i / 72) * 2 * Math.PI, r0 = 0.685 * S / 2, r1 = (i % 6 ? 0.7 : 0.725) * S / 2; x.beginPath(); x.moveTo(r0 * Math.cos(a), r0 * Math.sin(a)); x.lineTo(r1 * Math.cos(a), r1 * Math.sin(a)); x.strokeStyle = 'rgba(210,220,235,0.6)'; x.lineWidth = 2; x.stroke() }
  x.font = `700 ${o.size ?? 62}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'
  const R = 0.82 * S / 2, step = (2 * Math.PI) / words.length
  for (let i = 0; i < words.length; i++) { x.save(); x.rotate(i * step); x.translate(0, -R); x.fillStyle = o.ink ?? '#e9edf3'; x.fillText(words[i], 0, 0); x.restore() }
  // a broken accent arc and a hazard wedge
  x.beginPath(); x.arc(0, 0, 0.58 * S / 2, -0.4, 1.2); x.strokeStyle = accent; x.lineWidth = 16; x.stroke()
  x.beginPath(); x.arc(0, 0, 0.58 * S / 2, 2.6, 4.1); x.stroke()
  x.font = `700 84px ${FONT}`; x.fillStyle = accent; x.fillText(o.num ?? '128', 0, -0.41 * S / 2)
  x.font = `700 30px ${FONT}`; x.fillStyle = '#e9edf3'; x.fillText(o.sub ?? 'G/S MAX', 0, 0.42 * S / 2)
  return { map: texOf(c), glow: texOf(ce) }
}
/** A card decal: a small canvas drawn by fn(ctx, w, h), on a transparent ground. */
export function card(w, h, fn) { const [c, x] = canvas(w, h); fn(x, w, h); const t = texOf(c); return t }

// ---------------------------------------------------------------- environments
/** A photo studio to reflect: black room, a big overhead softbox, long strip lights either side, a rim light behind. */
export function studioEnv(renderer, tint = null) {
  const s = new THREE.Scene()
  const glow = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(r, g, b), side: THREE.DoubleSide })
  const panel = (w, h, x, y, z, rx, ry, m) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.rotation.set(rx, ry, 0, 'YXZ'); s.add(p); return p }
  s.add(new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), new THREE.MeshBasicMaterial({ color: 0x030304, side: THREE.BackSide })))
  panel(9, 26, 0, 13, 0, Math.PI / 2, 0, glow(1.75, 1.78, 1.86)) // overhead softbox, nose to tail
  panel(2.2, 30, -9, 11, 0, Math.PI / 2, 0, glow(1.0, 1.03, 1.12)); panel(2.2, 30, 9, 11, 0, Math.PI / 2, 0, glow(1.0, 1.03, 1.12))
  panel(34, 1.6, -16, 3.2, 0, 0, Math.PI / 2, glow(1.5, 1.54, 1.65))
  panel(34, 1.6, 16, 3.2, 0, 0, -Math.PI / 2, glow(1.5, 1.54, 1.65))
  panel(34, 0.5, -16, 7.5, 0, 0, Math.PI / 2, glow(0.9, 0.93, 1.0)); panel(34, 0.5, 16, 7.5, 0, 0, -Math.PI / 2, glow(0.9, 0.93, 1.0))
  panel(16, 3, 0, 4, 20, 0, Math.PI, glow(1.5, 1.55, 1.7)); panel(10, 5, 0, 5, -22, 0, 0, glow(0.8, 0.82, 0.9)) // rim behind, fill in front
  const t = tint ? new THREE.Color(tint) : null
  if (t) { panel(30, 0.35, -15.5, 0.9, 0, 0, Math.PI / 2, glow(t.r * 1.2, t.g * 1.2, t.b * 1.2)); panel(30, 0.35, 15.5, 0.9, 0, 0, -Math.PI / 2, glow(t.r * 1.2, t.g * 1.2, t.b * 1.2)) }
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), glow(0.05, 0.052, 0.058)); fl.rotation.x = -Math.PI / 2; fl.position.y = -1.5; s.add(fl)
  const pm = new THREE.PMREMGenerator(renderer), tex = pm.fromScene(s, 0.01).texture
  pm.dispose(); return tex
}
/** The studio floor: dark and glossy, lit in a pool under the bike. It is see-through enough to show the mirrored bike under it. */
export function studioFloor(env) {
  const grp = new THREE.Group()
  const [c, x] = canvas(512, 512), g = x.createRadialGradient(256, 256, 0, 256, 256, 256)
  g.addColorStop(0, '#1d1e22'); g.addColorStop(0.3, '#101114'); g.addColorStop(0.6, '#060607'); g.addColorStop(1, '#030304')
  x.fillStyle = g; x.fillRect(0, 0, 512, 512)
  const f = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ map: texOf(c), transparent: true, opacity: 0.8 }))
  f.rotation.x = -Math.PI / 2; f.renderOrder = 2; grp.add(f)
  const [c2, y] = canvas(256, 256), g2 = y.createRadialGradient(128, 128, 0, 128, 128, 128)
  g2.addColorStop(0, 'rgba(0,0,0,0.85)'); g2.addColorStop(0.6, 'rgba(0,0,0,0.45)'); g2.addColorStop(1, 'rgba(0,0,0,0)')
  y.fillStyle = g2; y.fillRect(0, 0, 256, 256)
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 8.4), new THREE.MeshBasicMaterial({ map: texOf(c2), transparent: true, depthWrite: false }))
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.004; sh.renderOrder = 3; grp.add(sh)
  return grp
}
/** A soft pool of the bike's light on the ground. */
export function pool(x, z, w, l, color, k = 0.8) {
  const [c, g] = canvas(128, 128), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshBasicMaterial({ map: texOf(c), color: new THREE.Color(color).multiplyScalar(k), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.012, z); m.renderOrder = 4; return m
}

// ---------------------------------------------------------------- materials
export function materials(env, col) {
  const rc = new THREE.Color(col.main), two = new THREE.Color(col.two ?? col.main)
  const luma = Math.max(0.2, 0.3 * rc.r + 0.59 * rc.g + 0.11 * rc.b), gk = Math.min(3, Math.max(1.5, 1.2 / luma)) / 1.5
  const P = (o) => new THREE.MeshPhysicalMaterial({ envMap: env, ...o })
  const hot = (c, k) => new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(k), toneMapped: false, side: THREE.DoubleSide })
  const hc = honeycomb(), gr = grilleTex(), ty = tyreTex()
  const hm = hc.tex(true), hb = hc.tex(false)
  return {
    env, rare: rc,
    /** Polished black metal that carries the livery (decals as paint) and its light seams. */
    paint: (livery, seams) => P({ map: livery, emissiveMap: seams ?? null, emissive: seams ? new THREE.Color(1, 1, 1) : new THREE.Color(0, 0, 0), emissiveIntensity: 1.8, metalness: 0.72, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.25 }),
    black: P({ color: '#0d0d10', metalness: 1, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.3 }),
    gun: P({ color: '#3a3d45', metalness: 1, roughness: 0.34, envMapIntensity: 1.2 }),
    dark: P({ color: '#17181c', metalness: 0.9, roughness: 0.5, envMapIntensity: 0.9 }),
    steel: P({ color: '#c9d0da', metalness: 1, roughness: 0.2, envMapIntensity: 1.3 }),
    chrome: P({ color: '#b9bfc9', metalness: 1, roughness: 0.06, envMapIntensity: 1.5 }),
    accent: P({ color: rc, metalness: 0.85, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.1, emissive: rc, emissiveIntensity: 0.22 }),
    tyre: P({ map: ty.map, bumpMap: ty.bump, bumpScale: 2.2, metalness: 0.25, roughness: 0.52, envMapIntensity: 0.9 }),
    glass: P({ color: '#06080c', metalness: 1, roughness: 0.03, clearcoat: 1, envMapIntensity: 1.3, transparent: true, opacity: 0.93, side: THREE.DoubleSide, depthWrite: false }),
    /** The fan blade: accent-coloured honeycomb metal that holds its colour in the dark. */
    honey: (rx, ry) => { const a = hm.clone(), b = hb.clone(); for (const t of [a, b]) { t.repeat.set(rx, ry); t.needsUpdate = true } return P({ color: rc, map: a, bumpMap: b, bumpScale: 1.6, metalness: 0.8, roughness: 0.3, envMapIntensity: 1.2, emissive: rc, emissiveMap: a, emissiveIntensity: 0.42, side: THREE.DoubleSide }) },
    grille: (rx, ry) => { const a = gr.clone(); a.repeat.set(rx, ry); a.needsUpdate = true; return P({ color: '#787d88', metalness: 1, roughness: 0.3, alphaMap: a, alphaTest: 0.5, side: THREE.DoubleSide, envMapIntensity: 1.2 }) },
    glow: hot(rc, 1.5 * gk), glowSoft: hot(rc, 0.9 * gk), glowDim: hot(rc, 0.45), glowTwo: hot(two, 1.3), white: hot(rc.clone().lerp(new THREE.Color('#ffffff'), 0.45), 1.15),
    mk: P,
  }
}

// ---------------------------------------------------------------- a builder: parts gathered by material
export class Build {
  constructor(mats) { this.m = mats; this.parts = new Map(); this.group = new THREE.Group(); this.extra = {} }
  add(key, ...g) { if (!this.parts.has(key)) this.parts.set(key, []); this.parts.get(key).push(...g.flat(Infinity)); return this }
  /** Register a material under its own key. */
  mat(key, material) { this.extra[key] = material; return this }
  done() {
    for (const [k, list] of this.parts) { const mat = this.extra[k] ?? this.m[k]; if (!mat) throw new Error('no material ' + k); const mesh = new THREE.Mesh(merge(list), mat); mesh.name = k; if (mat.transparent) mesh.renderOrder = 1; this.group.add(mesh) }
    return this.group
  }
}

// ---------------------------------------------------------------- wheels
/**
 * A wheel with a real tyre section. style: 'spoke' (cast spokes, brake disc, caliper), 'disc' (a solid lettered cover),
 * 'ring' (hubless: a turning rim on a fixed carrier you can see through).
 * o = { z, R, w (half width), rim (rim radius), style, glowW }
 */
export function wheel(b, o) {
  const { z, R, w, rim, style = 'spoke', glowW = 0.05, spokes = 5, disc = null, brake = true } = o
  const at = [z, R], sec = []
  const h = R - rim, rm = rim + h * 0.42, T0 = Math.PI / 2 + 0.62, p = 0.78, q = 0.9
  for (let i = 0; i <= 48; i++) {
    const t = -T0 + (2 * T0 * i) / 48, sn = Math.sin(t), cs = Math.cos(t)
    let r = cs >= 0 ? rm + (R - rm) * Math.pow(cs, q) : rm - (rm - rim) * Math.pow(-cs / -Math.cos(T0), 1.0)
    const ax = w * Math.sign(sn) * Math.pow(Math.abs(sn), p) * (cs >= 0 ? 1 : 1 - 0.3 * (-cs / -Math.cos(T0)))
    // two grooves cut round the crown
    for (const g of [-0.33, 0.33]) if (Math.abs(t - g) < 0.035) r -= 0.012
    sec.push([r, ax])
  }
  b.add('tyre', lathe(sec, { at, seg: 96, sm: 60 }))
  const bead = w * 0.7
  // The rim: a barrel with a raised lip each side; the lip's face is the light.
  b.add(style === 'ring' ? 'black' : 'black', lathe([[rim + 0.012, -bead - 0.012], [rim + 0.012, -bead + 0.02], [rim - 0.02, -bead + 0.05], [rim - 0.02, bead - 0.05], [rim + 0.012, bead - 0.02], [rim + 0.012, bead + 0.012], [rim - 0.075, bead + 0.012], [rim - 0.075, bead - 0.03], [rim - 0.06, bead - 0.06], [rim - 0.06, -bead + 0.06], [rim - 0.075, -bead + 0.03], [rim - 0.075, -bead - 0.012]], { at, seg: 96, closed: true }))
  for (const s of [-1, 1]) {
    b.add('glow', lathe(s > 0 ? [[rim + 0.004, bead + 0.016], [rim - glowW, bead + 0.016]] : [[rim - glowW, -bead - 0.016], [rim + 0.004, -bead - 0.016]], { at, seg: 96 }))
    b.add('steel', lathe(s > 0 ? [[rim - glowW - 0.004, bead + 0.02], [rim - glowW - 0.018, bead + 0.014]] : [[rim - glowW - 0.018, -bead - 0.014], [rim - glowW - 0.004, -bead - 0.02]], { at, seg: 96 }))
  }
  const A = (a, r) => [z + r * Math.sin(a), R + r * Math.cos(a)]
  if (style === 'spoke') {
    const hub = 0.13
    b.add('gun', lathe([[hub, -bead * 0.9], [hub, bead * 0.9], [0.05, bead * 0.9], [0.05, -bead * 0.9]], { at, seg: 28, closed: true }))
    b.add('steel', lathe([[0.06, -bead - 0.05], [0.06, bead + 0.05], [0.001, bead + 0.05], [0.001, -bead - 0.05]], { at, seg: 6, closed: true }))
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * 2 * Math.PI
      for (const da of [-0.2, 0.2]) {
        const p0 = A(a + da * 0.5, hub - 0.01), p1 = A(a + da, rim - 0.062), nx = Math.cos(a + da), ny = -Math.sin(a + da), t = 0.026
        b.add('gun', prism([[p0[0] - nx * t * 1.3, p0[1] - ny * t * 1.3], [p0[0] + nx * t * 1.3, p0[1] + ny * t * 1.3], [p1[0] + nx * t, p1[1] + ny * t], [p1[0] - nx * t, p1[1] - ny * t]], -0.05, 0.05, 0.012))
      }
    }
    if (brake) for (const s of [-1, 1]) {
      const r1 = rim - 0.11, r0 = r1 - 0.15, holes = [circ(z, R, r0, 28)]
      for (let i = 0; i < 20; i++) { const [hz, hy] = A((i / 20) * 2 * Math.PI, (r0 + r1) / 2 + (i % 2 ? 0.035 : -0.035)); holes.push(circ(hz, hy, 0.014, 6)) }
      const x0 = s * (bead + 0.035)
      b.add('steel', prism(circ(z, R, r1, 40), Math.min(x0, x0 + s * 0.014), Math.max(x0, x0 + s * 0.014), 0.002, holes))
      // carrier spider
      for (let i = 0; i < 5; i++) { const a = (i / 5) * 2 * Math.PI + 0.3, p0 = A(a, 0.1), p1 = A(a, r0 + 0.01), nx = Math.cos(a) * 0.022, ny = -Math.sin(a) * 0.022; b.add('dark', prism([[p0[0] - nx, p0[1] - ny], [p0[0] + nx, p0[1] + ny], [p1[0] + nx, p1[1] + ny], [p1[0] - nx, p1[1] - ny]], Math.min(x0, x0 + s * 0.012), Math.max(x0, x0 + s * 0.012), 0.002)) }
      // caliper, in the accent colour
      const ca = o.caliperAt ?? 1.9, [cz, cy] = A(ca, (r0 + r1) / 2 + 0.02)
      b.add('accent', put(crease(prism([[-0.12, -0.075], [0.12, -0.075], [0.14, 0.0], [0.1, 0.075], [-0.1, 0.075], [-0.14, 0.0]], -0.045, 0.045, 0.012)), { x: x0 + s * 0.01, y: cy, z: cz, rx: -ca + Math.PI / 2 }))
      for (const dz of [-0.06, 0.06]) { const [bz, by] = A(ca + dz / ((r0 + r1) / 2), (r0 + r1) / 2 + 0.02); b.add('steel', bolt(x0 + s * 0.055, by, bz, 0.02, s)) }
    }
  } else if (style === 'disc') {
    for (const s of [-1, 1]) {
      const pr = [[rim - 0.06, bead * 0.55], [rim - 0.1, bead * 0.86], [rim * 0.45, bead * 1.02], [rim * 0.3, bead * 1.12], [0.11, bead * 1.12], [0.09, bead * 1.22], [0.001, bead * 1.22]].map(([r, x]) => [r, s * x])
      if (s < 0) pr.reverse()
      b.add(s > 0 ? 'discR' : 'discL', planar(lathe(pr, { at, seg: 72, sm: 30 }), (x, y, zz) => 0.5 + (s * -(zz - z)) / (2 * rim), (x, y) => 0.5 + (y - R) / (2 * rim)))
      for (let i = 0; i < 10; i++) { const [bz, by] = A((i / 10) * 2 * Math.PI + 0.2, rim * 0.38); b.add('steel', bolt(s * bead * 1.07, by, bz, 0.026, s)) }
      for (let i = 0; i < 5; i++) { const [bz, by] = A((i / 5) * 2 * Math.PI, 0.055); b.add('steel', bolt(s * bead * 1.22, by, bz, 0.016, s)) }
    }
  } else if (style === 'ring') {
    // The fixed carrier inside the turning rim: a ribbed hoop, bolts round both faces, a light line inside.
    const r1 = rim - 0.085, r0 = r1 - (o.carrier ?? 0.1), cw = bead * 0.92
    b.add('gun', lathe([[r1, -cw], [r1, cw], [r0 + 0.02, cw], [r0, cw - 0.03], [r0, -cw + 0.03], [r0 + 0.02, -cw]], { at, seg: 96, closed: true }))
    b.add('glowSoft', lathe([[r0 - 0.003, 0.02], [r0 - 0.003, -0.02]], { at, seg: 96 }))
    for (let i = 0; i < 36; i++) { const a = (i / 36) * 2 * Math.PI, [rz, ry] = A(a, r0 - 0.004); b.add('dark', put(box(cw * 1.5, 0.03, 0.024), { y: ry, z: rz, rx: -a })) }
    for (const s of [-1, 1]) for (let i = 0; i < 24; i++) { const [bz, by] = A((i / 24) * 2 * Math.PI, (r0 + r1) / 2 + 0.01); b.add('steel', bolt(s * cw, by, bz, 0.017, s)) }
    for (const s of [-1, 1]) b.add('steel', lathe(s > 0 ? [[r1 + 0.03, cw + 0.004], [r1 - 0.004, cw + 0.004]] : [[r1 - 0.004, -cw - 0.004], [r1 + 0.03, -cw - 0.004]], { at, seg: 96 }))
  }
  return { at, bead }
}

// ---------------------------------------------------------------- the heat sink fan
const BLADES = {
  // long lance with a stepped trailing edge
  lance: (L) => [[0, -0.08], [0.22, -0.17], [L * 0.46, -0.16], [L * 0.52, -0.1], [L * 0.7, -0.085], [L, 0.02], [L * 0.6, 0.1], [0.3, 0.14], [0.0, 0.09]],
  // broad panel with a notched tip, as on the references' big wing fins
  broad: (L) => [[0, -0.09], [0.18, -0.2], [L * 0.6, -0.24], [L * 0.68, -0.15], [L * 0.84, -0.17], [L, -0.02], [L * 0.8, 0.13], [L * 0.42, 0.17], [L * 0.34, 0.11], [0.0, 0.09]],
  // slim sunburst ray
  ray: (L) => [[0, -0.06], [0.16, -0.105], [L * 0.72, -0.085], [L, 0], [L * 0.72, 0.085], [0.16, 0.105], [0, 0.06]],
}
/**
 * One fan: blades on a pivot, spread in a plane. e1 is the plane's zero direction; the plane leans back by tau.
 * open 0 = folded (all blades stacked at phiFold, the plane laid back at tauFold), 1 = open.
 * o = { pivot, style, phis (degrees, open), phiFold, lengths, tauOpen, tauFold, open, side (+1 right, -1 left, 0 centre) }
 */
export function fan(mats, o) {
  const { pivot, style = 'broad', phis, phiFold = 90, lengths, tauOpen = 30, tauFold = 65, open = 1, side = 1, yaw = 0, yawFold = yaw, hub = 0.12 } = o
  const tau = (tauFold + (tauOpen - tauFold) * open) * D, yw = (yawFold + (yaw - yawFold) * open) * D
  const grp = new THREE.Group()
  const e1 = new THREE.Vector3(Math.cos(yw), 0, Math.sin(yw)), e2 = new THREE.Vector3(-Math.sin(yw) * Math.sin(tau), Math.cos(tau), Math.cos(yw) * Math.sin(tau)), n = e1.clone().cross(e2)
  const inner = new THREE.Group(); inner.matrixAutoUpdate = false
  inner.matrix.makeBasis(e1, e2, n).setPosition(...pivot); grp.add(inner)
  const N = phis.length, mid = (N - 1) / 2
  const blades = []
  phis.forEach((ph, i) => {
    const L = lengths[i] ?? lengths[0], poly = BLADES[style](L)
    const phi = (phiFold + (ph - phiFold) * open + (1 - open) * (i - mid) * 1.2) * D
    const blade = new THREE.Group(); blade.rotation.z = phi; blade.position.z = (i - mid) * 0.045
    blades.push(blade)
    const shape = (pts, holes = []) => { const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))); for (const h of holes) s.holes.push(new THREE.Path(h.map(([a, b]) => new THREE.Vector2(a, b)))); return s }
    const ext = (s, t, zc = 0) => { const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false }); g.translate(hub * 0.9, 0, zc - t / 2); return g }
    const cell = o.cell ?? 0.085
    // the honeycomb panel
    const pg = ext(shape(inset(poly, 0.012)), 0.016); const uv = pg.getAttribute('uv'), pp = pg.getAttribute('position')
    for (let k = 0; k < uv.count; k++) uv.setXY(k, pp.getX(k) / (cell * 1.732), pp.getY(k) / cell)
    blade.add(new THREE.Mesh(pg, mats.honey(1, 1)))
    // the bright edge line all round, and a dark frame inside it
    blade.add(new THREE.Mesh(ext(shape(poly, [inset(poly, 0.012)]), 0.026), mats.white))
    blade.add(new THREE.Mesh(ext(shape(inset(poly, 0.012), [inset(poly, 0.034)]), 0.03), mats.black))
    // spine: a dark rib with an accent line and rivets, and a tick scale
    const sp = [[0, -0.022], [L * 0.8, -0.008], [L * 0.8, 0.008], [0, 0.022]]
    blade.add(new THREE.Mesh(ext(shape(sp), 0.036), mats.black))
    blade.add(new THREE.Mesh(ext(shape([[0.12, -0.005], [L * 0.76, -0.003], [L * 0.76, 0.003], [0.12, 0.005]]), 0.042), mats.glow))
    const bits = []
    for (let k = 0; k < 6; k++) { const c = new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6); c.rotateX(Math.PI / 2); c.translate(hub * 0.9 + 0.1 + (k * L * 0.66) / 5, 0.0, 0); bits.push(c) }
    blade.add(new THREE.Mesh(merge(bits), mats.steel))
    // root: a knuckle that clamps the blade to the pivot
    const root = [[-hub * 0.9, -0.05], [0.2, -0.085], [0.3, -0.04], [0.3, 0.04], [0.2, 0.085], [-hub * 0.9, 0.05]]
    blade.add(new THREE.Mesh(ext(shape(root), 0.04), mats.gun))
    const rb = []
    for (const [bx, by] of [[0.12, -0.045], [0.12, 0.045], [0.22, 0]]) { const c = new THREE.CylinderGeometry(0.014, 0.014, 0.056, 6); c.rotateX(Math.PI / 2); c.translate(hub * 0.9 + bx, by, 0); rb.push(c) }
    blade.add(new THREE.Mesh(merge(rb), mats.steel))
    inner.add(blade)
  })
  // the pivot drum
  const drum = new THREE.CylinderGeometry(hub, hub, N * 0.045 + 0.06, 24); drum.rotateX(Math.PI / 2)
  inner.add(new THREE.Mesh(drum, mats.gun))
  const capg = new THREE.CylinderGeometry(hub * 0.62, hub * 0.62, N * 0.045 + 0.09, 6); capg.rotateX(Math.PI / 2)
  inner.add(new THREE.Mesh(capg, mats.steel))
  const ringg = new THREE.TorusGeometry(hub * 0.82, 0.008, 6, 32); ringg.translate(0, 0, N * 0.0225 + 0.032)
  inner.add(new THREE.Mesh(ringg, mats.glow)); const r2 = ringg.clone(); r2.translate(0, 0, -(N * 0.045 + 0.064)); inner.add(new THREE.Mesh(r2, mats.glow))
  /**
   * Moved, not built again: the plane's tilt and turn and each blade's angle as at `open` (0 folded, 1 open, a little
   * past either end allowed for a soft settle), each blade at its own `opens[i]` when given (a stagger), and each blade's
   * length `reach[i]` of the length it was built at (its span along the blade).
   */
  const pose = (open, opens = null, reach = null) => {
    const t = (tauFold + (tauOpen - tauFold) * open) * D, y = (yawFold + (yaw - yawFold) * open) * D
    e1.set(Math.cos(y), 0, Math.sin(y)); e2.set(-Math.sin(y) * Math.sin(t), Math.cos(t), Math.cos(y) * Math.sin(t)); n.copy(e1).cross(e2)
    inner.matrix.makeBasis(e1, e2, n).setPosition(...pivot)
    inner.matrixWorldNeedsUpdate = true
    blades.forEach((b, i) => {
      const o = opens ? opens[i] : open
      b.rotation.z = (phiFold + (phis[i] - phiFold) * o + (1 - o) * (i - mid) * 1.2) * D
      b.scale.x = reach ? reach[i] : 1
    })
  }
  if (side < 0) { const m = new THREE.Group(); m.scale.x = -1; m.add(grp); m.userData.pose = pose; return m }
  grp.userData.pose = pose
  return grp
}
