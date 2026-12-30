// @ts-nocheck
/**
 * model.ts - the Cyber Hornet's body as the owner approved it (onosendai/cyber-hornet-2026-12-29, round 4, R4 CRUCIBLE:
 * "Love it. Build it."), drawn with its own shape kit (kit.ts) and livery (livery.ts). Kept as the study drew it, line for
 * line, so the bike in the game is the one he approved; three things are the game's own:
 *
 * - its colours come from the Hornet's palette (palette.ts), never from any other table;
 * - its glass tyres are smoked glass without the study's light bending (a renderer's transmission pass draws the whole
 *   world a second time: too dear in the game), tinted the same;
 * - its heat sink fans are built apart (fanPair), so the look can open and fold them with the speed.
 *
 * Bike space: nose -Z, up +Y, right +X, ground y = 0, one unit one gibson at scale 1. Not typed, as the study was written;
 * hornetLook.ts is what the game calls.
 */
import { makeLivery } from './livery'
import { THREE, D, Build, fan, prism, slab, lathe, rod, tube, spring, box, bolt, loft, wear, put, both, mir, circ, crease, planar, curve, merge, flat, honeycomb, materials } from './kit'
import { hornetTwo as twoOf } from './palette'

const SPEC = { z0: -3.4, z1: 3.4, yh: 2.1, xw: 1.1 }
const INK = '#0a0a0c', WHITE = '#e9edf3'

// ---------------------------------------------------------------- the livery's vocabulary: race and engineering marks
const ring = (p, z, y, r, color, lw = 0.012, a0 = 0, a1 = 7) => { const c = p.ctx; c.beginPath(); c.arc(z, y, r, a0, a1); c.strokeStyle = color; c.lineWidth = lw; c.stroke() }
/** A panel gap: a dark cut with a fine bright lip. */
const cut = (p, pts, lw = 0.012) => { p.line(pts, '#000', lw); p.line(pts.map(([a, b]) => [a + lw * 0.8, b + lw * 0.5]), 'rgba(190,200,215,0.5)', lw * 0.3) }
const reg = (p, a, b, r, c) => { ring(p, a, b, r, c, 0.006); p.line([[a - r * 1.7, b], [a + r * 1.7, b]], c, 0.005); p.line([[a, b - r * 1.7], [a, b + r * 1.7]], c, 0.005) }
const note = (p, str, a, b, c, size = 0.03, o = {}) => p.text(str, a, b, size, c, { weight: 400, track: 3, ...o })
/** A warning plate: an outlined box, a hazard block at one end, a stencilled word. */
const warn = (p, a, b, w, h, c, word) => {
  p.poly([[a, b], [a + w, b], [a + w, b + h], [a, b + h]], INK, c, 0.006)
  p.danger(a + 0.008, b + 0.008, h * 1.3, h - 0.016, c, 3)
  p.text(word, a + h * 1.3 + (w - h * 1.3) / 2, b + h / 2, h * 0.44, c, { track: 3 })
}
/** A sticker: a filled lozenge with ink lettering (a made-up sponsor or system mark). */
const sticker = (p, a, b, w, h, fill, ink, word, o = {}) => {
  const k = o.slant ?? h * 0.35
  p.poly([[a + k, b], [a + w, b], [a + w - k, b + h], [a, b + h]], fill, o.edge ?? null, 0.006)
  p.text(word, a + w / 2, b + h / 2, h * (o.size ?? 0.6), ink, { track: o.track ?? 2 })
}
/** A roundel of the game's own: a ring, a triangle and a dot (not any air arm's). */
const roundel = (p, a, b, r, c, c2) => { p.dot(a, b, r, INK); ring(p, a, b, r, c, r * 0.16); p.tri(a, b, r * 0.62, c2, 0, r * 0.1); p.dot(a, b, r * 0.14, c) }
const bracket = (p, a, b, w, h, c, k = 0.04) => { for (const [x, y, sx, sy] of [[a, b, 1, 1], [a + w, b, -1, 1], [a + w, b + h, -1, -1], [a, b + h, 1, -1]]) p.line([[x + sx * k, y], [x, y], [x, y + sy * k]], c, 0.007) }
/** Draw on the plan so it reads from behind and above (the chase camera). */
const aft = (p, a, b, fn) => { p.ctx.save(); p.ctx.transform(0, 1, 1, 0, a, b); fn(); p.ctx.restore() }
const chevs = (p, za, n, half, c, step = 0.16, lw = 0.016) => { for (let i = 0; i < n; i++) { const z = za + i * step; p.line([[z + half * 0.7, -half], [z, 0], [z + half * 0.7, half]], c, lw) } }
/** Big race numerals with a keyline. */
const numeral = (p, str, a, b, size, c, o = {}) => { p.text(str, a + size * 0.03, b - size * 0.03, size, 'rgba(255,255,255,0.22)', o); p.text(str, a, b, size, c, o) }
/** A row of made-up cyberspace glyphs: small geometric marks. */
const glyphs = (p, a, b, s, c, seed = 3, n = 6) => {
  let q = seed
  for (let i = 0; i < n; i++) {
    q = (q * 16807) % 2147483647; const k = q % 5, x = a + i * s * 1.45
    if (k === 0) p.poly([[x, b], [x + s, b], [x + s / 2, b + s]], null, c, s * 0.14)
    else if (k === 1) { p.poly([[x, b], [x + s, b], [x + s, b + s], [x, b + s]], null, c, s * 0.14); p.dot(x + s / 2, b + s / 2, s * 0.14, c) }
    else if (k === 2) { p.line([[x, b], [x + s, b + s]], c, s * 0.14); p.line([[x, b + s], [x + s, b]], c, s * 0.14) }
    else if (k === 3) { ring(p, x + s / 2, b + s / 2, s * 0.45, c, s * 0.14); p.line([[x + s / 2, b], [x + s / 2, b + s]], c, s * 0.12) }
    else { p.line([[x, b], [x, b + s], [x + s, b + s]], c, s * 0.14); p.dot(x + s * 0.7, b + s * 0.3, s * 0.14, c) }
  }
}

/** Finish a bike: paint parts wear the livery, the rest merge by material. */
function finish(b, d) {
  const livery = makeLivery(SPEC, d.paint), seams = makeLivery(SPEC, d.seams)
  b.mat('paint', b.m.paint(livery.tex, d.noGlow ? null : seams.tex))
  const list = b.parts.get('paint') ?? []
  b.parts.set('paint', list.map((g) => wear(g, SPEC, d.topAt ?? 0.8)))
  const body = b.done()
  for (const f of d.fans ?? []) body.add(f)
  for (const x of d.extra ?? []) body.add(x)
  body.position.y = LIFT
  const group = new THREE.Group(); group.add(body)
  return { group, name: d.name, nick: d.nick, eye: d.eye, tailZ: d.tailZ, ribbons: d.ribbons, pools: d.pools, hudPitch: d.hudPitch ?? -10 }
}
/** A fender that hugs a tyre over part of its turn (the tyre stays in view). */
const fender = (z, R, w, a0, a1, lift = 0.03, cy = R) => lathe([[R + lift - 0.01, -w - 0.035], [R + lift + 0.02, -w * 0.55], [R + lift + 0.028, 0], [R + lift + 0.02, w * 0.55], [R + lift - 0.01, w + 0.035], [R - 0.07, w + 0.04], [R - 0.07, w + 0.022], [R + lift - 0.025, w + 0.014], [R + lift, w * 0.5], [R + lift + 0.006, 0], [R + lift, -w * 0.5], [R + lift - 0.025, -w - 0.014], [R - 0.07, -w - 0.022], [R - 0.07, -w - 0.04]], { at: [z, cy], a0: a0 * D, a1: a1 * D, closed: true, seg: 40 })
/** A round side cover with a bolt circle. */
function cover(b, key, z, y, r, x, s, n = 6, t = 0.05) {
  const pr = [[r, 0], [r, t * 0.6], [r * 0.82, t], [r * 0.3, t], [r * 0.3, t * 1.3], [0.001, t * 1.3]].map(([rr, ax]) => [rr, s * ax])
  b.add(key, lathe(s > 0 ? pr : pr.reverse(), { at: [z, y], x, seg: 32 }))
  for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI + 0.3; b.add('steel', bolt(x + s * t * 0.62, y + r * 0.9 * Math.cos(a), z + r * 0.9 * Math.sin(a), 0.016, s)) }
}
const sector = (z, y, r0, r1, a0, a1, n = 14) => { const o = [], i = []; for (let k = 0; k <= n; k++) { const a = (a0 + ((a1 - a0) * k) / n) * D; o.push([z + r1 * Math.sin(a), y + r1 * Math.cos(a)]); i.unshift([z + r0 * Math.sin(a), y + r0 * Math.cos(a)]) } return [...o, ...i] }

// ================================================================ R4 CRUCIBLE
/** The body is built where round 3 had it, then the whole bike is raised by LIFT to sit on the taller hoops. Inside crucible() the ground is at y = -LIFT. */
export const LIFT = 0.27
export function crucible(mats, col, opt = {}) {
  const open = opt.open ?? 1, acc = col.main, two = twoOf(col), chrome = !!col.chrome
  const b = new Build(mats)
  const R = 0.9, rim = 0.69, zF = -2.3, zR = 2.2, cy = R - LIFT, wF = 0.2, wR = 0.29
  const hf = hoop(b, { z: zF, cy, R, w: wF, rim }), hr = hoop(b, { z: zR, cy, R, w: wR, rim })

  // ---- front end: upside-down legs run from the head's lower end, under the cowl, down to a foot that clamps a yoke plate
  //      on the hoop's fixed carrier; a sprung radius rod ties the yoke's lower end back to the belly. Tucked under the
  //      frame so nothing crosses the cowl's lettering and roundel (owner, 2026-12-30: "can we fix this so hornet isn't
  //      obscured by machinery? maybe tuck that strut under the frame?")
  const top = [-1.44, 1.2], rake = Math.atan2(top[0] - zF, top[1] - cy), tc = hf.rc / Math.hypot(top[0] - zF, top[1] - cy)
  for (const s of [-1, 1]) {
    const F = (t, dx = 0) => [s * (0.29 + dx), cy + (top[1] - cy) * t, zF + (top[0] - zF) * t]
    b.add('chrome', rod(F(tc - 0.03), F(0.7), 0.042, 16))
    b.add('black', rod(F(0.64), F(1.0), 0.062, 18))
    b.add('accent', rod(F(0.64), F(0.67), 0.066, 18))
    b.add('gun', rod(F(1.0), F(1.03), 0.045, 12))
    b.add('gun', put(prism([[-0.11, -0.075], [0.11, -0.075], [0.13, 0.02], [0.08, 0.11], [-0.08, 0.11], [-0.13, 0.02]], s > 0 ? hf.cw : -0.35, s > 0 ? 0.35 : -hf.cw, 0.015), { y: F(tc)[1], z: F(tc)[2], rx: rake }))
    b.add('steel', bolt(s * 0.35, F(tc)[1], F(tc)[2], 0.036, s))
    const x0 = s > 0 ? hf.cw : -hf.cw - 0.05, x1 = x0 + 0.05, xo = s > 0 ? x1 : x0
    b.add('gun', prism(sector(zF, cy, hf.r0 + 0.012, hf.r1 + 0.03, 2, 116, 20), x0, x1, 0.012))
    b.add('accent', prism(sector(zF, cy, hf.rc - 0.008, hf.rc + 0.008, 7, 111, 20), s > 0 ? x1 : x0 - 0.006, s > 0 ? x1 + 0.006 : x0, 0.002))
    for (let k = 0; k < 8; k++) { const a = (6 + k * 15) * D; b.add('steel', bolt(xo, cy + (hf.r1 - 0.008) * Math.cos(a), zF + (hf.r1 - 0.008) * Math.sin(a), 0.016, s)) }
    const la = 108 * D, lp = [s * (hf.cw + 0.09), cy + hf.rc * Math.cos(la), zF + hf.rc * Math.sin(la)], le = [s * 0.31, 0.6, -1.36], at = (t) => lp.map((v, i) => v + (le[i] - v) * t)
    b.add('chrome', rod(lp, le, 0.024, 10)); b.add('black', rod(lp, at(0.4), 0.04, 12)); b.add('accent', spring(at(0.4), at(0.96), 0.045, 0.011, 6))
    b.add('steel', bolt(s * (hf.cw + 0.105), lp[1], lp[2], 0.03, s)); b.add('steel', rod([s * (hf.cw + 0.04), lp[1], lp[2]], [s * (hf.cw + 0.1), lp[1], lp[2]], 0.026, 10))
    b.add('dark', tube([F(tc + 0.05, 0.05), F(0.5, 0.075), F(0.95, 0.03), [s * 0.2, 1.18, -1.36]], 0.011, 6))
  }
  for (const t of [0.74, 0.99]) b.add('gun', put(prism([[-0.12, -0.03], [0.12, -0.03], [0.12, 0.03], [-0.12, 0.03]], -0.37, 0.37, 0.014), { y: cy + (top[1] - cy) * t, z: zF + (top[0] - zF) * t, rx: rake }))
  for (const s of [-1, 1]) for (const t of [0.74, 0.99]) b.add('steel', bolt(s * 0.372, cy + (top[1] - cy) * t, zF + (top[0] - zF) * t, 0.018, s))
  b.add('black', fender(zF, R, wF, -50, 22, 0.03, cy))

  // ---- trellis frame in the accent colour
  const H1 = [-1.42, 1.5], H2 = [-1.42, 1.24], T1 = [-0.85, 1.42], T2 = [-0.2, 1.36], A = [0.45, 1.26], Pv = [0.82, 0.8], L1 = [-0.75, 1.02], L2 = [0.0, 0.98]
  const fx = 0.215, V = (q, s) => [s * fx, q[1], q[0]]
  for (const s of [-1, 1]) {
    for (const [p0, p1] of [[H1, T1], [T1, T2], [T2, A], [A, Pv], [H2, L1], [L1, L2], [L2, Pv], [H2, T1], [T1, L1], [L1, T2], [T2, L2], [L2, A]]) b.add('accent', rod(V(p0, s), V(p1, s), 0.03, 12))
    for (const q of [H1, H2, T1, T2, A, L1, L2]) b.add('accent', put(new THREE.SphereGeometry(0.04, 12, 8), { x: s * fx, y: q[1], z: q[0] }))
    // subframe
    for (const [p0, p1] of [[A, [1.45, 1.5]], [[1.45, 1.5], [2.35, 1.7]], [Pv, [1.5, 1.3]], [[1.5, 1.3], [2.25, 1.62]], [[1.45, 1.5], [1.5, 1.3]]]) b.add('gun', rod([s * 0.17, p0[1], p0[0]], [s * 0.17, p1[1], p1[0]], 0.022, 10))
    // pivot plate
    b.add('gun', prism([[0.66, 0.6], [0.96, 0.58], [1.02, 0.96], [0.72, 1.02], [0.6, 0.8]], s > 0 ? 0.19 : -0.26, s > 0 ? 0.26 : -0.19, 0.015, [circ(0.82, 0.8, 0.05, 14)]))
    b.add('steel', bolt(s * 0.26, 0.8, 0.82, 0.045, s))
    for (const [bz, by] of [[0.7, 0.66], [0.92, 0.64], [0.96, 0.92], [0.74, 0.96]]) b.add('steel', bolt(s * 0.26, by, bz, 0.016, s))
  }
  b.add('gun', rod([0, 1.18, -1.385], [0, 1.6, -1.455], 0.075, 16))
  for (const q of [H1, H2, T2, A]) b.add('accent', rod(V(q, -1), V(q, 1), 0.026, 10))

  // ---- engine: crankcase, covers, a finned cylinder bank, cell canisters, pipes
  b.add('gun', prism([[-0.98, 0.44], [-0.62, 0.3], [0.38, 0.3], [0.64, 0.5], [0.62, 0.84], [0.22, 0.96], [-0.5, 0.93], [-0.98, 0.72]], -0.25, 0.25, 0.03))
  for (const s of [-1, 1]) {
    cover(b, 'steel', 0.28, 0.6, 0.2, s * 0.25, s, 8)
    cover(b, 'black', -0.72, 0.6, 0.12, s * 0.25, s, 5, 0.04)
    b.add('glow', lathe(s > 0 ? [[0.15, 0.056], [0.13, 0.056]] : [[0.13, -0.056], [0.15, -0.056]], { at: [0.28, 0.6], x: s * 0.25, seg: 32 }))
    for (const zc of [-0.5, -0.3, -0.1]) {
      b.add('steel', rod([s * 0.2, 0.8, zc], [s * 0.37, 0.8, zc], 0.062, 16))
      b.add('black', rod([s * 0.37, 0.8, zc], [s * 0.39, 0.8, zc], 0.05, 16))
      b.add('glow', rod([s * 0.39, 0.8, zc], [s * 0.394, 0.8, zc], 0.03, 12))
      b.add('accent', rod([s * 0.3, 0.8, zc], [s * 0.315, 0.8, zc], 0.066, 16))
    }
    // exhaust: header, a run under the engine, a short can
    b.add('chrome', tube([[s * 0.13, 1.02, -0.92], [s * 0.15, 0.86, -1.16], [s * 0.19, 0.46, -1.13], [s * 0.23, 0.2, -0.7], [s * 0.3, 0.19, 0.2], [s * 0.4, 0.3, 0.85]], 0.045, 10))
    b.add('gun', rod([s * 0.4, 0.3, 0.82], [s * 0.43, 0.47, 1.56], 0.09, 18))
    b.add('black', rod([s * 0.43, 0.47, 1.56], [s * 0.432, 0.482, 1.62], 0.075, 18))
    b.add('glowSoft', rod([s * 0.432, 0.482, 1.6], [s * 0.4325, 0.485, 1.625], 0.05, 14))
    b.add('steel', rod([s * 0.405, 0.33, 0.95], [s * 0.407, 0.34, 0.99], 0.095, 18), rod([s * 0.425, 0.44, 1.42], [s * 0.427, 0.45, 1.46], 0.095, 18))
    // coolant hoses, outboard of the frame's lower tube (owner, 2026-12-31: nothing crossing the struts)
    b.add('dark', tube([[s * 0.2, 1.06, -1.26], [s * 0.305, 1.11, -1.05], [s * 0.27, 0.99, -0.85]], 0.026, 8))
    b.add('steel', rod([s * 0.25, 1.085, -1.17], [s * 0.265, 1.1, -1.13], 0.031, 10))
  }
  const tilt = -0.62
  // The grate and its box sit between the frame's side tubes, clear of them (owner, 2026-12-31: "it's still overlapping
  // with struts"): the tubes' inner faces stand at 0.185 either side (0.175 at their joints), so the box is 0.32 wide,
  // the slats 0.3 and the cap 0.3, checked by intersecting every part's mesh (scripts in the PR's notes).
  const GW = 0.15
  b.add('dark', box(2 * GW + 0.02, 0.34, 0.3, { y: 1.02, z: -0.66, rx: tilt }))
  // the grate's slats stop short of the coolant hoses at their front (owner, 2026-12-30: "make it smaller on the inside
  // so it doesnt cut other geometry"): 0.26 deep, not 0.37, their back edges where they were
  // Each slat keeps its front edge; the upper ones are cut short at the back so none runs up into the tub's underside
  // (at about 1.13 over the grate).
  for (let k = 0; k < 7; k++) {
    const y = 0.952 + k * 0.034, z = -0.54 - k * 0.025, up = -Math.sin(tilt), along = Math.cos(tilt)
    const fy = y - 0.13 * up, fz = z - 0.13 * along, d = Math.min(0.26, (1.125 - fy - 0.006) / up)
    if (d > 0.04) b.add('steel', box(2 * GW, 0.012, d, { y: fy + (d / 2) * up, z: fz + (d / 2) * along, rx: tilt }))
  }
  b.add('black', put(prism([[-0.19, -0.04], [0.19, -0.04], [0.17, 0.04], [-0.17, 0.04]], -GW, GW, 0.015), { y: 1.17, z: -0.77, rx: tilt }))
  // radiator with a real mesh face
  b.add('dark', box(0.52, 0.62, 0.05, { y: 0.84, z: -1.27, rx: 0.22 }))
  b.mat('mesh', mats.grille(9, 11)); b.add('mesh', put(new THREE.PlaneGeometry(0.48, 0.58), { y: 0.84, z: -1.302, rx: 0.22, ry: Math.PI, order: 'XYZ' }))
  for (const s of [-1, 1]) b.add('gun', box(0.03, 0.66, 0.07, { x: s * 0.265, y: 0.84, z: -1.27, rx: 0.22 }))

  // ---- swingarm, shock, hugger
  for (const s of [-1, 1]) {
    const x0 = s > 0 ? 0.345 : -0.405
    b.add('gun', prism([[0.72, 0.93], [1.5, 0.9], [1.8, 0.86], [1.87, 0.62], [1.77, 0.35], [1.5, 0.5], [0.72, 0.63], [0.66, 0.78]], x0, x0 + 0.06, 0.016, [[[1.0, 0.72], [1.4, 0.68], [1.5, 0.74], [1.4, 0.82], [1.0, 0.86]], circ(0.82, 0.8, 0.05, 12)]))
    // the yoke plate on the rear hoop's fixed carrier, and the standoffs that tie it to the swingarm
    const y0 = s > 0 ? hr.cw : -hr.cw - 0.05, y1 = y0 + 0.05
    b.add('gun', prism(sector(zR, cy, hr.r0 + 0.012, hr.r1 + 0.03, -128, -22, 20), y0, y1, 0.012))
    b.add('accent', prism(sector(zR, cy, hr.rc - 0.008, hr.rc + 0.008, -123, -27, 20), s > 0 ? y1 : y0 - 0.006, s > 0 ? y1 + 0.006 : y0, 0.002))
    for (const a of [-110, -90, -70]) { const py = cy + hr.rc * Math.cos(a * D), pz = zR + hr.rc * Math.sin(a * D); b.add('steel', rod([s * (hr.cw + 0.05), py, pz], [s * 0.345, py, pz], 0.032, 12), bolt(s * 0.405, py, pz, 0.032, s)) }
    for (const a of [-124, -50, -38, -26]) b.add('steel', bolt(s > 0 ? y1 : y0, cy + (hr.r1 - 0.008) * Math.cos(a * D), zR + (hr.r1 - 0.008) * Math.sin(a * D), 0.016, s))
  }
  b.add('gun', rod([-0.35, 0.78, 0.95], [0.35, 0.78, 0.95], 0.05, 12))
  b.add('accent', spring([0, 1.24, 0.72], [0, 0.9, 1.22], 0.075, 0.017, 8)); b.add('chrome', rod([0, 1.26, 0.7], [0, 0.88, 1.24], 0.03, 10))
  b.add('black', fender(zR, R, wR, -74, -16, 0.03, cy))

  // ---- body: nose cowl, body tub, belly panels, kicked-up tail; all wear the livery
  const cowl = loft([[-2.6, 1.42, 1.37, 0.02, 2.2], [-2.3, 1.56, 1.24, 0.2, 2.6], [-1.9, 1.7, 1.14, 0.33, 3], [-1.4, 1.76, 1.16, 0.37, 3], [-0.95, 1.72, 1.24, 0.34, 3]], { t0: -2.25, t1: 2.25, thick: 0.014, N: 40 })
  b.add('paint', cowl.g)
  const TUB = [[-1.3, 1.6, 1.22, 0.3, 3], [-0.5, 1.62, 1.14, 0.34, 3.2], [0.4, 1.54, 1.1, 0.33, 3.2], [1.1, 1.5, 1.24, 0.26, 3], [1.55, 1.52, 1.34, 0.2, 3]]
  const tub = loft(TUB, { N: 40 })
  // the real ONOSENDAI logo: a decal on each flank of the tub, in its own colours (chrome on the Singularity bike)
  if (opt.logo) { b.mat('logo', logoMat(mats, opt.logo, chrome)); for (const s of [-1, 1]) b.add('logo', flankPatch(TUB, s, LOGO_Z[0], LOGO_Z[1], LOGO_Y, (LOGO_Z[1] - LOGO_Z[0]) / opt.logo.aspect)) }
  b.add('paint', tub.g)
  for (const s of [-1, 1]) b.add('paint', prism([[-1.34, 0.98], [-0.78, 0.86], [-0.08, 0.5], [0.3, 0.2], [-0.95, 0.2], [-1.38, 0.52]], s > 0 ? 0.3 : -0.34, s > 0 ? 0.34 : -0.3, 0.016))
  for (const s of [-1, 1]) for (const [bz, by] of [[-1.28, 0.9], [-0.82, 0.8], [-0.14, 0.46], [0.16, 0.25], [-0.9, 0.26], [-1.3, 0.56]]) b.add('steel', bolt(s * 0.34, by, bz, 0.016, s))
  const tail = loft([[1.0, 1.5, 1.32, 0.2, 3.4], [1.6, 1.63, 1.43, 0.25, 3.6], [2.3, 1.8, 1.62, 0.22, 3.8], [2.98, 1.96, 1.86, 0.13, 3.8]], { N: 36 })
  b.add('paint', tail.g)
  // tail light: a strong bar with a core
  b.add('glow', box(0.3, 0.07, 0.02, { y: 1.91, z: 2.99 })); b.add('white', box(0.2, 0.022, 0.024, { y: 1.91, z: 2.992 }))
  for (const s of [-1, 1]) b.add('glow', box(0.012, 0.03, 0.5, { x: s * 0.2, y: 1.79, z: 2.55, rx: -0.23 }))
  // nose lamp bar in a dark housing
  b.add('dark', box(0.34, 0.07, 0.1, { y: 1.3, z: -2.33 })); b.add('white', box(0.28, 0.024, 0.02, { y: 1.3, z: -2.385 }))
  // canopy: the rider's tuck, under dark glass, with a lit sill
  const can = loft([[-2.08, 1.66, 1.56, 0.08, 2.2], [-1.65, 1.95, 1.56, 0.25, 2.3], [-0.9, 2.06, 1.56, 0.31, 2.4], [0.1, 1.97, 1.5, 0.31, 2.4], [0.95, 1.77, 1.46, 0.23, 2.3], [1.5, 1.62, 1.5, 0.08, 2.2]], { t0: -1.5, t1: 1.5, N: 44, cap: false })
  // From the saddle (opt.seat) the visor (visor.ts) takes the canopy's place: no outside glass, rails, bars or dash.
  if (!opt.seat) b.add('glass', can.g)
  if (!opt.seat) for (const t of [-1.5, 1.5]) b.add('glow', tube(can.rail(t, 0.004, 2, 42), 0.007, 5, 2))
  // inside the cockpit: bars and a dash
  if (!opt.seat) for (const s of [-1, 1]) { b.add('dark', rod([s * 0.08, 1.7, -1.42], [s * 0.3, 1.64, -1.28], 0.018, 8)); b.add('black', rod([s * 0.2, 1.667, -1.345], [s * 0.3, 1.64, -1.28], 0.026, 10)) }
  if (!opt.seat) { b.add('black', box(0.34, 0.02, 0.2, { y: 1.74, z: -1.6, rx: -0.5 })); b.add('glowDim', box(0.26, 0.004, 0.02, { y: 1.762, z: -1.56, rx: -0.5 })) }

  // ---- the heat sink: Broadside's twin broad honeycomb fans, on outriggers at the tail's shoulders. The middle stays clear.
  const fp = FAN_PIVOT
  const fans = opt.fans === false ? [] : fanPair(mats, open)
  for (const s of [-1, 1]) { b.add('gun', rod([s * 0.14, fp[1], fp[2]], [s * (fp[0] + 0.02), fp[1], fp[2]], 0.07, 14), box(0.22, 0.05, 0.3, { x: s * 0.34, y: fp[1] - 0.085, z: fp[2] - 0.13 })); b.add('steel', bolt(s * 0.38, fp[1] - 0.06, fp[2] - 0.22, 0.018, 1, 'y'), bolt(s * 0.38, fp[1] - 0.06, fp[2] - 0.09, 0.018, 1, 'y')) }
  // ---- Singularity core: no smoke round it (owner, 2026-12-30: "we can get rid of the fog puffs on the singularity
  //      colorway"); its black and chrome stay
  const extra = []

  const paint = (p, view) => {
    p.fill(INK)
    if (view === 'side') {
      // cowl
      cut(p, [[-2.2, 1.3], [-1.75, 1.2], [-1.0, 1.3]]); cut(p, [[-1.62, 1.2], [-1.5, 1.72]])
      p.text('CYBER HORNET', -1.52, 1.5, 0.105, acc, { track: 4 })
      note(p, 'ONOSENDAI RACING DIVISION', -1.52, 1.4, two, 0.03)
      p.danger(-2.28, 1.33, 0.36, 0.05, acc, 6)
      roundel(p, -2.02, 1.5, 0.075, acc, two)
      // tub
      // the tub flank is kept clear for the logo decal; small print sits under and behind it
      sticker(p, 1.04, 1.39, 0.3, 0.06, acc, INK, 'R4')
      note(p, 'CH-128 / SER 0x0080', 1.2, 1.31, two, 0.026)
      glyphs(p, 0.5, 1.165, 0.036, acc, 11, 6)
      warn(p, -0.62, 1.16, 0.4, 0.055, acc, 'NO STEP')
      // belly panel: the big number
      numeral(p, '128', -0.76, 0.58, 0.4, acc, { track: -2 })
      note(p, 'G/S MAX', -0.38, 0.33, two, 0.04); p.ticks(-1.2, 0.26, 0.3, 0.05, two, 5)
      bracket(p, -1.3, 0.24, 1.2, 0.68, 'rgba(233,237,243,0.5)', 0.05)
      // tail
      cut(p, [[1.55, 1.4], [1.7, 1.66]])
      p.text('HORNET', 2.05, 1.66, 0.09, acc, { track: 5, rot: 0.23 })
      warn(p, 2.3, 1.77, 0.42, 0.055, acc, 'HEAT SINK')
      note(p, 'FAN DEPLOY > 32 G/S', 2.0, 1.56, two, 0.026, { rot: 0.23 })
    } else {
      chevs(p, -2.3, 4, 0.16, acc, 0.15)
      aft(p, 2.3, 0, () => { p.text('128', 0, 0, 0.2, acc) })
      p.line([[1.1, -0.12], [2.9, -0.06]], acc, 0.01); p.line([[1.1, 0.12], [2.9, 0.06]], acc, 0.01)
      aft(p, 1.5, 0, () => note(p, 'CYBER HORNET', 0, 0, two, 0.04))
    }
  }
  const seams = (p, view) => {
    p.fill('#000')
    if (view === 'side' && !chrome) { p.poly([[-2.34, 1.44], [-2.1, 1.53], [-2.1, 1.555], [-2.36, 1.46]], acc); p.line([[1.2, 1.385], [2.9, 1.9]], acc, 0.012); p.line([[-1.3, 0.94], [-0.78, 0.83], [-0.1, 0.47]], acc, 0.012) }
  }
  return finish(b, { name: 'R4', nick: 'CRUCIBLE', paint, seams, noGlow: chrome, fans, extra, eye: [0, 1.78 + LIFT, 0.05], tailZ: zR + 0.35, ribbons: [{ y: 0.03, x0: -wR, x1: wR }], pools: [[zF, 1.2], [zR, 1.3]] })
}

/** Where the fans turn, in the body's own space (the bike is raised by LIFT over it). */
export const FAN_PIVOT = [0.52, 1.52, 1.5]
/** The two heat sink fans, `open` 0 (folded) to 1 (sunbursts), in the body's space: right then left. */
export function fanPair(mats, open) {
  const k = 0.6 + 0.4 * open, fp = FAN_PIVOT
  const fo = (side) => fan(mats, { pivot: fp, style: 'broad', side, open, hub: 0.12, phis: [16, 38, 60, 82], phiFold: 86, lengths: [2.0, 2.1, 1.9, 1.55].map((l) => l * k), tauOpen: 46, tauFold: 82, yaw: 16, yawFold: 2 })
  return [fo(1), fo(-1)]
}

/** How far apart the four blades start, as a share of the whole motion: the first leads, each next a little after. */
export const FAN_STAGGER = 0.12
/**
 * The two fans built once, at full length, and moved (kit.ts fan pose): `set(open)` lays them at `open` (0 folded, 1
 * open, a little past either end for a soft settle), the blades staggered one after another and each as long as
 * fanPair's at that share (0.6 of its length folded). Returns the two groups and the setter.
 */
export function fanRig(mats) {
  const pair = fanPair(mats, 1)
  const opens = [0, 0, 0, 0], reach = [1, 1, 1, 1]
  const set = (open) => {
    for (let i = 0; i < 4; i++) {
      // Opening, the first blade leads; folding, the last folds first (the same lag either way round).
      const t = open - FAN_STAGGER * i * (1 - Math.min(1, Math.max(0, open)))
      opens[i] = Math.min(1.06, Math.max(-0.02, t))
      reach[i] = (0.6 + 0.4 * Math.min(1, Math.max(0, opens[i])))
    }
    for (const g of pair) g.userData.pose(open, opens, reach)
  }
  set(0)
  return { fans: pair, set }
}

// ================================================================ round 4 parts
/**
 * A tall hubless hoop: a glass tyre on a turning rim whose lips are the light, round a fixed ribbed carrier you can see through.
 * The axle line is at height cy. Returns the carrier's size, for the yokes that grip it.
 */
function hoop(b, { z, cy, R, w, rim, glowW = 0.075, carrier = 0.1 }) {
  const at = [z, cy], sec = [], h = R - rim, rm = rim + h * 0.42, T0 = Math.PI / 2 + 0.62, p = 0.78, q = 0.9, n = 64
  for (let i = 0; i <= n; i++) {
    const t = -T0 + (2 * T0 * i) / n, sn = Math.sin(t), cs = Math.cos(t)
    let r = cs >= 0 ? rm + (R - rm) * Math.pow(cs, q) : rm - (rm - rim) * Math.pow(-cs / -Math.cos(T0), 1.0)
    const ax = w * Math.sign(sn) * Math.pow(Math.abs(sn), p) * (cs >= 0 ? 1 : 1 - 0.3 * (-cs / -Math.cos(T0)))
    // three grooves cut round the crown
    for (const g of [-0.36, 0, 0.36]) if (Math.abs(t - g) < 0.04) r -= 0.014
    sec.push([r, ax])
  }
  b.add('tyre', lathe(sec, { at, seg: 128, sm: 60 }))
  const bead = w * 0.7
  // a band of light on the rim's barrel, under the glass: the tyre is lit from inside
  b.add('glowSoft', lathe([[rim + 0.016, -bead * 0.78], [rim + 0.016, bead * 0.78]], { at, seg: 96 }))
  b.add('black', lathe([[rim + 0.012, -bead - 0.012], [rim + 0.012, -bead + 0.02], [rim - 0.02, -bead + 0.05], [rim - 0.02, bead - 0.05], [rim + 0.012, bead - 0.02], [rim + 0.012, bead + 0.012], [rim - 0.075, bead + 0.012], [rim - 0.075, bead - 0.03], [rim - 0.06, bead - 0.06], [rim - 0.06, -bead + 0.06], [rim - 0.075, -bead + 0.03], [rim - 0.075, -bead - 0.012]], { at, seg: 96, closed: true }))
  for (const s of [-1, 1]) {
    b.add('glow', lathe(s > 0 ? [[rim + 0.004, bead + 0.016], [rim - glowW, bead + 0.016]] : [[rim - glowW, -bead - 0.016], [rim + 0.004, -bead - 0.016]], { at, seg: 96 }))
    b.add('steel', lathe(s > 0 ? [[rim - glowW - 0.004, bead + 0.02], [rim - glowW - 0.018, bead + 0.014]] : [[rim - glowW - 0.018, -bead - 0.014], [rim - glowW - 0.004, -bead - 0.02]], { at, seg: 96 }))
  }
  const A = (a, r) => [z + r * Math.sin(a), cy + r * Math.cos(a)]
  const r1 = rim - 0.085, r0 = r1 - carrier, cw = bead * 0.92
  b.add('gun', lathe([[r1, -cw], [r1, cw], [r0 + 0.02, cw], [r0, cw - 0.03], [r0, -cw + 0.03], [r0 + 0.02, -cw]], { at, seg: 96, closed: true }))
  b.add('glowSoft', lathe([[r0 - 0.003, 0.02], [r0 - 0.003, -0.02]], { at, seg: 96 }))
  for (let i = 0; i < 36; i++) { const a = (i / 36) * 2 * Math.PI, [rz, ry] = A(a, r0 - 0.004); b.add('dark', put(box(cw * 1.5, 0.03, 0.024), { y: ry, z: rz, rx: -a })) }
  for (const s of [-1, 1]) for (let i = 0; i < 24; i++) { const [bz, by] = A((i / 24) * 2 * Math.PI, (r0 + r1) / 2 + 0.01); b.add('steel', bolt(s * cw, by, bz, 0.017, s)) }
  for (const s of [-1, 1]) b.add('steel', lathe(s > 0 ? [[r1 + 0.03, cw + 0.004], [r1 - 0.004, cw + 0.004]] : [[r1 - 0.004, -cw - 0.004], [r1 + 0.03, -cw - 0.004]], { at, seg: 96 }))
  return { cw, r0, r1, rc: (r0 + r1) / 2, bead }
}

const FONT = "'Monaspace Argon', 'DejaVu Sans Mono', monospace"
/**
 * The glass tyre's pictures. Round the tyre (u) by across its section (v): a tread of swept sipes on the crown, and
 * ONOSENDAI lettered round both walls. `glow` is what the light inside the glass picks out (lettering bright, tread faint).
 */
function glassTyreTex(chrome, words = 'ONOSENDAI  ///  ') {
  const W = 4096, H = 512
  const mk = (fill) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.fillStyle = fill; x.fillRect(0, 0, W, H); return [c, x] }
  const [cm, m] = mk(chrome ? '#030304' : '#ffffff'), [cb, bb] = mk('#808080'), [cg, g] = mk('#000000')
  const mid = H / 2, c1 = H * 0.7
  for (const [x, col, lw] of [[m, chrome ? '#000000' : '#aeb6c4', 9], [bb, '#101010', 9], [g, '#474747', 5]]) {
    x.strokeStyle = col; x.lineWidth = lw; x.lineCap = 'round'
    for (let u = 0; u < W; u += 64) for (const s of [-1, 1]) { x.beginPath(); x.moveTo(u + 8, mid + s * 12); x.lineTo(u + 44, mid + s * (c1 - mid) * 0.62); x.lineTo(u + 52, mid + s * (c1 - mid) * 0.96); x.stroke() }
  }
  for (const [y, fx, fy] of [[H * 0.135, WALL[0], WALL[1]], [H * 0.865, WALL[2], WALL[3]]]) for (const [x, col] of [[m, chrome ? '#f2f4f8' : '#ffffff'], [bb, '#e8e8e8'], [g, '#ffffff']]) {
    x.save(); x.translate(fx > 0 ? 0 : W, y); x.font = `700 92px ${FONT}`; x.textBaseline = 'middle'; x.fillStyle = col
    const wd = x.measureText(words).width, n = 3; x.scale((fx * W) / (wd * n), fy)
    for (let i = 0; i < n; i++) x.fillText(words, i * wd, 4)
    x.restore()
    x.fillRect(0, y - 62, W, 3); x.fillRect(0, y + 58, W, 3)
  }
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; t.wrapS = THREE.RepeatWrapping; return t }
  return { map: tex(cm, true), bump: tex(cb, false), glow: tex(cg, true), metal: tex(cg, false) }
}
/**
 * The same pictures smeared round the tyre, for a wheel turning too fast to see (owner, 2026-12-31: "the wheels don't
 * look like they spin"; past a few turns a second the tread strobes): each the average of copies stepped along u.
 */
function smearTyreTex(tt) {
  const W = 1024, H = 256, N = 24, step = W / 32 / N * 6
  const one = (t) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d')
    for (let i = 0; i < N; i++) { x.globalAlpha = 1 / (i + 1); for (const o of [0, -W]) x.drawImage(t.image, o + i * step, 0, W, H) }
    const n = new THREE.CanvasTexture(c); n.colorSpace = t.colorSpace; n.anisotropy = 8; n.wrapS = THREE.RepeatWrapping; return n
  }
  return { map: one(tt.map), bump: one(tt.bump), glow: one(tt.glow), metal: one(tt.metal) }
}
/** How the lettering is turned on each wall so it reads the right way round from outside, tops toward the tread. */
const WALL = [-1, -1, 1, 1]

/** Round 4 materials: round 3's, with the glass tyre, and the Singularity core's chrome in place of every colour and light. */
export function materials4(env, col, game = true) {
  const m = materials(env, col), P = m.mk, rc = new THREE.Color(col.main), tt = glassTyreTex(!!col.chrome)
  if (col.chrome) {
    const chrome = P({ color: '#f1f3f7', metalness: 1, roughness: 0.03, envMapIntensity: 2.0 })
    const satin = P({ color: '#b4bac4', metalness: 1, roughness: 0.14, envMapIntensity: 1.6 })
    m.accent = chrome; m.glow = chrome; m.glowTwo = chrome; m.white = chrome; m.glowSoft = satin; m.glowDim = m.black
    const hc = honeycomb('#ffffff', '#2c2f36'), a = hc.tex(true), bm = hc.tex(false)
    const honey = P({ color: '#e6eaf0', map: a, bumpMap: bm, bumpScale: 1.6, metalness: 1, roughness: 0.09, envMapIntensity: 1.8, side: THREE.DoubleSide })
    m.honey = () => honey
    // black glass: nothing shows through it; the lettering is chrome set in the wall
    m.tyre = P({ map: tt.map, metalnessMap: tt.metal, metalness: 1, bumpMap: tt.bump, bumpScale: 2, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.7 })
    m.rare = new THREE.Color('#000000')
  } else {
    // smoked glass, tinted by the bike's colour: glossy, see-through, bending what is behind it; the etched tread and lettering are edge-lit
    m.tyre = game
      // The game's: smoked glass tinted by the bike's colour, glossy and see-through, with no light bent through it.
      ? P({ color: rc.clone().lerp(new THREE.Color('#c8ccd4'), 0.55), map: tt.map, bumpMap: tt.bump, bumpScale: 2, metalness: 0.2, roughness: 0.035, transparent: true, opacity: 0.62, depthWrite: false,
        specularIntensity: 1, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: GLASS.env, emissive: rc, emissiveMap: tt.glow, emissiveIntensity: GLASS.etch, side: THREE.DoubleSide })
      : P({ color: '#c8ccd4', map: tt.map, bumpMap: tt.bump, bumpScale: 2, metalness: 0, roughness: 0.035, transmission: GLASS.transmission, thickness: GLASS.thickness, ior: 1.5,
      attenuationColor: rc, attenuationDistance: GLASS.attenuation, specularIntensity: 1, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: GLASS.env,
      emissive: rc, emissiveMap: tt.glow, emissiveIntensity: GLASS.etch, side: THREE.DoubleSide })
  }
  m.tyreTex = { sharp: tt, smear: smearTyreTex(tt) }
  return m
}
export const GLASS = { transmission: 0.9, thickness: 0.3, attenuation: 0.5, env: 1.9, etch: 1.25 }

// ---------------------------------------------------------------- the logo decal
/** Load the logo and trim it to its ink. */
export async function loadLogo(url) {
  const img = new Image(); img.src = url; await img.decode()
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
  const x = c.getContext('2d'); x.drawImage(img, 0, 0)
  const d = x.getImageData(0, 0, c.width, c.height).data
  let x0 = c.width, x1 = 0, y0 = c.height, y1 = 0
  for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) if (d[(j * c.width + i) * 4 + 3] > 10) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j }
  const pad = 6, w = x1 - x0 + 1 + 2 * pad, h = y1 - y0 + 1 + 2 * pad
  const o = document.createElement('canvas'); o.width = w; o.height = h; o.getContext('2d').drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, pad, pad, x1 - x0 + 1, y1 - y0 + 1)
  return { canvas: o, aspect: w / h }
}
function logoMat(mats, logo, chrome) {
  let c = logo.canvas
  if (chrome) {
    // the same logo, struck in chrome: the letters bright, the three stacked layers in three darker steps
    c = document.createElement('canvas'); c.width = logo.canvas.width; c.height = logo.canvas.height
    const x = c.getContext('2d'); x.drawImage(logo.canvas, 0, 0); const im = x.getImageData(0, 0, c.width, c.height), d = im.data
    for (let i = 0; i < d.length; i += 4) { const l = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255, v = l > 0.9 ? 255 : Math.round(70 + l * 150); d[i] = d[i + 1] = d[i + 2] = v }
    x.putImageData(im, 0, 0)
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16
  return chrome
    ? mats.mk({ map: t, transparent: true, metalness: 1, roughness: 0.05, envMapIntensity: 1.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })
    : mats.mk({ map: t, emissiveMap: t, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: LOGO_LIT, transparent: true, metalness: 0, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.7, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })
}
const LOGO_LIT = 0.55
/** Where the logo sits on the tub's flank: from z to z, and its centre line. */
export const LOGO_Z = [-0.92, 0.96], LOGO_Y = (z) => 1.385 - 0.02 * (z + 0.92)
/** A patch that lies on a lofted shell's flank (side +1 right, -1 left), `hgt` tall about the line yOf(z), reading left to right from outside. */
function flankPatch(keys, side, zA, zB, yOf, hgt, lift = 0.007) {
  const zs = keys.map((k) => k[0]), f = [1, 2, 3, 4].map((c) => curve(zs, keys.map((k) => k[c])))
  const NZ = 64, NY = 10, pos = [], uv = []
  const P = (i, j) => {
    const u = i / NZ, v = j / NY, z = zA + (zB - zA) * u, y = yOf(z) + (v - 0.5) * hgt
    const top = f[0](z), bot = f[1](z), w = f[2](z), n = f[3](z), ym = (top + bot) / 2
    const c = Math.min(0.985, Math.abs(y - ym) / (y > ym ? top - ym : ym - bot))
    return [side * (w + lift) * Math.pow(1 - Math.pow(c, n), 1 / n), y, z, side > 0 ? 1 - u : u, v]
  }
  for (let i = 0; i < NZ; i++) for (let j = 0; j < NY; j++) for (const [a, c] of (side > 0 ? [[i, j], [i + 1, j + 1], [i + 1, j], [i, j], [i, j + 1], [i + 1, j + 1]] : [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]])) { const q = P(a, c); pos.push(q[0], q[1], q[2]); uv.push(q[3], q[4]) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals()
  return g
}

// ---------------------------------------------------------------- Singularity core: black smoke and a dark trail
let SMOKE = null
function smokeTex() {
  if (SMOKE) return SMOKE
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')
  let q = 5; const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647)
  const blob = (cx, cy, r, col) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, col); g.addColorStop(1, col.replace(/[\d.]+\)$/, '0)')); x.fillStyle = g; x.fillRect(0, 0, 256, 256) }
  for (let i = 0; i < 16; i++) { const a = rnd() * 7, d = rnd() * 52; blob(128 + d * Math.cos(a), 128 + d * Math.sin(a), 40 + rnd() * 34, `rgba(0,0,0,${SMOKE_K.black})`) }
  for (let i = 0; i < 7; i++) { const a = rnd() * 7, d = 14 + rnd() * 44; blob(128 + d * Math.cos(a), 128 + d * Math.sin(a), 34 + rnd() * 30, `rgba(120,126,142,${SMOKE_K.grey})`) }
  SMOKE = new THREE.CanvasTexture(c); SMOKE.colorSpace = THREE.SRGBColorSpace; return SMOKE
}
const SMOKE_K = { black: 0.34, grey: 0.06 }
/** One puff of black smoke. */
export function puff(x, y, z, size, opacity = 1, turn = 0) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex(), transparent: true, depthWrite: false, opacity, rotation: turn * 6.283 }))
  s.position.set(x, y, z); s.scale.set(size, size, 1); s.renderOrder = 6; return s
}
/** The Singularity core's trail: no light, a strip of pitch black with a chrome edge, and smoke rolling off it. */
export function darkTrail(ribbons, zTail, len) {
  const grp = new THREE.Group(), N = 48
  for (const r of ribbons) for (const [x0, x1, col, a0] of [[r.x0, r.x1, [0, 0, 0], 0.92], [r.x0 - 0.035, r.x0, [0.8, 0.83, 0.88], 0.9], [r.x1, r.x1 + 0.035, [0.8, 0.83, 0.88], 0.9]]) {
    const pos = [], rgba = [], idx = []
    for (let i = 0; i <= N; i++) { const t = i / N, z = zTail + len * t * t, k = Math.pow(1 - t, 1.2) * a0; pos.push(x0, r.y, z, x1, r.y, z); rgba.push(...col, k, ...col, k); if (i < N) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2) } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4)); g.setIndex(idx)
    grp.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })))
  }
  let q = 23; const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 46; i++) { const t = i / 46, z = zTail - 0.3 + Math.min(len, 60) * t * t; grp.add(puff((rnd() - 0.5) * (0.5 + t * 2.2), 0.3 + rnd() * (0.4 + t * 1.2), z, 1.0 + t * 3.4 + rnd() * 0.6, 0.85 * (1 - t * 0.75), rnd())) }
  return grp
}
