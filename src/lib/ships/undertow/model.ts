// @ts-nocheck
/**
 * model.ts - UNDERTOW as it was designed (onosendai/hovercraft-2026-12-31, maul3.js, cockpit A1 EDGE LIGHTS, the
 * owner's pick of round 4), kept as it was drawn so the craft in the game is the craft he approved: one straight
 * faceted hood, the cab set far back, twin engine pods, four gravity pads on arms, the heat blades, the Well Core
 * inside the hood under a flush glass slot. Not typed, as the study was written; body.ts is what the game calls.
 *
 * What the game adds, as parts that move or light on their own (body.ts drives them): the two airbrake flaps and their
 * struts, the speed as one smooth fill of light in a thin lamp along each of the hood's edges (field.ts speedMaterial), the engines' light, the
 * violet antigrav light in the hollow under the hull, the tail light as a glowing decal, the dash's picture. The violet
 * field between the pads and the track (its skirts, its pools, the turn's waves) is field.ts, built by body.ts.
 *
 * Craft space: nose -Z, up +Y, right +X, the track surface y = 0, a unit a gibson at scale 1.
 */
import { makeLivery } from '../hornet/livery'
import { THREE, D, Build, prism, slab, lathe, rod, box, wear, put, mir, flat } from '../hornet/kit'

export const VIOLET = '#9e4dff'
/** The color slot's block: Auroric mint, as the owner saw it. */
export const ACCENT = '#6dffd8'
/** THE ONE PLACE the craft's name is written on the hull. */
export const HULL_NAME = 'UNDERTOW'
/** Real shiny black: the blocks the study painted pale gray are black here (the owner's pick, and the icon's). */
const PALE = '#121216'
const INK = '#08080a', AMBER = '#ffb000'

/** The speed light's three states: unlit, lit, and at the top speed. */
export const LAMP = { on: ['#ffa800', 1.0], off: [AMBER, 0.13], max: ['#fff0c8', 2.2] }

export function undertowMats(env, col, lite = false) {
  const rc = new THREE.Color(col.main)
  const luma = Math.max(0.2, 0.3 * rc.r + 0.59 * rc.g + 0.11 * rc.b), gk = Math.min(3, Math.max(1.5, 1.2 / luma)) / 1.5
  // The light craft (other people's, a reflection) wears the simple metal: no clear coat.
  const P = (o) => {
    if (!lite) return new THREE.MeshPhysicalMaterial({ envMap: env, ...o })
    const { clearcoat, clearcoatRoughness, ...rest } = o
    return new THREE.MeshStandardMaterial({ envMap: env, ...rest })
  }
  const hot = (c, k, o = {}) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false, side: THREE.DoubleSide, ...o })
  const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }
  const m = {
    env, mk: P, hot,
    paint: (livery, seams) => P({ map: livery, emissiveMap: seams ?? null, emissive: seams ? new THREE.Color(1, 1, 1) : new THREE.Color(0, 0, 0), emissiveIntensity: 1.8, metalness: 0.72, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.25 }),
    black: P({ color: '#0d0d10', metalness: 1, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.3 }),
    gun: P({ color: '#3a3d45', metalness: 1, roughness: 0.34, envMapIntensity: 1.2 }),
    dark: P({ color: '#17181c', metalness: 0.9, roughness: 0.5, envMapIntensity: 0.9 }),
    steel: P({ color: '#c9d0da', metalness: 1, roughness: 0.2, envMapIntensity: 1.3 }),
    chrome: P({ color: '#b9bfc9', metalness: 1, roughness: 0.06, envMapIntensity: 1.5 }),
    accent: P({ color: rc, metalness: 0.85, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.1, emissive: rc, emissiveIntensity: 0.22 }),
    glass: P({ color: '#06080c', metalness: 1, roughness: 0.05, clearcoat: 1, envMapIntensity: 0.7, transparent: true, opacity: 0.93, side: THREE.DoubleSide, depthWrite: false }),
    nozzle: P({ color: '#8a909c', metalness: 1, roughness: 0.22, envMapIntensity: 1.3, side: THREE.DoubleSide }),
    gem: P({ color: '#3a1670', emissive: new THREE.Color(VIOLET), emissiveIntensity: 1.5, metalness: 0.3, roughness: 0.08, envMapIntensity: 1.6, flatShading: true }),
    glow: hot(rc, 1.5 * gk), glowSoft: hot(rc, 0.9 * gk),
    violet: hot(VIOLET, 2.0), violetDim: hot(VIOLET, 0.7),
    engine: hot('#fff4e0', 1.9), engineRing: hot(col.main, 1.6),
    slot: hot('#05030a', 1, { transparent: true, opacity: 0.6, depthWrite: false }),
    intake: hot('#020203', 1),
    plume: hot(col.main, 1.1, { ...add, opacity: 0.22 }),
    plumeHot: hot('#fff4e0', 1.4, { ...add, opacity: 0.5 }),
  }
  m.shell = m.black
  return m
}

// ---------------------------------------------------------------- shared parts
function nozzle(b, x, y, z, R, L, lite) {
  const seg = lite ? 14 : 32
  const pr = [[R * 0.72, 0], [R * 0.98, L * 0.35], [R * 1.0, L * 0.8], [R * 0.9, L], [R * 0.8, L], [R * 0.86, L * 0.8], [R * 0.8, L * 0.35], [R * 0.5, L * 0.12]]
  b.add('nozzle', put(lathe(pr, { closed: true, seg }), { ry: -Math.PI / 2, x, y, z }))
  if (!lite) for (let i = 0; i < 4; i++) b.add('chrome', put(lathe([[R * 1.03, 0], [R * 1.06, 0.02], [R * 1.03, 0.04]], { closed: true, seg }), { ry: -Math.PI / 2, x, y, z: z + L * (0.4 + i * 0.12) }))
  const disc = (r, zz, key) => b.add(key, put(new THREE.CircleGeometry(r, 24), { x, y, z: z + zz }))
  disc(R * 0.8, L * 0.3, 'engineRing'); disc(R * 0.55, L * 0.32, 'engine')
  if (!lite) for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; b.add('dark', rod([x + Math.cos(a) * R * 0.2, y + Math.sin(a) * R * 0.2, z + L * 0.5], [x + Math.cos(a) * R * 0.84, y + Math.sin(a) * R * 0.84, z + L * 0.62], 0.012, 6)) }
}
/** The engine's light behind a nozzle, a unit long from the nozzle's mouth at z = 0: a long soft cone and a short hot one. */
function plume(b, x, y, R) {
  const cone = (r, l) => put(new THREE.ConeGeometry(r, l, 20, 1, true), { rx: Math.PI / 2, x, y, z: l / 2 })
  b.add('plume', cone(R * 0.95, 1)); b.add('plume', cone(R * 0.7, 0.62)); b.add('plumeHot', cone(R * 0.5, 0.3))
}
const padLight = (x, z0, z1, w, y) => slab([[x - w, z0 + (z1 - z0) * 0.25], [x, z0], [x + w, z0 + (z1 - z0) * 0.25], [x + w * 0.8, z1 - (z1 - z0) * 0.15], [x, z1], [x - w * 0.8, z1 - (z1 - z0) * 0.15]], y - 0.02, y, 0.004)
const polyline = (pts, r, key, b) => { for (let i = 0; i < pts.length - 1; i++) b.add(key, rod(pts[i], pts[i + 1], r, 6)) }

// ---------------------------------------------------------------- the hull: straight lines only (owner, round 3: "too curvy")
// Stations [z, half width, top, bottom], joined by flat facets. The hood is ONE straight taper from the nose to the cab front.
const ST = [[-6.9, 0.16, 0.865, 0.735], [-1.1, 0.6, 1.36, 0.62], [0.5, 1.12, 1.66, 0.65], [1.6, 1.2, 1.8, 0.68], [3.4, 1.16, 1.78, 0.74], [5.2, 0.95, 1.5, 0.9]]
const TIP = [-7.4, 0.8], FD = 0.55, SH = 0.42
/** The section at z: half width, top, bottom, deck half width (the flat top), shoulder height. */
export function sec(z) {
  let i = 0; while (i < ST.length - 2 && z > ST[i + 1][0]) i++
  const a = ST[i], b = ST[i + 1], t = (z - a[0]) / (b[0] - a[0]), L = (k) => a[k] + (b[k] - a[k]) * t
  const hw = L(1), top = L(2), bot = L(3)
  return { hw, top, bot, dw: hw * FD, ys: top - SH * (top - bot) }
}
function ring(z) {
  const { hw, top, bot, dw, ys } = sec(z), h = top - bot
  const r = [[0, top], [dw, top], [hw, ys], [0.86 * hw, bot + 0.2 * h], [0.4 * hw, bot], [0, bot - 0.03]]
  return [...r, ...[4, 3, 2, 1].map((k) => [-r[k][0], r[k][1]])].map(([x, y]) => [x, y, z])
}
const geo = (pos) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return flat(g) }
/** Flat facets through rings of points (every ring the same count, going round the same way as ring()); the ends are capped. */
function facets(R, cap0 = true, cap1 = true) {
  const pos = [], n = R[0].length
  const tri = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; if (Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) > 1e-9) pos.push(...a, ...b, ...c) }
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < n; j++) { const a = R[i][j], b = R[i + 1][j], c = R[i + 1][(j + 1) % n], d = R[i][(j + 1) % n]; tri(a, b, c); tri(a, c, d) }
  const mid = (r) => r.reduce((s, q) => [s[0] + q[0] / n, s[1] + q[1] / n, s[2] + q[2] / n], [0, 0, 0])
  if (cap0) { const c = mid(R[0]); for (let j = 0; j < n; j++) tri(c, R[0][j], R[0][(j + 1) % n]) }
  if (cap1) { const l = R[R.length - 1], c = mid(l); for (let j = 0; j < n; j++) tri(c, l[(j + 1) % n], l[j]) }
  return geo(pos)
}
/** An eight-sided section round cx: [z, half width, top, bottom, top flat half width, shoulder height, lower chamfer height, bottom flat half width]; rake leans the ring in z across its width. */
const oct = (cx, [z, w, top, bot, tw, sh, ch, bw], rake = 0) => [[tw, top], [w, sh], [w, ch], [bw, bot], [-bw, bot], [-w, ch], [-w, sh], [-tw, top]].map(([x, y]) => [cx + x, y, z + rake * (x + w) / (2 * w || 1)])
const point = (x, y, z) => Array.from({ length: 8 }, () => [x, y, z])
/** Triangles turned to face away from a point inside the solid. */
function shard(inside, tris) {
  const pos = []
  for (const [a, b, c] of tris) { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], out = n[0] * (a[0] - inside[0]) + n[1] * (a[1] - inside[1]) + n[2] * (a[2] - inside[2]); out >= 0 ? pos.push(...a, ...b, ...c) : pos.push(...a, ...c, ...b) }
  return geo(pos)
}
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
function hull() {
  const R = [Array.from({ length: 10 }, () => [0, TIP[1], TIP[0]]), ...ST.map(([z]) => ring(z))], pos = []
  const tri = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; if (Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) > 1e-9) pos.push(...a, ...b, ...c) }
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < 10; j++) { const a = R[i][j], b = R[i + 1][j], c = R[i + 1][(j + 1) % 10], d = R[i][(j + 1) % 10]; tri(a, b, c); tri(a, c, d) }
  const last = R[R.length - 1], cen = [0, 1.2, last[0][2]]
  for (let j = 0; j < 10; j++) tri(cen, last[(j + 1) % 10], last[j])
  return geo(pos)
}
/** A flat shape lying on the hood deck (the hood is one plane, so it stays flush): pts [x, z]. */
const onDeck = (pts, lift = 0.004) => { const P = pts.map(([x, z]) => [x, sec(Math.min(z, ST[1][0])).top + lift, z]), pos = []; for (let i = 1; i < P.length - 1; i++) pos.push(...P[0], ...P[i], ...P[i + 1]); return geo(pos) }
/** A flat four-cornered sheet with a picture across it: a, b, c, d go round it, the picture's left bottom, right bottom, right top, left top. */
const sheet = (a, b, c, d) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2)); g.computeVertexNormals(); return g }

// ---------------------------------------------------------------- speed as light on the craft: one smooth fill, no marks
/** The fill's run along the hood, from the cab's end to the nose's. */
const RUN = [-1.5, -6.6]
const SLOT = [-5.0, -3.2]
/** A strip of the speed's light: a0, a1 its near end (the two sides), b0, b1 its far end; uv.x from u0 to u1 along it (field.ts speedMaterial). */
const strip = (a0, a1, b1, b0, u0 = 0, u1 = 1) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a0, ...a1, ...b1, ...a0, ...b1, ...b0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, 0, u0, 1, u1, 1, u0, 0, u1, 1, u1, 0], 2)); g.computeVertexNormals(); return g }
/**
 * A1, EDGE LIGHTS, smooth (owner, 2026-12-31: "the nose be the speed indicator"): one unbroken lamp along each edge of
 * the deck; its lit length is the speed. A thin lamp in a channel of its own (owner, 2027-01-01, parked: the broad bars
 * unlit read as two painted bands on a plain wedge): unlit it is dark glass with a faint thread down it, never a color.
 */
const LAMP_X = [0.6, 0.86]
function hoodSpeed(b) {
  const [zb, zf] = RUN, at = (x, z) => [x, sec(z).top + 0.0045, z]
  for (const s of [1, -1]) b.add('speed', strip(at(s * LAMP_X[0] * sec(zb).dw, zb), at(s * LAMP_X[1] * sec(zb).dw, zb), at(s * LAMP_X[1] * sec(zf).dw, zf), at(s * LAMP_X[0] * sec(zf).dw, zf)))
}
/** Points [x, z] turned to go round the way that faces up off the deck. */
const faceUp = (pts) => { const [a, b, c] = pts, y = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]); return y >= 0 ? pts : [...pts].reverse() }
/**
 * The hood as it is seen from the seat (never on the light craft): real parts, so they are sharp however near the eye is.
 * Each lamp's channel (a bed of dark glass, a fine bright rail each side), two satin panels let into the gloss deck fore
 * and aft of the core's slot with a bright line round each, chevron seams across the deck, and the chisel's edges at the point.
 */
function hoodDetail(b) {
  const [zb, zf] = RUN, dw = (z) => sec(z).dw, top = (x, z, l = 0.004) => [x, sec(z).top + l, z]
  for (const s of [1, -1]) {
    const x0 = LAMP_X[0] - 0.05, x1 = LAMP_X[1] + 0.04
    b.add('intake', onDeck([[s * x0 * dw(zb + 0.05), zb + 0.05], [s * x1 * dw(zb + 0.05), zb + 0.05], [s * x1 * dw(zf - 0.05), zf - 0.05], [s * x0 * dw(zf - 0.05), zf - 0.05]], 0.002))
    for (const x of [x0, x1]) b.add('chrome', rod(top(s * x * dw(zb + 0.05), zb + 0.05), top(s * x * dw(zf - 0.05), zf - 0.05), 0.0035, 4, 0.002))
    // the chisel: a bright edge from each corner of the deck to the point
    b.add('chrome', rod(top(s * dw(-6.9), -6.9, 0.003), [0, TIP[1] + 0.003, TIP[0]], 0.005, 4, 0.0015))
  }
  // the satin panels: long pointed shapes on the deck's middle, clear of the slot
  const IN = 0.42
  for (const [z0, z1] of [[-6.45, -5.28], [-2.96, -1.62]]) {
    const a = z0 + 0.22, c = z1 - 0.22
    const pts = [[0, z0], [IN * dw(a), a], [IN * dw(c), c], [0, z1], [-IN * dw(c), c], [-IN * dw(a), a]]
    b.add('dark', onDeck(faceUp(pts), 0.002))
    polyline([...pts, pts[0]].map(([x, z]) => top(x, z, 0.003)), 0.0022, 'steel', b)
  }
  // the seams: a chevron cut across the deck between the lamps, a fine bright line behind each
  for (const z of [-6.62, -5.1, -3.1, -1.5]) {
    const w = (LAMP_X[0] - 0.07) * dw(z), v = 0.06
    polyline([top(-w, z), top(0, z - v), top(w, z)], 0.0036, 'intake', b)
    polyline([top(-w, z + 0.016, 0.0035), top(0, z - v + 0.016, 0.0035), top(w, z + 0.016, 0.0035)], 0.0014, 'steel', b)
  }
}

// ---------------------------------------------------------------- the dash: a low binnacle in front of the pilot
const DASH = { phi: 40 * D, at: [0, 1.48, -0.926], X0: -0.78, X1: 0.78, Y0: -0.12, Y1: 0.14 }
const BROW = [[-0.78, 0.0], [-0.44, 0.03], [-0.33, 0.088], [-0.27, 0.105], [0.27, 0.105], [0.33, 0.088], [0.44, 0.03], [0.78, 0.0]]
const GRAY = 'rgba(190,196,206,', VIO = '#b47aff'
/** The dash's picture (A1: one wide screen in a raised center binnacle, switches down its flanks: the core and the airbrakes, no speed), drawn onto `c` again whenever an airbrake on it changes. */
export function dashArt(c, accent, brake) {
  const { X0, X1, Y0, Y1 } = DASH, S = c.width / (X1 - X0), A = accent
  const x = c.getContext('2d'), U = () => x.setTransform(S, 0, 0, -S, -X0 * S, Y1 * S)
  U(); x.lineJoin = 'miter'
  const path = (pts, close = true) => { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); if (close) x.closePath() }
  const poly = (pts, fill, stroke, lw = 0.003, al = 1) => { path(pts); x.globalAlpha = al; if (fill) { x.fillStyle = fill; x.fill() } if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw; x.stroke() } x.globalAlpha = 1 }
  const line = (pts, color, lw = 0.003, al = 1) => { path(pts, false); x.globalAlpha = al; x.strokeStyle = color; x.lineWidth = lw; x.stroke(); x.globalAlpha = 1 }
  const arc = (cx, cy, r, a0, a1, color, lw, al = 1) => { x.beginPath(); x.arc(cx, cy, r, a0, a1); x.globalAlpha = al; x.strokeStyle = color; x.lineWidth = lw; x.stroke(); x.globalAlpha = 1 }
  const rect = (a, b, w, h, color, al = 1) => { x.globalAlpha = al; x.fillStyle = color; x.fillRect(a, b, w, h); x.globalAlpha = 1 }
  const text = (str, cx, cy, h, color, o = {}) => { x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = o.al ?? 1; x.font = `${o.weight ?? 400} ${Math.round(h * S * 1.38)}px 'Monaspace Krypton', monospace`; x.textAlign = o.align ?? 'center'; x.textBaseline = 'middle'; x.fillStyle = color; x.fillText(str, (cx - X0) * S, (Y1 - cy) * S); x.restore(); U() }
  // the panel: satin black, a pale lip under the brow, a fine cut line
  x.fillStyle = '#050608'; x.fillRect(X0, Y0, X1 - X0, Y1 - Y0)
  line(BROW, GRAY + '0.5)', 0.009); line(BROW.map(([a, b]) => [a, b - 0.01]), A, 0.002, 0.5)
  const screen = (pts) => { poly(pts, '#020407', A, 0.0026); x.save(); path(pts); x.clip(); line([...pts, pts[0]], A, 0.014, 0.16); x.restore() }
  const core = (cx, cy, r) => {
    arc(cx, cy, r, 0, 7, VIO, r * 0.1, 0.3); arc(cx, cy, r, 0.25 * Math.PI, 1.9 * Math.PI, VIO, r * 0.2)
    poly([[cx, cy + r * 0.52], [cx + r * 0.3, cy], [cx, cy - r * 0.52], [cx - r * 0.3, cy]], VIO)
    for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6; line([[cx + Math.cos(a) * r * 1.2, cy + Math.sin(a) * r * 1.2], [cx + Math.cos(a) * r * 1.36, cy + Math.sin(a) * r * 1.36]], GRAY + '1)', r * 0.06, 0.7) }
  }
  const brakes = (cx, cy, w, h, out) => { [brake[0], brake[1]].forEach((v, k) => { const bx = cx + (k ? 1 : -1) * out - w / 2; poly([[bx, cy - h / 2], [bx + w, cy - h / 2], [bx + w, cy + h / 2], [bx, cy + h / 2]], null, v > 0.05 ? AMBER : A, 0.0024, v > 0.05 ? 1 : 0.7); if (v > 0.05) rect(bx + w * 0.2, cy - h / 2 + h * 0.08, w * 0.6, h * 0.84 * v, AMBER); else rect(bx + w * 0.2, cy - h / 2 + h * 0.08, w * 0.6, h * 0.1, A, 0.8) }) }
  const sw = (cx, cy, on) => { poly([[cx - 0.011, cy - 0.007], [cx + 0.011, cy - 0.007], [cx + 0.011, cy + 0.007], [cx - 0.008, cy + 0.007], [cx - 0.011, cy + 0.004]], '#7f858f', '#000', 0.0015); rect(cx - 0.007, cy - 0.003, 0.014, 0.0035, on === 2 ? AMBER : on ? A : '#1a1c20') }
  const ruler = (x0, x1, y, n) => { line([[x0, y], [x1, y]], GRAY + '1)', 0.0016, 0.5); for (let k = 0; k <= n; k++) line([[x0 + ((x1 - x0) * k) / n, y], [x0 + ((x1 - x0) * k) / n, y + (k % 4 ? 0.004 : 0.008)]], GRAY + '1)', 0.0016, 0.6) }
  for (const s of [1, -1]) { // the wings carry a lit line and a small mark each
    const w0 = BROW[s > 0 ? BROW.length - 2 : 1], w1 = BROW[s > 0 ? BROW.length - 1 : 0]
    line([[w0[0] + s * 0.03, w0[1] - 0.022], [w1[0], w1[1] - 0.019]], A, 0.003, 0.9)
    for (let k = 0; k < 6; k++) rect(w0[0] + s * (0.05 + k * 0.03) - 0.008, w0[1] - 0.04 - k * 0.0027, 0.016, 0.006, GRAY + '1)', k < 4 ? 0.8 : 0.25)
  }
  screen([[-0.215, 0.02], [-0.19, 0.088], [0.19, 0.088], [0.215, 0.02], [0.19, -0.065], [-0.19, -0.065]])
  // no speed here (owner, 2026-12-31: one number on the screen, the HUD's): the core in the middle, an airbrake mark each side of it
  core(0, 0.04, 0.03); brakes(0, 0.042, 0.016, 0.054, 0.156); ruler(-0.17, 0.17, -0.024, 32)
  line([[-0.104, 0.076], [-0.104, -0.01]], A, 0.0016, 0.4); line([[0.108, 0.076], [0.108, -0.01]], A, 0.0016, 0.4)
  for (const s of [1, -1]) [0.068, 0.044, 0.02].forEach((y, k) => sw(s * (0.258 + k * 0.01), y, s > 0 ? (k === 0 ? 2 : 1) : k < 2 ? 1 : 0))
}
function dash(b, col) {
  const { phi, at, X0, X1, Y0, Y1 } = DASH
  const place = (g) => put(g, { rx: -phi, y: at[1], z: at[2] })
  const outline = [...BROW, [X1, Y0], [X0, Y0]], shape = new THREE.Shape(outline.map(([a, c]) => new THREE.Vector2(a, c)))
  const face = flat(new THREE.ShapeGeometry(shape)), p = face.getAttribute('position'), uv = face.getAttribute('uv')
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - X0) / (X1 - X0), (p.getY(i) - Y0) / (Y1 - Y0))
  const c = document.createElement('canvas'); c.width = 1560; c.height = 260
  dashArt(c, col.main, [0, 0])
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8
  // Its own light: the picture as it is drawn, whatever lights the scene.
  b.mat('dash', new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide }))
  b.add('dash', place(face))
  const lip = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false }); lip.translate(0, 0, -0.031); b.add('black', place(lip))
  const body = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }); body.translate(0, 0, -0.151); body.scale(1, 0.985, 1); b.add('dark', place(body))
  for (let i = 0; i < BROW.length - 1; i++) b.add('glowSoft', place(rod([BROW[i][0], BROW[i][1] + 0.001, 0.002], [BROW[i + 1][0], BROW[i + 1][1] + 0.001, 0.002], 0.0018, 6)))
  return { canvas: c, tex }
}

// ---------------------------------------------------------------- the cab from within (the seat only)
/**
 * The canopy seen from inside it (owner, 2027-01-01: the Cyber Hornet's seat as the model, in UNDERTOW's own design):
 * the outside canopy's own plan and facets from its front hoop to its tail point, as dark glass that is darkest behind
 * and overhead and clears toward the front (ahead of the front hoop the windscreen is open, and looking forward the panes ahead of the eye are not drawn at all: they come in as the head turns up or aside, so the road and all over it is as it was);
 * a black faceted hoop at each station, a fine rail down each shoulder and down the roof's ridge, pointed collars
 * where they meet, the color as one line under the ridge, an amber lamp on each side of the front hoop for that
 * side's airbrake, the seat's headrest behind the eye, and a black coaming low along each side from the dash's wing
 * to the tail with the color inlaid and small claws up the glass.
 * One licence: the outside's flat roof is drawn up to a ridge (its own side facets carried on until they meet), so
 * the front hoop is a pointed arch that stands clear of the road and the eye has its headroom.
 * Stations [z, half width, shoulder, ridge], the heights from the eye. Flat facets, hard edges.
 */
const CAB = [[-0.35, 0.5, -0.12, 0.3], [0.9, 0.62, 0, 0.46], [2.3, 0.5, -0.04, 0.2]]
const CAB_TAIL = [3.7, -0.1], CAB_FOOT = -1.3
/** The coaming's line along the hull, right side: from a point at the dash's wing, round the cab's foot, to the tail's point. */
const COAMING = [[0.8, 1.42, -1.04], [0.7, 1.47, -0.8], [0.55, 1.505, -0.35], [0.575, 1.61, 0.2], [0.635, 1.715, 0.9], [0.58, 1.8, 1.6], [0.51, 1.795, 2.3], [0.26, 1.765, 3.0], [0, 1.74, 3.7]]
const COAMING_K = [0, 0.8, 1, 1, 1, 1, 1, 0.7, 0]
const DIA = (h, w) => [[h, 0], [0, w], [-h, 0], [0, -w]]
/** A hoop's section: a blade with its ridge toward the pilot. */
const HOOP = (d, w) => [[d * 0.55, 0], [d * 0.1, w / 2], [-d * 0.45, w / 2], [-d * 0.45, -w / 2], [d * 0.1, -w / 2]]
/**
 * A faceted bar through `path`: its section `sec` ([[along up, across]...]) at every point, `k(t)` of its size along the
 * way (0 a point). Every face is turned to face out, so a bar reads from either end.
 */
function bar(path, sec, up = [0, 1, 0], k = () => 1) {
  const P = path.map((p) => new THREE.Vector3(p[0], p[1], p[2])), n = P.length, U = new THREE.Vector3(up[0], up[1], up[2]), R = [], pos = [], m = sec.length
  for (let i = 0; i < n; i++) {
    const T = P[Math.min(n - 1, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize()
    const N = U.clone().addScaledVector(T, -U.dot(T)).normalize(), B = T.clone().cross(N), s = Math.max(0.0004, k(n > 1 ? i / (n - 1) : 0))
    R.push(sec.map(([a, c]) => P[i].clone().addScaledVector(N, a * s).addScaledVector(B, c * s).toArray()))
  }
  const out = (q, a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0]; if (Math.hypot(nx, ny, nz) < 1e-12) return; nx * (a[0] - q[0]) + ny * (a[1] - q[1]) + nz * (a[2] - q[2]) >= 0 ? pos.push(...a, ...b, ...c) : pos.push(...a, ...c, ...b) }
  for (let i = 0; i < n - 1; i++) {
    const q = lerp3(path[i], path[i + 1], 0.5)
    for (let j = 0; j < m; j++) { const a = R[i][j], b = R[i][(j + 1) % m], c = R[i + 1][(j + 1) % m], d = R[i + 1][j]; out(q, a, b, c); out(q, a, c, d) }
  }
  for (let j = 1; j < m - 1; j++) { out(lerp3(path[0], path[1], 0.5), R[0][0], R[0][j], R[0][j + 1]); out(lerp3(path[n - 2], path[n - 1], 0.5), R[n - 1][0], R[n - 1][j], R[n - 1][j + 1]) }
  return geo(pos)
}
/** A bar that is a point at each end, whole between: `path` with a short run in from each end. */
const lineBar = (path, r, up) => { const n = path.length, p = [path[0], lerp3(path[0], path[1], 0.12), ...path.slice(1, n - 1), lerp3(path[n - 1], path[n - 2], 0.12), path[n - 1]], last = p.length - 1; return bar(p, DIA(r, r), up, (t) => { const i = Math.round(t * last); return i === 0 || i === last ? 0 : 1 }) }
/** A pointed collar: from `a` toward `b`, `len` long, drawn to a point. */
const fang = (a, b, len, r, up = [0, 1, 0]) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1; return bar([a, lerp3(a, b, Math.min(1, len / d))], DIA(r, r * 0.7), up, (t) => 1 - t) }
/**
 * The cab's glass from within: a dark tint that deepens toward the tail and overhead and is thin at the front hoop, a
 * pale sheen down each roof pane, a bright edge where a pane turns away from the eye, and a fine scale etched along
 * the shoulder. One draw, nothing read from the world. No pow, no normalize (field.ts's rule).
 */
function cabGlass(accent, eyeZ) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { edge: { value: new THREE.Color(accent) }, tint: { value: new THREE.Color('#04060b') }, fade: { value: 1 }, zs: { value: new THREE.Vector2(CAB[0][0], 1.7) }, look: { value: 0 }, ahead: { value: eyeZ } },
    vertexShader: /* glsl */ `
      varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
      void main() { vUv = uv; vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 edge; uniform vec3 tint; uniform float fade; uniform vec2 zs; uniform float look; uniform float ahead;
      varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
      void main() {
        // Looking forward there is no glass over the road at all (the model, the Cyber Hornet: nothing overhead ahead):
        // the panes ahead of the eye come in only as the head turns up or aside (look, 0 to 1); behind the eye they are always there.
        float seen = max(clamp(look, 0.0, 1.0), smoothstep(ahead + 0.1, ahead + 0.6, vP.z));
        if (seen < 0.004) discard;
        vec3 V = vV * inversesqrt(max(dot(vV, vV), 0.000001));
        vec3 N = vN * inversesqrt(max(dot(vN, vN), 0.000001));
        float g = 1.0 - abs(dot(N, V));
        float fr = g * g * g * g;
        float aft = smoothstep(zs.x, zs.y, vP.z);
        float over = smoothstep(0.5, 0.95, vUv.y);
        float a = mix(0.1, 0.62, aft) + over * mix(0.16, 0.14, aft);
        float bd = (vUv.y - 0.76) * 7.0;
        float band = exp(-bd * bd) * step(0.5, vUv.y);
        // the etched scale: a tick every fiftieth of a unit along the shoulder, every fifth one longer, and a hairline over them
        float zt = vP.z * 50.0;
        float five = 1.0 - step(0.5, mod(floor(zt), 5.0));
        float up = vUv.y - 0.5;
        float tick = step(0.88, fract(zt)) * step(0.004, up) * (1.0 - step(mix(0.008, 0.016, five), up));
        float hair = step(0.02, up) * (1.0 - step(0.0215, up));
        float e = max(tick, hair) * (1.0 - 0.75 * aft);
        a += e * 0.1;
        vec3 cold = vec3(0.62, 0.8, 1.0);
        vec3 add = cold * (fr * 0.12 + band * 0.035 * (0.4 + 0.6 * aft)) + mix(cold, edge, 0.6) * e * 0.2;
        // premultiplied: all of it scaled by fade fades it (scene/ships/ShipCockpit.tsx)
        gl_FragColor = vec4(tint * a + add, clamp(a, 0.0, 0.9)) * (fade * seen);
      }`,
  })
}
/** The cab's glass panes, both sides: uv.y 0.5 at the shoulder, 1 at the ridge, less below the shoulder (its foot is inside the hull). */
function cabPanes(E) {
  const pos = [], uv = []
  const quad = (a, b, c, d) => { for (const p of [a, b, c, a, c, d]) { pos.push(p[0], p[1], p[2]); uv.push(p[2], p[3]) } }
  const zt = CAB_TAIL[0]
  for (const s of [1, -1]) {
    const sh = (i) => [s * CAB[i][1], E + CAB[i][2], CAB[i][0], 0.5], rg = (i) => [0, E + CAB[i][3], CAB[i][0], 1], ft = (i) => [s * CAB[i][1], E + CAB_FOOT, CAB[i][0], -0.5]
    for (let i = 0; i < 2; i++) { quad(ft(i), ft(i + 1), sh(i + 1), sh(i)); quad(sh(i), sh(i + 1), rg(i + 1), rg(i)) }
    quad(ft(2), [0, E + CAB_FOOT, zt, -0.5], [0, E + CAB_TAIL[1], zt, 0.5], sh(2))
    for (const p of [sh(2), [0, E + CAB_TAIL[1], zt, 0.75], rg(2)]) { pos.push(p[0], p[1], p[2]); uv.push(p[2], p[3]) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals()
  return g
}
/**
 * Build the cab. `b`: the hull's own parts (the coaming stays on the hull). `eye`: the eye in the body's space.
 * Built: { group (the glass, the frame and the seat: lifted with the eye on a tall screen, undertowCockpit.ts), line (the
 * color's line: its material), lamps [left, right] (the airbrakes' lamps: their materials) }.
 */
function cab(b, m, col, eye) {
  const E = eye[1], ze = eye[2], c = new Build(m)
  const sh = (i) => [CAB[i][1], E + CAB[i][2], CAB[i][0]], rg = (i) => [0, E + CAB[i][3], CAB[i][0]], ft = (i) => [CAB[i][1], E + CAB_FOOT, CAB[i][0]]
  const tail = [0, E + CAB_TAIL[1], CAB_TAIL[0]]
  const two = (on, key, g) => on.add(key, g, mir(g))
  // ---- the hoops: a leg up from the hull to the shoulder, then the pitch of the roof to the ridge. The front one faces the pilot; the two behind face forward.
  const hoop = (i, d, w, face) => two(c, 'black', bar([ft(i), sh(i), rg(i)], HOOP(d, w), [0, 0, face], (t) => 1 - 0.28 * Math.max(0, t * 2 - 1)))
  hoop(0, 0.024, 0.008, 1); hoop(1, 0.04, 0.03, -1); hoop(2, 0.03, 0.022, -1)
  // ---- the rails: down each shoulder and down the ridge, drawn to a point at the tail
  const toTail = (t) => Math.min(1, (1 - t) * 3)
  two(c, 'black', bar([sh(0), sh(1), sh(2), tail], DIA(0.008, 0.006), [0, 1, 0], toTail))
  c.add('black', bar([rg(0), rg(1), rg(2), tail], DIA(0.012, 0.009), [0, 1, 0], toTail))
  // ---- pointed collars where a hoop meets a rail
  two(c, 'black', fang(sh(0), sh(1), 0.2, 0.017)); c.add('black', fang(rg(0), rg(1), 0.22, 0.02))
  two(c, 'black', fang(sh(1), sh(0), 0.24, 0.02)); two(c, 'black', fang(sh(1), sh(2), 0.3, 0.02)); c.add('black', fang(rg(1), rg(0), 0.26, 0.022), fang(rg(1), rg(2), 0.3, 0.022))
  two(c, 'black', fang(sh(2), sh(1), 0.22, 0.015)); two(c, 'black', fang(sh(2), tail, 0.3, 0.015)); c.add('black', fang(rg(2), rg(1), 0.2, 0.016), fang(rg(2), tail, 0.3, 0.016))
  // ---- the color: one fine line under the ridge, from the front hoop to the last
  const under = (p) => [p[0], p[1] - 0.015, p[2]]
  c.add('cabLine', lineBar([under(rg(0)), under(rg(1)), under(rg(2))], 0.002, [0, 1, 0]))
  // ---- the seat's headrest behind the eye: a pointed blade between two shoulders, the color down its edges
  const hT = [0, E - 0.17, ze + 0.36], hN = [0.085, E - 0.25, ze + 0.33], hS = [0.27, E - 0.4, ze + 0.36], hB = [0.22, E - 1.0, ze + 0.4], hK = [0, E - 0.3, ze + 0.47], hF = [0, E - 0.45, ze + 0.325], hKb = [0, E - 1.0, ze + 0.52]
  const L = (p) => [-p[0], p[1], p[2]]
  c.add('black', shard([0, E - 0.5, ze + 0.41], [[hF, hT, hN], [hF, hN, hS], [hF, hS, hB], [hF, hB, L(hB)], [hF, L(hT), L(hN)], [hF, L(hN), L(hS)], [hF, L(hS), L(hB)], [hK, hT, hN], [hK, hN, hS], [hK, hS, hB], [hK, hB, hKb], [hK, hT, L(hN)], [hK, L(hN), L(hS)], [hK, L(hS), L(hB)], [hK, L(hB), hKb]]))
  const fwd = (p) => [p[0], p[1] + 0.004, p[2] - 0.005]
  two(c, 'cabLine', lineBar([fwd(hT), fwd(hN), fwd(hS)], 0.0018, [0, 0, 1]))
  c.mat('cabLine', m.hot(col.main, 0.5))
  const group = c.done(); group.name = 'cab'
  // ---- the airbrakes' lamps: a slim bar on the pilot's side of the front hoop's pitch, each side its own
  const lamps = [null, null]
  for (const s of [1, -1]) {
    const at = (t) => { const p = lerp3(sh(0), rg(0), t); return [p[0], p[1], p[2] + 0.0135] }
    const g = bar([at(0.42), at(0.46), at(0.78), at(0.82)], DIA(0.0025, 0.0035), [0, 0, 1], (t) => (t < 0.01 || t > 0.99 ? 0 : 1))
    const lamp = new THREE.Mesh(s > 0 ? g : mir(g), m.hot(AMBER, 0.015)); lamp.name = 'cabLamp'
    group.add(lamp); lamps[s > 0 ? 1 : 0] = lamp.material
  }
  // ---- the glass, drawn last of the cab
  const glass = new THREE.Mesh(cabPanes(E), cabGlass(col.main, ze)); glass.name = 'cabGlass'; group.add(glass)
  // ---- the coaming, on the hull: a black wall with a ridge, the color inlaid on its inner face, claws up the glass
  two(b, 'black', bar(COAMING, [[0.035, 0], [0, 0.02], [-0.3, 0.026], [-0.3, -0.026], [0, -0.02]], [0, 1, 0], (t) => COAMING_K[Math.round(t * (COAMING.length - 1))]))
  two(b, 'glowSoft', lineBar(COAMING.slice(1, 8).map(([x, y, z]) => [x - 0.014, y + 0.014, z]), 0.003, [0, 1, 0]))
  const foot = (z) => { let i = 0; while (i < COAMING.length - 2 && z > COAMING[i + 1][2]) i++; return lerp3(COAMING[i], COAMING[i + 1], (z - COAMING[i][2]) / (COAMING[i + 1][2] - COAMING[i][2])) }
  for (const z of [0.05, 0.5, 1.3, 1.9]) { const p = foot(z); two(b, 'black', fang([p[0], p[1] + 0.02, p[2]], [p[0] - 0.02, p[1] + 0.16, p[2] - 0.05], 0.14, 0.012, [0, 0, 1])) }
  return { group, line: group.children.find((x) => x.name === 'cabLine').material, lamps, glass: glass.material, eyeY: E }
}

// ---------------------------------------------------------------- livery: bold blocks, a race number, crisp panel cuts
const cut = (p, pts, lw = 0.014) => { p.line(pts, '#000', lw); p.line(pts.map(([a, b]) => [a + lw * 0.8, b + lw * 0.5]), 'rgba(190,200,215,0.5)', lw * 0.3) }
const aft = (p, a, b, fn) => { p.ctx.save(); p.ctx.transform(0, 1, 1, 0, a, b); fn(); p.ctx.restore() }
const NUM = '05'
const SPEC = { z0: -7.4, z1: 7.0, yh: 3.0, xw: 3.9 }
function livery(S, col, pale) {
  const A = col.main, ys = (z) => sec(z).ys, hw = (z) => sec(z).hw, dw = (z) => sec(z).dw
  const paint = (p, view) => {
    p.fill('#0a0a0c')
    if (view === 'side') {
      // hood flank: an accent spear from the nose; the chamfer above it is accent at the nose, then a slash, then black
      p.poly([[-7.4, 0.5], [-1.75, 0.5], [-1.25, ys(-1.25) - 0.03], [-6.9, ys(-6.9) - 0.01], [-7.4, 0.8]], A)
      p.line([[-6.9, ys(-6.9) - 0.02], [-1.3, ys(-1.3) - 0.05]], pale, 0.02)
      // the slash at the cab front, then the pod block with the number
      p.poly([[-0.15, 0.5], [2.0, 0.5], [2.75, 1.75], [-0.15, 1.75]], pale)
      p.text(NUM, 1.12, 1.08, 0.62, INK)
      p.poly([[2.2, 0.5], [2.55, 0.5], [3.3, 1.75], [2.95, 1.75]], A)
      p.poly([[2.75, 0.5], [2.86, 0.5], [3.61, 1.75], [3.5, 1.75]], A)
      p.text(HULL_NAME, 4.55, 1.2, 0.2, '#aeb4bf', { track: 6 })
      p.text('ONOSENDAI RACING DIVISION', 4.55, 0.96, 0.07, A, { weight: 400, track: 4 })
      p.poly([[2.4, 1.86], [7.0, 1.86], [7.0, 3.0], [2.4, 3.0]], A)
      p.text('256', 5.55, 2.16, 0.3, INK)
      p.text('G/S', 5.55, 1.95, 0.08, INK, { weight: 400, track: 3 })
      for (const z of [-5.9, -3.0, 0.55, 3.75]) cut(p, [[z, 0.4], [z + 0.45, 1.9]])
      cut(p, [[-0.1, 1.42], [5.2, 1.42]], 0.01)
      p.ticks(-4.4, 0.66, 0.9, 0.05, INK, 7); p.ticks(4.6, 0.72, 0.7, 0.06, '#aeb4bf', 5)
      p.tri(-2.2, 0.8, 0.08, INK, 0, 0.012)
      p.vent(3.9, 1.5, 0.8, 0.12, 6, 0.5)
    } else {
      // hood deck: black, nothing to read from the seat. Pods: the number, an accent slash, the airbrake bay.
      for (const s of [1, -1]) {
        p.poly([[-7.4, 0], [-6.9, (hw(-6.9) + 0.02) * s], [-5.0, (hw(-5.0) + 0.02) * s], [-5.3, dw(-5.3) * s], [-6.9, dw(-6.9) * s]], A)
        p.poly([[-4.9, (hw(-4.9) + 0.02) * s], [-4.76, (hw(-4.76) + 0.02) * s], [-5.06, dw(-5.06) * s], [-5.2, dw(-5.2) * s]], pale)
        p.poly([[-1.75, 1.08 * s], [-1.75, 2.3 * s], [-0.62, 2.3 * s], [-0.62, 1.08 * s]], A)
        p.poly([[-0.5, 1.08 * s], [-0.5, 2.3 * s], [1.75, 2.3 * s], [2.15, 1.08 * s]], pale)
        aft(p, 0.7, 1.62 * s, () => p.text(NUM, 0, 0, 0.56, INK))
        p.poly([[2.02, 2.3 * s], [1.9, 2.3 * s], [2.3, 1.08 * s], [2.42, 1.08 * s]], A)
        p.poly([[4.25, 1.1 * s], [4.25, 2.2 * s], [5.6, 2.2 * s], [5.6, 1.1 * s]], A)
        cut(p, [[4.25, 1.05 * s], [4.25, 2.3 * s]]); cut(p, [[-0.2, 1.04 * s], [5.4, 1.04 * s]], 0.012)
      }
      p.poly([[3.55, -1.02], [3.55, 1.02], [3.2, 1.02], [3.2, -1.02]], pale)
      for (const z of [-5.9, -3.0, -1.3]) cut(p, [[z, -S.xw], [z + 0.18, 0], [z, S.xw]], 0.01)
    }
  }
  const seams = (p, view) => {
    p.fill('#000')
    if (view === 'side') { p.line([[0.0, 1.47], [5.2, 1.47]], A, 0.014) }
    else for (const s of [1, -1]) { p.line([[-6.7, (dw(-6.7) - 0.006) * s], [-1.1, (dw(-1.1) - 0.014) * s], [0.3, (dw(0.3) - 0.014) * s]], A, 0.014) }
  }
  return { paint: makeLivery(S, paint), seams: makeLivery(S, seams) }
}
/** The livery's two pictures in `accent`, drawn once a color and kept (a seat, an outside and every light craft wear the same two). */
const liveries = new Map()
export function undertowLivery(accent) {
  let lv = liveries.get(accent)
  if (!lv) { lv = livery(SPEC, { main: accent }, PALE); lv.paint.tex.userData.kept = true; lv.seams.tex.userData.kept = true; liveries.set(accent, lv) }
  return lv
}

// ---------------------------------------------------------------- pictures for the lights
const pic = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t }
/** The antigrav light in the hollow: a long soft pool under the belly and one under each pad (the craft's plan, z across, x down). */
function underTex() {
  return pic(256, 256, (x, w, h) => {
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'lighter'
    // plan: u = (z + 8) / 16, v = (x + 4.5) / 9
    const blob = (z, px, rz, rx, k) => {
      const cx = ((z + 8) / 16) * w, cy = ((px + 4.5) / 9) * h, sx = (rz / 16) * w, sy = (rx / 9) * h
      x.save(); x.translate(cx, cy); x.scale(sx, sy)
      const g = x.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(255,255,255,${k})`); g.addColorStop(0.5, `rgba(255,255,255,${k * 0.35})`); g.addColorStop(1, 'rgba(255,255,255,0)')
      x.fillStyle = g; x.fillRect(-1, -1, 2, 2); x.restore()
    }
    blob(1.6, 0, 5.2, 1.9, 0.75); blob(-3.6, 0, 3.6, 0.9, 0.5)
    for (const s of [1, -1]) { blob(-4.4, 2.05 * s, 2.2, 0.9, 0.8); blob(3.6, 3.0 * s, 3.2, 1.2, 0.9) }
  })
}
/** The tail light, a decal: slanted bars drawing in toward a violet diamond (its own shape; in the spirit of the Skiff's rear glow). */
function tailTex(accent) {
  return pic(512, 128, (x, w, h) => {
    x.fillStyle = '#020203'; x.fillRect(0, 0, w, h)
    x.shadowColor = accent; x.shadowBlur = 10; x.fillStyle = accent
    for (const s of [1, -1]) for (let i = 0; i < 7; i++) {
      const a = w / 2 + s * (34 + i * 31), bw = 20 - i * 1.2, top = 26 + i * 3, bot = h - 26 - i * 3, lean = s * 16
      x.globalAlpha = 1 - i * 0.09
      x.beginPath(); x.moveTo(a + lean, top); x.lineTo(a + lean + s * bw, top); x.lineTo(a + s * bw, bot); x.lineTo(a, bot); x.closePath(); x.fill()
    }
    x.globalAlpha = 1; x.shadowColor = VIOLET; x.shadowBlur = 14; x.fillStyle = '#c9a2ff'
    x.beginPath(); x.moveTo(w / 2, 22); x.lineTo(w / 2 + 20, h / 2); x.lineTo(w / 2, h - 22); x.lineTo(w / 2 - 20, h / 2); x.closePath(); x.fill()
    x.shadowBlur = 0; x.fillStyle = accent; x.fillRect(0, h - 10, w, 3)
  })
}

/** Where each engine's mouth is. */
export const ENGINE_AT = [1.62, 1.1, 5.25 + 1.05 * 0.34]
export const HINGE = [1.62, 1.585, 2.3]
/** A flap's angle, degrees, folded to out. */
export const FLAP_DEG = [3, 58]
/** The body stands this far up in craft space (the study's own lift). */
export const LIFT = 0.05
export const PADS = [[2.05, -4.4, 0.9, 3], [-2.05, -4.4, 0.9, 3], [3.0, 3.6, 1.4, 4.6], [-3.0, 3.6, 1.4, 4.6]]

// ================================================================ the craft
// o.cockpit: from the seat, the cab from within in the canopy's place (o.eye: the eye in the body's space), the dash in, and none of the lights in the hollow and behind the hull (body.ts adds the field's part the seat sees); o.lite: the light craft, fewer small parts and no moving lights.
// o.speed: the speed light's material (field.ts speedMaterial); left out, an unlit lamp's dark.
// Built: { group, flaps [left, right] (turn about x), struts, tells [left, right] (from the seat only), speed (the speed light's material), dash, cab (from the seat only: cab()), plumes, under, tail }. The sparks are sparks.ts, built by body.ts.
export function undertow(m, col, o = {}) {
  const b = new Build(m), lite = !!o.lite
  const S = SPEC
  // ---- the body: a chisel point, one straight hood, the cab and engine deck. Flat facets, hard edges.
  const hl = hull(); hl.userData.topAt = 0.5; b.add('paint', hl)
  const edge = (f, z0, z1) => [f(z0), f(z1)]
  for (const s of [1, -1]) {
    // the two nose lines: a lit line down each shoulder from the cab to the point, a bright one down each lower chine
    const sh = (z) => [s * (sec(z).hw + 0.006), sec(z).ys + 0.004, z], lo = (z) => [s * (0.86 * sec(z).hw + 0.006), sec(z).bot + 0.2 * (sec(z).top - sec(z).bot), z]
    b.add('glow', rod(...edge(sh, -6.9, -1.1), 0.013, 6, 0.007)); b.add('glow', rod(sh(-6.9), [0, TIP[1] + 0.004, TIP[0] - 0.01], 0.012, 6)); b.add('glowSoft', rod(...edge(sh, -1.1, 0.4), 0.007, 6))
    if (!lite) for (let i = 0; i < ST.length - 1; i++) b.add('chrome', rod(lo(ST[i][0]), lo(ST[i + 1][0]), 0.01, 6))
  }
  // the Well Core lies inside the hood, caged: a flush slot of dark glass, the core's violet under it. NO gem on the nose.
  const slotPts = [[0, SLOT[0]], [0.05, SLOT[0] + 0.22], [0.05, SLOT[1] - 0.22], [0, SLOT[1]], [-0.05, SLOT[1] - 0.22], [-0.05, SLOT[0] + 0.22]]
  b.add('core', onDeck([[0, SLOT[0] + 0.3], [0.012, -4.1], [0, SLOT[1] - 0.3], [-0.012, -4.1]], 0.002))
  b.mat('core', m.hot(VIOLET, 0.9))
  if (!lite) {
    // the core itself, a long cut gem lying under the glass, and the cage's hoops across the slot
    const gem = new THREE.OctahedronGeometry(1, 0); gem.scale(0.034, 0.02, 0.62); b.add('gem', put(flat(gem), { y: sec(-4.1).top - 0.018, z: -4.1, rx: Math.atan2(sec(-5).top - sec(-3.2).top, 1.8) }))
    for (const z of [-4.62, -4.36, -4.1, -3.84, -3.58]) b.add('dark', rod([-0.05, sec(z).top + 0.006, z], [0.05, sec(z).top + 0.006, z], 0.004, 4))
    b.add('slot', onDeck(slotPts, 0.005))
    polyline([...slotPts, slotPts[0]].map(([x, z]) => [x, sec(z).top + 0.004, z]), 0.003, 'dark', b)
  }
  hoodSpeed(b)
  if (!lite) hoodDetail(b)
  // the light craft's lamp: dark, as an unlit one is
  b.mat('speed', o.speed ?? m.hot(LAMP.off[0], 0.03))
  // ---- the canopy: dark glass cut in flat facets like the hood: a raked windscreen, a flat roof, two side panes each side, a long tail pane
  const CAN = [[-0.35, 0.5, 2.0, 1.5, 0.2, 1.78, 1.5, 0.5], [0.9, 0.62, 2.14, 1.6, 0.26, 1.9, 1.6, 0.62], [2.3, 0.5, 2.0, 1.7, 0.18, 1.86, 1.7, 0.5]]
  const cr = [point(0, 1.33, -1.5), ...CAN.map((k) => oct(0, k)), point(0, 1.8, 3.7)]
  let dashOf = null, cabOf = null
  if (!o.cockpit) {
    b.add('glass', facets(cr, false, false))
    if (!lite) {
      for (let i = 0; i < cr.length - 1; i++) for (const j of [0, 1, 2, 5, 6, 7]) { const up = (q) => [q[0] * 1.004, q[1] + 0.004, q[2]]; b.add(j === 2 || j === 5 ? 'chrome' : 'gun', rod(up(cr[i][j]), up(cr[i + 1][j]), j === 2 || j === 5 ? 0.009 : 0.005, 6)) }
      for (let i = 1; i < 4; i++) for (const [j, k] of [[7, 0], [0, 1], [6, 7]]) b.add('gun', rod(cr[i][j], cr[i][k], 0.005, 6))
    }
    b.add('glow', rod([0, 2.146, 0.9], [0, 2.006, 2.3], 0.009, 6)); b.add('glow', rod([0, 2.006, 2.3], [0, 1.81, 3.66], 0.009, 6))
  } else {
    dashOf = dash(b, col)
    // from the seat the canopy is the cab from within (above); ahead of the dash the screen's foot is a chrome rail each side running to its point on the hood
    for (const j of [2, 5]) b.add('chrome', rod(cr[0][j], lerp3(cr[0][j], cr[1][j], 0.5), 0.009, 6))
    cabOf = cab(b, m, col, o.eye ?? [0, 1.9, -0.02])
  }
  b.add('paint', prism([[2.7, 1.8], [3.5, 2.06], [5.5, 1.78], [5.75, 1.46], [3.0, 1.6]], -0.11, 0.11, 0.03))
  // ---- the heat blades on the engine deck (the family tie to the Hornet's fans), and the tail light, a decal on the rear panel
  for (let i = -3; i <= 3; i++) b.add('steel', put(prism([[3.75, 1.74], [5.0, 2.02 - Math.abs(i) * 0.04], [5.5, 1.84 - Math.abs(i) * 0.03], [4.9, 1.56]], -0.012, 0.012, 0.004), { x: i * 0.22 + (i > 0 ? 0.16 : i < 0 ? -0.16 : 0), ry: -i * 1.2 * D }))
  b.add('dark', box(1.5, 0.34, 0.04, { y: 1.2, z: 5.21 }))
  b.add('tail', sheet([0.74, 1.04, 5.235], [-0.74, 1.04, 5.235], [-0.74, 1.36, 5.235], [0.74, 1.36, 5.235]))
  b.mat('tail', new THREE.MeshBasicMaterial({ map: tailTex(col.main), toneMapped: false, side: THREE.DoubleSide }))
  const flaps = [null, null], struts = [], tells = [null, null]
  for (const s of [1, -1]) {
    const f = (g) => (s > 0 ? g : mir(g))
    // ---- twin engine pods along the flanks: each a faceted blade, its nose a raked knife edge over a ramped intake, its top one flat plane for the airbrake
    const PX = 1.62, PST = [[-0.55, 0.5, 1.5, 0.7, 0.4, 1.36, 0.92, 0.34], [2.0, 0.52, 1.58, 0.66, 0.42, 1.42, 0.92, 0.34], [4.05, 0.52, 1.58, 0.66, 0.42, 1.42, 0.92, 0.34], [5.4, 0.42, 1.52, 0.68, 0.2, 1.3, 0.9, 0.2]]
    const BK = 0.2667 // the knife edge rises outboard, so the blade's top is one flat plane
    const edge0 = oct(PX, [-1.6, 0.48, 1.22, 1.196, 0.44, 1.214, 1.202, 0.44], 0.7).map(([x, y, z]) => [x, y + BK * (z + 1.6), z]), pr = [edge0, ...PST.map((k) => oct(PX, k))]
    b.add('paint', f(facets(pr)))
    // the intake: a dark mouth in the ramp under the knife edge, three vanes across it, a lit lip
    const rampAt = (x, t) => { const z0 = -1.6 + 0.7 * (x - (PX - 0.48)) / 0.96; const y0 = 1.196 + BK * (z0 + 1.6); return [x, y0 + (0.7 - y0) * t - 0.006, z0 + (-0.55 - z0) * t - 0.006] }
    b.add('intake', f(shard([PX, 5, 0], [[rampAt(PX - 0.3, 0.2), rampAt(PX + 0.3, 0.2), rampAt(PX + 0.3, 0.92)], [rampAt(PX - 0.3, 0.2), rampAt(PX + 0.3, 0.92), rampAt(PX - 0.3, 0.92)]])))
    if (!lite) for (const t of [0.38, 0.56, 0.74]) b.add('steel', f(rod(rampAt(PX - 0.3, t), rampAt(PX + 0.3, t), 0.012, 4)))
    b.add('glow', f(rod([edge0[7][0], edge0[7][1] + 0.006, edge0[7][2] - 0.008], [edge0[0][0], edge0[0][1] + 0.006, edge0[0][2] - 0.008], 0.012, 6)))
    // from the seat the flaps are behind you: each pod's knife edge carries a bar that lights amber as its airbrake comes out, at the view's edge
    if (o.cockpit) { const tell = new THREE.Mesh(f(rod([edge0[7][0] + 0.06, edge0[7][1] + 0.022, edge0[7][2] - 0.012], [edge0[0][0] - 0.06, edge0[0][1] + 0.022, edge0[0][2] - 0.012], 0.022, 6)), m.hot(AMBER, 0)); tell.name = 'tell'; tell.visible = false; tells[s > 0 ? 1 : 0] = tell }
    for (let i = 0; i < pr.length - 1; i++) { const q = (r) => [r[1][0] + 0.007, r[1][1] + 0.004, r[1][2]]; b.add(i ? 'glow' : 'glowSoft', f(rod(q(pr[i]), q(pr[i + 1]), i ? 0.012 : 0.007, 6))); if (!lite) b.add('chrome', f(rod(pr[i][2], pr[i + 1][2], 0.008, 6))) }
    // the root: a faceted wedge from the hood's shoulder to the pod's knife edge, so pod and cab are one piece. Its leading edge is lit.
    const rA = [0.53, 1.02, -2.05], rB = [1.17, 1.215, -1.53], rC = [1.16, 1.42, 0.2], rD = [1.0, 1.36, 0.2], rE = [1.15, 0.75, -0.5], rF = [0.68, 0.8, -0.5]
    b.add('black', f(shard([0.95, 1.08, -0.6], [[rA, rB, rC], [rA, rC, rD], [rA, rE, rB], [rA, rF, rE], [rB, rE, rC]])))
    b.add('glowSoft', f(rod(rA, rB, 0.008, 6))); if (!lite) b.add('chrome', f(rod(lerp3(rA, rC, 0.04), rC, 0.006, 6)))
    // ---- airbrakes: a flap on each pod, hinged at its front edge, a part of its own. Out, it shows an accent underside and a lit bay.
    const plan = [[-0.4, 0], [0.4, 0], [0.4, 1.5], [0.2, 1.75], [-0.4, 1.75]]
    const flap = new THREE.Group()
    const fm = (g, mat, name) => { const mesh = new THREE.Mesh(f(g), mat); mesh.name = name; flap.add(mesh) }
    fm(slab(plan, 0, 0.045, 0.012), m.shell, 'flap')
    fm(slab(plan.map(([x, z]) => [x * 0.94, 0.04 + z * 0.96]), -0.014, 0, 0.004), m.accent, 'flapUnder')
    // a lit edge down the flap's outer side and across its tip: the airbrake reads at the view's edge from the seat
    fm(rod([0.4, 0.05, 0.02], [0.4, 0.05, 1.5], 0.01, 6), m.glow, 'flapEdge'); fm(rod([0.2, 0.05, 1.75], [-0.4, 0.05, 1.75], 0.01, 6), m.glow, 'flapEdge')
    flap.position.set(HINGE[0] * s, HINGE[1], HINGE[2]); flap.rotation.x = -FLAP_DEG[0] * D
    flaps[s > 0 ? 1 : 0] = flap
    b.add('dark', f(slab(plan.map(([x, z]) => [1.62 + x * 0.92, 2.34 + z * 0.94]), 1.56, 1.583, 0.004)))
    b.add('glow', f(box(0.74, 0.016, 0.04, { x: 1.62, y: 1.588, z: 2.33 })))
    for (const dx of [-0.24, 0.2]) {
      // a strut: a unit long up its own y from its foot in the bay; body.ts turns and stretches it to the flap
      const g = new THREE.CylinderGeometry(0.02, 0.02, 1, 8); g.translate(0, 0.5, 0)
      const st = new THREE.Mesh(flat(g), m.chrome); st.name = 'strut'; st.position.set((1.62 + dx) * s, 1.57, 2.3 + 1.25); st.userData.side = s > 0 ? 1 : 0
      struts.push(st)
    }
    // ---- arms and pads: a small pair at the nose, a great pair at the tail
    b.add('black', f(slab([[0.3, -3.7], [1.85, -4.7], [2.15, -4.3], [2.05, -3.75], [0.4, -2.5]], 0.8, 0.92, 0.03)))
    b.add('black', f(slab([[1.9, 1.3], [2.9, 2.2], [3.08, 4.3], [2.6, 4.1], [1.9, 3.5]], 0.84, 1.0, 0.03)))
    b.add('glow', f(rod([0.44, 0.94, -3.79], [1.85, 0.94, -4.73], 0.016, 6))); b.add('glow', f(rod([1.92, 1.015, 1.27], [2.9, 1.015, 2.17], 0.018, 6)))
    // the pads are faceted blades too: a ridge on top, a knife edge each side, a flat sole for the light
    const padF = [point(2.05, 0.74, -6.25), oct(2.05, [-5.0, 0.26, 0.95, 0.5, 0.05, 0.78, 0.6, 0.2]), oct(2.05, [-3.9, 0.3, 0.97, 0.5, 0.06, 0.8, 0.6, 0.22]), point(2.05, 0.74, -2.75)]
    const padR = [point(3.0, 0.8, 0.6), oct(3.0, [2.3, 0.38, 1.1, 0.48, 0.07, 0.86, 0.6, 0.3]), oct(3.0, [4.5, 0.44, 1.14, 0.48, 0.08, 0.9, 0.6, 0.32]), point(3.0, 0.8, 6.45)]
    for (const [pd, x] of [[padF, 2.05], [padR, 3.0]]) {
      b.add('black', f(facets(pd, false, false)))
      const top = pd.map((r) => [x, r[0][1] + 0.006, r[0][2]])
      b.add('glow', f(rod(lerp3(top[1], top[0], 0.55), top[1], 0.011, 6, 0.004))); b.add('glow', f(rod(top[1], top[2], 0.011, 6))); b.add('glow', f(rod(top[2], lerp3(top[2], top[3], 0.55), 0.004, 6, 0.011)))
      if (!lite) for (let i = 0; i < 3; i++) for (const j of [1, 6]) b.add('chrome', f(rod(pd[i][j], pd[i + 1][j], 0.006, 6)))
    }
    b.add('sole', f(padLight(2.05, -5.5, -3.2, 0.19, 0.5))); b.add('sole', f(padLight(3.0, 1.6, 5.7, 0.3, 0.48)))
    // ---- a tail fin on each rear pad, leaning out
    b.add('paint', f(put(prism([[3.3, 1.08], [5.5, 2.5], [6.4, 2.5], [5.9, 1.0]], -0.04, 0.04, 0.015), { rz: -12 * D, x: 2.775, y: -0.08 })))
    b.add('glow', f(put(rod([0, 2.5, 6.4], [0, 1.02, 5.9], 0.015, 6), { rz: -12 * D, x: 2.775, y: -0.08 })))
    // ---- nose planes
    b.add('black', f(put(slab([[0, -0.4], [0.85, 0.75], [0.8, 1.0], [0, 0.4]], 0, 0.035, 0.012), { x: 0.2, y: 0.8, z: -5.9 })))
    b.add('glow', f(put(rod([0.02, 0.02, -0.4], [0.85, 0.02, 0.75], 0.012, 6), { x: 0.2, y: 0.8, z: -5.9 })))
    nozzle(b, 1.62 * s, 1.1, 5.25, 0.4, 1.05, lite)
  }
  b.mat('sole', m.hot(VIOLET, 2.0))
  const lv = undertowLivery(col.main)
  b.mat('paint', m.paint(lv.paint.tex, lv.seams.tex))
  b.parts.set('paint', b.parts.get('paint').map((g) => wear(g, S, g.userData.topAt ?? 0.8)))
  const body = b.done(); body.position.y = LIFT
  for (const fl of flaps) body.add(fl)
  for (const st of struts) body.add(st)
  for (const tl of tells) if (tl) body.add(tl)
  if (cabOf) body.add(cabOf.group)
  const find = (name) => body.children.find((c) => c.name === name)
  // ---- the lights that move (never on the light craft)
  let plumes = null, under = null
  if (!lite && !o.cockpit) {
    // the engines' light: both cones a unit long from the mouths, stretched by the spool
    const pb = new Build(m); for (const s of [1, -1]) plume(pb, ENGINE_AT[0] * s, ENGINE_AT[1], 0.36)
    plumes = pb.done(); plumes.position.z = ENGINE_AT[2]; body.add(plumes)
    for (const c of plumes.children) c.renderOrder = 3
    // the antigrav light in the hollow under the hull: violet, added to what is under it, seen round the hull's edges and from below
    const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }
    under = new THREE.Mesh(sheet([4.5, 0.3, -8], [4.5, 0.3, 8], [-4.5, 0.3, 8], [-4.5, 0.3, -8]), new THREE.MeshBasicMaterial({ map: underTex(), color: new THREE.Color(VIOLET), ...add }))
    // uv: u along z, v along x (underTex's plan)
    under.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], 2))
    under.name = 'under'; under.renderOrder = 2; body.add(under)
  }
  const group = new THREE.Group(); group.add(body)
  return { group, body, flaps, struts, tells, speed: find('speed').material, dash: dashOf, cab: cabOf, plumes, under, sole: find('sole').material, core: find('core').material, tail: find('tail').material, engine: [find('engine').material, find('engineRing').material] }
}
