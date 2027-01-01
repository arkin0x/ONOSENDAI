/**
 * model.ts - the Skiff's shape, in black metal (owner, 2026-12-21: "a black metallic body ... built with various panels,
 * crisp black seams between varying shades of gray, shiny and reflective"; two long rails, a pod between them, swept
 * wings, and a back that is its face: a ring you can see through with the Singularity core floating in it, a thruster
 * like a tail light each side). Real geometry for what catches light; the panels, seams and fasteners are the metal's
 * (skiff/metal.ts).
 *
 * Its own axes: the nose toward -Z, up +Y, a unit about a cell; the pilot's eye at SKIFF_EYE. Three builds:
 *   outside  the whole ship, as seen in third person
 *   seat     what the pilot can see from the seat: the rails and the nose ahead, the canopy's two horns, the dash, the
 *            pedestal, the tub. Nothing behind the shoulders, which the eye never turns to
 *   lite     the whole ship in a fraction of the triangles, for other people's ships and anything small or far
 */

import { CylinderGeometry, SphereGeometry, TorusGeometry, Vector3, type Matrix4 } from 'three'
import { Kit, at, bare, box, loft, mul, plate, rot, skin, superPt, sweep, type Mat, type St, type V3 } from './kit'

export type SkiffView = 'outside' | 'seat' | 'lite'

// Black first: the base is dark, and the highlights do the shining (coordinator's note on round 2, "Black, not silver").
const BODY: Mat = { c: [0.4, 0.415, 0.45], rough: 0.14, panel: 1.0, seed: 1 }        // black chrome, panelled
const BODY2: Mat = { c: [0.32, 0.335, 0.37], rough: 0.2, panel: 1.5, seed: 5 }
const STEEL: Mat = { c: [0.92, 0.93, 0.95], rough: 0.3 }                              // bare steel trim
const GUN: Mat = { c: [0.3, 0.31, 0.34], rough: 0.42 }                                // gunmetal, soft
const MATTE: Mat = { c: [0.03, 0.032, 0.036], rough: 0.9 }                            // rubber, wells
const lightOf = (c: V3, emit: number): Mat => ({ c, rough: 0.5, emit })
const AMBER: V3 = [1.0, 0.5, 0.06], VIOLET: V3 = [0.62, 0.3, 1.0], COOL: V3 = [0.7, 0.85, 1.0], MINT: V3 = [0.2, 1.0, 0.55]

/** The Singularity core, in the ring at the back. */
export const SKIFF_CORE: V3 = [0, 0.34, 3.12]
/** The pilot's eye. */
export const SKIFF_EYE: V3 = [0, 0.56, 0.02]
/** The right thruster's slot, inner end to outer end (the left is its mirror): where the fire comes from (skiff/fire.ts). */
export const SLOT_A: V3 = [0.98, 0.02, 3.5]
export const SLOT_B: V3 = [2.44, 0.02, 3.575]
/** How far the ship reaches from the eye: the rails' tips. */
export const SKIFF_REACH = 6

export interface SkiffParts { solid: Kit; glass: Kit }

/** The ship's parts for a view. */
export function skiffParts(view: SkiffView): SkiffParts {
  if (view === 'lite') return liteParts()
  const k = new Kit(), g = new Kit()
  const inside = view === 'seat'
  const CORE = SKIFF_CORE
  // The rails: TINE's two long tines. Collars clamp them, a lit channel runs along the top, a skid is folded under each.
  const rail = loft([
    { z: -5.9, w: 0.03, h: 0.03, y: 0.06, e: 4 }, { z: -5.2, w: 0.14, h: 0.1, y: 0.04, e: 5 }, { z: -3.8, w: 0.27, h: 0.22, y: 0.0, e: 5.5 },
    { z: -1.2, w: 0.36, h: 0.32, y: -0.04, e: 5.5 }, { z: 0.8, w: 0.4, h: 0.36, y: -0.04, e: 5.5 }, { z: 2.2, w: 0.36, h: 0.32, y: 0.0, e: 5 }, { z: 3.0, w: 0.22, h: 0.18, y: 0.02, e: 4 },
  ], 72, 8, true, 0.5)
  k.add(rail, { ...BODY, panel: 0.85, seed: 2 }, { m: at(1.12, 0, 0), mirror: true })
  for (const [z, w, h, y] of [[-3.5, 0.3, 0.25, 0.0], [-1.0, 0.39, 0.35, -0.04], [1.9, 0.4, 0.36, -0.01]] as number[][]) {
    k.add(loft([{ z: z - 0.09, w: w + 0.012, h: h + 0.012, y, e: 5.5 }, { z: z + 0.09, w: w + 0.012, h: h + 0.012, y, e: 5.5 }], 4, 8, true, 0.5), STEEL, { m: at(1.12, 0, 0), mirror: true })
    k.add(loft([{ z: z - 0.05, w: w + 0.04, h: h + 0.04, y, e: 5.5 }, { z: z + 0.05, w: w + 0.04, h: h + 0.04, y, e: 5.5 }], 4, 8, true, 0.5), GUN, { m: at(1.12, 0, 0), mirror: true })
  }
  k.add(loft([{ z: -5.95, w: 0.02, h: 0.02, y: 0.06, e: 3 }, { z: -5.6, w: 0.075, h: 0.06, y: 0.055, e: 4 }, { z: -5.45, w: 0.105, h: 0.08, y: 0.05, e: 5 }], 8, 8, true, 0.5), STEEL, { m: at(1.12, 0, 0), mirror: true })
  k.add(box(0.11, 0.012, 3.5), MATTE, { m: mul(at(1.12, 0.113, -2.95), rot(0.014, 0, 0)), mirror: true })
  k.add(box(0.022, 0.012, 3.4), lightOf(AMBER, 1.25), { m: mul(at(1.12, 0.12, -2.95), rot(0.014, 0, 0)), mirror: true })
  if (!inside) {
    // A skid folded under each, and vent slats under the rails' roots: never seen from the seat.
    k.add(sweep([[1.12, -0.3, -1.7], [1.12, -0.36, -1.2], [1.12, -0.36, 0.9], [1.12, -0.3, 1.3]], 0.07, 0.035, 4, 24, 10), STEEL, { mirror: true })
    for (const z of [-1.0, 0.7]) k.add(box(0.035, 0.16, 0.06), GUN, { m: at(1.12, -0.27, z), mirror: true })
    for (let i = 0; i < 6; i++) k.add(box(0.2, 0.012, 0.035), MATTE, { m: mul(at(1.12, -0.215, 1.5 + i * 0.07), rot(0.5, 0, 0)), mirror: true })
  }

  if (!inside) {
    // The pod: seen from outside only. A longer nose on one clean line from the canopy to the tip, a steel rim round the
    // glass, an intake each side, a probe on the point, and a tail that comes to a point aimed at the core.
    const GLASS: St[] = [{ z: -2.3, w: 0.12, h: 0.05, y: 0.185, e: 2.2 }, { z: -1.45, w: 0.8, h: 0.5, y: 0.3, e: 2.3 }, { z: -0.2, w: 1.16, h: 1.02, y: 0.45, e: 2.3 }, { z: 0.9, w: 1.04, h: 0.8, y: 0.44, e: 2.4 }, { z: 1.65, w: 0.4, h: 0.22, y: 0.4, e: 2.4 }]
    g.add(loft(GLASS, 40, 32), { c: [1, 1, 1], rough: 0.03 })
  }
  if (!inside) {
    k.add(loft([
      { z: -3.7, w: 0.04, h: 0.03, y: -0.03, e: 2.4 }, { z: -3.05, w: 0.36, h: 0.17, y: -0.02, e: 2.8, fb: 0.7 }, { z: -2.0, w: 0.84, h: 0.42, y: 0.0, e: 3, fb: 0.6 }, { z: -0.8, w: 1.3, h: 0.7, y: 0.0, e: 3, fb: 0.55 },
      { z: 0.6, w: 1.5, h: 0.92, y: 0.06, e: 3.2, fb: 0.5 }, { z: 1.7, w: 1.36, h: 0.8, y: 0.08, e: 3.4, fb: 0.5 }, { z: 2.3, w: 0.74, h: 0.42, y: 0.14, e: 3.2, fb: 0.7 }, { z: 2.72, w: 0.04, h: 0.03, y: 0.24, e: 2.6 },
    ], 72, 14, true, 0.5), { ...BODY, panel: 1.25, seed: 3 })
    k.add(sweep([[0, 0.2, -2.34], [0.3, 0.215, -1.75], [0.55, 0.3, -0.5], [0.58, 0.36, 0.6], [0.34, 0.42, 1.42], [0, 0.43, 1.76]], 0.035, 0.03, 4, 40, 8), STEEL, { mirror: true })
    k.add(sweep([[0, -0.03, -3.68], [0, -0.03, -4.2]], (t) => 0.02 - 0.012 * t, (t) => 0.02 - 0.012 * t, 2, 6, 8), STEEL)
    k.add(loft([{ z: 0.5, w: 0.2, h: 0.24, y: 0.0, x: 0.72, e: 4 }, { z: 0.7, w: 0.26, h: 0.3, y: 0.0, x: 0.75, e: 4 }, { z: 1.5, w: 0.2, h: 0.26, y: 0.02, x: 0.72, e: 4 }], 12, 20), GUN, { mirror: true })
    k.add(box(0.03, 0.2, 0.012), MATTE, { m: at(0.84, 0.0, 0.52), mirror: true })
    k.add(sweep([[0, -0.3, -1.9], [0, -0.38, -1.3], [0, -0.4, -0.2], [0, -0.36, 0.1]], 0.07, 0.035, 4, 20, 10), STEEL)
    k.add(box(0.035, 0.14, 0.06), GUN, { m: at(0, -0.34, -0.7) })
  }

  if (!inside) {
    // Wings: TINE's swept blades in the same metal, a bare leading edge, a light at each tip.
    const wing = plate([[1.3, 0.3], [4.5, -2.2], [4.7, -2.75], [4.2, -2.8], [1.3, -1.7]], 0.07, 0.03)
    k.add(wing, { ...BODY2, panel: 1.1, seed: 7 }, { m: mul(at(0, -0.02, 0), rot(0, 0, -0.05)), mirror: true })
    k.add(sweep([[1.32, 0.0, -0.32], [4.5, -0.16, 2.18]], 0.05, 0.05, 3, 10, 10), STEEL, { mirror: true })
    k.add(loft([{ z: -0.5, w: 0.3, h: 0.16, x: 1.42, y: -0.03, e: 3 }, { z: 0.4, w: 0.6, h: 0.2, x: 1.5, y: -0.03, e: 3 }, { z: 1.6, w: 0.5, h: 0.18, x: 1.46, y: -0.03, e: 3 }, { z: 2.0, w: 0.2, h: 0.1, x: 1.36, y: -0.02, e: 3 }], 16, 20), GUN, { mirror: true })
    k.add(loft([{ z: 2.1, w: 0.05, h: 0.05, x: 4.52, y: -0.17, e: 3 }, { z: 2.4, w: 0.12, h: 0.09, x: 4.52, y: -0.17, e: 3 }, { z: 2.85, w: 0.06, h: 0.05, x: 4.52, y: -0.17, e: 3 }], 10, 14), GUN, { mirror: true })
    k.add(bare(new SphereGeometry(0.028, 10, 8)), lightOf(COOL, 1.1), { m: at(4.52, -0.17, 2.08), mirror: true })
    // A flap line: a thin dark gap along the trailing edge.
    k.add(sweep([[1.6, -0.0, 1.62], [4.15, -0.13, 2.74]], 0.012, 0.02, 2, 6, 6), MATTE, { m: at(0, 0.03, -0.18), mirror: true })

    // The back of the ship is its face. The body opens into a ring you can see through, and the Singularity core hangs in
    // the middle of it, held by light alone. Each side of the ring a thruster: wide, low and swept like a tail light.
    const RR = 0.8
    const hoop: Vector3[][] = [], hAlong: number[] = [], hGirth: number[] = []
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
      // A six-sided section: a sharp outer edge, a flat inner face.
      hoop.push(([[0.11, 0], [0.04, 0.13], [-0.07, 0.1], [-0.07, -0.1], [0.04, -0.13], [0.11, 0]] as number[][]).slice(0, 5).map(([dr, dz]) => new Vector3(CORE[0] + (RR + dr) * c, CORE[1] + (RR + dr) * s, CORE[2] + dz + 0.06 * s)))
      hAlong.push(a * RR); hGirth.push(0.7)
    }
    k.add(skin(hoop, hAlong, hGirth, [null, null], true), { ...BODY, panel: 1.6, seed: 11 })
    k.add(bare(new TorusGeometry(RR - 0.085, 0.012, 8, 72)), lightOf(VIOLET, 1.1), { m: mul(at(CORE[0], CORE[1], CORE[2]), rot(-0.075, 0, 0)) })
    // Two arms carry the ring from the pod's shoulders, and a keel from its belly.
    k.add(sweep([[0.5, 0.16, 1.7], [0.74, 0.22, 2.4], [0.82, 0.3, 3.0]], (t) => 0.3 - 0.12 * t, (t) => 0.34 - 0.12 * t, 4, 20, 8), { ...BODY2, panel: 1.8, seed: 13 }, { mirror: true })
    k.add(sweep([[0, -0.2, 1.8], [0, -0.38, 2.5], [0, -0.5, 3.0]], (t) => 0.36 - 0.18 * t, (t) => 0.2 - 0.06 * t, 4, 16, 8), { ...BODY2, panel: 1.8, seed: 15 })
    k.add(bare(new SphereGeometry(0.018, 8, 6)), lightOf(AMBER, 1.1), { m: at(0, CORE[1] + RR + 0.14, CORE[2] + 0.05) })
    // The core: a black body, its bright ring tipped over, a faint second ring. Nothing touches it.
    k.add(bare(new SphereGeometry(0.2, 28, 18)), { c: [0.5, 0.5, 0.55], rough: 0.04 }, { m: at(...CORE) })
    k.add(bare(new TorusGeometry(0.34, 0.03, 10, 64)), lightOf(VIOLET, 1.2), { m: mul(at(...CORE), rot(1.2, 0, 0.3)) })
    k.add(bare(new TorusGeometry(0.46, 0.01, 8, 64)), lightOf(VIOLET, 0.7), { m: mul(at(...CORE), rot(1.2, 0, 0.3)) })
    // The thrusters. A swept housing each side; across its back a long low slot of fire between two bright lips, cut by fins.
    const house = plate([[0.86, -2.15], [1.9, -2.5], [2.62, -3.3], [2.5, -3.58], [0.92, -3.5]], 0.2, 0.035)
    k.add(house, { ...BODY, panel: 1.5, seed: 17 }, { m: at(0, 0.02, 0), mirror: true })
    k.add(plate([[1.0, -2.45], [1.8, -2.7], [2.3, -3.25], [1.05, -3.2]], 0.03, 0.012), { ...BODY2, panel: 2.4, seed: 19 }, { m: at(0, 0.125, 0), mirror: true })
    for (let i = 0; i < 6; i++) k.add(box(0.5, 0.012, 0.04), MATTE, { m: mul(at(1.5, 0.142, 2.62 + i * 0.09), rot(0.5, 0.12, 0)), mirror: true })
    const slotA = SLOT_A, slotB = SLOT_B
    const along = (t: number, y = 0, back = 0): V3 => [slotA[0] + (slotB[0] - slotA[0]) * t, slotA[1] + y, slotA[2] + (slotB[2] - slotA[2]) * t + back]
    k.add(sweep([along(0, 0.075, 0.02), along(1, 0.06, 0.02)], 0.05, 0.022, 3, 8, 8), STEEL, { mirror: true })
    k.add(sweep([along(0, -0.075, 0.02), along(1, -0.06, 0.02)], 0.05, 0.022, 3, 8, 8), STEEL, { mirror: true })
    k.add(sweep([along(0.01, 0, -0.03), along(0.99, 0, -0.03)], 0.03, 0.12, 4, 8, 8), MATTE, { mirror: true })
    for (let i = 1; i < 6; i++) k.add(box(0.014, 0.15 - i * 0.006, 0.09), STEEL, { m: mul(at(...along(i / 6, 0, 0.0)), rot(0, -0.35, 0)), mirror: true })
    // A pointed light at each housing's outer tip, as a tail light has.
    k.add(sweep([along(1.0, 0, 0.0), [2.78, 0.02, 3.42]], (t) => 0.05 - 0.04 * t, (t) => 0.07 - 0.055 * t, 3, 6, 8), lightOf(AMBER, 1.15), { mirror: true })
  }

  // The canopy's frame. From the seat, HALO's two horns from behind the shoulders to the far corners; nothing crosses
  // the view. From outside those arch oddly over the hull, so the outside wears one spine along the top of the glass.
  if (inside) for (const s of [-1, 1]) {
    k.add(sweep([[s * 0.4, 0.84, 0.9], [s * 0.5, 0.96, 0.1], [s * 0.6, 0.86, -0.6], [s * 0.68, 0.22, -1.12]], (t) => 0.06 - 0.024 * t, 0.042, 4, 40, 10, [s, 0, 0]), { ...GUN, rough: 0.3 })
    k.add(sweep([[s * 0.47, 0.935, 0.1], [s * 0.57, 0.84, -0.58], [s * 0.652, 0.26, -1.09]], 0.007, 0.007, 2, 30, 6), lightOf(AMBER, 0.55))
  } else {
    k.add(sweep([[0, 0.25, -2.15], [0, 0.57, -1.4], [0, 0.975, -0.2], [0, 0.855, 0.9], [0, 0.53, 1.6], [0, 0.34, 2.2]], (t) => 0.035 + 0.05 * Math.sin(t * 3.14), 0.03, 4, 48, 8, [1, 0, 0]), { ...GUN, rough: 0.25 })
    k.add(sweep([[0, 0.592, -1.4], [0, 0.995, -0.2], [0, 0.875, 0.9], [0, 0.55, 1.6]], 0.006, 0.006, 2, 30, 6, [1, 0, 0]), lightOf(AMBER, 0.55))
  }

  if (inside) {
    // ---- the seat ----
    // Ahead of the dash, a low cowl in the hull's metal; round the pilot, a tub.
    const cowl: St[] = [{ z: -3.6, w: 0.04, h: 0.03, y: -0.06, e: 3 }, { z: -3.0, w: 0.34, h: 0.12, y: -0.06, e: 3 }, { z: -2.0, w: 0.8, h: 0.24, y: -0.07, e: 3 }, { z: -1.1, w: 1.26, h: 0.34, y: -0.06, e: 3 }, { z: -0.9, w: 1.3, h: 0.3, y: -0.08, e: 3 }]
    // Close to the eye a seam is real: the cowl is cut flat between its own stations and its seams are machined lines laid on it.
    k.add(loft(cowl, cowl.length - 1, 14, true, 0.5, true), { ...BODY, panel: 0, rough: 0.1 })
    const line = (pts: V3[], w: number, m: Mat): void => { const fine: V3[] = []; for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < 4; j++) fine.push([0, 1, 2].map((a) => pts[i][a] + (pts[i + 1][a] - pts[i][a]) * (j / 4)) as V3); fine.push(pts[pts.length - 1]); k.add(sweep(fine, w, 0.004, 3, fine.length * 2, 6), m) }
    const top = cowl.map((s) => [0, (s.y ?? 0) + s.h / 2 + 0.0015, s.z] as V3)
    line(top, 0.007, MATTE)
    for (const sx of [-1, 1]) line(top.map((q2, i) => [sx * 0.0075, q2[1] - 0.0004 - Math.abs(sx) * 0.0003 * i, q2[2]] as V3), 0.004, { ...STEEL, rough: 0.2 })
    for (const st of [cowl[2], cowl[3]]) { const arc: V3[] = []; for (let s = 1; s <= 6; s++) { const [px, py] = superPt(((s + 0.5) / 14) * Math.PI * 2, st.w, st.h, st.e ?? 3); arc.push([px, (st.y ?? 0) + py + 0.0015, st.z]) } line(arc, 0.007, MATTE) }
    // The dash: split in two so the nose shows through, a brow over each half, small instruments under the brow.
    for (const s of [-1, 1]) {
      k.add(sweep([[s * 0.16, 0.13, -1.0], [s * 0.42, 0.15, -0.98], [s * 0.66, 0.12, -0.86]], 0.26, 0.07, 5, 16, 12), { ...GUN, rough: 0.5 })
      k.add(sweep([[s * 0.14, 0.175, -0.93], [s * 0.42, 0.195, -0.91], [s * 0.68, 0.165, -0.8]], 0.05, 0.02, 4, 16, 8), STEEL)
      k.add(box(0.1, 0.035, 0.008), { c: [0.02, 0.03, 0.03], rough: 0.06 }, { m: mul(at(s * 0.3, 0.1, -0.862), rot(-0.35, 0, 0)) })
      k.add(box(0.06, 0.035, 0.008), { c: [0.03, 0.025, 0.02], rough: 0.06 }, { m: mul(at(s * 0.47, 0.096, -0.84), rot(-0.35, s * -0.3, 0)) })
      for (let i = 0; i < 5; i++) k.add(box(0.016, 0.006, 0.012), lightOf(i === 1 ? COOL : AMBER, 0.85), { m: at(s * (0.22 + i * 0.045), 0.172, -0.885) })
      // Side consoles, stepped down toward the seat, with a row of switches each.
      k.add(sweep([[s * 0.64, 0.08, -0.8], [s * 0.66, 0.06, -0.2], [s * 0.62, 0.0, 0.3]], 0.16, 0.1, 5, 16, 12), { ...GUN, rough: 0.5 })
      k.add(sweep([[s * 0.52, -0.06, -0.7], [s * 0.54, -0.1, -0.15], [s * 0.5, -0.16, 0.3]], 0.14, 0.1, 5, 16, 12), MATTE)
      for (let i = 0; i < 6; i++) { k.add(box(0.02, 0.022, 0.02), STEEL, { m: at(s * 0.645, 0.125, -0.62 + i * 0.07) }); k.add(box(0.008, 0.004, 0.008), lightOf(i % 3 === 0 ? AMBER : COOL, 0.8), { m: at(s * 0.61, 0.118, -0.62 + i * 0.07) }) }
      k.add(box(0.012, 0.004, 0.42), lightOf(AMBER, 0.45), { m: mul(at(s * 0.585, 0.012, -0.22), rot(0, s * 0.03, 0)) })
    }
    // The pedestal: one sculpted block from the dash down between the knees. Its sloped face is the ship's main screen,
    // in a steel bezel, showing a small ring of the sky and two short readouts; two knobs on its shoulder, a grip each side.
    const ped = plate([[-0.5, 1.0], [0.02, 1.0], [0.085, 0.9], [0.06, 0.73], [-0.2, 0.5], [-0.5, 0.4]], 0.3, 0.012)
    k.add(ped, { ...GUN, rough: 0.35 }, { m: rot(0, 0, Math.PI / 2) })
    const face = (x: number, u: number, lift: number): Matrix4 => mul(at(x, 0.06 - 0.26 * u + lift * 0.66, -0.73 + 0.23 * u + lift * 0.75), rot(0.848, 0, 0))
    k.add(box(0.25, 0.004, 0.3), { c: [0.02, 0.022, 0.03], rough: 0.05 }, { m: face(0, 0.5, 0.004) })
    for (const sx of [-1, 1]) k.add(box(0.012, 0.012, 0.32), STEEL, { m: face(sx * 0.131, 0.5, 0.006) })
    for (const u of [0.03, 0.97]) k.add(box(0.274, 0.012, 0.012), STEEL, { m: face(0, u, 0.006) })
    k.add(bare(new TorusGeometry(0.07, 0.004, 6, 40)), lightOf(MINT, 0.6), { m: mul(face(0, 0.36, 0.009), rot(Math.PI / 2, 0, 0)) })
    k.add(bare(new TorusGeometry(0.04, 0.003, 6, 32)), lightOf(MINT, 0.4), { m: mul(face(0, 0.36, 0.009), rot(Math.PI / 2, 0, 0)) })
    k.add(box(0.012, 0.004, 0.012), lightOf(AMBER, 0.9), { m: face(0.03, 0.3, 0.009) })
    for (let i = 0; i < 3; i++) { k.add(box(0.09 - i * 0.02, 0.003, 0.007), lightOf(i ? MINT : COOL, 0.55), { m: face(-0.06 + i * 0.01, 0.72 + i * 0.07, 0.009) }); k.add(box(0.05 + i * 0.015, 0.003, 0.007), lightOf(AMBER, 0.55), { m: face(0.07, 0.72 + i * 0.07, 0.009) }) }
    for (const sx of [-1, 1]) {
      k.add(bare(new CylinderGeometry(0.022, 0.026, 0.03, 12)), STEEL, { m: mul(at(sx * 0.085, 0.085, -0.95), rot(-0.3, 0, 0)) })
      k.add(sweep([[sx * 0.17, 0.02, -0.86], [sx * 0.2, -0.1, -0.74], [sx * 0.17, -0.2, -0.6]], 0.022, 0.022, 3, 12, 8), STEEL)
    }
    // The tub's walls and the bulkhead ahead of the feet, so nothing of the world shows through the floor.
    // (Plain: a wall seen edge-on has no lay of its own for panels to follow.)
    k.add(box(0.03, 0.62, 2.2), { ...GUN, rough: 0.3 }, { m: at(0.74, -0.24, 0.0), mirror: true })
    k.add(box(1.5, 0.62, 0.03), { ...GUN, rough: 0.3 }, { m: at(0, -0.24, -1.02) })
    // A shoulder deck each side, from the tub's wall out to the rail.
    k.add(box(0.5, 0.02, 2.3), { ...BODY2, panel: 2.0, seed: 25 }, { m: at(0.98, 0.06, 0.05), mirror: true })
    // The floor: a plain dark deck, a foot rest each side of the pedestal, the front lip of the seat, and frames up the walls.
    k.add(box(1.5, 0.02, 2.1), MATTE, { m: at(0, -0.5, 0.0) })
    k.add(plate([[0.2, 0.9], [0.44, 0.86], [0.46, 0.58], [0.2, 0.5]], 0.03, 0.01), { ...GUN, rough: 0.5 }, { m: mul(at(0, -0.44, 0), rot(-0.22, 0, 0)), mirror: true })
    for (let i = 0; i < 3; i++) k.add(box(0.2, 0.008, 0.02), STEEL, { m: mul(at(0.32, -0.412 + i * 0.016, -0.6 - i * 0.085), rot(-0.22, 0, 0)), mirror: true })
    k.add(loft([{ z: -0.02, w: 0.62, h: 0.1, y: -0.33, e: 4 }, { z: 0.14, w: 0.66, h: 0.14, y: -0.31, e: 4 }], 3, 12, true, 0.5), MATTE)
    for (const z of [-0.78, -0.3, 0.18]) k.add(box(0.035, 0.56, 0.05), { ...GUN, rough: 0.4 }, { m: at(0.715, -0.22, z), mirror: true })
    // Light under the dash, falling into the footwell.
    k.add(box(0.86, 0.006, 0.012), lightOf(AMBER, 0.9), { m: at(0, 0.02, -1.0) })
    // The throttle on the left console, the stick on the right.
    k.add(box(0.03, 0.12, 0.03), STEEL, { m: mul(at(-0.53, 0.0, -0.3), rot(-0.35, 0, 0)) })
    k.add(sweep([[-0.58, 0.07, -0.33], [-0.48, 0.07, -0.33]], 0.045, 0.045, 3, 4, 10), MATTE)
    k.add(sweep([[0.53, -0.08, -0.32], [0.53, 0.04, -0.36], [0.53, 0.12, -0.36]], (t) => 0.035 + 0.012 * t, (t) => 0.035 + 0.012 * t, 3, 10, 10), MATTE)
    k.add(bare(new SphereGeometry(0.012, 8, 6)), lightOf(AMBER, 0.9), { m: at(0.53, 0.146, -0.37) })
  }
  return { solid: k, glass: g }
}

/**
 * The whole ship in few triangles: the same silhouette and the same lights (the rails' amber, the core's ring, the tail
 * lights), none of the small parts. The canopy is one dark glossy piece of the hull, so it is a single draw.
 */
function liteParts(): SkiffParts {
  const k = new Kit()
  const rail = loft([
    { z: -5.9, w: 0.03, h: 0.03, y: 0.06, e: 4 }, { z: -5.2, w: 0.14, h: 0.1, y: 0.04, e: 5 }, { z: -3.8, w: 0.27, h: 0.22, y: 0.0, e: 5.5 },
    { z: -1.2, w: 0.36, h: 0.32, y: -0.04, e: 5.5 }, { z: 0.8, w: 0.4, h: 0.36, y: -0.04, e: 5.5 }, { z: 2.2, w: 0.36, h: 0.32, y: 0.0, e: 5 }, { z: 3.0, w: 0.22, h: 0.18, y: 0.02, e: 4 },
  ], 12, 6, true, 0.5)
  k.add(rail, { ...BODY, panel: 0.85, seed: 2 }, { m: at(1.12, 0, 0), mirror: true })
  k.add(box(0.03, 0.012, 3.4), lightOf(AMBER, 1.25), { m: mul(at(1.12, 0.125, -2.95), rot(0.014, 0, 0)), mirror: true })
  k.add(loft([
    { z: -3.7, w: 0.04, h: 0.03, y: -0.03, e: 2.4 }, { z: -3.05, w: 0.36, h: 0.17, y: -0.02, e: 2.8, fb: 0.7 }, { z: -2.0, w: 0.84, h: 0.42, y: 0.0, e: 3, fb: 0.6 }, { z: -0.8, w: 1.3, h: 0.7, y: 0.0, e: 3, fb: 0.55 },
    { z: 0.6, w: 1.5, h: 0.92, y: 0.06, e: 3.2, fb: 0.5 }, { z: 1.7, w: 1.36, h: 0.8, y: 0.08, e: 3.4, fb: 0.5 }, { z: 2.3, w: 0.74, h: 0.42, y: 0.14, e: 3.2, fb: 0.7 }, { z: 2.72, w: 0.04, h: 0.03, y: 0.24, e: 2.6 },
  ], 14, 10, true, 0.5), { ...BODY, panel: 1.25, seed: 3 })
  k.add(loft([{ z: -2.3, w: 0.12, h: 0.05, y: 0.185, e: 2.2 }, { z: -1.45, w: 0.8, h: 0.5, y: 0.3, e: 2.3 }, { z: -0.2, w: 1.16, h: 1.02, y: 0.45, e: 2.3 }, { z: 0.9, w: 1.04, h: 0.8, y: 0.44, e: 2.4 }, { z: 1.65, w: 0.4, h: 0.22, y: 0.4, e: 2.4 }], 8, 10), { c: [0.7, 0.72, 0.8], rough: 0.04 })
  k.add(plate([[1.3, 0.3], [4.5, -2.2], [4.7, -2.75], [4.2, -2.8], [1.3, -1.7]], 0.07, 0.03, 1), { ...BODY2, panel: 1.1, seed: 7 }, { m: mul(at(0, -0.02, 0), rot(0, 0, -0.05)), mirror: true })
  const RR = 0.8, C = SKIFF_CORE
  const hoop: Vector3[][] = [], hAlong: number[] = [], hGirth: number[] = []
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
    hoop.push(([[0.11, 0], [0.04, 0.13], [-0.07, 0.1], [-0.07, -0.1], [0.04, -0.13]] as number[][]).map(([dr, dz]) => new Vector3(C[0] + (RR + dr) * c, C[1] + (RR + dr) * s, C[2] + dz + 0.06 * s)))
    hAlong.push(a * RR); hGirth.push(0.7)
  }
  k.add(skin(hoop, hAlong, hGirth, [null, null], true), { ...BODY, panel: 1.6, seed: 11 })
  k.add(sweep([[0.5, 0.16, 1.7], [0.74, 0.22, 2.4], [0.82, 0.3, 3.0]], (t) => 0.3 - 0.12 * t, (t) => 0.34 - 0.12 * t, 4, 3, 4), { ...BODY2, panel: 1.8, seed: 13 }, { mirror: true })
  k.add(sweep([[0, -0.2, 1.8], [0, -0.38, 2.5], [0, -0.5, 3.0]], (t) => 0.36 - 0.18 * t, (t) => 0.2 - 0.06 * t, 4, 3, 4), { ...BODY2, panel: 1.8, seed: 15 })
  k.add(bare(new SphereGeometry(0.2, 8, 6)), { c: [0.5, 0.5, 0.55], rough: 0.04 }, { m: at(...C) })
  k.add(bare(new TorusGeometry(0.34, 0.035, 4, 18)), lightOf(VIOLET, 1.2), { m: mul(at(...C), rot(1.2, 0, 0.3)) })
  k.add(plate([[0.86, -2.15], [1.9, -2.5], [2.62, -3.3], [2.5, -3.58], [0.92, -3.5]], 0.2, 0.035, 1), { ...BODY, panel: 1.5, seed: 17 }, { m: at(0, 0.02, 0), mirror: true })
  k.add(sweep([[2.44, 0.02, 3.575], [2.78, 0.02, 3.42]], (t) => 0.05 - 0.04 * t, (t) => 0.07 - 0.055 * t, 3, 2, 4), lightOf(AMBER, 1.15), { mirror: true })
  k.add(sweep([[0, 0.25, -2.15], [0, 0.57, -1.4], [0, 0.975, -0.2], [0, 0.855, 0.9], [0, 0.53, 1.6], [0, 0.34, 2.2]], (t) => 0.035 + 0.05 * Math.sin(t * 3.14), 0.03, 4, 8, 4, [1, 0, 0]), { ...GUN, rough: 0.25 })
  return { solid: k, glass: new Kit() }
}

/**
 * A hull for a ship kind this version does not know: "a ship I don't know yet". Of the Skiff's family and plainly not a
 * Skiff: one slim dart in the same black metal, a few hard facets, swept blades for wings, one thin cold line along
 * its spine, two small taillights. No rails, no ring, no Singularity, no fire. The nose toward -Z, about its middle.
 */
export function plainHullParts(): Kit {
  const k = new Kit()
  const RED: V3 = [1.0, 0.16, 0.1]
  // The body: a needle that swells once and closes to a point behind, cut in flat facets.
  k.add(loft([
    { z: -4.2, w: 0.03, h: 0.02, y: 0.0, e: 2.2 }, { z: -2.6, w: 0.3, h: 0.2, y: 0.0, e: 2.4 }, { z: -0.6, w: 0.62, h: 0.4, y: 0.0, e: 2.6, fb: 0.6 },
    { z: 0.8, w: 0.7, h: 0.44, y: 0.0, e: 2.6, fb: 0.6 }, { z: 2.0, w: 0.46, h: 0.3, y: 0.02, e: 2.4 }, { z: 2.75, w: 0.04, h: 0.03, y: 0.05, e: 2.2 },
  ], 10, 6, true, 0.5), { ...BODY, panel: 1.1, seed: 41 })
  // The wings: two thin swept blades, their tips behind the tail.
  k.add(plate([[0.24, 0.5], [2.7, -2.1], [2.86, -2.62], [2.38, -2.66], [0.24, -1.55]], 0.05, 0.022, 1), { ...BODY2, panel: 1.2, seed: 43 }, { m: mul(at(0, -0.03, 0), rot(0, 0, -0.04)), mirror: true })
  // A low fin.
  k.add(sweep([[0, 0.2, 0.7], [0, 0.42, 1.7], [0, 0.62, 2.55]], (t) => 0.05 - 0.03 * t, (t) => 0.3 - 0.2 * t, 3, 3, 4), { ...BODY2, panel: 1.6, seed: 45 })
  // The one cold line, along the spine from behind the nose to the fin's root.
  k.add(sweep([[0, 0.018, -4.0], [0, 0.108, -2.6], [0, 0.208, -0.6], [0, 0.228, 0.6]], 0.016, 0.012, 3, 6, 3), lightOf(COOL, 1.1))
  // Two small taillights at the wing roots.
  k.add(box(0.2, 0.035, 0.035), lightOf(RED, 1.1), { m: at(0.42, 0.03, 2.2), mirror: true })
  return k
}
