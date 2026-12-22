/**
 * model.ts - the Sailfin's shape: the starter ship, in the Skiff's black metal (skiff/metal.ts) and built with the
 * Skiff's kit (skiff/kit.ts). A narrow hull, one tall swept blade with a line of amber up it, the Glowcore riding in the
 * crook between the blade and the tail, and a round engine tucked each side that burns the core's colour. Scrappier
 * than the Skiff: a bare patch riveted over one flank, braces left showing at the blade's root, one engine cowl from
 * another batch of metal. Never a box.
 *
 * Its own axes: the nose toward -Z, up +Y, a unit about a cell; the pilot's eye at SAILFIN_EYE. Three builds, as the
 * Skiff's (skiff/model.ts):
 *   outside  the whole ship, as seen in third person; the blade is a part of its own (`fin`), so it can lean
 *   seat     what the pilot sees: the bow running out to its point, a small dash, the sills, the blade's root overhead
 *   lite     the whole ship in a few hundred triangles, for other people's ships, weak phones and the toy
 */

import { BufferGeometry, Float32BufferAttribute, OctahedronGeometry, TorusGeometry, Vector3 } from 'three'
import { Kit, at, bare, box, loft, mul, plate, rot, sweep, type Mat, type St, type V3 } from '../skiff/kit'

export type SailfinView = 'outside' | 'seat' | 'lite'

// The Skiff's own shades, so the two are one maker's.
const BODY: Mat = { c: [0.4, 0.415, 0.45], rough: 0.14, panel: 1.0, seed: 1 }
const BODY2: Mat = { c: [0.32, 0.335, 0.37], rough: 0.2, panel: 1.5, seed: 5 }
const STEEL: Mat = { c: [0.92, 0.93, 0.95], rough: 0.3 }
const GUN: Mat = { c: [0.3, 0.31, 0.34], rough: 0.42 }
const MATTE: Mat = { c: [0.03, 0.032, 0.036], rough: 0.9 }
// The part from another batch: a paler satin plate that does not quite match.
const ODD: Mat = { c: [0.62, 0.6, 0.56], rough: 0.36, panel: 2.2, seed: 23 }
const lightOf = (c: V3, emit: number): Mat => ({ c, rough: 0.5, emit })
/**
 * A light that answers the flight (sailfin/lights.ts), by what it answers: STEADY nothing, SPINE fills along its length
 * with the throttle and flares on the burn, SIDE the side slid toward, BOW braking, HEART the core's beat, GLINT ground
 * passing near, AHEAD the target dead ahead. `len` is a SPINE's length, so it knows how far along a corner is.
 */
export const STEADY = 0, SPINE = 1, SIDE = 2, BOW = 3, HEART = 4, GLINT = 5, AHEAD = 7
const lamp = (c: V3, emit: number, kind: number, len = 1): Mat => ({ c, rough: len, emit, seed: kind })
const AMBER: V3 = [1.0, 0.5, 0.06]
/** The Glowcore's colour: the ship's lights and its fire. */
export const SAILFIN_GLOW: V3 = [0.0, 0.9, 1.0]
const CYAN = SAILFIN_GLOW

/** The Glowcore, in the crook of the blade. */
export const SAILFIN_CORE: V3 = [0, 0.74, 1.95]
/** The pilot's eye. */
export const SAILFIN_EYE: V3 = [0, 0.5, -0.3]
/** The right engine's mouth (the left is its mirror), and its radius: where the fire comes from (sailfin/fire.ts). */
export const SAILFIN_ENGINE: V3 = [0.52, -0.1, 1.95]
export const SAILFIN_ENGINE_R = 0.24
/** How far the ship reaches from the eye: the nose probe's tip. */
export const SAILFIN_REACH = 3.4
/** Wing tip to wing tip, and how far behind the eye the tips are (lib/ships/outside.ts span, tips). */
export const SAILFIN_SPAN = 3.3, SAILFIN_TIPS = 2.2
/** The line the blade leans about: along the hull's back. */
export const SAILFIN_FIN_ROOT: V3 = [0, 0.2, 0.4]

/** `lights` and `finLights` are the lights that answer the flight, apart so one small shader drives them; empty in the light build, where they are plain lights in `solid`. */
export interface SailfinParts { solid: Kit; glass: Kit; fin: Kit; lights: Kit; finLights: Kit }

/** Flat-faced triangles as a geometry. */
function tris(t: V3[][]): BufferGeometry { const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(t.flat(2), 3)); g.computeVertexNormals(); return g }
const ring = (cx: number, cy: number, z: number, R: number, n = 8): V3[] => Array.from({ length: n }, (_, i) => { const a = ((i + 0.5) / n) * Math.PI * 2; return [cx + Math.cos(a) * R, cy + Math.sin(a) * R, z] as V3 })
function band(A: V3[], B: V3[]): V3[][] { const t: V3[][] = [], n = A.length; for (let i = 0; i < n; i++) { const j = (i + 1) % n; t.push([A[i], A[j], B[j]], [A[i], B[j], B[i]]) } return t }
const gem = (r: number, h: number, c: V3) => mul(at(...c), rot(0, 0.5, 0)).scale(new Vector3(r, h, r))

const HULL: St[] = [
  { z: -3.2, w: 0.03, h: 0.03, y: 0.0, e: 2.4 }, { z: -2.2, w: 0.3, h: 0.24, y: 0.0, e: 3, fb: 0.7 }, { z: -0.9, w: 0.62, h: 0.52, y: 0.0, e: 3, fb: 0.6 },
  { z: 0.4, w: 0.7, h: 0.6, y: 0.02, e: 3.2, fb: 0.6 }, { z: 1.5, w: 0.46, h: 0.4, y: 0.02, e: 3.2 }, { z: 2.5, w: 0.04, h: 0.05, y: 0.0, e: 2.6 },
]
const CANOPY: St[] = [{ z: -1.9, w: 0.1, h: 0.04, y: 0.12, e: 2.2 }, { z: -1.1, w: 0.42, h: 0.36, y: 0.2, e: 2.3 }, { z: -0.3, w: 0.52, h: 0.56, y: 0.26, e: 2.3 }, { z: 0.35, w: 0.26, h: 0.2, y: 0.28, e: 2.4 }]
// Outlines as (height, forward): the blade up and back to its point, the shorter one down from the keel.
const BLADE: [number, number][] = [[0.2, 0.1], [0.5, -0.5], [2.15, -2.75], [2.2, -3.0], [1.55, -2.55], [0.9, -1.45], [0.62, -1.05], [0.2, -0.75]]
const KEEL: [number, number][] = [[-0.2, -0.3], [-0.85, -1.9], [-0.9, -2.15], [-0.5, -1.9], [-0.2, -1.3]]
const WING: [number, number][] = [[0.3, -0.2], [1.55, -1.7], [1.6, -1.95], [1.2, -1.85], [0.3, -1.3]]
const UP = rot(0, 0, Math.PI / 2)

/** An engine: the materials' Thruster as a ship's, a faceted bell with a low crown of points. Its fire is the fire's. */
function engine(k: Kit, x: number, cowl: Mat, lite: boolean): void {
  const [, y, z] = SAILFIN_ENGINE, R = SAILFIN_ENGINE_R, len = 0.5
  k.add(loft([{ z: 0.3, w: 0.03, h: 0.03, x, y, e: 3 }, { z: 0.9, w: 0.34, h: 0.34, x, y, e: 3 }, { z: 1.5, w: 0.42, h: 0.42, x, y, e: 3 }], lite ? 3 : 8, lite ? 6 : 8, true, 0.5), cowl)
  k.add(tris([...band(ring(x, y, z - len, R * 0.72), ring(x, y, z - len * 0.35, R)), ...band(ring(x, y, z - len * 0.35, R), ring(x, y, z, R * 1.04))]), { ...BODY, panel: 0, rough: 0.1 })
  k.add(tris(band(ring(x, y, z + 0.012, R * 0.93), ring(x, y, z - len * 0.55, R * 0.3))), lightOf(CYAN, 0.16))
  if (lite) return
  const lip = ring(x, y, z, R * 1.04), crown: V3[][] = []
  for (let i = 0; i < 8; i++) { const a = ((i + 1) / 8) * Math.PI * 2, j = (i + 1) % 8; crown.push([lip[i], lip[j], [x + Math.cos(a) * R * 1.02, y + Math.sin(a) * R * 1.02, z + (i % 2 ? 0.07 : 0.15)]]) }
  k.add(tris(crown), { ...BODY2, panel: 0 })
  k.add(tris(band(ring(x, y, z, R * 1.04), ring(x, y, z + 0.012, R * 0.93))), STEEL)
  // Three vent slats on the cowl's shoulder.
  for (let i = 0; i < 3; i++) k.add(box(0.16, 0.01, 0.03), MATTE, { m: mul(at(x, y + 0.2, 1.0 + i * 0.075), rot(0.5, 0, 0)) })
}

/** The blade and what rides on it: its bare leading edge and its line of light. */
function fin(k: Kit, L: Kit, lite: boolean): void {
  k.add(plate(BLADE, 0.06, 0.028, lite ? 1 : 2), { ...BODY, panel: 1.3, seed: 7 }, { m: UP })
  if (lite) { k.add(sweep([[0.034, 0.9, 1.0], [0.034, 1.75, 2.2]], 0.012, 0.014, 2, 2, 4), lightOf(AMBER, 1.1), { mirror: true }); return }
  L.add(sweep([[0.034, 0.62, 0.62], [0.034, 1.9, 2.42]], 0.012, 0.014, 2, 8, 4), lamp(AMBER, 1.1, SPINE, 2.21), { mirror: true })
  k.add(sweep([[0, 0.22, -0.1], [0, 0.52, 0.5], [0, 2.15, 2.75]], 0.045, 0.03, 3, 10, 4, [1, 0, 0]), STEEL)
  // A panel let into the blade in the paler metal, and a small light at the point.
  k.add(plate([[1.1, -1.55], [1.5, -2.1], [1.62, -2.42], [1.22, -2.05]], 0.066, 0.008, 1), ODD, { m: UP })
  L.add(bare(new OctahedronGeometry(0.03, 0)), lamp(AMBER, 1.2, STEADY), { m: at(0, 2.2, 3.0) })
}

const made = new Map<SailfinView, SailfinParts>()

/** The ship's parts for a view, worked out once and kept. Read them, never add to them. */
export function sailfinParts(view: SailfinView): SailfinParts {
  let parts = made.get(view)
  if (!parts) { parts = partsFor(view); made.set(view, parts) }
  return parts
}

function partsFor(view: SailfinView): SailfinParts {
  const k = new Kit(), g = new Kit(), f = new Kit(), L = new Kit(), fL = new Kit()
  if (view === 'seat') { seat(k, L); return { solid: k, glass: g, fin: f, lights: L, finLights: fL } }
  const lite = view === 'lite', C = SAILFIN_CORE
  k.add(loft(HULL, lite ? 10 : 36, lite ? 8 : 10, true, 0.5), { ...BODY, panel: 1.25, seed: 3 })
  // The canopy: smoked glass outside; one dark glossy piece of the hull in the light build.
  if (lite) k.add(loft(CANOPY, 6, 8), { c: [0.7, 0.72, 0.8], rough: 0.04 }); else g.add(loft(CANOPY, 14, 12), { c: [1, 1, 1], rough: 0.03 })
  fin(lite ? k : f, fL, lite)
  k.add(plate(KEEL, 0.05, 0.022, lite ? 1 : 2), { ...BODY2, panel: 1.5, seed: 9 }, { m: UP })
  k.add(plate(WING, 0.05, 0.022, lite ? 1 : 2), { ...BODY2, panel: 1.4, seed: 11 }, { m: mul(at(0, -0.05, 0), rot(0, 0, -0.16)), mirror: true })
  engine(k, SAILFIN_ENGINE[0], { ...BODY, panel: 1.8, seed: 13 }, lite); engine(k, -SAILFIN_ENGINE[0], lite ? { ...BODY, panel: 1.8, seed: 13 } : ODD, lite)
  // The Glowcore: a cut crystal of light, touching nothing.
  if (lite) { k.add(bare(new OctahedronGeometry(1, 0)), lightOf(CYAN, 1.05), { m: gem(0.19, 0.3, C) }); return { solid: k, glass: g, fin: f, lights: L, finLights: fL } }
  L.add(bare(new OctahedronGeometry(1, 0)), lamp(CYAN, 1.05, HEART), { m: gem(0.19, 0.3, C) })
  L.add(bare(new OctahedronGeometry(1, 0)), lamp([0.8, 1, 1], 1.4, HEART), { m: gem(0.095, 0.15, C) })
  // Its clasp: a thin broken hoop in the blade's plane, a claw down from the blade and one up from the tail.
  k.add(bare(new TorusGeometry(0.4, 0.014, 4, 18, 3.9)), STEEL, { m: mul(at(...C), rot(0, Math.PI / 2, 0), rot(0, 0, 2.2)) })
  k.add(sweep([[0, 1.02, 1.62], [0, 0.98, 1.86]], 0.026, 0.026, 3, 2, 4), STEEL); k.add(sweep([[0, 0.2, 2.0], [0, 0.48, 1.97]], 0.026, 0.026, 3, 2, 4), STEEL)
  // The canopy's frame, the probe on the nose with its lamp, a skid under the belly.
  k.add(sweep([[0, 0.14, -1.88], [0, 0.39, -1.1], [0, 0.55, -0.3], [0, 0.39, 0.35]], 0.03, 0.025, 4, 12, 4, [1, 0, 0]), GUN)
  k.add(sweep([[0, 0, -3.18], [0, 0, -3.65]], (t) => 0.018 - 0.012 * t, (t) => 0.018 - 0.012 * t, 2, 2, 4), STEEL)
  L.add(bare(new OctahedronGeometry(0.024, 0)), lamp(AMBER, 1.2, AHEAD), { m: at(0, 0, -3.67) })
  L.add(sweep([[0, -0.365, -0.9], [0, -0.375, 0.1]], 0.012, 0.008, 2, 2, 4), lamp(CYAN, 1.0, GLINT))
  k.add(sweep([[0, -0.26, -1.5], [0, -0.33, -1.0], [0, -0.34, 0.2], [0, -0.3, 0.6]], 0.06, 0.03, 4, 8, 4), STEEL)
  for (const z of [-0.9, 0.1]) k.add(sweep([[0, -0.24, z], [0, -0.33, z + 0.04]], 0.03, 0.05, 3, 1, 4), GUN)
  // A line of amber along each flank, and a small light at each wing tip.
  L.add(sweep([[0.17, 0.14, -2.3], [0.3, 0.24, -1.1]], 0.012, 0.012, 2, 2, 4), lamp(AMBER, 1.1, BOW), { mirror: true })
  k.add(sweep([[0.31, -0.1, -0.22], [1.56, -0.3, 1.72]], 0.035, 0.035, 3, 4, 4), STEEL, { mirror: true })
  L.add(bare(new OctahedronGeometry(0.026, 0)), lamp(CYAN, 1.1, SIDE), { m: at(1.6, -0.31, 1.96), mirror: true })
  L.add(sweep([[1.22, -0.262, 1.86], [1.58, -0.318, 1.93]], 0.012, 0.012, 2, 2, 4), lamp(CYAN, 1.0, SIDE), { mirror: true })
  // The conduits: a wound line from the core's foot to each engine.
  k.add(sweep([[0.05, 0.3, 1.75], [0.3, 0.22, 1.5], [0.5, 0.1, 1.3]], 0.06, 0.06, 3, 6, 6), { c: [0.6, 0.61, 0.64], rough: 0.2, panel: 9, seed: 31 }, { mirror: true })
  // Scrappy, and handsome with it. A bare patch riveted over the left flank, standing a hair proud:
  k.add(plate([[0.3, 0.55], [0.34, -0.1], [0.12, -0.32], [0.02, 0.3]], 0.012, 0.004, 1), { c: [0.86, 0.87, 0.9], rough: 0.34, panel: 3.2, seed: 41 }, { m: mul(at(-0.352, 0.0, 0.0), rot(0, 0.05, Math.PI / 2 - 0.12)) })
  // two braces left showing from the hull's shoulders to the blade:
  k.add(sweep([[0.2, 0.24, 0.5], [0.035, 0.62, 0.86]], 0.022, 0.022, 3, 2, 4), STEEL, { mirror: true })
  k.add(sweep([[0.16, 0.2, 1.3], [0.035, 0.62, 0.92]], 0.016, 0.016, 3, 2, 4), GUN, { mirror: true })
  // and an open truss between the tail and the keel blade, where a fairing never went back on.
  k.add(sweep([[0, -0.2, 1.5], [0, -0.52, 1.95]], 0.02, 0.02, 3, 2, 4), STEEL); k.add(sweep([[0, -0.02, 2.2], [0, -0.52, 1.95]], 0.016, 0.016, 3, 2, 4), GUN)
  return { solid: k, glass: g, fin: f, lights: L, finLights: fL }
}

/**
 * From the seat. The bow is cut flat between its own stations and runs to its point with a seam down its back and a
 * line of amber each side; a small dash with one screen; a sill each side; and overhead, the root of the blade coming
 * forward to a point with the blade's light under it. Less in it than the Skiff's, and nothing across the view.
 */
function seat(k: Kit, L: Kit): void {
  const cowl: St[] = [{ z: -3.2, w: 0.03, h: 0.03, y: 0.0, e: 3 }, { z: -2.3, w: 0.24, h: 0.12, y: 0.0, e: 3 }, { z: -1.6, w: 0.44, h: 0.2, y: 0.0, e: 3 }, { z: -1.08, w: 0.6, h: 0.26, y: -0.02, e: 3 }]
  k.add(loft(cowl, cowl.length - 1, 12, true, 0.5, true), { ...BODY, panel: 1.0, seed: 3, rough: 0.1 })
  const line = (pts: V3[], w: number, m: Mat): void => { k.add(sweep(pts, w, 0.004, 3, (pts.length - 1) * 4, 4), m) }
  const top = cowl.map((s) => [0, (s.y ?? 0) + s.h / 2 + 0.0015, s.z] as V3)
  line(top, 0.007, MATTE)
  for (const sx of [-1, 1]) {
    line(top.map((p) => [sx * 0.0075, p[1] - 0.0005, p[2]] as V3), 0.004, { ...STEEL, rough: 0.2 })
    // The amber line along each shoulder of the bow: braking washes it.
    L.add(sweep(cowl.slice(1).map((s) => [sx * s.w * 0.36, (s.y ?? 0) + s.h * 0.44, s.z] as V3), 0.006, 0.006, 2, 9, 4), lamp(AMBER, 0.6, BOW))
  }
  k.add(sweep([[0, 0, -3.18], [0, 0, -3.65]], (t) => 0.018 - 0.012 * t, (t) => 0.018 - 0.012 * t, 2, 2, 4), STEEL)
  L.add(bare(new OctahedronGeometry(0.024, 0)), lamp(AMBER, 1.0, AHEAD), { m: at(0, 0, -3.67) })
  // The dash: one low arc with a bare brow, one small screen, three lamps; a brace left showing under it.
  k.add(sweep([[-0.36, 0.045, -0.98], [0, 0.08, -1.07], [0.36, 0.045, -0.98]], 0.15, 0.045, 5, 10, 8), { ...GUN, rough: 0.5 })
  k.add(sweep([[-0.36, 0.07, -0.94], [0, 0.105, -1.03], [0.36, 0.07, -0.94]], 0.03, 0.012, 4, 10, 4), STEEL)
  k.add(box(0.15, 0.04, 0.008), { c: [0.02, 0.03, 0.03], rough: 0.06 }, { m: mul(at(0, 0.046, -0.985), rot(-0.35, 0, 0)) })
  L.add(box(0.07, 0.003, 0.006), lamp(CYAN, 0.6, STEADY), { m: mul(at(-0.02, 0.054, -0.978), rot(-0.35, 0, 0)) }); L.add(box(0.04, 0.003, 0.006), lamp(AMBER, 0.6, STEADY), { m: mul(at(-0.035, 0.04, -0.973), rot(-0.35, 0, 0)) })
  for (let i = 0; i < 3; i++) L.add(box(0.014, 0.006, 0.01), lamp(i === 1 ? AMBER : CYAN, 0.8, STEADY), { m: at(-0.27 + i * 0.04, 0.083, -0.935) })
  k.add(sweep([[0.3, 0.05, -0.95], [0.4, -0.1, -0.62]], 0.016, 0.016, 3, 2, 4), STEEL)

  // The console: a keel of black metal that comes down from the dash and back toward the pilot between the knees,
  // cut flat on top, where a phone held upright looks. Up its back runs the spine, the blade's own line brought
  // inside: it fills with the throttle. Ribs cross it; the core's window is set at its head; the stick stands at its foot.
  const spine: V3[] = [[0, 0.0, -0.96], [0, -0.06, -0.82], [0, -0.16, -0.68], [0, -0.22, -0.6]]
  k.add(sweep(spine, (t) => 0.3 - 0.17 * t, (t) => 0.11 - 0.03 * t, 3, 12, 6), { ...BODY, panel: 1.6, seed: 17, rough: 0.16 })
  const on = (t: number, lift = 0): V3 => { const i = Math.min(2, Math.floor(t * 3)), u = t * 3 - i, a = spine[i], b = spine[i + 1]; return [0, a[1] + (b[1] - a[1]) * u + 0.056 - 0.015 * t + lift, a[2] + (b[2] - a[2]) * u] }
  L.add(sweep([on(0.2, 0.012), on(0.45, 0.012), on(0.7, 0.012), on(0.97, 0.012)], 0.006, 0.004, 2, 9, 4), lamp(AMBER, 0.62, SPINE, 0.38))
  for (const sx of [-1, 1]) k.add(sweep([on(0.2, 0.002), on(0.6, 0.002), on(0.97, 0.002)].map((p) => [sx * 0.02, p[1] + 0.008, p[2]] as V3), 0.005, 0.004, 2, 6, 4), { ...STEEL, rough: 0.2 })
  for (let i = 0; i < 6; i++) { const t = 0.24 + i * 0.13, p = on(t, 0.001), w = (0.3 - 0.17 * t) * 0.34; for (const sx of [-1, 1]) k.add(box(w, 0.004, 0.012), i % 2 ? STEEL : MATTE, { m: mul(at(sx * (0.03 + w / 2), p[1] - 0.004, p[2]), rot(-0.36, 0, sx * -0.12)) }) }
  // The core's window: a cut stone of its light in a bare ring.
  const head = on(0.08, 0.02)
  k.add(bare(new TorusGeometry(0.034, 0.006, 4, 10)), STEEL, { m: mul(at(...head), rot(-1.2, 0, 0)) })
  L.add(bare(new OctahedronGeometry(1, 0)), lamp(CYAN, 1.0, HEART), { m: mul(at(...head), rot(-1.2, 0, 0)).scale(new Vector3(0.024, 0.024, 0.012)) })
  // Wound conduits from the console's flanks down into the floor, as outside.
  for (const sx of [-1, 1]) k.add(sweep([[sx * 0.1, -0.1, -0.86], [sx * 0.2, -0.24, -0.74], [sx * 0.24, -0.38, -0.66]], 0.035, 0.035, 3, 6, 6), { c: [0.6, 0.61, 0.64], rough: 0.2, panel: 9, seed: 31 })

  for (const s of [-1, 1]) {
    // A sill each side with a line of light along it, lit on the side slid toward, and the tub's wall below, ribbed.
    k.add(sweep([[s * 0.37, 0.05, -1.0], [s * 0.42, 0.03, -0.3], [s * 0.38, -0.02, 0.3]], 0.09, 0.08, 5, 8, 8), { ...GUN, rough: 0.5 })
    L.add(box(0.008, 0.004, 0.5), lamp(CYAN, 0.5, SIDE), { m: at(s * 0.385, 0.072, -0.55) })
    k.add(box(0.03, 0.5, 1.5), { ...BODY2, panel: 1.2, seed: 19, rough: 0.3 }, { m: at(s * 0.44, -0.22, -0.3) })
    for (let i = 0; i < 4; i++) k.add(sweep([[s * 0.42, 0.0, -0.98 + i * 0.17], [s * 0.42, -0.38, -0.86 + i * 0.17]], 0.012, 0.016, 3, 1, 4), i === 2 ? STEEL : GUN)
    // A foot rail on the floor each side of the console.
    k.add(sweep([[s * 0.16, -0.385, -1.0], [s * 0.14, -0.385, -0.45]], 0.03, 0.012, 3, 2, 4), STEEL)
  }
  k.add(box(0.9, 0.5, 0.03), { ...BODY2, panel: 1.4, seed: 21, rough: 0.3 }, { m: at(0, -0.22, -1.08) })
  k.add(box(0.9, 0.02, 1.5), MATTE, { m: at(0, -0.4, -0.3) })
  // Low on the floor each side, a line that throws a glint when ground passes close under the hull.
  for (const s of [-1, 1]) L.add(box(0.006, 0.004, 0.4), lamp(CYAN, 0.8, GLINT), { m: at(s * 0.3, -0.386, -0.72) })
  // The stick, at the console's foot.
  k.add(sweep([[0, -0.32, -0.54], [0, -0.18, -0.58], [0, -0.1, -0.58]], (t) => 0.03 + 0.012 * t, (t) => 0.03 + 0.012 * t, 3, 6, 6), MATTE)
  L.add(bare(new OctahedronGeometry(0.01, 0)), lamp(CYAN, 0.9, STEADY), { m: at(0, -0.085, -0.585) })
  // Overhead: the blade's root comes forward over the pilot to a point, its line under it, filling as the console's does.
  k.add(sweep([[0, 1.07, -0.55], [0, 1.01, -0.1], [0, 0.94, 0.4]], (t) => 0.012 + 0.05 * t, (t) => 0.01 + 0.03 * t, 3, 8, 4), { ...BODY, panel: 0, rough: 0.12 })
  L.add(sweep([[0, 0.965, 0.1], [0, 1.035, -0.42]], 0.007, 0.006, 2, 4, 4), lamp(AMBER, 0.8, SPINE, 0.52))
}
