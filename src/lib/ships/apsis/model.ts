// @ts-nocheck
/**
 * model.ts - APSIS as it was designed (onosendai/hovercraft-2026-12-31/new-entrants-r2, r2.js perigee(); the owner's
 * pick of 2027-01-01 with THE PASS tail lights, renamed APSIS), kept as it was drawn so the craft in the game is the
 * craft he approved: a slim neck flaring into a crescent prow with both horns hooked down at the track, a tall round
 * cab, two great haunches with a fin on each, the underside carved out like an umbrella, the Well Core under it (the
 * rear deck is plain: a flush panel seam and two pairs of fine vent slits; owner, 2027-01-01: no emblem and nothing
 * that spins there). Gibsonite magenta, only on edges. Not typed, as the study was written;
 * body.ts is what the game calls.
 *
 * What the game adds, as parts that move or light on their own (body.ts drives them): the two airbrake flaps and their
 * struts, the speed as one smooth fill of light along the neck's edges (undertow/field.ts speedMaterial), the prow's
 * crescent edge, the violet light in the hollow, the tail light as a glowing decal, the dash's picture. The ripples pressed into the track are field.ts.
 *
 * The first half of this file is the round's shared hull tools (a faceted hull with a carved belly, tail decals, the
 * dash, the airbrake flap, the cab seen from the seat), which NOCTURNE's model uses too (nocturne/model.ts).
 *
 * Craft space: nose -Z, up +Y, right +X, the track surface y = 0, a unit a gibson at scale 1.
 */
import { makeLivery } from '../hornet/livery'
import { THREE, D, Build, prism, slab, rod, tube, box, wear, put, mir, crease, flat, curve, planar, card } from '../hornet/kit'

export { THREE, D, Build, prism, slab, rod, tube, box, put, mir, planar }

export const VIOLET = '#9e4dff'
const WHITE = '#aeb4bf', INK = '#08080a'

// ================================================================ the round's shared tools
/** The materials: real shiny black, chrome, the accent's lights, the core's violet. `lite`: the simple metal, no clear coat. */
export function hoverMats(env, col, lite = false) {
  const rc = new THREE.Color(col.main)
  const luma = Math.max(0.2, 0.3 * rc.r + 0.59 * rc.g + 0.11 * rc.b), gk = Math.min(3, Math.max(1.5, 1.2 / luma)) / 1.5
  const P = (o) => {
    if (!lite) return new THREE.MeshPhysicalMaterial({ envMap: env, ...o })
    const { clearcoat, clearcoatRoughness, ...rest } = o
    return new THREE.MeshStandardMaterial({ envMap: env, ...rest })
  }
  const hot = (c, k, o = {}) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false, side: THREE.DoubleSide, ...o })
  return {
    env, mk: P, hot,
    paint: (livery, seams) => P({ map: livery, emissiveMap: seams ?? null, emissive: seams ? new THREE.Color(1, 1, 1) : new THREE.Color(0, 0, 0), emissiveIntensity: 1.8, metalness: 0.72, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.25 }),
    black: P({ color: '#0d0d10', metalness: 1, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.3 }),
    dark: P({ color: '#17181c', metalness: 0.9, roughness: 0.5, envMapIntensity: 0.9 }),
    steel: P({ color: '#c9d0da', metalness: 1, roughness: 0.2, envMapIntensity: 1.3 }),
    chrome: P({ color: '#b9bfc9', metalness: 1, roughness: 0.06, envMapIntensity: 1.5 }),
    accent: P({ color: rc, metalness: 0.85, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.1, emissive: rc, emissiveIntensity: 0.22 }),
    glass: P({ color: '#06080c', metalness: 1, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.0, transparent: true, opacity: 0.93, side: THREE.DoubleSide, depthWrite: false }),
    gem: P({ color: '#3a1670', emissive: new THREE.Color(VIOLET), emissiveIntensity: 1.5, metalness: 0.3, roughness: 0.08, envMapIntensity: 1.6, flatShading: true, side: THREE.DoubleSide }),
    /** The carved ceiling of the hollow: dark, and lit by the core from inside (body.ts sets how much). */
    under: P({ color: '#14151b', metalness: 0.45, roughness: 0.5, envMapIntensity: 0.8, side: THREE.DoubleSide, emissive: new THREE.Color(VIOLET), emissiveIntensity: 0.5 }),
    rim: P({ color: '#0d0d10', metalness: 1, roughness: 0.14, clearcoat: 1, envMapIntensity: 1.3, side: THREE.DoubleSide }),
    glow: hot(rc, 1.5 * gk), glowSoft: hot(rc, 0.9 * gk),
    violet: hot(VIOLET, 2.0), violetDim: hot(VIOLET, 0.7), lane: hot(VIOLET, 1.0),
  }
}

export const Qd = (T, a, b, c, d) => T.push([a, b, c], [a, c, d])
export const lerp3 = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]
/** Flat-shaded geometry from triangles; each face is turned to look away from center(m) (or toward it). */
export function facets(tris, center, inward = false) {
  const pos = []
  for (const [a, b, c] of tris) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    if (nx * nx + ny * ny + nz * nz < 1e-14) continue
    const m = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], o = center ? center(m) : null
    let fl = false
    if (o) fl = (nx * (m[0] - o[0]) + ny * (m[1] - o[1]) + nz * (m[2] - o[2]) < 0) !== inward
    fl ? pos.push(...a, ...c, ...b) : pos.push(...a, ...b, ...c)
  }
  if (!pos.length) pos.push(0, 0, 0, 0, 0, 0, 0, 0, 0)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return flat(g)
}
/**
 * A faceted hull with a carved belly. Stations [z, [[x, y, dz?] ...]] run from the crest (x = 0) out and down to the skirt lip (the last point).
 * The top is hard-chined between the points; the underside is a shallow arch (`rise` above the lip line), so the body between is solid: heft, with a hollow under it.
 */
export function shell(st, o = {}) {
  const { t = 0.12, rise = 0.45, sub = 4, M = 8, yc = 0.2, tmin = 0.12, inner = true } = o
  const K = st[0][1].length, zs = st.map((s) => s[0]), za = o.za ?? zs[0], zb = o.zb ?? zs[zs.length - 1]
  const f = Array.from({ length: K }, (_, k) => [0, 1, 2].map((c) => curve(zs, st.map((s) => s[1][k][c] ?? 0))))
  let Z = []; for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < sub; j++) Z.push(zs[i] + ((zs[i + 1] - zs[i]) * j) / sub)
  Z.push(zs[zs.length - 1]); Z = [za, ...Z.filter((z) => z > za + 0.02 && z < zb - 0.02), zb]
  const sec = (z) => f.map(([fx, fy, fz]) => [Math.max(0, fx(z)), fy(z), z + fz(z)])
  /** A point on the outer skin: z, a chine index (fractions run between chines; negative is the left side), lifted off the skin along its normal. */
  const at = (z, kf, lift = 0) => {
    const s = kf < 0 ? -1 : 1, P = sec(z), a = Math.abs(kf), k = Math.min(K - 2, Math.floor(a)), u = a - k, p = lerp3(P[k], P[k + 1], u)
    const dx = P[k + 1][0] - P[k][0], dy = P[k + 1][1] - P[k][1], l = Math.hypot(dx, dy) || 1
    return [(p[0] + (-dy / l) * lift) * s, p[1] + (dx / l) * lift, p[2]]
  }
  const ceilRow = (z) => {
    const P = sec(z), lip = P[K - 1], xi = Math.max(0.001, lip[0] - t), top = P.slice(0, K - 1), r = typeof rise === 'function' ? rise(z) : rise
    const oy = (x) => { let k = 0; while (k < top.length - 2 && x > top[k + 1][0]) k++; const a = top[k], c = top[k + 1], u = c[0] - a[0] > 1e-6 ? Math.min(1, Math.max(0, (x - a[0]) / (c[0] - a[0]))) : 1; return [a[1] + (c[1] - a[1]) * u, a[2] + (c[2] - a[2]) * u] }
    return Array.from({ length: M }, (_, j) => { const u = j / (M - 1), x = xi * u, [y, zz] = oy(x); return j === M - 1 ? [xi, lip[1], lip[2]] : [x, Math.max(lip[1] + 0.012, Math.min(y - tmin, lip[1] + r * (1 - u * u))), zz] })
  }
  /** A point on the carved ceiling: u = -1..1 across (0 the middle), dropped by off. */
  const ceil = (z, u, off = 0) => { const R = ceilRow(z), a = Math.min(0.9999, Math.abs(u)) * (M - 1), k = Math.floor(a), p = lerp3(R[k], R[k + 1], a - k); return [p[0] * (u < 0 ? -1 : 1), p[1] - off, p[2]] }
  const full = (R) => [...R.slice(1).reverse().map(([x, y, z]) => [-x, y, z]), ...R]
  const O = Z.map((z) => full(sec(z))), I = Z.map((z) => full(ceilRow(z)))
  const To = [], Ti = [], Tr = []
  for (let i = 0; i < Z.length - 1; i++) {
    for (let j = 0; j < O[i].length - 1; j++) Qd(To, O[i][j], O[i + 1][j], O[i + 1][j + 1], O[i][j + 1])
    if (inner) {
      for (let j = 0; j < I[i].length - 1; j++) Qd(Ti, I[i][j], I[i][j + 1], I[i + 1][j + 1], I[i + 1][j])
      const n = O[i].length - 1, q = I[i].length - 1
      Qd(Tr, O[i][n], O[i + 1][n], I[i + 1][q], I[i][q]); Qd(Tr, O[i][0], O[i + 1][0], I[i + 1][0], I[i][0])
    }
  }
  const cap = (i) => {
    const ring = [...O[i], ...I[i].slice().reverse()], T = []
    try { for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring.map(([x, y]) => new THREE.Vector2(x, y)), [])) T.push([ring[a], ring[b], ring[c]]) } catch { /* a pointed end has no cap */ }
    return facets(T)
  }
  const span = (a0, b0, n) => Array.from({ length: n + 1 }, (_, i) => a0 + ((b0 - a0) * i) / n)
  const zr = (a0, b0) => [Math.max(za, a0), ...Z.filter((z) => z > a0 + 0.02 && z < b0 - 0.02), Math.min(zb, b0)]
  const strip = (fn, ua, ub, a0, b0, n = 4, cen = null) => { const T = [], us = span(ua, ub, n), L = zr(a0, b0); for (let i = 0; i < L.length - 1; i++) for (let j = 0; j < n; j++) Qd(T, fn(L[i], us[j]), fn(L[i + 1], us[j]), fn(L[i + 1], us[j + 1]), fn(L[i], us[j + 1])); return facets(T, cen) }
  return {
    Z, sec, at, ceil, K,
    outer: crease(facets(To, (m) => [0, yc, m[2]]), o.sm ?? 24), inner: inner ? facets(Ti) : null, rim: inner ? facets(Tr) : null, capA: inner ? cap(0) : null, capB: inner ? cap(Z.length - 1) : null,
    /** The line of a chine, nose to tail. */
    rail: (kf, lift = 0.012, a0 = za, b0 = zb) => zr(a0, b0).map((z) => at(z, kf, lift)),
    /** A strip of the ceiling (the antigravity lanes), u across. */
    band: (ua, ub, a0, b0, off = 0.02) => strip((z, u) => ceil(z, u, off), ua, ub, a0, b0),
    /** A plate that follows the outer skin between two chine positions, held `lift` off it. */
    plate: (ka, kb, a0, b0, lift = 0.01) => strip((z, k) => at(z, k, lift), ka, kb, a0, b0, 3, (m) => [0, yc, m[2]]),
    /** A rib across the ceiling. */
    rib: (z, ua = -0.9, ub = 0.9, off = 0.03, n = 14) => span(ua, ub, n).map((u) => ceil(z, u, off)),
    /** A flat patch on the skin from [z, chine] corners (a fan from the first). */
    patch: (pts, lift = 0.012) => { const P = pts.map(([z, k]) => at(z, k, lift)), T = []; for (let i = 1; i < P.length - 1; i++) T.push([P[0], P[i], P[i + 1]]); return facets(T) },
  }
}
export const fin = (prof, y0, th, cant, x, s) => put(prism(prof.map(([z, y]) => [z, y - y0]), -th / 2, th / 2, 0.015), { x: s * x, y: y0, rz: -s * cant * D })

// ---- tail lights are DECALS: flat lit linework painted on the rear panel (mapped straight on, so it follows its facets)
export const tailUV = (g, S) => planar(g, (x) => (x + S.xw) / (2 * S.xw), (x, y) => y / S.yh)
const tails = new Map()
/** The tail decal's picture, drawn once a craft and kept (every build of it wears the same one). */
export function tailTex(key, S, draw) {
  let tex = tails.get(key)
  if (!tex) {
    tex = card(2048, 1024, (x, w, h) => { x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.setTransform(w / (2 * S.xw), 0, 0, -h / S.yh, w / 2, h); draw(x) })
    tex.userData.kept = true; tails.set(key, tex)
  }
  return tex
}
export const tailMat = (m, tex) => m.mk({ color: '#0a0a0d', metalness: 1, roughness: 0.14, clearcoat: 1, emissiveMap: tex, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 2.6, side: THREE.DoubleSide })
/** A neon stroke: a soft halo, a body of color, a white-hot core. Drawn on both sides of the craft. */
export function neon(x, pts, color, lw = 0.04, closed = false) {
  for (const s of [1, -1]) for (const [c, w, a] of [[color, lw * 3.4, 0.22], [color, lw * 1.7, 0.95], ['#ffffff', lw * 0.6, 1]]) {
    x.beginPath(); pts.forEach(([px, py], i) => (i ? x.lineTo(px * s, py) : x.moveTo(px * s, py))); if (closed) x.closePath()
    x.strokeStyle = c; x.globalAlpha = a; x.lineWidth = w; x.lineJoin = 'miter'; x.lineCap = 'butt'; x.stroke()
  }
  x.globalAlpha = 1
}
export const arc = (cx, cy, rx, ry, a0, a1, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const a = (a0 + ((a1 - a0) * i) / n) * D; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] })

// ---- the livery: race and engineering marks, painted in (black on black but for the name and the numbers)
const cut = (p, pts, lw = 0.014) => { p.line(pts, '#000', lw); p.line(pts.map(([a, b]) => [a + lw * 0.8, b + lw * 0.5]), 'rgba(190,200,215,0.45)', lw * 0.3) }
const aft = (p, a, b, fn) => { p.ctx.save(); p.ctx.transform(0, 1, 1, 0, a, b); fn(); p.ctx.restore() }
function livery(S, A, L) {
  const paint = (p, view) => {
    p.fill('#0a0a0c')
    if (view === 'side') {
      for (const z of L.cuts) cut(p, [[z, 0], [z + 0.5, S.yh]])
      p.text(L.name, L.nameAt[0], L.nameAt[1], L.nameSize, WHITE, { track: 6 })
      p.text('ONOSENDAI RACING DIVISION', L.nameAt[0], L.nameAt[1] - L.nameSize * 0.85, L.nameSize * 0.24, A, { weight: 400, track: 4 })
      p.text('256', L.numAt[0], L.numAt[1], L.numSize, A)
      p.text('G/S MAX', L.numAt[0], L.numAt[1] - L.numSize * 0.7, L.numSize * 0.16, WHITE, { weight: 400, track: 3 })
      for (const [z, y, w] of L.ticks ?? []) p.ticks(z, y, w, 0.07, WHITE, 7)
      for (const [z, y, r] of L.tris ?? []) p.tri(z, y, r, A, 0, 0.012)
    } else {
      for (const z of L.cuts) cut(p, [[z, -S.xw], [z + 0.3, 0], [z, S.xw]])
      for (const [pts, c] of L.topPolys ?? []) { p.poly(pts, c ?? A); p.poly(pts.map(([z, x]) => [z, -x]), c ?? A) }
      for (const [z, x] of L.topNum ?? []) aft(p, z, x, () => p.text('256', 0, 0, L.topNumSize ?? 0.5, A))
    }
  }
  const seams = (p, view) => {
    p.fill('#000')
    const C = L.seamColor ?? A
    if (view === 'side') for (const l of L.seamSide ?? []) p.line(l, C, 0.022)
    else for (const l of L.seamTop ?? []) { p.line(l, C, 0.026); p.line(l.map(([z, x]) => [z, -x]), C, 0.026) }
  }
  return { paint: makeLivery(S, paint), seams: makeLivery(S, seams) }
}
const liveries = new Map()
/** A craft's livery (its two pictures), drawn once and kept. */
export function liveryOf(S, accent, L) {
  let lv = liveries.get(L.name)
  if (!lv) { lv = livery(S, accent, L); lv.paint.tex.userData.kept = true; lv.seams.tex.userData.kept = true; liveries.set(L.name, lv) }
  return lv
}

// ---- lights that are driven
/** A ribbon of the speed's light lying along the skin: a(z) and b(z) its two edges, zs from the cab's end to the nose's; uv.x from u0 to u1 along it (undertow/field.ts speedMaterial). */
export function ribbon(zs, a, b, u0 = 0, u1 = 1) {
  const pos = [], uv = [], n = zs.length - 1
  for (let i = 0; i < n; i++) {
    const t0 = u0 + ((u1 - u0) * i) / n, t1 = u0 + ((u1 - u0) * (i + 1)) / n
    pos.push(...a(zs[i]), ...b(zs[i]), ...b(zs[i + 1]), ...a(zs[i]), ...b(zs[i + 1]), ...a(zs[i + 1]))
    uv.push(t0, 0, t0, 1, t1, 1, t0, 0, t1, 1, t1, 0)
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g
}
/** A flat strip of the speed's light: a0, a1 its near end, b1, b0 its far end. */
export const strip = (a0, a1, b1, b0, u0 = 0, u1 = 1) => ribbon([0, 1], (t) => (t ? b0 : a0), (t) => (t ? b1 : a1), u0, u1)
export const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n)

/**
 * An airbrake: a plate hinged at its front edge, a part of its own. `plan` [x, z] from the hinge back, `at` the hinge,
 * `cant` its lean about z (degrees), s the side. Built: { holder (set in place), flap (turns about x), strut }.
 * `under` and `edge` are its underside's and its lit edge's materials.
 */
export function airbrake(m, plan, at, cant, s, under, edge, deg0) {
  const f = (g) => (s > 0 ? g : mir(g))
  const holder = new THREE.Group(), flap = new THREE.Group()
  holder.position.set(at[0] * s, at[1], at[2]); holder.rotation.z = s * cant * D
  const fm = (g, mat, name) => { const mesh = new THREE.Mesh(f(g), mat); mesh.name = name; flap.add(mesh) }
  fm(slab(plan, 0, 0.045, 0.012), m.black, 'flap')
  fm(slab(plan.map(([x, z]) => [x * 0.92, 0.05 + z * 0.93]), -0.014, 0, 0.004), under, 'flapUnder')
  // a lit line round its trailing edges: the airbrake reads from behind
  const back = plan.slice(1).map(([x, z]) => [x, 0.055, z])
  for (let i = 0; i < back.length - 1; i++) fm(rod(back[i], back[i + 1], 0.011, 6), edge, 'flapEdge')
  flap.rotation.x = -deg0 * D
  holder.add(flap)
  // a strut: a unit long up its own y from its foot in the bay; body.ts turns and stretches it to the flap
  const zt = Math.max(...plan.map((p) => p[1])) * 0.62
  const g = new THREE.CylinderGeometry(0.02, 0.02, 1, 8); g.translate(0, 0.5, 0)
  const strut = new THREE.Mesh(flat(g), m.chrome); strut.name = 'strut'; strut.position.set(0, -0.03, zt * 1.12); strut.userData.reach = zt; strut.userData.foot = [-0.03, zt * 1.12]
  holder.add(strut)
  return { holder, flap, strut }
}
/** The same plate lying folded, as plain geometry (the light craft's). */
export const airbrakeFlat = (plan, at, cant, s, deg0) => put(put(slab(plan, 0, 0.045, 0.012), { rx: -deg0 * D }), { x: at[0] * s, y: at[1], z: at[2], sx: s, rz: s * cant * D })

/** The lip's sparks at one side's rear edge: a few thin shards thrown back and up, shown only while it scrapes. */
export function sparksAt(x, y, z) {
  const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }
  return [-1, 1].map((s) => {
    const pos = []
    for (let i = 0; i < 9; i++) { const a = 0.25 + i * 0.14, l = 0.5 + ((i * 7) % 5) * 0.22, w = 0.012; pos.push(0, 0, 0, s * 0.1 * i * 0.3, Math.sin(a) * l, Math.cos(a) * l, w, Math.sin(a) * l * 0.5, Math.cos(a) * l * 0.5 + w) }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    const sp = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a0').multiplyScalar(1.6), ...add }))
    sp.position.set(x * s, y, z); sp.visible = false; sp.name = 'sparks'; sp.renderOrder = 3
    return sp
  })
}

// ---- the dash: a low binnacle in front of the pilot, its picture drawn by the craft
/** A pen in the dash's own units (x across, y up), for a craft's dash picture. */
export function dashPen(c, S) {
  const { X0, X1, Y1 } = S, K = c.width / (X1 - X0)
  const x = c.getContext('2d'), U = () => x.setTransform(K, 0, 0, -K, -X0 * K, Y1 * K)
  U(); x.lineJoin = 'miter'
  const path = (pts, close = true) => { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); if (close) x.closePath() }
  return {
    x,
    poly: (pts, fill, stroke, lw = 0.003, al = 1) => { path(pts); x.globalAlpha = al; if (fill) { x.fillStyle = fill; x.fill() } if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw; x.stroke() } x.globalAlpha = 1 },
    line: (pts, color, lw = 0.003, al = 1) => { path(pts, false); x.globalAlpha = al; x.strokeStyle = color; x.lineWidth = lw; x.stroke(); x.globalAlpha = 1 },
    oval: (cx, cy, rx, ry, a0, a1, color, lw, al = 1) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, a0, a1); x.globalAlpha = al; x.strokeStyle = color; x.lineWidth = lw; x.stroke(); x.globalAlpha = 1 },
    dot: (cx, cy, r, color, al = 1) => { x.beginPath(); x.arc(cx, cy, r, 0, 7); x.globalAlpha = al; x.fillStyle = color; x.fill(); x.globalAlpha = 1 },
    rect: (a, b, w, h, color, al = 1) => { x.globalAlpha = al; x.fillStyle = color; x.fillRect(a, b, w, h); x.globalAlpha = 1 },
  }
}
/** The dash in the craft: S { phi, at, X0, X1, Y0, Y1, brow }, `art(canvas, brake)` its picture, `lipKey` the brow's lit line. */
export function dashOf(b, S, art, lipKey) {
  const { phi, at, X0, X1, Y0, Y1, brow } = S
  const place = (g) => put(g, { rx: -phi, y: at[1], z: at[2] })
  const outline = [...brow, [X1, Y0], [X0, Y0]], shape = new THREE.Shape(outline.map(([a, c]) => new THREE.Vector2(a, c)))
  const face = flat(new THREE.ShapeGeometry(shape)), p = face.getAttribute('position'), uv = face.getAttribute('uv')
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - X0) / (X1 - X0), (p.getY(i) - Y0) / (Y1 - Y0))
  const c = document.createElement('canvas'); c.width = 1200; c.height = Math.round((1200 * (Y1 - Y0)) / (X1 - X0))
  art(c, [0, 0])
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8
  // Its own light: the picture as it is drawn, whatever lights the scene.
  b.mat('dash', new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide }))
  b.add('dash', place(face))
  const lip = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false }); lip.translate(0, 0, -0.031); b.add('black', place(lip))
  const body = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }); body.translate(0, 0, -0.151); body.scale(1, 0.985, 1); b.add('dark', place(body))
  for (let i = 0; i < brow.length - 1; i++) b.add(lipKey, place(rod([brow[i][0], brow[i][1] + 0.001, 0.002], [brow[i + 1][0], brow[i + 1][1] + 0.001, 0.002], 0.0018, 6)))
  return { canvas: c, tex }
}
/** Where the dash's brow (its highest edge) is in the craft: [y, z]. */
export const browAt = (S) => { const top = Math.max(...S.brow.map((q) => q[1])); return [S.at[1] + top * Math.cos(S.phi), S.at[2] - top * Math.sin(S.phi)] }

// ---- the cab from the seat (after the Cyber Hornet's visor, hornet/visor.ts, the owner's model for a first person view):
// you sit inside the canopy's own shape, seen from within as glass (dark behind and over the pilot, clear ahead), a
// faceted black coaming on the glass's foot with one fine inlaid line and claws gripping the glass, and the craft's own
// frame over the head. Nothing of it crosses the road ahead.
/** A bar of section `sec` ([[up, side]...]) swept along a path, flat faced; `upAt(0..1)` its up, `k(0..1)` its size along the way (0: a point). */
export function sweep(path, sec, upAt, k = () => 1) {
  const P = path.map((p) => new THREE.Vector3(...p)), n = P.length, rings = []
  for (let i = 0; i < n; i++) {
    const T = P[Math.min(n - 1, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize(), u = new THREE.Vector3(...upAt(i / (n - 1)))
    const N = u.sub(T.clone().multiplyScalar(u.dot(T))); if (N.lengthSq() < 1e-10) N.set(0, 1, 0); N.normalize()
    const B = T.clone().cross(N), s = Math.max(0.0005, k(i / (n - 1)))
    rings.push(sec.map(([a, c]) => P[i].clone().add(N.clone().multiplyScalar(a * s)).add(B.clone().multiplyScalar(c * s))))
  }
  const pos = [], m = sec.length, tri = (a, c, e) => pos.push(a.x, a.y, a.z, c.x, c.y, c.z, e.x, e.y, e.z)
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < m; j++) { const a = rings[i][j], c = rings[i][(j + 1) % m], e = rings[i + 1][(j + 1) % m], f = rings[i + 1][j]; tri(a, c, e); tri(a, e, f) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  return crease(g, 20)
}
const taper = (a, c = a) => (t) => Math.min(1, t / a, (1 - t) / c)
/**
 * The canopy's glass from inside: a tint that deepens toward its foot and behind the pilot and is all but gone ahead
 * (the road is seen through clear glass), a bright edge where it turns away from the eye, one strip of the studio's
 * light over the shoulder, a fine etched line above the coaming. One draw, premultiplied (as the Hornet's).
 * uv.y: 0 at the glass's foot to 1 at its crest. Shader safety: no pow, no normalize, every divisor held off zero.
 */
export function cabGlass(o) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { edge: { value: new THREE.Color(o.edge) }, tint: { value: new THREE.Color(o.tint) }, uEyeZ: { value: o.eyeZ }, base: { value: o.base ?? 0.09 }, rim: { value: o.rim ?? 0.6 }, dark: { value: o.dark ?? 0.52 }, fade: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vP;
      void main() { vUv = uv; vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 edge; uniform vec3 tint; uniform float uEyeZ, base, rim, dark, fade;
      varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vP;
      void main() {
        float nv = abs(dot(vN, vV)) / (max(length(vN), 1e-4) * max(length(vV), 1e-4));
        float f = clamp(1.0 - nv, 0.0, 1.0), f2 = f * f, fr = f2 * f2 * f;
        float deep = 1.0 - smoothstep(0.0, 0.4, vUv.y), d2 = deep * deep;
        // dark behind and over the pilot, clearing toward the front: the road ahead through clear glass
        float aft = smoothstep(uEyeZ - 1.2, uEyeZ + 0.5, vP.z);
        float dl = vUv.y - 0.12, line = exp(-min(dl * dl * 30000.0, 40.0));
        float ds = vUv.y - 0.6, strip = exp(-min(ds * ds * 700.0, 40.0)) * smoothstep(uEyeZ - 0.3, uEyeZ + 0.5, vP.z) * (1.0 - smoothstep(uEyeZ + 1.2, uEyeZ + 2.2, vP.z));
        float a = mix(base, rim, d2) + fr * 0.1 + line * 0.05;
        a = mix(a * 0.1, max(a, dark), aft);
        vec3 cold = vec3(0.62, 0.8, 1.0);
        vec3 add = mix(cold, edge, 0.3) * (fr * 0.3) + edge * (d2 * d2 * d2 * 0.16) + cold * (strip * 0.09 * (1.0 + fr)) + mix(cold, edge, 0.5) * (line * 0.22);
        add *= mix(0.1, 1.0, aft);
        gl_FragColor = vec4(tint * a + add, clamp(a, 0.0, 0.95)) * fade;
      }`,
  })
}
/**
 * The cab from the seat: `can` the canopy's own shell (its lip the chine `can.K - 1`), between z0 and z1.
 * o: { eyeZ, edge, tint, inlay (a material key), frame(b, on) the craft's own frame over the head, `on(z, u, lift)` a
 * point on the glass's inside (u: -1 the left foot, 0 the crest, 1 the right foot) }.
 */
export function seatCab(b, can, z0, z1, o) {
  const F = can.K - 1, on = (z, u, lift = 0.012) => can.at(Math.min(z1, Math.max(z0, z)), u * F, -lift)
  // the glass: the canopy itself, smooth, its foot on the sills
  const N = 18, M = 12, pos = [], uv = [], idx = []
  for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) { const u = (j / M) * 2 - 1; pos.push(...on(z0 + ((z1 - z0) * i) / N, u, 0)); uv.push(i / N, 1 - Math.abs(u)) }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, c = a + M + 1; idx.push(a, c, c + 1, a, c + 1, a + 1) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals()
  b.mat('seatGlass', cabGlass(o)); b.add('seatGlass', g.toNonIndexed())
  // the coaming on the glass's foot, pointed at both ends; the color as one fine line on its inner face; claws up the glass
  const zs = span(z0 + 0.12, z1 - 0.12, 24)
  for (const s of [1, -1]) {
    const foot = zs.map((z) => on(z, s, 0.006)), upAt = (q) => { const z = zs[Math.round(q * 24)], a = on(z, s, 0.006), c = on(z, s * 0.86, 0.006); return [c[0] - a[0], c[1] - a[1], 0] }
    b.add('black', sweep(foot, [[0.062, 0], [0.024, 0.026], [-0.024, 0.018], [-0.024, -0.018], [0.024, -0.026]], upAt, taper(0.07, 0.06)))
    b.add(o.inlay, sweep(zs.map((z) => on(z, s * 0.955, 0.03)), [[0.008, 0], [-0.004, 0.007], [-0.004, -0.007]], upAt, taper(0.09, 0.07)))
    for (let i = 4; i < 22; i += 3) b.add('steel', rod(on(zs[i], s * 0.975, 0.02), on(zs[i] - 0.05, s * 0.87, 0.016), 0.013, 4, 0.0008))
  }
  o.frame?.(b, on)
}

// ================================================================ APSIS
/** The color slot's block: Gibsonite magenta, pinker than the core's violet, only on edges. */
export const ACCENT = '#e23bff'
/** THE ONE PLACE the craft's name is written on the hull. */
export const HULL_NAME = 'APSIS'
/** The speed light's three states: unlit, lit, and at the top speed. */
export const LAMP = { off: [ACCENT, 0.13], on: [ACCENT, 1.15], max: ['#ffdcff', 2.3] }
/**
 * The body stands this far up in craft space: the horns' tips (the hull's lowest edge, 0.12 in the study's own units)
 * at 0.45 over the track at rest, the belly's lip at about 0.85.
 */
export const LIFT = 0.33
/** The hull's lowest edge in its own units (the horns' tips), and the belly's lip under the haunches. */
export const LOW = 0.12
export const LIP = 0.5
/** The hinge of an airbrake (the right one), its lean, and a flap's angle, degrees, folded to out. */
export const HINGE = [1.75, 1.6, 1.3]
export const FLAP_CANT = 8
export const FLAP_DEG = [3, 56]
/** Where the core's other face is, under the hull: the ripples are pressed into the track under it. */
export const CORE_Z = 2.6
/** The study's seat. */
export const EYE = [0, 2.94, 1.3]
const SPEC = { z0: -8.8, z1: 7.4, yh: 3.4, xw: 3.8 }
const ST = [
  [-7.0, [[0, 0.6, 0.6], [0.45, 0.54, 0.42], [0.9, 0.44, -0.2], [1.3, 0.36, -0.9], [1.64, 0.22, -1.7], [1.6, 0.12, -1.7]]],
  [-5.6, [[0, 1.0, 0.2], [0.45, 0.93, 0.1], [0.85, 0.78, 0], [1.2, 0.7, -0.3], [1.5, 0.52, -0.5], [1.4, 0.3, -0.5]]],
  [-4.0, [[0, 1.36], [0.4, 1.27], [0.7, 1.08], [0.9, 0.98], [1.05, 0.8], [0.92, 0.46]]],
  [-2.0, [[0, 1.76], [0.5, 1.64], [0.85, 1.36], [1.1, 1.26], [1.3, 1.0], [1.12, 0.54]]],
  [0.2, [[0, 2.14], [0.65, 1.98], [1.1, 1.5], [1.6, 1.5], [2.0, 1.16], [1.82, 0.56]]],
  [2.2, [[0, 2.3], [0.75, 2.14], [1.3, 1.46], [2.2, 1.7], [2.9, 1.2], [2.76, 0.5]]],
  [4.2, [[0, 2.16], [0.75, 2.1], [1.4, 1.36], [2.55, 1.78], [3.4, 1.14], [3.28, 0.42]]],
  [5.6, [[0, 1.9], [0.7, 1.86], [1.35, 1.22], [2.6, 1.56], [3.3, 1.0], [3.2, 0.46]]],
  [6.4, [[0, 1.56, -0.3], [0.6, 1.52, -0.3], [1.2, 1.08, 0], [2.5, 1.3, 0.5], [3.0, 0.9, 0.7], [2.92, 0.56, 0.7]]],
]
const CAN = [[-1.4, [[0, 1.9], [0.1, 1.88], [0.2, 1.84], [0.3, 1.8]]], [0.0, [[0, 2.62], [0.3, 2.54], [0.52, 2.3], [0.62, 2.0]]], [1.3, [[0, 3.36], [0.36, 3.24], [0.62, 2.74], [0.72, 2.1]]], [2.6, [[0, 3.3], [0.34, 3.18], [0.6, 2.7], [0.72, 2.14]]], [3.9, [[0, 2.3], [0.2, 2.27], [0.4, 2.2], [0.6, 2.12]]]]
const BRAKE_PLAN = [[-0.5, 0], [0.5, 0], [0.5, 0.75], [0, 1.1], [-0.45, 0.7]]
const LIVERY = {
  name: HULL_NAME, nameAt: [0.9, 0.86], nameSize: 0.22, numAt: [6.0, 2.42], numSize: 0.28, cuts: [-3.0, -0.6, 3.4],
  ticks: [[3.4, 0.7, 0.8]], tris: [[-1.4, 0.8, 0.08]], seamSide: [[[-6.6, 0.42], [-4.0, 0.66], [-1.2, 0.8]]],
  topNum: [[4.0, 2.5], [4.0, -2.5]], topNumSize: 0.34, topPolys: [[[[1.0, 1.75], [3.0, 2.35], [3.0, 2.5], [1.0, 1.9]]]], seamTop: [[[-6.6, 0.5], [-3.6, 0.42], [-1.0, 0.6]]],
}

// ---- the dash: THE ORBIT. The core in its ring in the middle with the bead at its low point, an airbrake each side as three nested arcs
// (kept well inside the dash's own outline, their ends fading out: owner, 2027-01-01, "the outer swoop seems to go off the edge").
export const DASH = { phi: 40 * D, at: [0, 2.5, 0.68], X0: -0.6, X1: 0.6, Y0: -0.11, Y1: 0.13, brow: span(-0.6, 0.6, 12).map((x) => [x, 0.1 * (1 - (x / 0.6) ** 2)]) }
const GRAY = 'rgba(190,196,206,', VIO = '#b47aff', HOT = '#ffe9ff'
/** The airbrake arcs' middle on the dash, under the core's: the outermost arc's end stays 0.02 under the brow's line. */
const ARC_Y = -0.006
/** The dash's picture (no speed on it: the screen's display has the number), drawn onto `c` again whenever an airbrake on it changes. */
export function dashArt(c, brake, height = -1) {
  const S = DASH, p = dashPen(c, S), A = ACCENT
  p.rect(S.X0, S.Y0, S.X1 - S.X0, S.Y1 - S.Y0, '#050608')
  p.line(S.brow, GRAY + '0.5)', 0.008); p.line(S.brow.map(([a, b]) => [a, b - 0.009]), A, 0.002, 0.55)
  // one long shallow orbit under everything
  p.oval(0, 0.19, 0.62, 0.26, 0.12 * Math.PI, 0.88 * Math.PI, A, 0.0016, 0.45)
  // the core: its chrome ring, the violet ring inside, the gem, the bead at the low point
  p.oval(0, 0.012, 0.074, 0.058, 0, 7, GRAY + '1)', 0.004, 0.8)
  p.oval(0, 0.012, 0.056, 0.044, 0, 7, VIO, 0.007)
  p.poly([[0, 0.046], [0.024, 0.012], [0, -0.022], [-0.024, 0.012]], VIO)
  p.dot(0, -0.046, 0.008, HOT); p.dot(0, -0.046, 0.014, A, 0.45)
  for (let k = 0; k < 16; k++) { const a = (k * Math.PI) / 8; p.line([[Math.cos(a) * 0.088, 0.012 + Math.sin(a) * 0.07], [Math.cos(a) * 0.097, 0.012 + Math.sin(a) * 0.077]], GRAY + '1)', 0.002, 0.55) }
  // the airbrakes: three nested arcs a side, opening outward; they light from the inside out as the panel comes up
  for (const s of [1, -1]) {
    const v = brake[s > 0 ? 1 : 0] ?? 0
    for (let i = 0; i < 3; i++) {
      const on = v > 0.05 && v * 3 > i - 0.001, a0 = s > 0 ? 0.62 * Math.PI : -0.38 * Math.PI, a1 = a0 + 0.76 * Math.PI
      // each arc's ends fade to nothing, the outermost clear of the brow above it and of the marks under it
      const cy = ARC_Y, ry = 0.02 + i * 0.013, tip = ry * Math.sin(0.38 * Math.PI), c = on ? HOT : A, ink = p.x.createLinearGradient(0, cy - tip, 0, cy + tip)
      ink.addColorStop(0, c + '00'); ink.addColorStop(0.24, c); ink.addColorStop(0.76, c); ink.addColorStop(1, c + '00')
      p.oval(s * 0.41, cy, 0.07 + i * 0.05, ry, a0, a1, ink, on ? 0.007 : 0.0032, on ? 1 : 0.6)
    }
    p.line([[s * 0.135, 0.012], [s * 0.17, 0.012]], A, 0.0016, 0.5)
    // FLOAT HEIGHT (hover/technique.ts): a fine upright scale each side of the core, lit from its foot to the float set
    if (height >= 0) {
      const y0 = -0.05, y1 = 0.075, hy = y0 + (y1 - y0) * Math.min(1, Math.max(0, height))
      p.line([[s * 0.2, y0], [s * 0.2, y1]], GRAY + '1)', 0.002, 0.45)
      p.line([[s * 0.2, y0], [s * 0.2, hy]], A, 0.005, 0.95)
      p.line([[s * 0.185, hy], [s * 0.215, hy]], HOT, 0.004)
    }
    for (let k = 0; k < 5; k++) p.rect(s * (0.5 + k * 0.018) - 0.005, -0.082, 0.01, 0.005, GRAY + '1)', k < 3 ? 0.75 : 0.25)
  }
}

// ================================================================ the craft
// o.cockpit: from the seat, the cab seen from inside (seatCab), the dash in, nothing of the hollow (body.ts adds the field's part the seat sees); o.lite: the light craft, fewer small parts and nothing that moves.
// o.speed: the speed light's material (undertow/field.ts speedMaterial); left out, a dim magenta.
export function apsis(m, col, o = {}) {
  const b = new Build(m), lite = !!o.lite, seat = !!o.cockpit, S = SPEC, A = col.main
  const line = (key, pts, r = 0.016) => b.add(key, tube(pts, r, lite ? 4 : 5, 1))
  const H = shell(ST, { t: 0.14, rise: 0.5, M: lite ? 6 : 8, sub: lite ? 2 : 4 })
  b.add('paint', H.outer); b.add('rim', H.capA); b.add('tail', H.capB)
  if (!seat) { b.add('under', H.inner); b.add('rim', H.rim) }
  const flaps = [null, null], struts = [null, null], tells = [null, null], holders = []
  for (const s of [1, -1]) {
    line('glow', H.rail(4 * s, 0.014), 0.017)
    if (!lite) line('chrome', H.rail(3 * s, 0.01, 0.4, 6.3), 0.011)
    if (!seat) line('violetDim', H.rail(5 * s, 0.02), 0.014)
    // the speed: one smooth fill along each edge of the neck, from the cab to the prow
    if (lite) line('glowSoft', H.rail(1 * s, 0.012, -6.9, -0.9), 0.012)
    else b.add('speed', ribbon(span(-0.9, -6.95, 26), (z) => H.at(z, 0.74 * s, 0.014), (z) => H.at(z, 1.0 * s, 0.014)))
    // a fin stands on each haunch
    b.add('paint', fin([[3.7, 1.72], [6.3, 2.95], [6.85, 2.95], [6.3, 1.5]], 1.5, 0.09, 20, 2.55, s))
    b.add('glow', put(rod([0, 2.95 - 1.5, 6.85], [0, 0, 6.3], 0.018, 6), { x: 2.55 * s, y: 1.5, rz: -s * 20 * D }))
    // the speed again for whoever follows: the same fill climbing each fin's trailing edge, foot to tip
    if (!lite && !seat) b.add('speed', put(strip([-0.05, 0.03, 6.335], [0.05, 0.03, 6.335], [0.05, 1.42, 6.86], [-0.05, 1.42, 6.86], 2, 3), { x: 2.55 * s, y: 1.5, rz: -s * 20 * D }))
    // airbrakes: a panel on each haunch, hinged at its front edge
    const k = s > 0 ? 1 : 0
    if (lite) b.add('black', airbrakeFlat(BRAKE_PLAN, HINGE, FLAP_CANT, s, FLAP_DEG[0]))
    else {
      const ab = airbrake(m, BRAKE_PLAN, HINGE, FLAP_CANT, s, m.accent, m.glow, FLAP_DEG[0])
      flaps[k] = ab.flap; struts[k] = ab.strut; holders.push(ab.holder)
      b.add('dark', H.plate(2.12 * s, 2.86 * s, 1.34, 2.3, 0.004)); b.add('glow', rod(H.at(1.32, 2.1 * s, 0.012), H.at(1.32, 2.88 * s, 0.012), 0.012, 6))
    }
    // steel gills in the valley between the spine and each haunch
    if (!lite) for (let i = 0; i < 5; i++) b.add('steel', put(box(0.5, 0.014, 0.2), { x: 1.38 * s, y: 1.5 - i * 0.012, z: 2.6 + i * 0.36, rx: -0.5 }))
    // under the panels: a lane under each haunch and a crescent under the prow
    if (!seat) { b.add('lane', H.band(0.5 * s, 0.86 * s, 0.6, 6.0)); b.add('lane', H.band(0.3 * s, 0.9 * s, -8.3, -6.2)) }
    // from the seat the airbrakes are behind you: each horn carries a bar that lights as its airbrake comes out
    if (seat) { const tell = new THREE.Mesh(rod(H.at(-7.0, 2.3 * s, 0.03), H.at(-7.0, 3.8 * s, 0.03), 0.03, 6), m.hot(HOT, 0)); tell.name = 'tell'; tell.visible = false; tells[k] = tell }
  }
  // the prow's crescent edge: it burns brighter with the speed (body.ts)
  b.add('prow', tube([-1, -0.5, 0, 0.5, 1].map((u) => { const k = Math.abs(u) * 4, p = H.at(-7.0, u < 0 ? -k : k, 0.016); return [p[0], p[1], p[2] - 0.03] }), 0.016, 6, 6))
  b.mat('prow', m.hot(A, 1))
  b.mat('speed', o.speed ?? m.hot(LAMP.off[0], LAMP.off[1]))
  // the cab: a tall round shard of glass
  const can = shell(CAN, { inner: false, yc: 1.5, sub: lite ? 2 : 4 })
  let dash = null
  if (!seat) { b.add('glass', can.outer); for (const k of lite ? [0, 3, -3] : [0, 1, -1, 3, -3]) line('chrome', can.rail(k, 0.006), 0.011) }
  else {
    dash = dashOf(b, DASH, dashArt, 'glowSoft')
    // from the seat you are inside the cab (seatCab): its glass, its coaming with the magenta inlaid, and APSIS's own
    // frame over the head: three fine chrome hoops raked back like orbits seen edge on, and the crest's rail from the first
    b.mat('inlay', m.hot(A, 1.5))
    seatCab(b, can, CAN[0][0], CAN[CAN.length - 1][0], {
      eyeZ: EYE[2], edge: A, tint: '#130a1c', inlay: 'inlay',
      frame: (bb, on) => {
        // the first stands just ahead of the eye, overhead: seen on looking up, never over the road
        for (let i = 0; i < 3; i++) { const zc = EYE[2] - 0.15 + i * 0.7; bb.add('chrome', tube(span(-1, 1, 20).map((u) => on(zc + 0.55 * Math.abs(u) ** 1.5, u * 0.985)), 0.009 - i * 0.001, 4, 1)) }
        bb.add('chrome', tube(span(EYE[2] - 0.15, 3.8, 10).map((z) => on(z, 0)), 0.006, 4, 1))
      },
    })
  }
  // the rear deck, plain (owner, 2027-01-01: the Well Core's emblem and its running bead are gone, and nothing moves
  // here): a flush pointed panel seam in the flat of the spine and two pairs of fine vent slits inside it
  const seam = [[4.2, 0], [4.55, 0.6], [5.2, 0.6], [5.55, 0], [5.2, -0.6], [4.55, -0.6]]
  for (let i = 0; i < 6; i++) b.add('chrome', rod(H.at(...seam[i], 0.006), H.at(...seam[(i + 1) % 6], 0.006), 0.006, 4))
  for (const s of [1, -1]) for (const [ka, kb] of [[0.14, 0.2], [0.32, 0.38]]) {
    b.add('dark', H.plate(ka * s, kb * s, 4.6, 5.15, 0.004))
    if (!lite) b.add('steel', rod(H.at(4.6, kb * s, 0.007), H.at(5.15, kb * s, 0.007), 0.004, 4))
  }
  // the Well Core's face, under: its rings on the ceiling, ribs either side
  if (!seat) {
    const uy = H.ceil(CORE_Z, 0)[1]
    for (const [r, key] of [[1.0, 'violet'], [0.7, 'violetDim'], [0.4, 'violet']]) b.add(key, put(new THREE.TorusGeometry(r, 0.026, 6, lite ? 28 : 44), { x: 0, y: uy - 0.03, z: CORE_Z, rx: Math.PI / 2, sy: 1.25 }))
    b.add('gem', put(new THREE.OctahedronGeometry(0.26, 0), { x: 0, y: uy - 0.04, z: CORE_Z, sy: 0.3 }))
    if (!lite) for (const z of [-5.2, -3.6, -2.0, -0.4, 4.4, 5.6]) line('steel', H.rib(z, -0.9, 0.9), 0.02)
  }
  // the tail light, a decal. THE PASS: three nested arcs a side, opening outward, like orbits seen edge on
  b.mat('tail', tailMat(m, tailTex(HULL_NAME, S, (x) => {
    for (let i = 0; i < 3; i++) neon(x, arc(2.95, 0.86, 0.55 + i * 0.42, 0.14 + i * 0.1, 95, 265, 28), A, 0.03 - i * 0.004)
    neon(x, arc(0, 1.08, 0.5, 0.2, 200, 340, 20), A, 0.022)
  })))
  for (const g of b.parts.get('tail')) tailUV(g, S)
  const lv = liveryOf(S, A, LIVERY)
  b.mat('paint', m.paint(lv.paint.tex, lv.seams.tex))
  b.parts.set('paint', b.parts.get('paint').map((g) => wear(g, S, 0.8)))
  const body = b.done(); body.position.y = LIFT
  for (const h of holders) body.add(h)
  for (const tl2 of tells) if (tl2) body.add(tl2)
  const sparks = lite || seat ? [] : sparksAt(3.36, 0.7, 4.4)
  for (const sp of sparks) body.add(sp)
  const find = (name) => body.children.find((c) => c.name === name)
  const group = new THREE.Group(); group.add(body)
  return { group, body, flaps, struts, tells, dash, sparks, speed: find('speed')?.material ?? null, prow: find('prow').material, under: find('under')?.material ?? null, lane: find('lane')?.material ?? null, tail: find('tail').material }
}
