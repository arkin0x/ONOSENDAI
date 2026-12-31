// @ts-nocheck
/**
 * visor.ts - the Cyber Hornet's first-person cockpit, A: VISOR (owner's pick, 2026-12-31; the design study's
 * onosendai/cyber-hornet-2026-12-29/cockpit/sandbox/cockpit.js, ported). You sit inside the approved canopy: its own
 * shape seen from within as glass, dark behind and over the rider and clearing toward the front; a faceted black
 * coaming low along the shoulders with the colour as one fine inlaid line and small claws gripping the glass; clip-on
 * bars from under the cowl's lip; two blade strakes down the tank, the saddle's nose and a knee fence each side.
 * The owner's changes: no raised CYBER HORNET on the coaming (the body's own decal shows instead), and no Stinger on
 * the crown, so nothing of the cockpit stands over the HUD. The study's mirrors are left out (lamps only).
 *
 * Body space (model.ts: nose -Z, up +Y), drawn only from the saddle (body.ts, `seat`).
 */
import { THREE, D, Build, curve, prism, rod, box, put, bolt, crease, flat } from './kit'
import { TAG, hangTag, tagState } from './tagSwing'
import { BLOOM_PART, holdsBloomPart } from '../look/hudGlow'


// ---------------------------------------------------------------- the body's own surfaces (model.ts keys), to sit parts on
const TUB = [[-1.3, 1.6, 1.22, 0.3, 3], [-0.5, 1.62, 1.14, 0.34, 3.2], [0.4, 1.54, 1.1, 0.33, 3.2], [1.1, 1.5, 1.24, 0.26, 3], [1.55, 1.52, 1.34, 0.2, 3]]
const COWL = [[-2.6, 1.42, 1.37, 0.02, 2.2], [-2.3, 1.56, 1.24, 0.2, 2.6], [-1.9, 1.7, 1.14, 0.33, 3], [-1.4, 1.76, 1.16, 0.37, 3], [-0.95, 1.72, 1.24, 0.34, 3]]
const CAN = [[-2.08, 1.66, 1.56, 0.08, 2.2], [-1.65, 1.95, 1.56, 0.25, 2.3], [-0.9, 2.06, 1.56, 0.31, 2.4], [0.1, 1.97, 1.5, 0.31, 2.4], [0.95, 1.77, 1.46, 0.23, 2.3], [1.5, 1.62, 1.5, 0.08, 2.2]]
function shell(keys) {
  const zs = keys.map((k) => k[0]), f = [1, 2, 3, 4].map((c) => curve(zs, keys.map((k) => k[c])))
  const z0 = zs[0], z1 = zs[zs.length - 1]
  const at = (z) => { const top = f[0](z), bot = f[1](z), w = f[2](z), n = f[3](z); return { top, bot, w, n, ym: (top + bot) / 2 } }
  return {
    z0, z1,
    pt(z, t) { const s = at(z), sn = Math.sin(t), cs = Math.cos(t), cy = Math.sign(cs) * Math.pow(Math.abs(cs), 2 / s.n); return [s.w * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / s.n), cs >= 0 ? s.ym + (s.top - s.ym) * cy : s.ym + (s.ym - s.bot) * cy, z] },
    top(x, z) { if (z < z0 || z > z1) return -9; const s = at(z), q = Math.abs(x) / s.w; if (q >= 1) return -9; return s.ym + (s.top - s.ym) * Math.pow(1 - Math.pow(q, s.n), 1 / s.n) },
  }
}
const tub = shell(TUB), cowl = shell(COWL), can = shell(CAN)
const bodyTop = (x, z) => Math.max(tub.top(x, z), cowl.top(x, z))
const onBody = (x, z, fall = 1.56) => { const y = bodyTop(x, z); return y < 0 ? fall : y }

// ---------------------------------------------------------------- small shape tools
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2])
const lerp = (a, b, t) => a + (b - a) * t
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
/** A sheet through fn(u, v), with uv; smooth. */
function surf(fn, nu, nv) {
  const pos = [], uv = [], idx = []
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { pos.push(...fn(i / nu, j / nv)); uv.push(i / nu, j / nv) }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, b, b + 1, a, b + 1, a + 1) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals()
  return g
}
/** A flat pane through corner points (a fan), with uv given per corner. */
function pane(pts, uvs) {
  const pos = [], uv = []
  for (let i = 1; i < pts.length - 1; i++) for (const k of [0, i, i + 1]) { pos.push(...pts[k]); uv.push(...uvs[k]) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals()
  return g
}
/** A bar of section `sec` ([[up, side]...]) swept along a path, flat faced, its size k(s) along the way (0 gives a point). */
function sweep(path, sec, o = {}) {
  const P = path.map(v3), n = P.length, up = v3(o.up ?? [0, 1, 0]), k = o.k ?? (() => 1), rings = []
  for (let i = 0; i < n; i++) {
    const T = P[Math.min(n - 1, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize()
    const u = o.upAt ? v3(o.upAt(i / (n - 1))) : up
    const N = u.clone().sub(T.clone().multiplyScalar(u.dot(T))).normalize(), B = T.clone().cross(N), s = Math.max(0.0005, k(i / (n - 1)))
    rings.push(sec.map(([a, b]) => P[i].clone().add(N.clone().multiplyScalar(a * s)).add(B.clone().multiplyScalar(b * s))))
  }
  const pos = [], m = sec.length
  const tri = (a, b, c) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < m; j++) { const a = rings[i][j], b = rings[i][(j + 1) % m], c = rings[i + 1][(j + 1) % m], d = rings[i + 1][j]; tri(a, b, c); tri(a, c, d) }
  for (let j = 1; j < m - 1; j++) { tri(rings[0][0], rings[0][j + 1], rings[0][j]); tri(rings[n - 1][0], rings[n - 1][j], rings[n - 1][j + 1]) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  return crease(g, o.sm ?? 20)
}
const taper = (a = 0.1, b = a) => (s) => Math.min(1, s / a, (1 - s) / b)
const DIAMOND = (h, w) => [[h, 0], [0, w], [-h, 0], [0, -w]]
/** A four sided spike from a base to a point. */
const spike = (base, tip, r, seg = 4) => rod(base, tip, r, seg, 0.0006)
/** A pointed solid over a plan outline [[x, z]...] (convex), from y0(x, z) up to y1(x, z); flat faced. */
function wedge(poly, y0, y1) {
  const pos = [], n = poly.length, c = poly.reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0])
  const T = (p) => [p[0], y1(p[0], p[1]), p[1]], Bm = (p) => [p[0], y0(p[0], p[1]), p[1]]
  let area = 0; for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1] }
  const P = area > 0 ? poly.slice().reverse() : poly
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n]
    pos.push(...T(c), ...T(a), ...T(b)); pos.push(...Bm(c), ...Bm(b), ...Bm(a))
    pos.push(...Bm(a), ...Bm(b), ...T(b), ...Bm(a), ...T(b), ...T(a))
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  return crease(g, 12)
}
/** A flat cut shape [[x, y]...] `d` thick, standing in its own XY plane facing +Z. */
function plate(poly, d = 0.006) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y))), { depth: d, bevelEnabled: false })
  return crease(flat(g), 20)
}
/** Stand a part made in XY (facing +Z) at a place, tipped back by `tip` degrees (its face turned up toward the rider) and turned by `yaw`. */
const stand = (g, at, tip = 0, yaw = 0, roll = 0) => put(g, { x: at[0], y: at[1], z: at[2], rx: -tip * D, ry: yaw * D, rz: roll * D, order: 'YXZ' })



// ---------------------------------------------------------------- the glass
function etchTex(style) {
  const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H
  const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, W, H)
  let q = 41; const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647)
  // v = 0 is the rim (the picture's bottom row): a graduated scale etched just inside the frame
  x.fillStyle = '#fff'
  for (let i = 0; i <= 128; i++) { const u = (i / 128) * W, long = i % 8 === 0, mid = i % 4 === 0; x.globalAlpha = long ? 0.9 : 0.55; x.fillRect(u - 1, H - 26 - (long ? 30 : mid ? 18 : 10), long ? 3 : 2, long ? 30 : mid ? 18 : 10) }
  x.globalAlpha = 0.55; x.fillRect(0, H - 24, W, 2); x.globalAlpha = 0.3; x.fillRect(0, H - 76, W, 1)
  // register crosses and corner brackets, sparse
  x.strokeStyle = '#fff'; x.lineWidth = 2; x.globalAlpha = 0.5
  for (const [u, v] of style === 'C' ? [] : [[0.3, 0.62], [0.7, 0.62]]) { const a = u * W, b = (1 - v) * H; x.beginPath(); x.moveTo(a - 14, b); x.lineTo(a + 14, b); x.moveTo(a, b - 14); x.lineTo(a, b + 14); x.stroke(); x.beginPath(); x.arc(a, b, 7, 0, 7); x.stroke() }
  // dust and a few fine wipe marks
  for (let i = 0; i < 900; i++) { x.globalAlpha = 0.12 + rnd() * 0.4; const r = rnd() < 0.06 ? 2 : 1; x.fillRect(rnd() * W, rnd() * H, r, r) }
  x.lineWidth = 1
  for (let i = 0; i < 26; i++) { x.globalAlpha = 0.05 + rnd() * 0.1; const a = rnd() * W, b = rnd() * H, l = 40 + rnd() * 160, s = -0.2 + rnd() * 0.25; x.beginPath(); x.moveTo(a, b); x.lineTo(a + l, b + l * s); x.stroke() }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t
}
/**
 * Glass that reads as glass from the saddle: a light tint that deepens toward the rim, a bright edge where it turns away
 * from the eye, the studio's strip lights sliding over it, fine scan lines, and an etched scale and dust. One draw, no
 * second pass over the world.
 */
function glassMat(col, o = {}) {
  const c = new THREE.Color(col.chrome ? '#dfe6f2' : col.main)
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, clipping: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      edge: { value: c }, etch: { value: etchTex(o.style) }, tint: { value: new THREE.Color(o.tint ?? '#0a1420') },
      streak: { value: o.streak ?? 0.12 }, base: { value: o.base ?? 0.1 }, rim: { value: o.rim ?? 0.5 }, band: { value: o.band ?? 0.3 }, fres: { value: o.fres ?? 1 }, scan: { value: o.scan ?? 1 }, show: { value: 0 }, fade: { value: 1 }, etchRep: { value: new THREE.Vector2(...(o.rep ?? [1, 1])) },
    },
    vertexShader: `#include <clipping_planes_pars_vertex>
      varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vP; varying vec3 vO;
      void main(){ vUv = uv; vP = position; vO = normal; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mvPosition.xyz; gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform vec3 edge; uniform vec3 tint; uniform sampler2D etch; uniform float base, rim, band, fres, scan, show, streak, fade; uniform vec2 etchRep;
      varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vP; varying vec3 vO;
      void main(){
        #include <clipping_planes_fragment>
        vec3 V = normalize(vV); vec3 N = normalize(vN); if (dot(N, V) < 0.0) N = -N;
        float nv = dot(N, V), fr = pow(1.0 - nv, 7.0) * fres;
        vec3 R = reflect(-V, N);
        float ox = abs(normalize(vO).x);
        float strip = exp(-pow((ox - 0.8) * 30.0, 2.0)) * smoothstep(-1.95, -1.2, vP.z) * (1.0 - smoothstep(-0.75, -0.25, vP.z)) * streak / max(band, 0.01);
        float sky = 0.0;
        float deep = smoothstep(0.42, 0.0, vUv.y);
        float sl = smoothstep(0.8, 1.0, 0.5 + 0.5 * sin(vP.y * 520.0)) * scan * deep * 1.2;
        float e = texture2D(etch, vUv * etchRep).r;
        // Dark at the back and over the rider, clearing toward the front (owner, 2026-12-31): the road ahead through clear glass.
        float aft = smoothstep(-1.55, 0.25, vP.z);
        e *= mix(0.3, 1.0, aft);
        float a = mix(base, rim, deep * deep) + fr * 0.1 + sl * 0.03 + e * 0.1 + show * 0.16;
        a = mix(a * 0.4, max(a, 0.66), aft);
        vec3 cold = vec3(0.62, 0.8, 1.0);
        vec3 glow = mix(cold, edge, 0.3);
        vec3 add = glow * (fr * 0.3 + sl * 0.07) + edge * (pow(deep, 6.0) * 0.16) + cold * show * 0.05 + cold * (strip * band * (1.0 + fr) + sky * 0.03 * band) + mix(cold, edge, 0.35) * e * (0.2 + fr + deep * 0.3 + show * 0.3);
        add *= mix(0.15, 1.0, aft);
        // Premultiplied: all of it scaled by fade fades it (scene/ships/ShipCockpit.tsx, on the way to and from behind).
        gl_FragColor = vec4(tint * a + add, clamp(a, 0.0, 0.95)) * fade;
      }`,
  })
}

// ---------------------------------------------------------------- lamps

/** The cockpit's own materials, with the bike's: double sided where the study had them so, and its lit inlay. */
function builder(mats, col) {
  const b = new Build(mats), rc = new THREE.Color(col.chrome ? '#e4e8ee' : col.main)
  const hot = (c, k) => new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(k), toneMapped: false, side: THREE.DoubleSide })
  for (const k of ['black', 'gun', 'steel', 'chrome', 'dark']) { const m = mats[k].clone(); m.side = THREE.DoubleSide; b.mat(k, m) }
  b.mat('lampOn', hot(rc, 1.7))
  b.mat('inlay', hot(rc, 1.25))
  b.mat('pad', mats.mk({ side: THREE.DoubleSide, color: '#0b0b0d', metalness: 0.1, roughness: 0.78, envMapIntensity: 0.35 }))
  b.mat('grip', mats.mk({ side: THREE.DoubleSide, color: '#101114', metalness: 0.2, roughness: 0.62, envMapIntensity: 0.5 }))
  return b
}

function bulkhead(b, z = -0.957) {
  const g = surf((u, v) => { const x = (u * 2 - 1) * 0.336, lo = Math.max(1.3, tub.top(x, z)), hi = Math.max(lo, onBody(x, z + 0.004, lo) - 0.01); return [x, lerp(lo, hi, v), z - 0.012 * v] }, 28, 2)
  b.add('dark', flat(g))
}
const midWall = (x, z = -0.957) => { const lo = Math.max(1.3, tub.top(x, z)), hi = onBody(x, z, lo) - 0.01; return [(lo + hi) / 2, hi - lo] }
/** CYBER on the left and HORNET on the right of the wall, following its arch, clear of the Chevron in the middle. */
function saddleNose(b, o = {}) {
  const { tip = -0.5, w = 0.15, back = 0.3 } = o
  const poly = [[0, tip], [w * 0.8, tip + 0.26], [w, back], [-w, back], [-w * 0.8, tip + 0.26]]
  b.add('pad', wedge(poly, () => 1.45, (x, z) => onBody(x, z) + 0.012 + 0.03 * clamp((z - tip) / 0.3) * (1 - Math.abs(x) / (w * 1.4))))
  for (const s of [-1, 1]) b.add('inlay', sweep([[0, onBody(0, tip - 0.02) + 0.006, tip - 0.03], [s * w * 0.84, onBody(w * 0.8, tip + 0.26) + 0.008, tip + 0.25], [s * (w + 0.012), onBody(w, back) + 0.008, back]], DIAMOND(0.004, 0.004), { k: taper(0.2, 0.01) }))
}
/** A low fence along each flank of the tank, seen in the bottom corners: the frame's edge beside your knees. */
function kneeBlades(b, o = {}) {
  const { z0 = -0.86, z1 = -0.02, x = 0.31, rise = 0.07 } = o
  for (const s of [-1, 1]) {
    const y = (z) => tub.top(0.29, z)
    b.add('black', prism([[z0, y(z0) - 0.02], [z0 + 0.3, y(z0 + 0.3) + rise * 0.55], [z1 - 0.12, y(z1) + rise], [z1, y(z1) + rise * 0.3], [z1, y(z1) - 0.12], [z0, y(z0) - 0.12]], s > 0 ? x : -x - 0.022, s > 0 ? x + 0.022 : -x, 0.006))
    for (const z of [z0 + 0.36, z1 - 0.2]) b.add('steel', bolt(s * (x + 0.022), y(z) + rise * 0.2, z, 0.012, s))
  }
}
/** A grip on a bar from p to q: a ribbed sleeve, a pointed end cap with a light, and a lever blade ahead of it. */
function grip(b, p, q, o = {}) {
  const a = v3(p), c = v3(q), d = c.clone().sub(a), L = d.length(); d.normalize()
  b.add('grip', rod(p, q, 0.027, 10))
  for (let i = 1; i < 6; i++) { const m = a.clone().add(d.clone().multiplyScalar((L * i) / 6)); b.add('black', rod(m.toArray(), m.clone().add(d.clone().multiplyScalar(0.006)).toArray(), 0.03, 10)) }
  const e = c.clone().add(d.clone().multiplyScalar(0.012))
  b.add('steel', rod(q, e.toArray(), 0.031, 6)); b.add('lampOn', spike(e.toArray(), c.clone().add(d.clone().multiplyScalar(0.05)).toArray(), 0.02, 4))
  if (o.lever !== false) {
    const f = new THREE.Vector3(0, 0.25, -1).normalize(), r0 = a.clone().add(f.clone().multiplyScalar(0.05)), r1 = c.clone().add(f.clone().multiplyScalar(0.062)).add(d.clone().multiplyScalar(-0.02))
    b.add('steel', sweep([a.clone().add(d.clone().multiplyScalar(-0.03)).toArray(), r0.toArray(), r1.toArray()], DIAMOND(0.007, 0.004), { k: (t) => 1 - 0.75 * t, up: [0, 0.25, -1] }))
  }
}
const sideOfPath = (pts, s) => pts.map((p) => [s * p[0], p[1], p[2]])

// ================================================================ OPTION A: VISOR
/**
 * You sit inside the approved canopy. The glass is the outside canopy's own shape, cut where it meets the cowl and the
 * tank; the old loose light rails are gone, and in their place a faceted black coaming runs low along the cowl's
 * shoulders with the colour as a fine inlaid line and pointed clasps holding the glass. Nothing crosses the horizon.
 */


function visor(b, col, out) {
  // ---- glass: the canopy, down to the body
  const zA = -2.03, zB = 1.32, N = 56, M = 30
  const tz = (z) => { for (let t = 0.25; t < 2.45; t += 0.015) { const p = can.pt(z, t); if (p[1] <= bodyTop(p[0], z) + 0.002) return t } return 2.45 }
  const zs = Array.from({ length: N + 1 }, (_, i) => lerp(zA, zB, i / N)), ts = zs.map(tz)
  out.glass = surf((u, v) => { const i = Math.round(u * N), t = (v * 2 - 1) * ts[i]; return can.pt(zs[i], t) }, N, M)
  { const uv = out.glass.getAttribute('uv'); for (let k = 0; k < uv.count; k++) { const i = Math.round(uv.getX(k) * N), z = zs[i], half = ts[i] * 0.5 * (can.pt(z, 1.57)[0] + can.pt(z, 0)[1] - can.pt(z, 1.57)[1]); uv.setXY(k, uv.getX(k) * 3, Math.min(1, ((1 - Math.abs(uv.getY(k) * 2 - 1)) * half) / 0.32)) } }
  out.glassOpt = { base: 0.09, rim: 0.62, band: 0.34, fres: 1.0, style: 'A', streak: 0.1, tint: '#0a1a2a' }
  out.section = zs.map((z) => can.pt(z, 0))
  // ---- the coaming: a faceted black rim on the glass's foot, the colour inlaid on its inner face, clasps up the glass
  for (const s of [-1, 1]) {
    const path = zs.map((z, i) => can.pt(z, s * ts[i])), upAt = (q) => { const i = Math.round(q * N), a = can.pt(zs[i], s * ts[i]), c = can.pt(zs[i], s * (ts[i] - 0.3)); return [c[0] - a[0], c[1] - a[1], 0] }
    b.add('black', sweep(path, [[0.03, 0], [0.012, 0.013], [-0.012, 0.009], [-0.012, -0.009], [0.012, -0.013]], { upAt, k: taper(0.06, 0.05) }))
    b.add('inlay', sweep(path.map((p, i) => { const c = can.pt(zs[i], s * (ts[i] - 0.085)); return [c[0] - s * 0.011, c[1] - 0.002, c[2]] }), DIAMOND(0.0035, 0.0035), { upAt, k: taper(0.08, 0.06) }))
    for (let i = 5; i < N - 3; i += 5) {
      const a = can.pt(zs[i], s * (ts[i] - 0.04)), c = can.pt(zs[i] - 0.035, s * (ts[i] - 0.2))
      b.add('gun', spike([a[0] - s * 0.008, a[1], a[2]], [c[0] - s * 0.006, c[1], c[2]], 0.009, 4))
    }
  }
  // No wall closing the cowl's back and no raised name (owner, 2026-12-31: "I don't like the CYBER HORNET words ...
  // what I liked before was that you could see the cyber hornet decal on the body of the bike when you looked down a
  // bit"): the cowl's own livery shows from the saddle, as in the view he liked.
  // No Stinger on the crown (owner, 2026-12-31: "the arrows above the HUD should be below the hud, they take up
  // critical view space"): the throttle stage is the pips under the Chevron's digits (hud.ts), nothing over the HUD.
  // ---- clip-on bars from under the cowl's lip
  for (const s of [-1, 1]) {
    const p0 = [s * 0.2, 1.615, -0.99], p1 = [s * 0.3, 1.61, -0.935], p2 = [s * 0.42, 1.585, -0.82]
    b.add('chrome', rod(p0, p1, 0.016, 8)); b.add('gun', rod(mix3(p0, p1, 0.55), p1, 0.024, 8)); grip(b, p1, p2)
  }
  // ---- the tank: two blade strakes down its shoulders, the saddle's nose, the knee fences
  for (const s of [-1, 1]) {
    const path = [-0.92, -0.75, -0.55, -0.35, -0.16].map((z) => [s * (0.2 + 0.03 * (z + 0.92)), onBody(0.2, z) + 0.004, z])
    b.add('black', sweep(path, [[0.02, 0], [0, 0.011], [0, -0.011]], { k: (t) => Math.min(1, t / 0.5, (1 - t) / 0.08) })); b.add('inlay', sweep(path.map((p) => [p[0], p[1] + 0.019, p[2]]), DIAMOND(0.003, 0.003), { k: (t) => Math.min(1, t / 0.5, (1 - t) / 0.08) }))
  }
  saddleNose(b); kneeBlades(b)
}

// ================================================================ OPTION B: ARROWHEAD
/**
 * An open cockpit behind one tall wrap screen whose free top edge is a pointed arch, lit along its polished edge. Under
 * the edge the world is tinted; over it, clear air. Twin dagger pods on the cowl's shoulders, a swept one-piece bar.
// ---------------------------------------------------------------- the ignition (owner, 2026-12-31)
/**
 * The tag's face, along its length (owner's reference, owner-2026-12-31-keytag-ref.png): a red woven strap about 4.5
 * to 1, a stitched border, REMOVE BEFORE FLIGHT in white block letters from the grommet end, drawn in code.
 */
function tagTex() {
  const W = 1152, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H
  const x = c.getContext('2d')
  x.fillStyle = '#c4141c'; x.fillRect(0, 0, W, H)
  for (let i = -H; i < W; i += 6) { x.strokeStyle = i % 12 === 0 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.05)'; x.lineWidth = 2; x.beginPath(); x.moveTo(i, 0); x.lineTo(i + H, H); x.stroke() }
  for (let j = 0; j < H; j += 4) { x.fillStyle = 'rgba(0,0,0,0.05)'; x.fillRect(0, j, W, 1) }
  // the merrowed edge, darker, and the stitching inside it
  x.strokeStyle = '#8e0d13'; x.lineWidth = 16; x.strokeRect(8, 8, W - 16, H - 16)
  x.setLineDash([12, 7]); x.strokeStyle = 'rgba(255,235,235,0.7)'; x.lineWidth = 4; x.strokeRect(26, 26, W - 52, H - 52); x.setLineDash([])
  x.fillStyle = '#ffffff'; x.textAlign = 'left'; x.textBaseline = 'middle'
  x.font = '800 132px "Arial Narrow", "Roboto Condensed", Impact, "Arial Black", sans-serif'
  // the grommet's end (left) left clear
  x.fillText('REMOVE BEFORE FLIGHT', 196, H / 2 + 6, W - 196 - 48)
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t
}

/**
 * From the saddle (owner, 2026-12-31: "from first person they should be clear"): a material drawn after the visor's
 * glass and never fogged, so nothing hazes the dash from the rider's eye. Outside, the canopy may haze it as it is.
 */
function crisp(m, on) {
  if (!on) return m
  // Seen from the saddle, inside the glass: no fog, and only a little of the world's bloom (owner, 2026-12-31: "the
  // keyring/tag/button look blurry from first person"). The bloom (scene/worldBloom.tsx) spreads everything lit, from a
  // threshold of almost nothing at 2.6, so the red cap, the steel and the tag's white letters each wore a soft halo
  // wider than themselves; each now marks its light as taking DASH_BLOOM of it (look/hudGlow.ts bloomPart), opaque so
  // the mark is its own. Nothing of the canopy lies between the eye and the dash: the glass is all above it.
  const c = m.clone(); c.transparent = false; c.opacity = 1; c.depthWrite = true; c.fog = false
  const part = { value: 0 }
  c.onBeforeCompile = (sh) => {
    sh.uniforms.uDashPart = part
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', `uniform float uDashPart;\n${BLOOM_PART}\nvoid main() {`)
      .replace(/}\s*$/, `  if (uDashPart > 0.5) gl_FragColor.a = bloomPart(${DASH_BLOOM.toFixed(3)});\n}`)
  }
  c.customProgramCacheKey = () => 'hornetDashCrisp'
  c.onBeforeRender = (renderer) => { part.value = holdsBloomPart(renderer) ? 1 : 0 }
  return c
}
/** How much of the world's bloom the dash's parts take, seen from the saddle. */
const DASH_BLOOM = 0.12
const IGN_ORDER = 3

/** The tag: long and narrow, a little thick, its corners rounded, hanging down -Y from its grommet at the top. */
function tagGeo(w, L) {
  const r = 0.003, sh = new THREE.Shape(), x0 = -w / 2, x1 = w / 2, y0 = -L, y1 = 0
  sh.moveTo(x0 + r, y0); sh.lineTo(x1 - r, y0); sh.quadraticCurveTo(x1, y0, x1, y0 + r); sh.lineTo(x1, y1 - r); sh.quadraticCurveTo(x1, y1, x1 - r, y1)
  sh.lineTo(x0 + r, y1); sh.quadraticCurveTo(x0, y1, x0, y1 - r); sh.lineTo(x0, y0 + r); sh.quadraticCurveTo(x0, y0, x0 + r, y0)
  const hole = new THREE.Path(); hole.absarc(0, -0.0085, 0.0034, 0, Math.PI * 2, true); sh.holes.push(hole)
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.0022, bevelEnabled: true, bevelThickness: 0.0006, bevelSize: 0.0006, bevelSegments: 1, curveSegments: 4 })
  g.translate(0, 0, -0.0011)
  // The text along the length from the grommet: u down the tag, v across it.
  const p = g.getAttribute('position'), uv = g.getAttribute('uv')
  for (let i = 0; i < p.count; i++) uv.setXY(i, -p.getY(i) / L, (p.getX(i) + w / 2) / w)
  uv.needsUpdate = true
  return g
}

/**
 * On a small dash on the tank, inside the canopy: a round red button in a black bezel (left; a chrome one mirrored the
 * whole sky), and the key slot opposite (right) with a pointed key in it, a split ring through its bow and the REMOVE
 * BEFORE FLIGHT tag hanging from the ring (tagSwing.ts swings it). Every part is its own mesh.
 */
function ignition(mats, seat) {
  // Each side a panel laid flush on the tank's own curve just behind the cowl (its normal from the tank's slope there),
  // long toward the rider so the tag lies on it; its +Y up the slope (toward the nose), +Z out of the tank.
  const z = -0.84
  const holder = (x) => {
    const e = 0.03, y = onBody(x, z)
    // the tank's slope fore and aft only: level across, so the tag lies toward the rider rather than sliding off the side
    const n = new THREE.Vector3(0, 1, -(onBody(x, z + e) - onBody(x, z - e)) / (2 * e)).normalize()
    const up = new THREE.Vector3(0, 0, -1).addScaledVector(n, n.z).normalize()
    const right = new THREE.Vector3().crossVectors(up, n).normalize()
    const g = new THREE.Group(); g.position.set(x, y + 0.012, z)
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, n))
    // The tag's frame (tagSwing.ts): the panel taken as level, the bike's down straight into it, so the tag lies back
    // toward the rider at rest whatever the tank's slope (a few degrees, never seen), and leans, brakes and landings
    // swing it about that.
    g.userData.toPlate = [1, 0, 0, 0, 0, -1, 0, 1, 0]
    return g
  }
  const black = crisp(mats.black, seat), gun = crisp(mats.gun, seat), dark = crisp(mats.dark, seat), steel = crisp(mats.steel, seat)
  const mesh = (g, m, parent, name) => { const o = new THREE.Mesh(g, m); if (seat) o.renderOrder = IGN_ORDER; if (name) o.name = name; parent.add(o); return o }
  const left = holder(-0.15), right = holder(0.15)
  // a long chamfered panel, its far end under the cowl, tapering toward the rider
  const panel = crisp(mats.dark, seat)
  for (const h of [left, right]) mesh(plate([[-0.05, -0.17], [0.05, -0.17], [0.062, -0.15], [0.062, 0.022], [0.05, 0.036], [-0.05, 0.036], [-0.062, 0.022], [-0.062, -0.15]], 0.008).translate(0, 0, -0.008), panel, h)
  // the button: bezel, ring, the red cap (lit when pressed) and its glow
  mesh(rod([0, 0, 0], [0, 0, 0.012], 0.034, 20), black, left)
  mesh(rod([0, 0, 0.012], [0, 0, 0.014], 0.028, 20), gun, left)
  const capMat = crisp(mats.mk({ color: '#a8121a', metalness: 0.2, roughness: 0.32, emissive: new THREE.Color('#ff1a1a'), emissiveIntensity: 0, envMapIntensity: 0.5 }), seat)
  const cap = mesh(rod([0, 0, 0], [0, 0, 0.012], 0.022, 20), capMat, left, 'ignButton'); cap.position.z = 0.012
  const haloMat = new THREE.MeshBasicMaterial({ color: '#ff2a2a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: !seat })
  const halo = mesh(new THREE.CircleGeometry(0.034, 24), haloMat, left, 'ignGlow'); halo.position.z = 0.0145; halo.renderOrder = IGN_ORDER + 1
  // the key slot and the key, turning about its blade: a slim shank and a pointed steel head with a bow at its tip
  mesh(rod([0, 0, 0], [0, 0, 0.01], 0.026, 20), black, right)
  mesh(rod([0, 0, 0.01], [0, 0, 0.0115], 0.02, 20), gun, right)
  mesh(box(0.004, 0.022, 0.002, { z: 0.012 }), dark, right)
  const key = new THREE.Group(); key.position.z = 0.0115; key.name = 'ignKey'; right.add(key)
  mesh(rod([0, 0, 0], [0, 0, 0.02], 0.0035, 6), steel, key)
  const head = mesh(flat(new THREE.ExtrudeGeometry(new THREE.Shape([[0, -0.006], [0.013, 0.004], [0, 0.034], [-0.013, 0.004]].map(([u, v]) => new THREE.Vector2(u, v))), { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.0012, bevelSegments: 1 })), gun, key)
  head.rotation.x = Math.PI / 2; head.position.set(0, 0.002, 0.012)
  // the bow: a hole near the tip the split ring runs through
  mesh(new THREE.TorusGeometry(0.003, 0.0012, 6, 12), dark, key).position.set(0, 0, 0.043)
  // the tag's pivot at the ring, in the plate's frame (not the key's: it hangs by its own weight whatever the turn)
  const swing = new THREE.Group(); swing.position.set(0, 0, TAG.ringUp); swing.name = 'ignTag'; swing.userData.tip = right.userData.toPlate; right.add(swing)
  // The split ring, its own loop of flat wire hanging from the bow (two turns, edge on to the tag), and the tag its own
  // part hanging from the ring's lowest wire through its grommet: the wire rests at the top of the grommet's hole with
  // the hole's gap all round below it, so they are two links that swing apart (tagSwing.ts hangTag), never one piece.
  const RING_R = 0.0085, WIRE = 0.0011, HOLE = 0.0042, TUBE = 0.0011, ringC = -0.006, ringLow = ringC - RING_R
  const ring = mesh(new THREE.TorusGeometry(RING_R, WIRE, 6, 24), steel, swing); ring.rotation.y = Math.PI / 2; ring.position.y = ringC
  const ring2 = mesh(new THREE.TorusGeometry(RING_R, WIRE, 6, 24), steel, swing); ring2.rotation.set(0.12, Math.PI / 2, 0); ring2.position.y = ringC
  // the tag's own pivot on the ring's wire
  const hang = new THREE.Group(); hang.position.y = ringLow; hang.name = 'ignTagLink'; swing.add(hang); swing.userData.tag = hang; swing.userData.ring = { c: ringC, r: RING_R }
  // the strap, its grommet's hole centered under the wire so the wire rests at the top of the hole, a gap below it
  const below = HOLE - TUBE - WIRE - 0.0002, grommetDown = 0.0085
  const strap = new THREE.Group(); strap.position.y = -below + grommetDown; hang.add(strap)
  const tagMat = crisp(new THREE.MeshStandardMaterial({ map: tagTex(), color: '#b8b8b8', roughness: 0.95, metalness: 0, envMapIntensity: 0 }), seat)
  mesh(tagGeo(0.0275, 0.122), tagMat, strap, 'ignTagStrap')
  for (const s of [1, -1]) mesh(new THREE.TorusGeometry(HOLE, TUBE, 6, 16), steel, strap).position.set(0, -grommetDown, s * 0.0013)
  hangTag(swing, tagState(right.userData.toPlate))
  return { parts: [left, right], handles: { key, swing, cap, capMat, halo, haloMat } }
}


/** The visor in body space: a group of its parts and its glass (named 'seatGlass'), and how many triangles it adds. */
/**
 * The ignition alone, for the outside model (body.ts): the key turned and in, the tag hanging, the button dark; small
 * but there, as on the saddle.
 */
export function buildIgnition(mats) {
  const ign = ignition(mats, false)
  const group = new THREE.Group()
  for (const o of ign.parts) group.add(o)
  ign.handles.key.rotation.z = -Math.PI / 2
  return { group, ignition: ign.handles }
}

export function buildVisor(mats, col) {
  const b = builder(mats, col), out = {}
  visor(b, col, out)
  const ign = ignition(mats, true)
  const group = b.done()
  for (const o of ign.parts) group.add(o)
  const glass = new THREE.Mesh(out.glass, glassMat(col, out.glassOpt)); glass.name = 'seatGlass'; group.add(glass)
  let tris = 0
  group.traverse((m) => { if (!m.isMesh) return; const g = m.geometry; tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3 })
  return { group, glass, tris, ignition: ign.handles }
}
