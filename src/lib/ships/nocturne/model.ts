// @ts-nocheck
/**
 * model.ts - NOCTURNE as it was designed (onosendai/hovercraft-2026-12-31/new-entrants-r2, r2.js nocturne(); the
 * owner's pick of 2027-01-01 with THE STAVE tail lights), kept as it was drawn so the craft in the game is the craft he
 * approved: a broad wedge in two tiers, a tall fuselage riding a wide cape that droops toward the track and sweeps back
 * to two points, chrome edges, a fan of fine chrome strings on each shoulder, the underside carved out like an
 * umbrella, the Well Core a broad lozenge flush in the deck behind the cab. Black and chrome with no line color: the
 * core's violet is the only color on it. Not typed, as the study was written; body.ts is what the game calls. The
 * hull tools are the round's shared ones (apsis/model.ts).
 *
 * What the game adds, as parts that move or light on their own (body.ts drives them): the two airbrake flaps and their
 * struts, the speed as the hood's chrome edges heating from the cab to the nose (undertow/field.ts speedMaterial), the
 * lip line round the cape (field.ts lipMaterial), the veins under the cape, the violet light in the hollow, the tail
 * light as a glowing decal, the dash's picture. The lens in the hollow is field.ts.
 *
 * Craft space: nose -Z, up +Y, right +X, the track surface y = 0, a unit a gibson at scale 1.
 */
import { THREE, D, Build, rod, tube, put, planar, VIOLET, shell, fin, tailUV, tailTex, tailMat, neon, liveryOf, ribbon, strip, span, airbrake, airbrakeFlat, sparksAt, dashPen, dashOf, seatCab } from '../apsis/model'
import { wear } from '../hornet/kit'

export { VIOLET }
/** The color slot: Singularity, black and chrome. There is no line color. */
export const ACCENT = '#a9b1c0'
/** THE ONE PLACE the craft's name is written on the hull. */
export const HULL_NAME = 'NOCTURNE'
/** The speed light's three states, chrome heating: cold, white-hot, and at the top speed the core's own light. */
export const LAMP = { off: ['#98a1b4', 0.1], on: ['#eef2ff', 1.05], max: ['#e6d2ff', 2.3] }
/**
 * The body stands this far up in craft space: the heaviest craft floats the highest (tune.ts float 1.2), the cape's
 * lip (0.4 in the study's own units) at about 1.1 over the track at rest, the nose's chisel edge at 0.92.
 */
export const LIFT = 0.7
/** The hull's lowest edge in its own units (the nose's chisel edge), and the cape's lip. */
export const LOW = 0.22
export const LIP = 0.4
/** The hinge of an airbrake (the right one), and a flap's angle, degrees, folded to out. */
export const HINGE = [1.62, 1.45, 3.9]
export const FLAP_DEG = [3, 54]
/** Where the core's other face is, under the hull: the lens bows toward it. */
export const CORE_Z = 2.6
/** The study's seat. */
export const EYE = [0, 2.9, 0.6]
const SPEC = { z0: -8.9, z1: 8.5, yh: 3.3, xw: 4.1 }
const ST = [
  [-8.6, [[0, 0.46], [0.2, 0.45], [0.3, 0.4], [0.5, 0.38], [0.72, 0.32], [0.7, 0.22]]],
  [-6.6, [[0, 0.94], [0.36, 0.92], [0.52, 0.7], [0.85, 0.66], [1.22, 0.52], [1.14, 0.3]]],
  [-4.2, [[0, 1.4], [0.52, 1.37], [0.76, 0.98], [1.3, 0.92], [1.85, 0.7], [1.74, 0.38]]],
  [-1.8, [[0, 1.84], [0.68, 1.8], [0.98, 1.2], [1.7, 1.14], [2.45, 0.82], [2.34, 0.42]]],
  [0.8, [[0, 2.18], [0.8, 2.12], [1.14, 1.38], [2.0, 1.36], [3.0, 0.84], [2.9, 0.42]]],
  [3.4, [[0, 2.3], [0.82, 2.24], [1.2, 1.46], [2.3, 1.52], [3.5, 0.8], [3.42, 0.38]]],
  [5.4, [[0, 2.08], [0.74, 2.02], [1.12, 1.4], [2.4, 1.46], [3.8, 0.74, 0.5], [3.72, 0.36, 0.5]]],
  [6.6, [[0, 1.72, -0.3], [0.62, 1.68, -0.3], [0.98, 1.26, 0], [2.3, 1.22, 0.5], [3.7, 0.68, 1.7], [3.62, 0.42, 1.7]]],
]
const CAN = [[-2.6, [[0, 1.72], [0.1, 1.7], [0.2, 1.67], [0.3, 1.64]]], [-1.2, [[0, 2.5], [0.32, 2.42], [0.56, 2.18], [0.66, 1.88]]], [0.4, [[0, 3.3], [0.38, 3.18], [0.66, 2.72], [0.78, 2.12]]], [2.2, [[0, 3.24], [0.36, 3.12], [0.64, 2.7], [0.78, 2.22]]], [4.1, [[0, 2.36], [0.2, 2.33], [0.4, 2.28], [0.6, 2.22]]]]
const BRAKE_PLAN = [[-0.55, 0], [0.55, 0], [0.5, 0.8], [0, 1.05], [-0.5, 0.8]]
const LIVERY = {
  name: HULL_NAME, nameAt: [1.6, 1.82], nameSize: 0.22, numAt: [7.6, 1.36], numSize: 0.22, cuts: [-5.0, -0.9, 4.4], seamColor: VIOLET,
  ticks: [[3.0, 0.56, 0.8]], tris: [[-2.6, 1.2, 0.08]], seamSide: [[[-7.6, 0.3], [-3.0, 0.5], [2.0, 0.52], [6.0, 0.5]]],
  topNum: [[5.0, 2.9], [5.0, -2.9]], topNumSize: 0.34, topPolys: [], seamTop: [[[4.95, 0.8], [4.4, 1.6], [2.0, 2.2]], [[5.9, 0.1], [6.5, 0.6]]],
}

// ---- the dash: a fine chrome rail across it, the core's lozenge in its bezel in the middle, an airbrake blade each side
// (the screen's display in the same hand: hud.ts). No staff and no keys (owner, 2027-01-01: "The music note HUD on the
// Nocturne is silly ... I only liked the stave taillights").
export const DASH = { phi: 40 * D, at: [0, 2.46, -0.02], X0: -0.62, X1: 0.62, Y0: -0.11, Y1: 0.13, brow: [[-0.62, 0], [-0.5, 0.058], [-0.17, 0.1], [0.17, 0.1], [0.5, 0.058], [0.62, 0]] }
/**
 * The dash's three bars each side: their nearest to the middle `from` out (dash units; the core's lozenge reaches 0.082),
 * `step` apart, `w` wide and `h` tall, leaning out at the top `lean` of their height, as the airbrake blades do (the
 * blades here and hud.ts's: 0.026 over 0.08, 0.2 over 0.56 of the size).
 */
export const TICKS = { from: 0.078, step: 0.012, w: 0.006, h: 0.012, lean: 0.34, y: 0.064 }
const GRAY = 'rgba(196,202,214,', VIO = '#b47aff', HOT = '#f4f6ff', AMBER = '#ffb000'
/** The dash's picture (no speed on it: the screen's display has the number), drawn onto `c` again whenever an airbrake on it changes. */
export function dashArt(c, brake) {
  const S = DASH, p = dashPen(c, S)
  p.rect(S.X0, S.Y0, S.X1 - S.X0, S.Y1 - S.Y0, '#040506')
  p.line(S.brow, GRAY + '0.6)', 0.008); p.line(S.brow.map(([a, b]) => [a, b - 0.01]), GRAY + '1)', 0.0016, 0.35)
  // the rail: one fine chrome line each side of the core, pointed at its outer ends, with a hairline under it
  for (const s of [1, -1]) {
    p.poly([[s * 0.1, -0.012], [s * 0.44, -0.012], [s * 0.47, -0.016], [s * 0.44, -0.02], [s * 0.1, -0.02]], GRAY + '1)', null, 0.002, 0.55)
    p.line([[s * 0.12, -0.034], [s * 0.4, -0.034]], GRAY + '1)', 0.0012, 0.3)
    // three short bars each side, in close by the speed (owner, 2027-01-02: "so far to the side", "not slanted like the
    // ones in the HUD"): slanted as the airbrake blades are, splayed outward at the top, mirrored left and right
    for (let k = 0; k < 3; k++) {
      const x = s * (TICKS.from + k * TICKS.step), y = TICKS.y, t = TICKS.h, w = TICKS.w / 2, l = s * TICKS.lean * t
      p.poly([[x - w, y], [x + w, y], [x + w + l, y + t], [x - w + l, y + t]], GRAY + '1)', null, 0, 0.4)
    }
  }
  // the core: a broad lozenge in a chrome bezel, the only color here
  p.poly([[-0.082, -0.016], [0, 0.046], [0.082, -0.016], [0, -0.078]], '#040506', GRAY + '1)', 0.004)
  p.poly([[-0.064, -0.016], [0, 0.032], [0.064, -0.016], [0, -0.064]], VIO)
  p.line([[-0.064, -0.016], [0.064, -0.016]], '#e8d8ff', 0.0022, 0.9)
  // the airbrakes: a slanted blade past each end of the rail, splayed outward; an outline folded, chrome as it opens,
  // amber fully out
  for (const s of [1, -1]) {
    const v = brake[s > 0 ? 1 : 0] ?? 0
    const x = s * 0.52, blade = [[x - s * 0.018, -0.05], [x + s * 0.004, -0.05], [x + s * 0.03, 0.03], [x + s * 0.008, 0.03]]
    const fill = v > 0.95 ? AMBER : v > 0.05 ? HOT : null
    p.poly(blade, fill, fill ?? GRAY + '1)', 0.0024, fill ? 0.35 + 0.65 * Math.min(1, v) : 0.55)
  }
}

// ================================================================ the craft
// o.cockpit: from the seat, the cab seen from inside (apsis/model.ts seatCab), the dash in, nothing of the hollow (body.ts adds the field's part the seat sees); o.lite: the light craft, fewer small parts and nothing that moves.
// o.speed: the speed light's material (undertow/field.ts speedMaterial); o.lip: the lip line's (field.ts lipMaterial). Left out: plain dim lights.
export function nocturne(m, col, o = {}) {
  const b = new Build(m), lite = !!o.lite, seat = !!o.cockpit, S = SPEC
  const line = (key, pts, r = 0.016) => b.add(key, tube(pts, r, lite ? 4 : 5, 1))
  /** A line of the lip's light: uv.x its side (0 left, 1 right), uv.y 1 for the fine line on the cape's top (field.ts lipMaterial). */
  const lipLine = (pts, r, s, top) => b.add('lip', planar(tube(pts, r, lite ? 4 : 5, 1), () => (s > 0 ? 1 : 0), () => top))
  const H = shell(ST, { t: 0.16, rise: 0.56, M: lite ? 6 : 8, sub: lite ? 2 : 4 })
  b.add('paint', H.outer); b.add('tail', H.capB)
  if (!seat) { b.add('under', H.inner); b.add('rim', H.rim) }
  const flaps = [null, null], struts = [null, null], tells = [null, null], holders = []
  const edge = m.hot('#dfe6ff', 0.3)
  for (const s of [1, -1]) {
    line('chrome', H.rail(1 * s, 0.01), 0.015); line('chrome', H.rail(4 * s, 0.012), 0.017)
    if (!lite) line('steel', H.rail(3 * s, 0.01, -1.6, 6.5), 0.011)
    // the lip line all round the cape, and a fine line of the same light on the cape's top that only wakes beside a wall
    if (!seat) lipLine(H.rail(5 * s, 0.022), 0.016, s, 0)
    if (!lite) lipLine(H.rail(3.86 * s, 0.012, -6.4, 6.5), 0.011, s, 1)
    // the speed: the hood's chrome edges heating, from the cab to the nose
    if (!lite) b.add('speed', ribbon(span(-2.3, -8.55, 26), (z) => H.at(z, 0.7 * s, 0.014), (z) => H.at(z, 0.95 * s, 0.014)))
    // strings: a fan of fine chrome blades on each shoulder of the cape
    for (let i = 0; i < 9; i += lite ? 2 : 1) { const z = 1.2 + i * 0.5; b.add('chrome', rod(H.at(z, 3.08 * s, 0.03), H.at(z + 0.9, 3.92 * s, 0.03), 0.012, 6)) }
    // louvers in the step between the tiers
    if (!lite) for (let i = 0; i < 12; i++) { const z = -1.0 + i * 0.34; b.add('chrome', rod(H.at(z, 1.22 * s, 0.012), H.at(z + 0.22, 1.84 * s, 0.012), 0.009, 6)) }
    // airbrakes: a panel on each shoulder, hinged at its front edge
    const k = s > 0 ? 1 : 0
    if (lite) b.add('black', airbrakeFlat(BRAKE_PLAN, HINGE, 0, s, FLAP_DEG[0]))
    else {
      const ab = airbrake(m, BRAKE_PLAN, HINGE, 0, s, m.chrome, edge, FLAP_DEG[0])
      flaps[k] = ab.flap; struts[k] = ab.strut; holders.push(ab.holder)
      b.add('dark', H.plate(2.06 * s, 2.92 * s, 3.94, 4.9, 0.004)); b.add('violet', rod(H.at(3.92, 2.05 * s, 0.012), H.at(3.92, 2.94 * s, 0.012), 0.011, 6))
    }
    // the cape's tail points carry a low blade each
    b.add('paint', fin([[5.6, 0.82], [7.9, 1.75], [8.3, 1.75], [8.0, 0.7]], 0.7, 0.08, 24, 3.72, s))
    b.add('chrome', put(rod([0, 1.75 - 0.7, 8.3], [0, 0, 8.0], 0.014, 6), { x: 3.72 * s, y: 0.7, rz: -s * 24 * D }))
    // the speed again for whoever follows: the same heat climbing each blade's trailing edge, foot to tip
    if (!lite && !seat) b.add('speed', put(strip([-0.045, 0.03, 8.035], [0.045, 0.03, 8.035], [0.045, 1.02, 8.32], [-0.045, 1.02, 8.32], 2, 3), { x: 3.72 * s, y: 0.7, rz: -s * 24 * D }))
    // under the panels: veins of the core's light running out over the ceiling
    if (!seat) { b.add('lane', H.band(0.3 * s, 0.38 * s, -7.6, 6.2)); b.add('lane', H.band(0.62 * s, 0.7 * s, -3.0, 6.4)); b.add('violetDim', H.band(0.05 * s, 0.14 * s, -7.8, 6.2)) }
    // from the seat the airbrakes are behind you: the cape's edge each side carries a bar that lights as its airbrake comes out
    if (seat) { const tell = new THREE.Mesh(rod(H.at(-4.6, 4 * s, 0.035), H.at(-2.6, 4 * s, 0.035), 0.03, 6), m.hot(HOT, 0)); tell.name = 'tell'; tell.visible = false; tells[k] = tell }
  }
  b.mat('speed', o.speed ?? m.hot(LAMP.off[0], LAMP.off[1]))
  b.mat('lip', o.lip ?? m.violet)
  // the cab
  const can = shell(CAN, { inner: false, yc: 1.5, sub: lite ? 2 : 4 })
  let dash = null
  if (!seat) { b.add('glass', can.outer); for (const k of lite ? [0, 3, -3] : [0, 1, -1, 3, -3]) line('chrome', can.rail(k, 0.006), 0.011) }
  else {
    dash = dashOf(b, DASH, dashArt, 'steel')
    // from the seat you are inside the cab (apsis/model.ts seatCab): its glass, its coaming with a cold chrome line
    // inlaid, and NOCTURNE's own frame over the head: a fan of fine chrome strings each side, as on its shoulders,
    // their feet close on the sill behind the pilot and their heads spread along the crest, where each meets its twin
    // in a point (the first just ahead of the eye, overhead: seen on looking up, never over the road)
    b.mat('inlay', m.hot('#dfe6ff', 0.9))
    seatCab(b, can, CAN[0][0], CAN[CAN.length - 1][0], {
      eyeZ: EYE[2], edge: '#cfd6ff', tint: '#06080d', inlay: 'inlay',
      frame: (bb, on) => {
        for (const s of [1, -1]) for (let i = 0; i < 5; i++) { const zf = EYE[2] + 0.5 + i * 0.2, zt = EYE[2] - 0.15 + i * 0.68; bb.add('chrome', tube(span(0, 1, 7).map((t) => on(zf + (zt - zf) * t, s * 0.97 * (1 - t))), 0.0065, 4, 1)) }
      },
    })
  }
  // the Well Core: a broad lozenge flush in the flat of the deck behind the cab, in a chrome bezel; it is the only color on the craft
  const loz = [[4.25, 0], [4.95, 0.78], [5.9, 0], [4.95, -0.78]]
  b.add('gem', H.patch([loz[0], loz[1], loz[2]]), H.patch([loz[0], loz[2], loz[3]]))
  for (let i = 0; i < 4; i++) b.add('chrome', rod(H.at(...loz[i], 0.016), H.at(...loz[(i + 1) % 4], 0.016), 0.014, 6))
  b.add('violet', rod(H.at(4.4, 0, 0.016), H.at(5.75, 0, 0.016), 0.012, 6)); b.add('chrome', rod(H.at(4.95, -0.74, 0.02), H.at(4.95, 0.74, 0.02), 0.009, 6))
  // its other face, under: a hub, and ribs the veins cross
  if (!seat) {
    const uy = H.ceil(CORE_Z, 0)[1]
    b.add('gem', put(new THREE.OctahedronGeometry(0.5, 0), { x: 0, y: uy - 0.05, z: CORE_Z, sy: 0.2, sz: 1.6 }))
    b.add('violet', put(new THREE.TorusGeometry(0.9, 0.024, 6, lite ? 28 : 44), { x: 0, y: uy - 0.04, z: CORE_Z, rx: Math.PI / 2, sy: 1.5 }))
    if (!lite) for (let z = -7.0; z < 6.4; z += 1.2) line('steel', H.rib(z, -0.92, 0.92), 0.022)
  }
  // the tail light, a decal. THE STAVE: four fine lines that run the whole stern like a music staff, bending with the cape
  b.mat('tail', tailMat(m, tailTex(HULL_NAME, S, (x) => {
    const tp = [[0, 1.72], [0.62, 1.68], [0.98, 1.26], [2.3, 1.22], [3.7, 0.68]]
    const top = (px) => { let k = 0; while (k < 3 && px > tp[k + 1][0]) k++; return tp[k][1] + ((tp[k + 1][1] - tp[k][1]) * (px - tp[k][0])) / (tp[k + 1][0] - tp[k][0]) }
    const bot = (px) => Math.min(top(px) - 0.14, 0.42 + 0.56 * (1 - (px / 3.46) ** 2)), xs = Array.from({ length: 40 }, (_, i) => 0.1 + i * 0.082)
    for (const f of [0.2, 0.4, 0.6, 0.8]) neon(x, xs.map((px) => [px, bot(px) + (top(px) - bot(px)) * f]), VIOLET, 0.016)
  })))
  for (const g of b.parts.get('tail')) tailUV(g, S)
  const lv = liveryOf(S, col.main, LIVERY)
  b.mat('paint', m.paint(lv.paint.tex, lv.seams.tex))
  b.parts.set('paint', b.parts.get('paint').map((g) => wear(g, S, 0.8)))
  const body = b.done(); body.position.y = LIFT
  for (const h of holders) body.add(h)
  for (const tl of tells) if (tl) body.add(tl)
  const sparks = lite || seat ? [] : sparksAt(3.74, 0.55, 5.6)
  for (const sp of sparks) body.add(sp)
  const find = (name) => body.children.find((c) => c.name === name)
  const group = new THREE.Group(); group.add(body)
  return { group, body, flaps, struts, tells, dash, sparks, edge, speed: find('speed')?.material ?? null, lip: find('lip')?.material ?? null, under: find('under')?.material ?? null, lane: find('lane')?.material ?? null, tail: find('tail').material }
}
