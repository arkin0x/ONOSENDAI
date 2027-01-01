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
// o.cockpit: from the seat, the canopy glass off, the dash in, and none of the lights in the hollow and behind the hull (body.ts adds the field's part the seat sees); o.lite: the light craft, fewer small parts and no moving lights.
// o.speed: the speed light's material (field.ts speedMaterial); left out, an unlit lamp's dark.
// Built: { group, flaps [left, right] (turn about x), struts, tells [left, right] (from the seat only), speed (the speed light's material), dash, plumes, under, tail }. The sparks are sparks.ts, built by body.ts.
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
  let dashOf = null
  if (!o.cockpit) {
    b.add('glass', facets(cr, false, false))
    if (!lite) {
      for (let i = 0; i < cr.length - 1; i++) for (const j of [0, 1, 2, 5, 6, 7]) { const up = (q) => [q[0] * 1.004, q[1] + 0.004, q[2]]; b.add(j === 2 || j === 5 ? 'chrome' : 'gun', rod(up(cr[i][j]), up(cr[i + 1][j]), j === 2 || j === 5 ? 0.009 : 0.005, 6)) }
      for (let i = 1; i < 4; i++) for (const [j, k] of [[7, 0], [0, 1], [6, 7]]) b.add('gun', rod(cr[i][j], cr[i][k], 0.005, 6))
    }
    b.add('glow', rod([0, 2.146, 0.9], [0, 2.006, 2.3], 0.009, 6)); b.add('glow', rod([0, 2.006, 2.3], [0, 1.81, 3.66], 0.009, 6))
  } else {
    dashOf = dash(b, col)
    // from the seat the canopy's frame is its sills only: a chrome rail each side running to the point of the screen, low at the view's edges
    for (const j of [2, 5]) b.add('chrome', rod(cr[0][j], [cr[1][j][0] * 1.004, cr[1][j][1] + 0.004, cr[1][j][2]], 0.009, 6))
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
  return { group, body, flaps, struts, tells, speed: find('speed').material, dash: dashOf, plumes, under, sole: find('sole').material, core: find('core').material, tail: find('tail').material, engine: [find('engine').material, find('engineRing').material] }
}
