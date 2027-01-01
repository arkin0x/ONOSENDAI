/**
 * build.ts - the crafted materials' shapes (design: the materials lab, rounds two and three, 2026-12-22). One section a material.
 * Geometry gives only the outline: points, knife edges, spines. Panels, seams, facets and windings are the shader's
 * (terrain/craftMaterial.ts), from two numbers a corner that come from where the corner is in cyberspace, so a pattern
 * runs on across cells and never shows the grid.
 *
 * Each piece belongs to one cell and is built with that cell's chunk, however far it reaches past the wall between two
 * chunks; a long row is cut at places fixed in cyberspace, not counted from its end, so two chunks agree where.
 *
 * Pure: runs in the blocks worker.
 */

import { Cells, CHROME, COIL, CONNECT, crafted, GLASS, HULL, isWellCell, isWellItemCell, LENS, MOSS, RUN_REACH, STRUT, THRUSTER, thrusterOpen, WELL_ITEM_LO, WELL_LO, type CraftField, type Shape } from './cells'
import { CORNERS_HARD, cubeAt, planOf, sealed } from './limit'
import {
  add, along, AMBER, AX, axisOf, bead, BLACK, cross, DIRS, DULL, FACETS, FIRE, GLASSM, GUN, H, Kit, LAMP_REACH, type Facing, light, MIRROR, mul, neg, ngon, norm, PANELS, perp, SMOOTH,
  ringXY, spar, spike, STEEL, sub, toward, vary, VELVET, WINDING, type CraftFacets, type Frame, type Lamp, type Mat, type V,
} from './kit'
import { VINE_FLOATS, VINE_PAD, VINE_THICK, vinePoint, vinesOf } from './vines'
import { chromeBlade, coilSpool, glassCube, glassReach, hullAlone, SKIRT_HOLE, thrusterSkirt } from './forms'

/** What a field's crafted cells are drawn as, or 'blocks' where there is more than a chunk may ask for even in sealed blocks: draw them as any other block (limit.ts). */
export interface CraftPiece { solid: CraftFacets; glass: CraftFacets; /** Mossweave's vines, grown from its faces open to the air (vines.ts vinesOf: VINE_FLOATS numbers a vine), worked out here with the build, in the blocks worker, so the page only draws them (terrain/mossVines.ts). */ vines?: Float32Array }

/** The vine faces of the build in hand (buildCraft is never run twice at once). */
let vineFaces: number[] | null = null
/** A face of Mossweave that vines may grow from: open air before it, near enough to be drawn fine. */
function vineFace(g: Cells, c: V, n: V, at: V, pad = false): void {
  if (!vineFaces || g.solid(add(c, n))) return
  const d = DIRS.findIndex((e) => e[0] === n[0] && e[1] === n[1] && e[2] === n[2])
  vineFaces.push(at[0], at[1], at[2], d + (pad ? VINE_PAD : 0), Math.floor(H(...g.place(c), 60 + d) * 16777216))
}

/** A loose piece's vines from foot to tip: emerald, paler as they rise, and lit at the tip (the bright tips the old points gave the icon). */
const vineMat = (t: number): Mat => { const q = t * t; return { c: [0.04 + 0.5 * q, 0.5 + 0.5 * t, 0.24 + 0.5 * q], rough: 0.5, emit: 0.16 + 0.6 * q, sat: 1 } }
/** How much thicker than the world's a loose piece's vine is, to hold at the size of a hotbar slot; and the most a length of it may turn (radians) or run (blocks) before the next ring, so a loop is a curve and never corners. */
const VINE_LOOSE = 1.35, VINE_TURN = 0.2, VINE_RUN = 0.05
/**
 * The loose piece's vines (the owner: "the new model should have loopies on it"): the loose piece's own vines as real shapes, fine
 * three-sided tubes along the same curves the world's vines are drawn on (vines.ts), so the icon, the piece in your
 * hand and the prize have them with no shader of their own. Placed in the world the pad's vines are the instanced
 * ones instead, and sway.
 */
function padVines(k: Kit, at: V, seed: number): void {
  const v = vinesOf([at[0], at[1], at[2], 2 + VINE_PAD, seed]), r = VINE_THICK * 0.5 * VINE_LOOSE
  for (let o = 0; o < v.length; o += VINE_FLOATS) {
    // Walked finely, and a ring put down wherever it has turned or run enough.
    const fine: V[] = Array.from({ length: 321 }, (_, i) => vinePoint(v, o, i / 320))
    const pts: V[] = [fine[0]], at: number[] = [0]
    let turned = 0, run = 0
    for (let i = 1; i < 320; i++) {
      const d0 = norm(sub(fine[i], fine[i - 1])), d1 = norm(sub(fine[i + 1], fine[i]))
      turned += Math.acos(Math.min(1, Math.max(-1, d0[0] * d1[0] + d0[1] * d1[1] + d0[2] * d1[2]))); run += Math.hypot(...sub(fine[i], fine[i - 1]))
      if (turned > VINE_TURN || run > VINE_RUN) { pts.push(fine[i]); at.push(i / 320); turned = 0; run = 0 }
    }
    pts.push(fine[320]); at.push(1)
    const n = pts.length - 1
    let nrm = perp(pts[0], pts[1])[0]
    const rings: V[][] = []
    for (let i = 0; i < n; i++) {
      // The ring's frame carried on from the last, so the tube never twists shut.
      const tan = norm(sub(pts[i + 1], pts[Math.max(i - 1, 0)])), al = nrm[0] * tan[0] + nrm[1] * tan[1] + nrm[2] * tan[2]
      nrm = norm(sub(nrm, mul(tan, al)))
      const b = cross(tan, nrm), w = r * (1 - 0.45 * Math.max(0, (at[i] - 0.8) / 0.2))
      rings.push([0, 1, 2].map((j) => { const a = (j * Math.PI * 2) / 3; return add(pts[i], add(mul(nrm, Math.cos(a) * w), mul(b, Math.sin(a) * w))) }))
    }
    k.loft(rings, (ring) => vineMat(at[Math.min(n, Math.max(0, ring)) ] ), null, pts[n], true)
  }
}

/** A Well Core's light: the violet of its points. */
const WELL_VIOLET: V = [0.62, 0.32, 1.0]
/** The light glowing blocks throw on the pieces beside them. */
const GLOW: Readonly<Record<number, V>> = { 8: [0.64, 0.3, 1.0], 12: [1.0, 0.35, 0.0], 13: [0.49, 1.0, 0.81], 42: [0.0, 0.9, 1.0], 43: [1.0, 0.0, 1.0], 192: [1.0, 0.23, 0.42], 193: [0.62, 0.3, 1.0], 194: [0.43, 1.0, 0.85], 195: [1.0, 0.88, 0.54], 196: [1, 1, 1], 197: [1.0, 0.76, 0.23], 72: WELL_VIOLET, 73: WELL_VIOLET, 74: WELL_VIOLET, 75: WELL_VIOLET, 76: WELL_VIOLET, 77: WELL_VIOLET, 78: WELL_VIOLET, 79: WELL_VIOLET, 80: WELL_VIOLET, 81: WELL_VIOLET, 82: WELL_VIOLET, 83: WELL_VIOLET }
const marked = (test: (id: number) => boolean): Uint8Array => Uint8Array.from({ length: 256 }, (_, id) => Number(test(id)))
const CRAFTED = marked(crafted), LIGHTS = marked((id) => !!GLOW[id] || id === THRUSTER || id === LENS || id === STRUT)
/** Lamps are looked for this far past the field's own cells. */
const LAMP_PAD = 5
/** A row with nothing to cut it is built in lengths of this many cells, at fixed places. */
const LENGTH = 4

/** Half the thickness of a plate, how far its knife edge runs in, and a mass's own wedge and chamfer. */
export const PLATE_HALF = 0.13
const KB = 0.2, KN = 0.38, CH0 = 0.055

const centre = (p: V): V => [p[0] + 0.5, p[1] + 0.5, p[2] + 0.5]

/** The build of every crafted cell in the field, or null when it has none. With `only`, just the cells it takes. */
export function buildCraft(field: CraftField, see: Uint8Array, only?: (p: V) => boolean): CraftPiece | 'blocks' | null {
  const g = new Cells(field, see), fine = field.look !== 'far', plan = only ? null : planOf(field, see)
  if (plan === 'blocks') return plan
  const lamps = new LampField(g), near = (c: V): readonly Lamp[] => lamps.near(c), solid = new Kit(near), glass = new Kit(near)
  let any = false, over = false
  vineFaces = fine && !only ? [] : null
  if (plan) { sealed(field, plan, (id) => id !== 0 && !crafted(id) && see[id] === 0, solid, (p, na, plane) => uvOf(g, p, na, plane)); if (solid.corners > CORNERS_HARD) { vineFaces = null; return 'blocks' } }
  g.each(0, CRAFTED, (p) => {
    if (over || (only && !only(p))) return
    any = true
    if (plan && plan[cubeAt(p[0], p[1], p[2])] && !runsOut(g, plan, p)) return
    solid.cell(p); glass.cell(p)
    cellOf(g, p, solid, glass, fine)
    over = !only && solid.corners + glass.corners > CORNERS_HARD
  })
  const vines = vineFaces; vineFaces = null
  if (!any) return null
  return over ? 'blocks' : { solid: solid.done(), glass: glass.done(), ...(vines?.length ? { vines: vinesOf(vines) } : {}) }
}

/** Whether a cell of a plain cube stands in a row that runs on into one that is not: a length of a row is its first cell's, so it is made all the same and no gap shows. */
function runsOut(g: Cells, plan: Uint8Array, p: V): boolean {
  // A block of the blocks look is all its own cell's.
  if (!CONNECT.on) return false
  const v = g.id(p), one = (ax: number[]): number => (ax.length === 1 ? ax[0] : -1)
  const a = v === COIL ? g.coilAxis(p) : v === GLASS ? one(g.sameAxes(p, v)) : v === HULL || v === CHROME ? g.clsOf(p).axis : -1
  if (a < 0) return false
  for (let i = 1, q = p; i <= LENGTH; i++) {
    q = add(q, AX[a])
    if (q[a] > 31 || g.id(q) !== v) return false
    if (!plan[cubeAt(q[0], q[1], q[2])]) return true
  }
  return false
}

/** How many cells a side of the blocks lamps are looked up by. */
const LOT = 4
/** The most lamps weighed for one cell's facets. */
const LAMPS_NEAR = 48

/**
 * What lights the pieces: glowing rock, Thrusters, Lenses, and the bead at a Strut's corner. Kept by where they are and
 * worked out only round the cells that are built, so a cell never looks at a lamp too far to light it.
 */
class LampField {
  private readonly lots = new Map<number, Lamp[]>()
  constructor(private readonly g: Cells) {}

  /** The lamps that light a cell, in one order everywhere: by their cells, y then z then x. */
  near(c: V): readonly Lamp[] {
    const lo = c.map((v) => Math.max(-LAMP_PAD, v - LAMP_REACH) >> 2), hi = c.map((v) => Math.min(this.g.field.side - 1 + LAMP_PAD, v + LAMP_REACH) >> 2)
    const at = centre(c), out: Lamp[] = [], far = (LAMP_REACH - 0.9) ** 2, counts: number[] = []
    let least = 0
    for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) for (let x = lo[0]; x <= hi[0]; x++) for (const l of this.lot(x, y, z)) {
      const dx = l.p[0] - at[0], dy = l.p[1] - at[1], dz = l.p[2] - at[2], d = dx * dx + dy * dy + dz * dz
      if (d >= far) continue
      const n = l.k / (1 + 2 * d)
      if (out.length < LAMPS_NEAR) { out.push(l); counts.push(n); if (n < counts[least]) least = out.length - 1; continue }
      // More than anyone builds with: those that count most at the cell's middle stand for the rest.
      if (n < counts[least] || (n === counts[least] && l.at > out[least].at)) continue
      out[least] = l; counts[least] = n
      for (let i = 0; i < LAMPS_NEAR; i++) if (counts[i] < counts[least] || (counts[i] === counts[least] && out[i].at > out[least].at)) least = i
    }
    return out.length > 1 ? out.sort((a, b) => a.at - b.at) : out
  }

  private lot(lx: number, ly: number, lz: number): Lamp[] {
    const key = lx + 2 + 64 * (lz + 2 + 64 * (ly + 2))
    let l = this.lots.get(key)
    if (l) return l
    this.lots.set(key, (l = []))
    const { g } = this, end = g.field.side + LAMP_PAD
    for (let y = LOT * ly; y < LOT * ly + LOT; y++) for (let z = LOT * lz; z < LOT * lz + LOT; z++) for (let x = LOT * lx; x < LOT * lx + LOT; x++) {
      if (x < -LAMP_PAD || y < -LAMP_PAD || z < -LAMP_PAD || x >= end || y >= end || z >= end) continue
      const p: V = [x, y, z], v = g.id(p), at = g.index(p)
      if (!LIGHTS[v]) continue
      if (GLOW[v]) l.push({ p: centre(p), c: GLOW[v], k: 1.6, at })
      else if (!CONNECT.on) {
        // Blocks look: a Thruster's fire, and a lit Lens from its middle (its six lenses shine every way). A Strut throws none.
        if (v === THRUSTER) l.push({ p: add(centre(p), mul(g.fires(p), 0.1)), c: FIRE, k: 0.5, at })
        else if (v === LENS) { const c = lensGlow(g, p); if (c) l.push({ p: centre(p), c, k: 0.5, at }) }
      } else if (v === THRUSTER) l.push({ p: add(centre(p), mul(g.fires(p), 0.1)), c: FIRE, k: 0.5, at })
      else if (v === LENS) {
        const { ways, thru } = g.shines(p), a = g.longest(p, LENS)
        for (const w of ways) { const c = lensLight(g, p, w); if (c) l.push({ p: add(centre(p), mul(w, thru || g.flush(p, w) ? 0.6 : -0.3)), c, k: a >= 0 && w[a] === 0 ? 0.22 : 0.5, at }) }
      } else {
        const o = elbow(g.arms(p))
        if (o) l.push({ p: add(centre(p), mul(o, 0.15)), c: AMBER, k: 0.12, at })
      }
    }
    return l
  }
}

/** The outside of a Strut's corner, where its bead of light sits, or null where it has none. */
function elbow(arms: V[]): V | null {
  return arms.length === 2 && axisOf(arms[0]) !== axisOf(arms[1]) ? norm(neg(add(arms[0], arms[1]))) : null
}

function cellOf(g: Cells, p: V, k: Kit, gk: Kit | null, fine: boolean): void {
  if (!CONNECT.on) { blockCell(g, p, k, gk, fine); return }
  switch (g.id(p)) {
    case HULL: case CHROME: metal(g, p, k, fine); break
    case GLASS: darkglass(g, p, k, gk, fine); break
    case STRUT: strut(g, p, k, fine); break
    case COIL: coil(g, p, k, fine); break
    case THRUSTER: thruster(g, p, k, fine); break
    case LENS: lens(g, p, k, gk, fine); break
    case MOSS: moss(g, p, k, fine); break
    default: if (isWellCell(g.id(p))) wellCore(p, g.id(p) - WELL_LO, k, fine); else if (isWellItemCell(g.id(p))) wellItem(p, g.id(p) - WELL_ITEM_LO, k, fine)
  }
}

/** Mossweave's bed and its lit seam (owner, 2026-12-25: needle velvet; and later that day, no points: "i dont like the polygonal spikes"). */
const PILE: Mat = { c: [0.02, 0.3, 0.17], rough: 0.92, mode: VELVET, sat: 1 }
const SEAM: Mat = { c: [0.0, 0.9, 0.34], rough: 0.5, emit: 0.1, sat: 1 }
/** How far a sheet's panel stops short of its edge. */
const MOSS_IN = 0.03

/**
 * Mossweave. A sheet of it is flat panels, one for each face that shows, and the pile on them is the shader's
 * (terrain/craftMaterial.ts, VELVET): no needle is a shape. Only where the sheet ends does it have a shape of its own,
 * a narrow lit bevel. One alone is a low six-sided pad of the pile, the same lit bevel round its foot. No points anywhere.
 */
function moss(g: Cells, c: V, k: Kit, fine: boolean): void {
  const C = centre(c), alone = g.mossAlone(c)
  if (alone) {
    const up = neg(alone), o = add(C, mul(alone, 0.5)), [x, y] = perp(o, add(o, up))
    const hex = (r: number, h: number): V[] => ngon(6, r, 0).map(([a, b]) => add(add(add(o, mul(x, a)), mul(y, b)), mul(up, h)))
    // The lit bevel round its foot, then the pile rising to a low crown.
    k.facing({ at: add(o, mul(up, -0.1)) }, () => {
      k.loft([hex(0.34, 0), hex(0.3, MOSS_IN)], SEAM, null, null, true)
      k.loft([hex(0.3, MOSS_IN)], PILE, null, add(o, mul(up, 0.09)), true)
    })
    // One piece on its own (one.ts): its vines are shapes. In the world: the instanced ones.
    if (g.field.side === 1) padVines(k, add(o, mul(up, 0.05)), Math.floor(H(...g.place(c), 62) * 16777216))
    else vineFace(g, c, up, add(o, mul(up, 0.05)), true)
    return
  }
  for (const n of DIRS) {
    if (g.mossHid(add(c, n))) continue
    const na = axisOf(n), [t1, t2] = [0, 1, 2].filter((q) => q !== na).map((q) => AX[q])
    const P = (s: number, t: number, h = 0): V => add(add(add(C, mul(n, 0.5 - h)), mul(t1, s)), mul(t2, t))
    const uv = (q: V[]): [number, number][] => q.map((w) => uvOf(g, w, na, C[na] + n[na] * 0.5))
    // An edge where the sheet goes on (flat or round a corner) is no rim; anywhere else it ends.
    const rim = (e: V): boolean => !fine ? false : !(g.id(add(c, e)) === MOSS && !g.mossAlone(add(c, e))) && !g.mossHid(add(add(c, e), n))
    const E = [rim(t1), rim(neg(t1)), rim(t2), rim(neg(t2))]
    const s1 = 0.5 - (E[0] ? MOSS_IN : 0), s0 = -0.5 + (E[1] ? MOSS_IN : 0), T1 = 0.5 - (E[2] ? MOSS_IN : 0), T0 = -0.5 + (E[3] ? MOSS_IN : 0)
    const face = [P(s0, T0), P(s1, T0), P(s1, T1), P(s0, T1)]
    k.fan(face, PILE, uv(face))
    const edge = (i: number, sgn: number, isS: boolean): void => {
      if (!E[i]) return
      const lo = isS ? T0 : s0, hi = isS ? T1 : s1, inner = sgn * (0.5 - MOSS_IN), outer = sgn * 0.5
      const Q = (a: number, b: number, h: number): V => (isS ? P(a, b, h) : P(b, a, h))
      const q = [Q(inner, lo, 0), Q(inner, hi, 0), Q(outer, hi, MOSS_IN), Q(outer, lo, MOSS_IN)]
      // Wound to face outward on either side.
      if ((sgn > 0) !== isS) q.reverse()
      k.fan(q, SEAM)
    }
    vineFace(g, c, n, P(0, 0))
    // The loose block (one.ts: in the hand, the hotbar, the prize): its loopies are shapes, from the middle of its top (the world's are the instanced ones).
    if (!CONNECT.on && g.field.side === 1 && n[1] === 1) k.facing(null, () => padVines(k, P(0, 0, -0.005), Math.floor(H(...g.place(c), 62) * 16777216)))
    edge(0, 1, true); edge(1, -1, true); edge(2, 1, false); edge(3, -1, false)
  }
}

/** Where a corner is in its pattern: along the surface, in blocks of cyberspace, moved on for each parallel surface. */
function uvOf(g: Cells, p: V, na: number, plane: number): [number, number] {
  const a = g.field.at, o = 13 * ((((plane + a[na]) % 16) + 16) % 16)
  return na === 0 ? [p[2] + a[2] + o, p[1] + a[1]] : na === 2 ? [p[0] + a[0] + o, p[1] + a[1]] : [p[0] + a[0] + o, p[2] + a[2]]
}

// ---- Hullplate and Chromeblade ----

function metal(g: Cells, c: V, k: Kit, fine: boolean): void {
  const v = g.id(c), cls = g.clsOf(c)
  if (cls.kind === 'wall') {
    const s = g.shapeOf(c)
    if (s.kind === 'thick') faces(g, c, v, k)
    else plates(g, c, v, s, k)
  } else if (cls.kind === 'alone') {
    const f = toward(add(centre(c), mul(cls.attach, 0.5)), neg(cls.attach))
    if (v === HULL) hullAlone(k, f, Math.floor(H(...g.place(c), 3) * 100))
    // Chromeblade alone: an arrowhead of mirror with one hard ridge and swept barbs.
    else chromeBlade(k, f)
  } else if (v === CHROME) chromeRow(g, c, cls.axis, k)
  else row(g, c, v, cls.axis, k, fine)
}

/** A cell of a thick mass: the faces that show, with a bright chamfer at each corner and a long bevel to a ridge where the mass is one cell thick. */
function faces(g: Cells, c: V, v: number, k: Kit): void {
  // Blocks look: every Hullplate and Chromeblade is a full block, chamfered where it meets no other (Chromeblade deeper).
  const blocks = !CONNECT.on, C = centre(c), full = (q: V): boolean => (blocks ? g.opaque(q) : g.full(q)), CH = blocks ? (v === HULL ? HULL_CH : CHROME_CH) : CH0
  /** The exposed end of a mass one cell thick has no face: the two beside it run to a ridge. Its thin axis, or -1. */
  const knife = (q: V, e: V): number => {
    if (blocks) return -1
    if (full(add(q, e)) || !full(sub(q, e))) return -1
    for (let a = 0; a < 3; a++) if (e[a] === 0 && !full(add(q, AX[a])) && !full(sub(q, AX[a]))) return a
    return -1
  }
  for (const n of DIRS) {
    if (full(add(c, n))) continue
    const na = axisOf(n), end = knife(c, n)
    // Blocks look: like blocks side by side show one face, so a few cells of it are drawn as one (blockRect).
    const run = blocks ? blockRect(g, c, n, v, full) : null
    if (run && run.skip) continue
    if (end >= 0) {
      // The wedge leaves a gap against a neighbour whose own end is square: closed with two triangles.
      const r = [0, 1, 2].find((q) => q !== na && q !== end)!
      for (const s of [1, -1]) {
        const m = add(c, mul(AX[r], s))
        if (!g.wall(m) || knife(m, n) >= 0 || full(add(m, n))) continue
        const P = (e: number, a: number): V => add(add(add(C, mul(AX[r], s * 0.5)), mul(n, e)), mul(AX[end], a))
        k.tri(P(0.5, 0.5), P(0.5 - KN, 0.5), P(0.5, 0), DULL); k.tri(P(0.5, -0.5), P(0.5 - KN, -0.5), P(0.5, 0), DULL)
      }
      continue
    }
    let [t1, t2] = [0, 1, 2].filter((q) => q !== na).map((q) => AX[q])
    // A run is drawn along t1: it reaches L - 1 cells further that way, and its edge that way is its last cell's.
    if (run && run.axis !== axisOf(t1)) [t1, t2] = [t2, t1]
    // And it reaches M - 1 cells further along t2: its rows stacked, its edge that way its upper row's.
    const L = run ? run.length : 1, M = run ? run.rows : 1, last = add(c, mul(t1, L - 1)), upper = add(c, mul(t2, M - 1))
    // Each edge: 0 flat or an inside corner, 1 a chamfer, 2 a knife, 3 the profile of a wedge.
    const edge = (e: V, q = c): number => {
      if (full(add(add(q, e), n)) || full(add(q, e))) return 0
      const a = knife(q, e)
      return a < 0 ? 1 : a === na ? 2 : 3
    }
    const E = [edge(t1, last), edge(neg(t1)), edge(t2, upper), edge(neg(t2))]
    const ins = E.map((q) => (q === 1 ? CH : q === 2 ? KN : 0))
    const P = (s: number, t: number, h = 0): V => add(add(add(C, mul(n, 0.5 - h)), mul(t1, s > 0 ? s + L - 1 : s)), mul(t2, t > 0 ? t + M - 1 : t))
    const s1 = 0.5 - ins[0], s0 = -0.5 + ins[1], T1 = 0.5 - ins[2], T0 = -0.5 + ins[3]
    let poly: [number, number][] = [[s0, T0], [s1, T0], [s1, T1], [s0, T1]]
    const clip = (A: number, B: number): void => {
      const out: [number, number][] = [], f = (q: [number, number]): number => A * q[0] + B * q[1] - 0.5
      for (let i = 0; i < poly.length; i++) {
        const p0 = poly[i], p1 = poly[(i + 1) % poly.length], f0 = f(p0), f1 = f(p1)
        if (f0 <= 0) out.push(p0)
        if (f0 * f1 < 0) { const t = f0 / (f0 - f1); out.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]) }
      }
      poly = out
    }
    const kk = 2 * KN
    if (E[0] === 3) { clip(1, kk); clip(1, -kk) }
    if (E[1] === 3) { clip(-1, kk); clip(-1, -kk) }
    if (E[2] === 3) { clip(kk, 1); clip(-kk, 1) }
    if (E[3] === 3) { clip(kk, -1); clip(-kk, -1) }
    const top: Mat = v === HULL ? { ...BLACK, mode: PANELS } : chromeTop()
    const uvs = (q: V[]): [number, number][] => (v === CHROME ? chromeUVs(g, q, na) : q.map((w) => uvOf(g, w, na, C[na] + n[na] * 0.5)))
    const pts = poly.map(([s, t]) => P(s, t))
    k.fan(pts, top, uvs(pts))
    const strip = (e: number, sgn: number, isS: boolean): void => {
      const kind = E[e]
      if (kind !== 1 && kind !== 2) return
      const lo = isS ? T0 : s0, hi = isS ? T1 : s1, eLo = isS ? E[3] : E[1], eHi = isS ? E[2] : E[0]
      const inner = sgn * (0.5 - ins[e]), outer = kind === 1 ? sgn * (0.5 - CH / 2) : sgn * 0.5, h = kind === 1 ? CH / 2 : 0.5
      const Q = (a: number, b: number, hh: number): V => (isS ? P(a, b, hh) : P(b, a, hh))
      if (blocks && kind === 1) {
        // Blocks look: the face it meets lies in the same chamfer, so one of the two draws the whole of it (the one with the
        // lower axis), where both end it in the same place; where an inside corner ends them differently, each its half.
        // Its two ends: the cells at the corners of the face it runs along.
        const d = mul(isS ? t1 : t2, sgn), u = isS ? t2 : t1, side = sgn > 0 ? (isS ? last : upper) : c
        const q0 = side, q1 = isS ? add(side, mul(t2, M - 1)) : add(side, mul(t1, L - 1))
        const agree = (q: V, e: V): boolean => full(add(q, e)) || full(add(add(q, e), d)) === full(add(add(q, e), n))
        if (agree(q0, neg(u)) && agree(q1, u)) {
          if (na > axisOf(d)) return
          k.fan([Q(inner, lo, 0), Q(inner, hi, 0), Q(sgn * 0.5, hi, CH), Q(sgn * 0.5, lo, CH)], v === HULL ? { ...STEEL, c: [0.8, 0.82, 0.86], rough: 0.22 } : MIRROR)
          return
        }
      }
      const q = [Q(inner, lo, 0), Q(inner, hi, 0), Q(outer, eHi === 2 ? 0.5 : hi, h), Q(outer, eLo === 2 ? -0.5 : lo, h)]
      if (kind === 1) k.fan(q, v === HULL ? { ...STEEL, c: [0.8, 0.82, 0.86], rough: 0.22 } : MIRROR)
      else k.fan(q, v === HULL ? top : MIRROR, uvs(q))
    }
    strip(0, 1, true); strip(1, -1, true); strip(2, 1, false); strip(3, -1, false)
    // A cut point where three chamfers meet, like a gem.
    for (const [es, ss] of [[0, 1], [1, -1]] as const) for (const [et, st] of [[2, 1], [3, -1]] as const) {
      if (E[es] !== 1 || E[et] !== 1) continue
      const a = P(ss * (0.5 - CH), st * (0.5 - CH), 0), m1 = P(ss * (0.5 - CH / 2), st * (0.5 - CH), CH / 2), m2 = P(ss * (0.5 - CH), st * (0.5 - CH / 2), CH / 2), m3 = P(ss * (0.5 - CH / 2), st * (0.5 - CH / 2), CH)
      const gm = v === HULL ? STEEL : MIRROR
      k.tri(a, m1, m2, gm); if (na === 0) k.tri(m1, m2, m3, gm)
    }
  }
}

/** How far a plate's cell stands out on side s of its thin axis: full to the block's face where something is mounted there. */
export function sideHalf(g: Cells, c: V, t: number, s: number): number { const v = g.id(add(c, mul(AX[t], s))); return v === 0 || v === GLASS ? PLATE_HALF : 0.5 }

type Edge = 'cont' | 'butt' | 'knife'
function edgeOf(g: Cells, c: V, e: V): Edge {
  const q = add(c, e)
  if (g.id(q) === LENS) return 'butt'
  if (g.wall(q)) return g.shapeOf(q).kind === 'thick' ? 'butt' : 'cont'
  return g.rock(q) ? 'butt' : 'knife'
}

/** A cell of a wall one cell thick: a thin plate, or where plates meet, half a plate toward each. */
function plates(g: Cells, c: V, v: number, s: Shape, k: Kit): void {
  if (s.kind === 'slab') {
    const [a1, a2] = [0, 1, 2].filter((q) => q !== s.t)
    plate(g, c, v, s.t, a1, a2, [-0.5, 0.5], [edgeOf(g, c, AX[a1]), edgeOf(g, c, neg(AX[a1])), edgeOf(g, c, AX[a2]), edgeOf(g, c, neg(AX[a2]))], [sideHalf(g, c, s.t, 1), sideHalf(g, c, s.t, -1)], 0, k)
  } else if (s.kind === 'joint') {
    for (const d of s.arms) {
      const da = axisOf(d), ds = d[da], t = [0, 1, 2].find((q) => q !== da && q !== s.r)!
      plate(g, c, v, t, da, s.r, ds > 0 ? [-PLATE_HALF, 0.5] : [-0.5, PLATE_HALF], ['cont', 'cont', edgeOf(g, c, AX[s.r]), edgeOf(g, c, neg(AX[s.r]))], [PLATE_HALF, PLATE_HALF], -ds, k)
    }
  }
}

/** One plate, or half of one: its thin axis t, how far it runs along a1 (all of a2), and what its four edges meet (+a1, -a1, +a2, -a2). */
function plate(g: Cells, c: V, v: number, t: number, a1: number, a2: number, e1: [number, number], kinds: Edge[], th: [number, number], cap: number, k: Kit): void {
  const C = centre(c), e2 = [-0.5, 0.5]
  const P = (x: number, y: number, h: number): V => add(add(add(C, mul(AX[a1], x)), mul(AX[a2], y)), mul(AX[t], h))
  const ins = kinds.map((q) => (q === 'knife' ? KB : 0))
  const x0 = e1[0] + ins[1], x1 = e1[1] - ins[0], y0 = e2[0] + ins[3], y1 = e2[1] - ins[2]
  const top: Mat = v === HULL ? { ...BLACK, mode: PANELS } : chromeTop()
  const edgeM: Mat = v === HULL ? { ...BLACK, c: mul(BLACK.c, 0.75), rough: 0.07 } : MIRROR
  for (const s of [1, -1]) {
    const mine = th[s > 0 ? 0 : 1], h = s * mine, q = [P(x0, y0, h), P(x1, y0, h), P(x1, y1, h), P(x0, y1, h)]
    k.fan(q, top, v === CHROME ? chromeUVs(g, q, t) : q.map((w) => uvOf(g, w, t, c[t] + (s > 0 ? 1 : 0))))
    if (kinds[0] === 'knife') k.fan([P(x1, y0, h), P(x1, y1, h), P(e1[1], e2[1], 0), P(e1[1], e2[0], 0)], edgeM)
    if (kinds[1] === 'knife') k.fan([P(x0, y0, h), P(x0, y1, h), P(e1[0], e2[1], 0), P(e1[0], e2[0], 0)], edgeM)
    if (kinds[2] === 'knife') k.fan([P(x0, y1, h), P(x1, y1, h), P(e1[1], e2[1], 0), P(e1[0], e2[1], 0)], edgeM)
    if (kinds[3] === 'knife') k.fan([P(x0, y0, h), P(x1, y0, h), P(e1[1], e2[0], 0), P(e1[0], e2[0], 0)], edgeM)
    // A step where this cell stands prouder than the next (something is mounted on it).
    const step = (e: V, x: [number, number], y: [number, number]): void => {
      const n = add(c, e)
      if (!g.wall(n)) return
      const q2 = g.shapeOf(n)
      if (q2.kind !== 'slab' || q2.t !== t) return
      const theirs = sideHalf(g, n, t, s)
      if (mine > theirs + 0.01) k.fan([P(x[0], y[0], s * mine), P(x[1], y[1], s * mine), P(x[1], y[1], s * theirs), P(x[0], y[0], s * theirs)], { ...STEEL, c: [0.7, 0.72, 0.76] })
    }
    step(AX[a1], [e1[1], e1[1]], [e2[0], e2[1]]); step(neg(AX[a1]), [e1[0], e1[0]], [e2[0], e2[1]]); step(AX[a2], [e1[0], e1[1]], [e2[1], e2[1]]); step(neg(AX[a2]), [e1[0], e1[1]], [e2[0], e2[0]])
  }
  // The inner end of half a plate, shaped to its wedges.
  if (cap !== 0) {
    const x = cap > 0 ? e1[1] : e1[0], pts: V[] = [P(x, y0, -th[1]), P(x, y0, th[0])]
    if (kinds[3] === 'knife') pts.unshift(P(x, e2[0], 0))
    pts.push(P(x, y1, th[0])); if (kinds[2] === 'knife') pts.push(P(x, e2[1], 0)); pts.push(P(x, y1, -th[1]))
    k.fan(pts, edgeM)
  }
}

/** The sections a row is drawn along: across, up. */
const HULL_SEC: [number, number][] = [[-0.47, -0.37], [-0.17, -0.19], [0, -0.04], [0.17, -0.19], [0.47, -0.37], [0.3, -0.5], [-0.3, -0.5]]
const CHROME_SEC: [number, number][] = [[-0.13, -0.5], [-0.17, -0.44], [-0.035, 0.05], [0, 0.34], [0.035, 0.05], [0.17, -0.44], [0.13, -0.5]]
const star = (R: number, r: number): [number, number][] => Array.from({ length: 8 }, (_, i): [number, number] => { const a = (i / 8) * Math.PI * 2, q = i % 2 ? r : R; return [Math.cos(a) * q, Math.sin(a) * q] })
const HULL_POST = star(0.45, 0.27), CHROME_POST = star(0.36, 0.08)

/** A line along axis a through cell c, as chance sees it: the same for every cell of the line. */
function lineOf(g: Cells, c: V, a: number): V { const q = g.place(c); q[a] = 0; return q }
/** A cell's step along axis a, in cyberspace, modulo 256. */
function stepOf(g: Cells, a: number, i: number): number { return ((i + g.field.at[a]) % 256 + 256) % 256 }

/**
 * Where a row through c is cut, as places along its axis in the field's own frame: the two ends of its body, z0 and z1
 * (one out of reach is far off), and every cut between them that could be a side of a piece beginning in c.
 */
function cutsNear(g: Cells, c: V, a: number, z0: number, z1: number, at: (i: number, h: number) => number | null, gap: [number, number]): number[] {
  const out = [z0], i0 = c[a]
  for (let i = i0 - RUN_REACH; i <= i0 + RUN_REACH; i++) { const z = at(i, stepOf(g, a, i)); if (z !== null && z > z0 + gap[0] && z < z1 - gap[1]) out.push(z) }
  out.push(z1)
  return out
}

/** One cell of a row or a post: the pieces of the blade that begin in it, and its point where the row ends in open air. */
function row(g: Cells, c: V, v: number, a: number, k: Kit, fine: boolean): void {
  const hull = v === HULL, up = a === 1
  const sec = hull ? (up ? HULL_POST : HULL_SEC) : up ? CHROME_POST : CHROME_SEC
  const cy = up ? 0 : hull ? -0.32 : -0.3, tipY = up ? 0 : hull ? -0.44 : -0.47, taper = hull ? (up ? 1.25 : 1.15) : up ? 2.0 : 2.2
  const thread = hull ? (up ? 0 : 2) : -1, spine = hull && !up ? 2 : -1, joins = hull && fine
  const { back, on } = g.run(c, a, (q) => { const m = g.clsOf(q); return g.id(q) === v && m.kind === 'row' && m.axis === a })
  const lo = c[a] - back, hi = c[a] + on + 1, n = hi - lo
  const freeA = back < RUN_REACH && !g.solid(add(c, mul(AX[a], -back - 1))), freeB = on < RUN_REACH && !g.solid(add(c, mul(AX[a], on + 1)))
  const T = Math.min(taper, n * 0.45), z0 = lo + (freeA ? T : 0), z1 = hi - (freeB ? T : 0)
  const L = lineOf(g, c, a), s = H(...L, 4) * 50
  const mat = hull ? (i: number, sd: number): Mat => (!up && sd >= 4 ? DULL : vary(s + i * 9 + sd)) : (): Mat => MIRROR
  // Uneven lengths, each a scale tucked under the one before, cut on a slant.
  const cuts = joins
    ? cutsNear(g, c, a, z0, z1, (i, h) => (h % 4 === 0 || H(L[0] + h, L[1], L[2], 9) > 0.25 ? i + 0.15 + 0.7 * H(L[0] + h, L[1], L[2], 5) : null), [0.3, 0.3])
    : cutsNear(g, c, a, z0, z1, (i, h) => (h % LENGTH === 0 ? i : null), [0, 0])
  const slant = (z: number): number => (!joins || z === z0 || z === z1 ? 0 : (H(L[0] + stepOf(g, a, Math.floor(z)), L[1], L[2], 21) - 0.5) * 1.3)
  const o = centre(c); o[a] = 0
  k.in(along(o, a), () => {
    for (let j = 0; j < cuts.length - 1; j++) {
      const za0 = cuts[j], zb0 = cuts[j + 1]
      if (Math.floor(za0 + 1e-6) !== c[a] || zb0 - za0 < 1e-6) continue
      const first = za0 === z0, sl0 = slant(za0), sl1 = slant(zb0), sc0 = first || !joins ? 1 : 0.9, i = first ? 300 : stepOf(g, a, Math.floor(za0))
      k.loft([ringXY(sec, za0, sc0, cy, sl0), ringXY(sec, zb0, 1, cy, sl1)], (_r, sd) => mat(i, sd))
      if (sc0 < 1) k.loft([ringXY(sec, za0, 1, cy, sl0), ringXY(sec, za0, 0.9, cy, sl0)], GUN)
      if (!fine || thread < 0) continue
      const p = (z: number, sc: number, sl: number, i0: number, t: number, lift = 0.004): V => { const A = sec[i0], B = sec[(i0 + 1) % sec.length], x = (A[0] + (B[0] - A[0]) * t) * sc, y = cy + (A[1] + (B[1] - A[1]) * t - cy) * sc + lift; return [x, y, z + x * sl] }
      const za = za0 + 0.07, zb = zb0 - 0.05
      for (const [i0, t0] of spine >= 0 ? [[thread, 0.3], [thread - 1, 0.67]] : [[thread, 0.3]]) k.quad(p(za, sc0, sl0, i0, t0), p(za, sc0, sl0, i0, t0 + 0.03), p(zb, 1, sl1, i0, t0 + 0.03), p(zb, 1, sl1, i0, t0), light(AMBER, 0.9))
      // The spine itself: a narrow cap of bare steel over the ridge.
      if (spine >= 0) { k.quad(p(za, sc0, sl0, spine - 1, 0.9, 0.006), p(za, sc0, sl0, spine, 0, 0.016), p(zb, 1, sl1, spine, 0, 0.016), p(zb, 1, sl1, spine - 1, 0.9, 0.006), STEEL); k.quad(p(za, sc0, sl0, spine, 0.1, 0.006), p(za, sc0, sl0, spine, 0, 0.016), p(zb, 1, sl1, spine, 0, 0.016), p(zb, 1, sl1, spine, 0.1, 0.006), { ...STEEL, c: [0.75, 0.77, 0.8] }) }
    }
    if (freeA && back === 0) k.loft([ringXY(sec, z0, 1, cy)], (_r, sd) => mat(301, sd), [0, tipY, lo + 0.02], null)
    if (freeB && on === 0) k.loft([ringXY(sec, z1, 1, cy)], (_r, sd) => mat(302, sd), null, [0, tipY, hi - 0.02])
  })
}

// ---- Darkglass ----

function darkglass(g: Cells, p: V, k: Kit, gk: Kit | null, fine: boolean): void {
  const C = centre(p), a = g.paneAxis(p), pane: Mat = { ...GLASSM, mode: FACETS }
  if (a >= 0) {
    const [t1, t2] = [0, 1, 2].filter((q) => q !== a).map((q) => AX[q])
    const P = (s: number, t: number): V => add(add(C, mul(t1, s)), mul(t2, t))
    const q = [P(-0.5, -0.5), P(0.5, -0.5), P(0.5, 0.5), P(-0.5, 0.5)]
    gk?.fan(q, pane, q.map((w) => uvOf(g, w, a, p[a])))
    // A frame only where the pane ends in open air, and a pointed fitting at each corner of the whole pane.
    const es: [V, V][] = [[t1, t2], [neg(t1), t2], [t2, t1], [neg(t2), t1]]
    for (const [e, o] of es) {
      if (g.solid(add(p, e))) continue
      const m = add(C, mul(e, 0.47)), ring = (s: number): V[] => [add(m, mul(AX[a], 0.05)), add(m, mul(e, 0.03)), add(m, mul(AX[a], -0.05)), add(m, mul(e, -0.05))].map((w) => add(w, mul(o, s)))
      k.loft([ring(-0.5), ring(0.5)], STEEL)
    }
    if (fine) for (const s of [1, -1]) for (const t of [1, -1]) {
      const e1 = mul(t1, s), e2 = mul(t2, t)
      if (g.id(add(p, e1)) === GLASS || g.id(add(p, e2)) === GLASS) continue
      const at = P(s * 0.5, t * 0.5), inw = norm(add(neg(e1), neg(e2)))
      for (const hs of [1, -1]) {
        const tip = add(at, mul(inw, 0.3)), b1 = add(at, mul(e1, -0.16)), b2 = add(at, mul(e2, -0.16)), top = add(add(at, mul(inw, 0.07)), mul(AX[a], hs * 0.07))
        k.tri(b1, tip, top, STEEL); k.tri(tip, b2, top, BLACK); k.tri(b1, top, at, GUN); k.tri(top, b2, at, GUN)
      }
    }
    return
  }
  const ax = g.sameAxes(p, GLASS)
  if (ax.includes(0) && ax.includes(2)) {
    // A corner of two panes: each pane's half, folded round at the cell's middle, with a thin bright ridge at the fold.
    const sx = g.id(add(p, AX[0])) === GLASS ? 1 : -1, sz = g.id(add(p, AX[2])) === GLASS ? 1 : -1
    const at = (x: number, y: number, z: number): V => [C[0] + x, C[1] + y, C[2] + z]
    const q1 = [at(0, -0.5, 0), at(sx * 0.5, -0.5, 0), at(sx * 0.5, 0.5, 0), at(0, 0.5, 0)], q2 = [at(0, -0.5, 0), at(0, -0.5, sz * 0.5), at(0, 0.5, sz * 0.5), at(0, 0.5, 0)]
    gk?.fan(q1, pane, q1.map((w) => uvOf(g, w, 2, p[2]))); gk?.fan(q2, pane, q2.map((w) => uvOf(g, w, 0, p[0])))
    const post = (y: number): V[] => [at(-0.02, y, 0), at(0, y, -0.02), at(0.02, y, 0), at(0, y, 0.02)]
    k.loft([post(-0.5), post(0.5)], STEEL)
    return
  }
  const loose = (q: V): number => { const m = g.sameAxes(q, GLASS); return g.paneAxis(q) >= 0 || (m.includes(0) && m.includes(2)) ? -2 : m.length === 1 ? m[0] : -1 }
  const r = loose(p)
  if (r < 0) {
    // Alone: a cube of smoky glass standing on the cell's floor, one corner sheared off to a bright mirror. Its dusk lies on the rock only where rock is under all of it.
    const under = sub(p, AX[1]), onRock = g.solid(under)
    let dusk = onRock
    for (let dz = -1; dz <= 1 && dusk; dz++) for (let dx = -1; dx <= 1; dx++) if (!g.rock(add(under, [dx, 0, dz]))) { dusk = false; break }
    if (gk) glassCube(gk, p, onRock, dusk)
    return
  }
  // A row: one long eight-sided bar, pointed where it ends in open air, with a bright ring here and there.
  const { back, on } = g.run(p, r, (q) => g.id(q) === GLASS && loose(q) === r)
  const lo = p[r] - back, hi = p[r] + on + 1, fa = back < RUN_REACH && !g.solid(add(p, mul(AX[r], -back - 1))), fb = on < RUN_REACH && !g.solid(add(p, mul(AX[r], on + 1)))
  const z0 = lo + (fa ? 0.7 : 0), z1 = hi - (fb ? 0.7 : 0), cy = r === 1 ? 0 : -0.19, R = 0.3
  const sh = (z: number, rr = R): V[] => ngon(8, rr, z, 0.5).map(([x, y, zz]): V => [x, y + cy, zz])
  const o = centre(p); o[r] = 0
  const cuts = cutsNear(g, p, r, z0, z1, (i, h) => (h % LENGTH === 0 ? i : null), [0, 0])
  gk?.in(along(o, r), () => {
    for (let j = 0; j < cuts.length - 1; j++) if (Math.floor(cuts[j] + 1e-6) === p[r] && cuts[j + 1] - cuts[j] > 1e-6) gk.loft([sh(cuts[j]), sh(cuts[j + 1])], GLASSM)
    if (fa && back === 0) gk.loft([sh(z0)], GLASSM, [0, cy, lo + 0.03], null)
    if (fb && on === 0) gk.loft([sh(z1)], GLASSM, null, [0, cy, hi - 0.03])
  })
  if (!fine) return
  const L = lineOf(g, p, r), h = stepOf(g, r, p[r]), z = p[r] + 0.2 + 0.6 * H(L[0] + h, L[1], L[2], 6)
  if (H(L[0] + h, L[1], L[2], 2) > 0.4 && z > z0 && z < z1) k.in(along(o, r), () => k.loft([sh(z - 0.02, R + 0.003), sh(z, R + 0.016), sh(z + 0.02, R + 0.003)], STEEL))
}

// ---- Strut ----

function strut(g: Cells, p: V, k: Kit, fine: boolean): void {
  const W = 0.042, C = centre(p), at = g.place(p), s = H(...at, 8), arms = g.arms(p)
  const m: Mat = s > 0.8 ? STEEL : { ...BLACK, c: mul(BLACK.c, 0.75), rough: 0.12 }
  if (!arms.length) { spike(k, C, add(C, [0, 0.47, 0]), W, m); spike(k, C, add(C, [0, -0.47, 0]), W, m); bead(k, C, [0, 1, 0], 0.11, 0.07, STEEL); return }
  for (const d of arms) {
    const nb = g.id(add(p, d)), end = add(C, mul(d, 0.5))
    spar(k, C, end, W, m)
    if (nb === STRUT) continue
    // A foot where it meets something solid: a four-pointed star drawn up to the spar.
    k.in(toward(end, neg(d)), () => k.loft([Array.from({ length: 8 }, (_, i): V => { const a = (i / 8) * Math.PI * 2, r = i % 2 ? 0.1 : 0.3; return [Math.cos(a) * r, 0.004, Math.sin(a) * r] })], (_r, sd) => (sd % 2 ? GUN : STEEL), null, [0, 0.13, 0]))
    if (!GLOW[nb] || !fine) continue
    // The cradle: four claws out to the glowing block's corners and down over its edges.
    const [t1, t2] = perp(C, end)
    for (const a of [1, -1]) for (const b of [1, -1]) {
      const dg = add(mul(t1, a * 0.7071), mul(t2, b * 0.7071)), base = add(end, mul(d, -0.05)), cnr = add(add(end, mul(dg, 0.7071 * 0.98)), mul(d, -0.04))
      spar(k, base, cnr, W, STEEL, W); spike(k, cnr, add(cnr, add(mul(d, 0.3), mul(dg, 0.02))), W, STEEL)
    }
  }
  const out = elbow(arms)
  if (arms.length === 1) { spike(k, C, add(C, mul(arms[0], -0.46)), W, m); bead(k, C, arms[0], 0.1, 0.07, STEEL) }
  else if (arms.length === 2 && !out) {
    if (fine && s < 0.5) {
      bead(k, add(C, mul(arms[0], (s - 0.25) * 1.2)), arms[0], 0.095, 0.05, STEEL)
      const [x, y] = perp(C, add(C, arms[0]))
      for (const q of [x, y, neg(x), neg(y)]) k.tri(add(C, mul(arms[0], 0.3)), add(C, mul(arms[0], -0.22)), add(add(C, mul(q, 0.16)), mul(arms[0], -0.16)), GUN)
    }
  } else {
    bead(k, C, [0, 1, 0], 0.13, 0.13, GUN)
    if (out && fine) bead(k, add(C, mul(out, 0.115)), out, 0.035, 0.05, light(AMBER, 1.4))
  }
  // Braces across a lattice: one diagonal a cell, turning with the cell's place so they zigzag into a truss.
  for (const [a, b] of [[0, 1], [2, 1], [0, 2]]) {
    const has = (q: number): boolean => g.id(add(p, AX[q])) === STRUT || g.id(sub(p, AX[q])) === STRUT
    if (!has(a) || !has(b)) continue
    const flip = (at[a] + at[b]) % 2 === 0 ? 1 : -1
    spar(k, add(add(C, mul(AX[a], -0.5)), mul(AX[b], -0.5 * flip)), add(add(C, mul(AX[a], 0.5)), mul(AX[b], 0.5 * flip)), W, m)
  }
}

// ---- Coil ----

/** The light in a Coil's gap: the colour of the nearest glowing block touching the winding, else amber. */
function threadOf(g: Cells, p: V, a: number, back: number, on: number): V {
  for (let i = 0; i <= RUN_REACH; i++) for (const s of i ? [-i, i] : [0]) {
    if (s < -back || s > on) continue
    for (const d of DIRS) { const c = GLOW[g.id(add(add(p, mul(AX[a], s)), d))]; if (c) return c }
  }
  return AMBER
}

/** A winding: a slim dark core under sleeves of fine steel turns, and between sleeves a short gap where the lit core shows. */
function coil(g: Cells, p: V, k: Kit, fine: boolean): void {
  const a = g.coilAxis(p), N = 8, Rc = 0.1, Rs = 0.17
  const wind: Mat = { c: mul(STEEL.c, 0.72), rough: 0.16, mode: WINDING }, dark: Mat = { ...BLACK, c: mul(BLACK.c, 0.4), rough: 0.1 }, flange: Mat = { ...STEEL, c: mul(STEEL.c, 0.55) }
  const { back, on } = g.run(p, a, (q) => g.id(q) === COIL && g.coilAxis(q) === a)
  const lo = p[a] - back, hi = p[a] + on + 1, tc = threadOf(g, p, a, back, on)
  const kind = (q: V, far: boolean): 'join' | 'flush' | 'point' => (far || g.id(q) === COIL ? 'join' : g.solid(q) ? 'flush' : 'point')
  const ka = kind(add(p, mul(AX[a], -back - 1)), back === RUN_REACH), kb = kind(add(p, mul(AX[a], on + 1)), on === RUN_REACH)
  const start = (q: string): number => (q === 'point' ? 0.3 : q === 'flush' ? 0.05 : 0)
  const z0 = lo + start(ka), z1 = hi - start(kb), one = back + on === 0
  const cuts = !fine ? cutsNear(g, p, a, z0, z1, (i, h) => (h % LENGTH === 0 ? i : null), [0, 0])
    : one ? [z0, lo + 0.46, z1]
    : cutsNear(g, p, a, z0, z1, (i) => i + 0.46, [0.3, 0.4])
  // One ring of core shows in every Coil, at the same place in each. Dark at rest; in a run that sounds (the field's `sounding`, which nothing sets yet) the light stands along it.
  let sounds = false
  if (g.field.sounding) for (let z = lo; z < hi && !sounds; z++) { const q: V = [p[0], p[1], p[2]]; q[a] = z; sounds = g.field.sounding.includes(g.index(q)) }
  const glowAt = (z: number): number => (sounds ? 0.35 + 1.2 * Math.exp(-(((z - lo - 0.35 * (hi - lo)) / 1.3) ** 2)) : 0.1)
  if (one) { const lowC = centre(p); lowC[a] = p[a]; coilSpool(k, toward(lowC, AX[a] as V), tc, sounds ? 1.5 : 0.1, g.field.at[a], fine); return }
  const ring = (z: number, R: number): V[] => ngon(N, R, z, 0.5), o = centre(p)
  o[a] = 0
  k.in(along(o, a), () => {
    // Its turns are counted from its place in cyberspace, so the winding runs on across cells and chunks.
    const u = g.field.at[a]
    const band = (za: number, ra: number, zb: number, rb: number, m: Mat): void => { const A = ring(za, ra), B = ring(zb, rb); for (let i = 0; i < N; i++) k.quad(A[i], A[(i + 1) % N], B[(i + 1) % N], B[i], m, [[za + u, i / N], [za + u, (i + 1) / N], [zb + u, (i + 1) / N], [zb + u, i / N]]) }
    if (back === 0 && ka === 'point') k.loft([ring(z0, Rs)], dark, [0, 0, lo + 0.02], null)
    if (back === 0 && ka === 'flush') band(lo, 0.27, z0, Rs, flange)
    if (on === 0 && kb === 'point') k.loft([ring(z1, Rs)], dark, null, [0, 0, hi - 0.02])
    if (on === 0 && kb === 'flush') band(z1, Rs, hi, 0.27, flange)
    for (let j = 0; j < cuts.length - 1; j++) {
      let z = cuts[j]
      if (Math.floor(z + 1e-6) !== p[a] || cuts[j + 1] - z < 1e-6) continue
      if (fine && j > 0) { band(z, Rs, z + 0.018, Rc, dark); band(z + 0.018, Rc, z + 0.062, Rc, light(tc, glowAt(z))); band(z + 0.062, Rc, z + 0.08, Rs, dark); z += 0.08 }
      band(z, Rs, cuts[j + 1], Rs, wind)
    }
  })
  // Where a winding turns: a small faceted knuckle.
  if (DIRS.some((d) => axisOf(d) !== a && g.id(add(p, d)) === COIL && g.coilAxis(add(p, d)) === axisOf(d))) {
    const s = g.place(p)[0] * 3
    k.in({ o: centre(p), x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] }, () => k.loft([ngon(8, 0.17, -0.26, 0.5), ngon(8, 0.25, -0.12, 0.5), ngon(8, 0.25, 0.12, 0.5), ngon(8, 0.17, 0.26, 0.5)], (r2, s2) => (r2 === 1 ? vary(s2 + s, GUN) : s2 % 2 ? { ...STEEL, c: mul(STEEL.c, 0.6) } : GUN), [0, 0, -0.3], [0, 0, 0.3]))
  }
}

// ---- Thruster ----

/** The top of a Thruster's plate, from the cell's middle. */
export const THRUSTER_TOP = 0.04

function thruster(g: Cells, p: V, k: Kit, fine: boolean): void {
  const d = g.fires(p), f = toward(centre(p), d), na = axisOf(d)
  // Blocks look: where nothing closes its back (and the way it fires is open too, as limit.ts prices it), its housing has a
  // floor, so it is not seen into from behind.
  const floor = !CONNECT.on && thrusterOpen(g.id(sub(p, d))) && DIRS.filter((e) => thrusterOpen(g.id(add(p, e)))).length >= 2
  const same = (e: V): boolean => { const q = add(p, e); if (g.id(q) !== THRUSTER) return false; const w = g.fires(q); return w[0] === d[0] && w[1] === d[1] && w[2] === d[2] }
  const sx = [same(f.x), same(neg(f.x)), same(f.z), same(neg(f.z))]
  k.in(f, () => {
    // The housing they share: a deep plate that runs on under its neighbours, the skirt's throat sunk into it.
    const i = sx.map((q) => (q ? 0 : 0.07)), y0 = -0.5, y1 = THRUSTER_TOP, pm: Mat = { ...BLACK, mode: PANELS }
    const sq: V[] = [[-0.5 + i[1], y1, -0.5 + i[3]], [0.5 - i[0], y1, -0.5 + i[3]], [0.5 - i[0], y1, 0.5 - i[2]], [-0.5 + i[1], y1, 0.5 - i[2]]]
    const bot: V[] = [[-0.5, y0, -0.5], [0.5, y0, -0.5], [0.5, y0, 0.5], [-0.5, y0, 0.5]]
    const wpt = (q: V): V => add(add(add(f.o, mul(f.x, q[0])), mul(f.y, q[1])), mul(f.z, q[2]))
    k.face({ at: [0, (y0 + y1) / 2, 0] })
    const T = (...q: V[]): void => k.fan(q, pm, q.map((e) => uvOf(g, wpt(e), na, p[na])))
    const h = SKIRT_HOLE, hs: V[] = [[-h, y1, -h], [h, y1, -h], [h, y1, h], [-h, y1, h]]
    for (let e = 0; e < 4; e++) T(sq[e], sq[(e + 1) % 4], hs[(e + 1) % 4], hs[e])
    const open = [sx[3], sx[0], sx[2], sx[1]]
    for (let e = 0; e < 4; e++) if (!open[e]) { const q = [bot[e], bot[(e + 1) % 4], sq[(e + 1) % 4], sq[e]], sn = axisOf(e % 2 === 0 ? f.z : f.x); k.quad(q[0], q[1], q[2], q[3], pm, q.map((t) => uvOf(g, wpt(t), sn, p[sn] + e))) }
    if (floor) k.quad(bot[3], bot[2], bot[1], bot[0], pm, bot.map((t) => uvOf(g, wpt(t), na, p[na])))
    k.unface()
  })
  thrusterSkirt(k, f, fine)
}


// ---- Lens ----

/** The colour a Lens takes: that of a glowing block behind the face it shines from, else none and it is dark. */
function lensLight(g: Cells, p: V, n: V): V | null { return GLOW[g.id(sub(p, n))] ?? null }

/**
 * Lens: glass and light. Alone, a stepped lens of glass rings in a black drum, standing out of the face the beam leaves
 * by. In a line, one bar of ribbed glass. As a wall, or set into one, a pane of glass ribs that run on across cells,
 * with a frame only at the free border. Unlit it is dark glass; lit, the glass itself glows.
 */
function lens(g: Cells, p: V, k: Kit, gk: Kit | null, fine: boolean): void {
  const C = centre(p), ra = g.longest(p, LENS), { ways, thru } = g.shines(p)
  for (const n of ways) {
    const f = toward(C, n), flush = g.flush(p, n), set = flush || thru, tc = lensLight(g, p, n)
    // Glass facets: the glass kit when dark, glowing metal when lit, each facet a little different.
    const tint = (d: number): V => (tc ? [d * (0.28 + 0.3 * tc[0]), d * (0.3 + 0.3 * tc[1]), d * (0.36 + 0.3 * tc[2])] : [0.3 * d, 0.42 * d, 0.7 * d])
    const pane = (q: V[], _i: number, d = 1): void => { gk?.fan(q, { ...GLASSM, c: tint(d) }) }
    const back: Mat = tc ? light(tc, 0.07) : { c: [0.03, 0.035, 0.045], rough: 0.4 }
    const run: V | null = ra >= 0 && n[ra] === 0 ? (AX[ra] as V) : null
    const y0 = thru ? PLATE_HALF : flush ? 0.4 : -0.5
    if (set) {
      // A pane: three glass ribs across the cell, running along the line of Lenses (or level), over a dark back.
      const along2: V = run ?? (Math.abs(n[1]) > 0.5 ? [1, 0, 0] : cross(n, [0, 1, 0])), across = cross(n, along2)
      const fr: Frame = { o: C, y: n, z: along2, x: across }
      const shut = (e: V): boolean => g.solid(add(p, e))
      const i = [shut(across) ? 0 : 0.05, shut(neg(across)) ? 0 : 0.05, shut(along2) ? 0 : 0.05, shut(neg(along2)) ? 0 : 0.05]
      const x0 = -0.5 + i[1], x1 = 0.5 - i[0], z0 = -0.5 + i[3], z1 = 0.5 - i[2], yb = y0 - 0.03
      k.in(fr, () => {
        // Far away the ribs alone: one layer of glass.
        if (fine) k.fan([[x0, yb, z0], [x1, yb, z0], [x1, yb, z1], [x0, yb, z1]], back)
        // The frame at a free border: bright steel, bevelled down to the cell's edge.
        const oy = thru ? 0 : y0 - 0.06
        const o: V[] = [[-0.5, oy, -0.5], [0.5, oy, -0.5], [0.5, oy, 0.5], [-0.5, oy, 0.5]], q: V[] = [[x0, y0 + 0.012, z0], [x1, y0 + 0.012, z0], [x1, y0 + 0.012, z1], [x0, y0 + 0.012, z1]], side = [i[3], i[0], i[2], i[1]]
        for (let e = 0; e < 4; e++) if (side[e] > 0) k.quad(o[e], o[(e + 1) % 4], q[(e + 1) % 4], q[e], { ...STEEL, rough: 0.14 })
      })
      const ribs = 3, w = (x1 - x0) / ribs
      const P = (x: number, y: number, z: number): V => add(add(add(C, mul(across, x)), mul(n, y)), mul(along2, z))
      for (let r = 0; r < ribs; r++) {
        const xa = x0 + w * r, xm = xa + w * 0.72, xb = xa + w, top = y0 + 0.075, id = r + Math.round(Math.abs(C[0] * across[0] + C[1] * across[1] + C[2] * across[2])) * 3
        pane([P(xa, y0 - 0.005, z0), P(xm, top, z0), P(xm, top, z1), P(xa, y0 - 0.005, z1)], id * 2)
        pane([P(xm, top, z0), P(xb, y0 - 0.005, z0), P(xb, y0 - 0.005, z1), P(xm, top, z1)], id * 2 + 1)
        if (tc) k.fan([P(xm - 0.014, top + 0.003, z0), P(xm + 0.008, top + 0.003, z0), P(xm + 0.008, top + 0.003, z1), P(xm - 0.014, top + 0.003, z1)], light(tc, 1.0))
      }
    } else if (run) {
      // A line: a black tray, and in it one bar of glass with a ridge, pointed where the line ends in open air.
      const fa = g.id(sub(p, run)) !== LENS, fb = g.id(add(p, run)) !== LENS, pa = fa && !g.solid(sub(p, run)), pb = fb && !g.solid(add(p, run))
      const za = pa ? -0.2 : -0.5, zb = pb ? 0.2 : 0.5
      const fr: Frame = { o: C, y: n, z: run, x: cross(n, run) }
      k.in(fr, () => {
        const tray = (z: number): V[] => [[-0.3, y0, z], [-0.25, y0 + 0.07, z], [-0.17, y0 + 0.07, z], [0.17, y0 + 0.07, z], [0.25, y0 + 0.07, z], [0.3, y0, z]]
        k.loft([tray(za), tray(zb)], (_r, s) => (s === 1 || s === 3 ? { ...STEEL, rough: 0.14 } : s === 2 ? back : { ...BLACK, c: mul(BLACK.c, 0.6), rough: 0.08 }), pa ? [0, y0, -0.47] : null, pb ? [0, y0, 0.47] : null, false)
      })
      const P = (x: number, y: number, z: number): V => add(add(add(C, mul(fr.x, x)), mul(n, y)), mul(run, z))
      if (tc) k.fan([P(-0.012, y0 + 0.273, za), P(0.012, y0 + 0.273, za), P(0.012, y0 + 0.273, zb), P(-0.012, y0 + 0.273, zb)], light(tc, 1.1))
      const sec: [number, number][] = [[-0.17, y0 + 0.07], [-0.1, y0 + 0.21], [0, y0 + 0.27], [0.1, y0 + 0.21], [0.17, y0 + 0.07]]
      for (let s = 0; s < 4; s++) pane([P(sec[s][0], sec[s][1], za), P(sec[s + 1][0], sec[s + 1][1], za), P(sec[s + 1][0], sec[s + 1][1], zb), P(sec[s][0], sec[s][1], zb)], s)
      for (const [on, z, tip] of [[pa, za, -0.43], [pb, zb, 0.43]] as const) if (on) for (let s = 0; s < 4; s++) pane([P(sec[s][0], sec[s][1], z), P(sec[s + 1][0], sec[s + 1][1], z), P(0, y0 + 0.07, tip)], s + 5)
    } else {
      // Alone: a real stepped lens, low and wide. A slim bezel; under the glass a floor of light, brightest at the core and falling off ring by ring; over it three stepped rings of smoky glass and a small cap.
      const N = 10, at = (i: number, r: number, y: number): V => { const a = ((i + 0.5) / N) * Math.PI * 2; return add(add(add(C, mul(f.x, Math.cos(a) * r)), mul(n, y)), mul(f.z, Math.sin(a) * r)) }
      const ring = (r: number, y: number): V[] => Array.from({ length: N }, (_, i) => at(i, r, y))
      k.loft([ring(0.455, y0 + 0.004), ring(0.47, y0 + 0.1), ring(0.425, y0 + 0.118)], (r) => (r === 1 ? { ...STEEL, rough: 0.12 } : { ...BLACK, c: mul(BLACK.c, 0.5), rough: 0.06 }))
      const fy = y0 + 0.06
      if (tc) { const e = [0.14, 0.38, 0.85]; k.loft([ring(0.425, fy), ring(0.31, fy), ring(0.2, fy), ring(0.095, fy)], (r) => light(tc, e[r])); k.fan(ring(0.095, fy), light(tc, 1.55)) }
      else k.fan(ring(0.425, fy), { c: [0.03, 0.035, 0.045], rough: 0.4 })
      const prof: [number, number, number, number][] = [[0.425, 0.118, 0.31, 0.19], [0.31, 0.135, 0.2, 0.245], [0.2, 0.19, 0.09, 0.29]]
      prof.forEach(([ra0, ya, rb, yb], j) => { const A = ring(ra0, y0 + ya), B = ring(rb, y0 + yb); for (let i = 0; i < N; i++) pane([A[i], A[(i + 1) % N], B[(i + 1) % N], B[i]], 0, 0.75 + 0.2 * j) })
      const cap = ring(0.09, y0 + 0.24), tip = add(C, mul(n, y0 + 0.3))
      for (let i = 0; i < N; i++) gk?.tri(cap[i], cap[(i + 1) % N], tip, { ...GLASSM, c: tint(1.25) })
    }
  }
}

// ---- Chromeblade, second round ----

/** A wall's mirror: every course one flat mirror leaning a little to the sky, a crisp line between courses. */
function chromeTop(): Mat { return { ...MIRROR, mode: SMOOTH } }
function chromeUVs(g: Cells, q: V[], na: number): [number, number][] {
  if (na === 1) return q.map(() => [0, 0])
  const at = g.field.at[1], base = Math.floor(q.reduce((s, w) => s + w[1], 0) / q.length + at)
  return q.map((w) => [0, 0.08 + 0.03 * (w[1] + at - base)])
}

/** A row or a post of Chromeblade: one long blade, two large clean faces to one ridge. Where it ends in open air the ridge sweeps down to a fine point. */
function chromeRow(g: Cells, c: V, a: number, k: Kit): void {
  const up = a === 1
  const mine = (q: V): boolean => { const m = g.clsOf(q); return g.id(q) === CHROME && m.kind === 'row' && m.axis === a }
  const prev = sub(c, AX[a] as V), next = add(c, AX[a] as V)
  const fa = !mine(prev) && !g.solid(prev), fb = !mine(next) && !g.solid(next)
  // Across, up (from the cell's middle); a post is the same section about its middle.
  const sec: [number, number][] = up ? [[-0.24, 0], [0, 0.085], [0.24, 0], [0, -0.085]] : [[-0.2, -0.5], [0, 0.08], [0.2, -0.5]]
  const o = centre(c); o[a] = c[a]
  // The section at z, at size s: a row shrinks toward its foot line, a post toward one edge, so the ridge sweeps to the point.
  const at = (z: number, s: number): V[] => sec.map(([x, y]): V => (up ? [-0.24 + (x + 0.24) * s, y * s, z] : [x * s, -0.5 + (y + 0.5) * s, z]))
  const tip = (z: number): V => (up ? [-0.24, 0, z] : [0, -0.495, z])
  k.in(along(o, a), () => {
    if (fa) k.loft([at(0.5, 0.66), at(1, 1)], MIRROR, tip(0.02), null)
    else if (fb) k.loft([at(0, 1), at(0.5, 0.66)], MIRROR, null, tip(0.98))
    else k.loft([at(0, 1), at(1, 1)], MIRROR)
  })
}

// ---- The blocks look (owner, 2026-12-31: placed materials read as blocks; the design sheet he approved that day). ----
// Every material fills its own cell whatever is round it. Neighbours decide only which faces are hidden, where like
// blocks join without a seam, which way a Coil lies and a Thruster fires, and a Lens's light. The shapes that change with
// the arrangement are above, kept for CONNECT.on (cells.ts).

/** The chamfer of a Hullplate block's free edges, and the deeper one of a Chromeblade's. */
const HULL_CH = 0.06, CHROME_CH = 0.1

/** Whether like faces are joined in lines (on in the app; a test turns it off to draw them one by one). A line never crosses a 4-cell group of the chunk (the pieces' drop groups: kit.ts), so it is 4 cells at most. */
export const BLOCK_RUN = { on: true }

/**
 * Where like blocks side by side show one face (Hullplate, Chromeblade), a line of up to 4 cells of it is drawn as
 * one: the same face open, the same edges either side, in one 4-cell group. Along the first of the face's two axes with
 * such a neighbour (never up a Chromeblade's side: each course keeps its own light). The first cell of the line draws it
 * (`length`); the others draw nothing of that face (`skip`).
 */
function blockRun(g: Cells, c: V, n: V, v: number, full: (q: V) => boolean): { axis: number; length: number; skip: boolean } | null {
  if (!BLOCK_RUN.on) return null
  const na = axisOf(n), axes = [0, 1, 2].filter((q) => q !== na && !(v === CHROME && q === 1 && na !== 1))
  const edges = (q: V, w: number): number => [1, -1].reduce((b, sg, i) => { const e = mul(AX[w], sg); return b | (full(add(add(q, e), n)) || full(add(q, e)) ? 0 : 1 << i) }, 0)
  const open = (q: V): boolean => g.id(q) === v && !full(add(q, n))
  const pair = (q: V, r: V, m: number): boolean => {
    if (!open(q) || !open(r) || q[m] >> 2 !== r[m] >> 2) return false
    const w = [0, 1, 2].find((x) => x !== na && x !== m)!
    return edges(q, w) === edges(r, w)
  }
  const axisOf2 = (q: V): number => { for (const m of axes) if (pair(q, add(q, AX[m]), m) || pair(q, sub(q, AX[m]), m)) return m; return -1 }
  const m = axisOf2(c)
  if (m < 0) return null
  const prev = sub(c, AX[m])
  if (pair(prev, c, m) && axisOf2(prev) === m) return { axis: m, length: 0, skip: true }
  let length = 1
  while (length < 4) { const q = add(c, mul(AX[m], length)); if (!pair(sub(q, AX[m]), q, m) || axisOf2(q) !== m) break; length++ }
  return { axis: m, length, skip: false }
}

/**
 * The lines of a face (blockRun) stacked into a rectangle where the next one across is the same: the same axis, length and
 * ends, in the same 4-cell group (never up a Chromeblade's side). The first line draws it (`rows` lines); the others skip.
 */
function blockRect(g: Cells, c: V, n: V, v: number, full: (q: V) => boolean): { axis: number; length: number; rows: number; skip: boolean } | null {
  const r = blockRun(g, c, n, v, full)
  if (!r || r.skip) return r && { ...r, rows: 1 }
  const na = axisOf(n), m = r.axis, m2 = [0, 1, 2].find((q) => q !== na && q !== m)!
  if (v === CHROME && m2 === 1 && na !== 1) return { ...r, rows: 1 }
  const end = (q: V, e: V): boolean => full(add(add(q, e), n)) || full(add(q, e))
  const key = (q: V): string | null => {
    const w = blockRun(g, q, n, v, full)
    if (!w || w.skip || w.axis !== m) return null
    return `${w.length} ${end(add(q, mul(AX[m], w.length - 1)), AX[m])} ${end(q, neg(AX[m]))}`
  }
  const k0 = key(c)!, stacks = (a: V, b: V): boolean => a[m2] >> 2 === b[m2] >> 2 && key(a) === k0 && key(b) === k0
  if (stacks(sub(c, AX[m2]), c)) return { ...r, rows: 0, skip: true }
  let rows = 1
  while (rows < 4 && stacks(add(c, mul(AX[m2], rows - 1)), add(c, mul(AX[m2], rows)))) rows++
  return { ...r, rows }
}

function blockCell(g: Cells, p: V, k: Kit, gk: Kit | null, fine: boolean): void {
  // Every facet faces out of its piece, so the field draws front faces only (terrain/craftMaterial.ts): away from the
  // cell's middle unless a piece says otherwise.
  k.facing({ at: centre(p) }, () => blockSolid(g, p, k, gk, fine))
}
function blockSolid(g: Cells, p: V, k: Kit, gk: Kit | null, fine: boolean): void {
  switch (g.id(p)) {
    case HULL: faces(g, p, HULL, k); if (fine) hullStuds(g, p, k); break
    case CHROME: faces(g, p, CHROME, k); break
    case GLASS: glassBlock(g, p, gk); break
    case STRUT: strutBlock(g, p, k, fine); break
    case COIL: coilBlock(g, p, k, fine); break
    case THRUSTER: thruster(g, p, k, fine); if (fine) thrusterVanes(g, p, k); break
    case LENS: lensBlock(g, p, k, gk, fine); break
    case MOSS: moss(g, p, k, fine); break
    // A Well Core and a Well are pieces alone in either look.
    default: if (isWellCell(g.id(p))) wellCore(p, g.id(p) - WELL_LO, k, fine); else if (isWellItemCell(g.id(p))) wellItem(p, g.id(p) - WELL_ITEM_LO, k, fine)
  }
}

/** Hullplate: a pressed boss of bare steel at each corner of a plate, where its face ends both ways. */
function hullStuds(g: Cells, c: V, k: Kit): void {
  const C = centre(c)
  for (const n of DIRS) {
    if (g.opaque(add(c, n))) continue
    const na = axisOf(n), [t1, t2] = [0, 1, 2].filter((q) => q !== na).map((q) => AX[q])
    const P = (s: number, t: number, h: number): V => add(add(add(C, mul(n, 0.5 + h)), mul(t1, s)), mul(t2, t))
    for (const s of [1, -1]) for (const t of [1, -1]) {
      if (g.opaque(add(c, mul(t1, s))) || g.opaque(add(c, mul(t2, t)))) continue
      const x = s * 0.33, y = t * 0.33, r = 0.045
      k.facing({ at: P(x, y, -0.05) }, () => k.loft([[P(x - r, y, 0.001), P(x, y - r, 0.001), P(x + r, y, 0.001), P(x, y + r, 0.001)]], (_r, sd) => (sd % 2 ? STEEL : GUN), null, P(x, y, 0.028)))
    }
  }
}

/** Darkglass: the lone cube, joined to the blocks it touches into one body, and every cube keeps its cut corner (owner, 2026-12-31: "all blocks should have the cut edge in the corner, not just the last one"), unless all three faces round it meet blocks and nobody could see it. */
function glassBlock(g: Cells, p: V, gk: Kit | null): void {
  if (!gk) return
  const joins = (q: V): boolean => g.opaque(q) || g.id(q) === GLASS
  const joinOf = (c: V): boolean[] => DIRS.map((d) => joins(add(c, d)))
  const cutOf = (j: boolean[]): boolean => !(j[0] && j[2] && j[4])
  const join = joinOf(p)
  const glass = DIRS.map((d) => { const q = add(p, d); if (g.id(q) !== GLASS) return null; const j = joinOf(q); return { reach: glassReach(j), cut: cutOf(j) } })
  // Its dusk lies on the rock only under one alone, where rock is under all of it.
  const under = sub(p, AX[1])
  let dusk = g.rock(under) && ![0, 1, 4, 5].some((i) => glass[i])
  for (let dz = -1; dz <= 1 && dusk; dz++) for (let dx = -1; dx <= 1; dx++) if (!g.rock(add(under, [dx, 0, dz]))) { dusk = false; break }
  glassCube(gk, p, false, dusk, { join, cut: cutOf(join), glass })
}

/** Strut: its icon, a block of struts. Six thick arms from a cut hub out to the six faces of its cell, whatever it touches, each ending in steel: a flared foot where it meets a block, a steel face in the open; a bead of amber in each face of the hub. Kept lean (a big truss is hundreds of them): a line of Struts shares one straight beam. */
function strutBlock(g: Cells, p: V, k: Kit, fine: boolean): void {
  const C = centre(p), at = g.place(p), s = H(...at, 8)
  const m = (i: number): Mat => ({ ...BLACK, c: mul(BLACK.c, 0.55 + 0.35 * H(at[0] + i, at[1], at[2], 14)), rough: 0.1 }), cap: Mat = { ...STEEL, rough: 0.14 }
  const R = STRUT_ARM, HUB = 0.27
  for (const a of [1, -1]) for (const b of [1, -1]) for (const c of [1, -1]) {
    const q = (v: V): V => add(C, v)
    k.tri(q([a * HUB, 0, 0]), q([0, b * HUB, 0]), q([0, 0, c * HUB]), vary(s * 40 + a + 2 * b + 4 * c, GUN))
    // Its bead of light: a small lit stone set in the hub's face.
    if (fine) { const m0 = 0.09 + 0.004, r = 0.026, e = (x: number, y: number, z: number): V => q([a * (m0 + x), b * (m0 + y), c * (m0 + z)]); k.tri(e(2 * r, -r, -r), e(-r, 2 * r, -r), e(-r, -r, 2 * r), light(AMBER, 1.3)) }
  }
  // Each axis one beam through the hub out to opposite faces. Struts in a line along it (in one 4-cell group, the pieces'
  // drop group) share one beam, drawn by the first of them. Where a beam meets a block it flares to a foot of bare steel
  // (and on the loose piece, at every end); in the open it ends in a face of bare steel.
  const strut = (q: V): boolean => g.id(q) === STRUT, loose = g.field.side === 1
  const flare = (q: V): boolean => !strut(q) && (loose || g.solid(q))
  for (let a = 0; a < 3; a++) {
    const e = AX[a] as V, back = sub(p, e)
    if (strut(back) && back[a] >> 2 === p[a] >> 2) continue
    let L = 1
    while (L < 4) { const q = add(p, mul(e, L)); if (!strut(q) || q[a] >> 2 !== p[a] >> 2) break; L++ }
    const ends: [V, number, number][] = [[back, -1, -0.498], [add(p, mul(e, L)), 1, L - 1 + 0.498]]
    k.in(toward(C, e), () => {
      const ring = (y: number, r: number): V[] => [[r, y, 0], [0, y, r], [-r, y, 0], [0, y, -r]]
      const rings: V[][] = [], mats: boolean[] = []
      const [lo, hi] = ends.map(([q]) => flare(q))
      if (lo) { rings.push(ring(-0.498, R + 0.022)); mats.push(true) }
      rings.push(ring(lo ? -0.455 : -0.498, R)); mats.push(false)
      rings.push(ring(hi ? L - 1 + 0.455 : L - 1 + 0.498, R)); if (hi) { mats.push(true); rings.push(ring(L - 1 + 0.498, R + 0.022)) }
      // Its sides face out from its line, its end faces out from its middle.
      k.facing({ line: [[0, 0, 0], [0, 1, 0]] }, () => k.loft(rings, (r, sd) => (mats[r] ? cap : sd % 2 ? m(a) : m(a + 9))))
      k.facing({ at: [0, (L - 1) / 2, 0] }, () => { for (const [q, sg, y] of ends) if (!strut(q) && !g.solid(q)) { const c = ring(y, flare(q) ? R + 0.022 : R); k.fan(sg > 0 ? c : c.reverse(), flare(q) ? GUN : cap) } })
    })
  }
}
/** Half the thickness of a Strut block's arm (three times the old spar's). */
export const STRUT_ARM = 0.12

/** Coil: a block. The winding drum in a cradle of four corner rails between two square end plates, its lit core showing in the gap and at both ends; only its axis follows the row (cells.ts coilAxis). */
function coilBlock(g: Cells, p: V, k: Kit, fine: boolean): void {
  const a = g.coilAxis(p), lowC = centre(p); lowC[a] = p[a]
  const { back, on } = g.run(p, a, (q) => g.id(q) === COIL && g.coilAxis(q) === a), tc = threadOf(g, p, a, back, on), u0 = g.field.at[a] + p[a]
  // At rest its core glows low; along a run the field says is sounding it burns.
  let sounds = false
  if (g.field.sounding) for (let z = p[a] - back; z <= p[a] + on && !sounds; z++) { const q: V = [p[0], p[1], p[2]]; q[a] = z; sounds = g.field.sounding.includes(g.index(q)) }
  const N = fine ? 8 : 6, Rw = 0.37, Rc = 0.15, E = 0.07
  const wind: Mat = { c: mul(STEEL.c, 0.72), rough: 0.16, mode: WINDING }, dark: Mat = { ...BLACK, c: mul(BLACK.c, 0.4), rough: 0.1 }, rim: Mat = { ...STEEL, rough: 0.12 }
  const lit = light(tc, sounds ? 1.5 : 0.55), tip = light(tc, sounds ? 1.5 : 0.9)
  const f = toward(lowC, AX[a] as V)
  // Its four sides across the axis (+x, +z, -x, -z of its frame): shut where a block is pressed against it. Not by the next Coil:
  // the slit between two shows into them.
  const shut = [f.x, f.z, neg(f.x), neg(f.z)].map((d) => g.opaque(add(p, d)))
  k.in(f, () => {
    const ring = (y: number, r: number): V[] => Array.from({ length: N }, (_, i): V => { const t = ((i + 0.5) / N) * Math.PI * 2; return [Math.cos(t) * r, y, Math.sin(t) * r] })
    const plate = (y: number, r: number, ch = 0.1): V[] => { const q = r - ch; return [[r, y, -q], [r, y, q], [q, y, r], [-q, y, r], [-r, y, q], [-r, y, -q], [-q, y, -r], [q, y, -r]] }
    // The end plates: black armour with a steel edge, the lit core's tip in the middle of each.
    for (const [ya, yb, yo] of [[0, E, 0.002], [1 - E, 1, 0.998]] as const) {
      // Its edge, but a side pressed against a block or the next Coil's (shut), and a cut corner both of whose sides are.
      const A = plate(ya, 0.485), B = plate(yb, 0.485)
      k.facing(AXIS, () => { for (let i = 0; i < 8; i++) if (i % 2 ? !(shut[(i - 1) / 2] && shut[((i + 1) / 2) % 4]) : !shut[i / 2]) k.quad(A[i], A[(i + 1) % 8], B[(i + 1) % 8], B[i], rim) })
      // Its faces, the rim and the tip face out of the plate.
      k.face({ at: [0, (ya + yb) / 2, 0] })
      k.fan(plate(ya === 0 ? yb : ya, 0.485), dark)
      // Its outer face, where nothing closes it: against a block or the next Coil's plate it is not seen.
      const nb = add(p, mul(AX[a] as V, yo < 0.5 ? -1 : 1))
      if (!(g.opaque(nb) || g.id(nb) === COIL)) {
        k.fan(plate(yo, 0.485), { ...BLACK, c: mul(BLACK.c, 0.55), rough: 0.08 })
        // Its steel rim: a disc under the tip, the tip laid over all but its edge.
        if (fine) { const q = ring(yo < 0.5 ? -0.001 : 1.001, Rc + 0.05); k.fan(yo < 0.5 ? q : q.reverse(), rim) }
        k.fan(ring(yo < 0.5 ? -0.0015 : 1.0015, Rc), tip)
      }
      k.unface()
    }
    const sleeve = (ya: number, yb: number): void => {
      const A = ring(ya, Rw), B = ring(yb, Rw)
      // Each half of the drum faces out of its own middle: its side away from the axis, its face over the gap into the gap.
      k.facing({ at: [0, (ya + yb) / 2, 0] }, () => (ya < 0.5 ? k.fan(ring(0.44, Rw).reverse(), dark) : k.fan(ring(0.56, Rw), dark)))
      k.facing(AXIS, () => { for (let i = 0; i < N; i++) k.quad(A[i], A[(i + 1) % N], B[(i + 1) % N], B[i], wind, [[(ya + u0) * 0.5, i / N], [(ya + u0) * 0.5, (i + 1) / N], [(yb + u0) * 0.5, (i + 1) / N], [(yb + u0) * 0.5, i / N]]) })
    }
    // The gap: dark walls (the drum's two faces, drawn with each half) and the lit core between them.
    sleeve(E, 0.44)
    k.facing(AXIS, () => k.loft([ring(0.44, Rc), ring(0.56, Rc)], lit))
    sleeve(0.56, 1 - E)
    // The cradle: a rail in each corner of the cell, so the block is square to the eye and to the hand.
    // Its outer sides only where nothing is pressed against them.
    for (const sx of [1, -1]) for (const sz of [1, -1]) {
      const sec = (y: number): V[] => [[sx * 0.485, y, sz * 0.43], [sx * 0.485, y, sz * 0.27], [sx * 0.27, y, sz * 0.485], [sx * 0.43, y, sz * 0.485]]
      const A = sec(E), B = sec(1 - E), out = [shut[sx > 0 ? 0 : 2], false, shut[sz > 0 ? 1 : 3], false]
      k.face({ line: [[sx * 0.4175, 0, sz * 0.4175], [0, 1, 0]] })
      for (let sd = 0; sd < 4; sd++) if (!out[sd]) k.quad(A[sd], A[(sd + 1) % 4], B[(sd + 1) % 4], B[sd], sd === 1 ? GUN : sd === 3 ? rim : { ...BLACK, c: mul(BLACK.c, 0.6), rough: 0.07 })
      k.unface()
    }
  })
}
/** In a piece's own frame: facing out from its axis (the frame's y through its origin). */
const AXIS: Facing = { line: [[0, 0, 0], [0, 1, 0]] }

/** Thruster: its housing and bell as they are, and a thin vane at each corner from the housing up to the lip, so the outline is a full block. */
function thrusterVanes(g: Cells, p: V, k: Kit): void {
  const d = g.fires(p), f = toward(centre(p), d)
  const yT = 0.48, r0 = SKIRT_HOLE, r1 = 0.487, pw = 1.9, y1 = THRUSTER_TOP
  const Rr = (t: number): number => r0 + (r1 - r0) * Math.pow(t, pw), Y = (t: number): number => y1 + (yT - y1) * t
  const vane: Mat = { ...BLACK, c: mul(BLACK.c, 0.5), rough: 0.08 }, edge: Mat = { ...STEEL, rough: 0.14 }
  k.in(f, () => {
    for (const sx of [1, -1]) for (const sz of [1, -1]) {
      const at = (r: number, y: number): V => [sx * r, y, sz * r]
      // Flat, so one polygon: from the housing's corner along the bell's curve, in two lengths whose bend sits a little
      // into the bell's wall so the edge never stands off it (by more than 0.005). Seen from both sides, so drawn both.
      k.facing({ both: true }, () => k.fan([at(0.43, y1), at(Rr(0) - 0.004, Y(0)), at(Rr(0.48) - 0.012, Y(0.48)), at(Rr(1) - 0.004, Y(1))], vane))
      // A bright edge of steel along each vane's outer side, facing out.
      const w: V = [sz * 0.012, 0, -sx * 0.012], a0 = at(0.432, y1 + 0.01), a1 = at(0.485, yT - 0.01)
      k.facing(AXIS, () => k.quad(add(a0, w), add(a1, w), sub(a1, w), sub(a0, w), edge))
    }
  })
}

/** The colour a Lens block takes: that of a glowing block it touches on any side, else none and it is dark. */
function lensGlow(g: Cells, p: V): V | null { for (const d of DIRS) { const c = GLOW[g.id(add(p, d))]; if (c) return c } return null }

/** A Lens block's glass reaches this far from its middle, and how deep its eight corners and twelve edges are cut. */
const LENS_H = 0.465, LENS_CUT = 0.3, LENS_BEVEL = 0.09

/** Lens: a cut glass diamond that fills its cell, a lens of cut glass in a steel bezel set in each of its six faces and, lit, a small cut stone at its heart. Lit by a glowing block it touches: then all six lenses and the heart glow. Nothing is drawn that a block pressed against it hides: a face, an edge or a corner closed in by blocks, a lens against anything. */
function lensBlock(g: Cells, p: V, k: Kit, gk: Kit | null, fine: boolean): void {
  const C = centre(p), h = LENS_H, tc = lensGlow(g, p)
  const tint = (d: number): V => (tc ? [d * (0.28 + 0.3 * tc[0]), d * (0.3 + 0.3 * tc[1]), d * (0.36 + 0.3 * tc[2])] : [0.3 * d, 0.42 * d, 0.7 * d])
  // The body: six faces, twelve bevelled edges, eight cut corners; each plane cut back by all the others.
  const planes: { n: V; c: number; d: number }[] = DIRS.map((n) => ({ n, c: h, d: 0.7 }))
  for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) if (i >> 1 !== j >> 1) planes.push({ n: norm(add(DIRS[i], DIRS[j])), c: (2 * h - LENS_BEVEL) / Math.SQRT2, d: 1.0 })
  for (const a of [1, -1]) for (const b of [1, -1]) for (const c of [1, -1]) planes.push({ n: norm([a, b, c]), c: (3 * h - LENS_CUT) / Math.sqrt(3), d: 1.7 })
  const dot = (u: V, v: V): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
  // Which sides are closed: 2 by a flat block (rock, Hullplate, Chromeblade, Mossweave, Darkglass), 1 by another Lens. A plane
  // is hidden when every side it faces is closed; but an edge beside another Lens, whose own edge is cut too, leaves a
  // channel between them, seen down its length unless both ends of it are closed as well.
  const shut = DIRS.map((d) => { const q = add(p, d), v = g.id(q); return g.opaque(q) || v === GLASS ? 2 : v === LENS ? 1 : 0 })
  const hidden = (n: V): boolean => {
    const faces = DIRS.flatMap((d, j) => (d[0] * n[0] + d[1] * n[1] + d[2] * n[2] > 1e-6 ? [j] : []))
    if (faces.some((j) => !shut[j])) return false
    if (faces.length === 3 || faces.every((j) => shut[j] === 2)) return true
    // Beside another Lens: the slit between two faces, or the channel along two edges, open at either end.
    return [0, 1, 2].every((t) => faces.some((j) => j >> 1 === t) || (!!shut[2 * t] && !!shut[2 * t + 1]))
  }
  planes.forEach((pl, i) => {
    if (hidden(pl.n)) return
    const n = pl.n, u = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), v = cross(n, u), c = mul(n, pl.c)
    let poly: V[] = [[-2, -2], [2, -2], [2, 2], [-2, 2]].map(([x, y]) => add(c, add(mul(u, x), mul(v, y))))
    planes.forEach((q, j) => {
      if (j === i || poly.length < 3) return
      const next: V[] = []
      for (let e = 0; e < poly.length; e++) {
        const A = poly[e], B = poly[(e + 1) % poly.length], da = dot(q.n, A) - q.c, db = dot(q.n, B) - q.c
        if (da <= 1e-9) next.push(A)
        if ((da < -1e-9 && db > 1e-9) || (da > 1e-9 && db < -1e-9)) { const t = da / (da - db); next.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]) }
      }
      poly = next
    })
    if (poly.length >= 3) gk?.fan(poly.map((q) => add(C, q)), { ...GLASSM, c: tint(pl.d * (0.9 + 0.2 * H(...g.place(p), 30 + i))) })
  })
  // The heart: a small cut stone, lit when the Lens is (dark, the dark glass hides it).
  if (fine && tc) bead(k, C, [0, 1, 0], 0.16, 0.22, light(tc, 1.5))
  // A lens in each face, standing out to the cell's own face.
  for (const n of DIRS) {
    // Only where it looks out into the open: against anything else it would hardly be seen.
    if (g.solid(add(p, n))) continue
    const f = toward(C, n), N = 8
    const at = (i: number, r: number, y: number): V => { const a = ((i + 0.5) / N) * Math.PI * 2; return add(add(add(C, mul(f.x, Math.cos(a) * r)), mul(n, y)), mul(f.z, Math.sin(a) * r)) }
    const ring = (r: number, y: number): V[] => Array.from({ length: N }, (_, i) => at(i, r, y))
    // The bezel: a flat ring of bright steel, the stone's floor laid over all but its rim; lit, rings of light brighter to the middle.
    const bezel: Mat = { ...STEEL, rough: 0.12 }, B = ring(0.35, h + 0.002)
    k.fan(B, bezel)
    // Its back where another face looks out too: from there it is seen through the glass (and hides the stone behind it).
    // Seen only past the lenses and through the cut glass, so six of its eight corners.
    if (DIRS.some((m) => m !== n && !g.solid(add(p, m)))) k.facing({ at: add(C, mul(n, 2)) }, () => k.fan([B[0], B[1], B[3], B[4], B[5], B[7]], bezel))
    const fy = h + 0.004
    if (tc && fine) [0.305, 0.22, 0.145, 0.07].forEach((r, j) => k.fan(ring(r, fy + 0.001 * j), light(tc, [0.14, 0.38, 0.85, 1.55][j])))
    else k.fan(ring(0.305, fy), tc ? light(tc, 0.6) : { c: [0.03, 0.035, 0.045], rough: 0.4 })
    if (!fine) continue
    // The lens: a low cut dome of glass over the whole stone.
    gk?.loft([ring(0.305, h + 0.008)], { ...GLASSM, c: tint(0.9) }, null, add(C, mul(n, h + 0.03)))
  }
}

// ---- The Well Cores (owner's design, 2026-12-31: onosendai/well-blueprint-2026-12-31/items.png) ----
// "A dense, glowing singularity seed: a black heart with a bright rim that bends the light round it, in a crown of dark
// violet shards. It grows in presence with x." Each size its own count of points (2, 4, 6, then 8, 10, 12) and rings (one
// for 1, 2 and 4, two from 8 up, as the far-off well sign has them: lib/gravityWell/farSize.ts). Always a piece alone.

/** The heart's radius for the Well Core `s` steps up from Well Core 1 (0 to 5). */
export const wellHeart = (s: number): number => 0.085 + 0.014 * s
const WELL_POINTS = [2, 4, 6, 8, 10, 12], WELL_RINGS = [1, 1, 1, 2, 2, 2]
/** The heart: black glass that mirrors next to nothing. */
const HEART: Mat = { c: [0.012, 0.01, 0.018], rough: 0.015, sat: 0.3 }
/** The bright rim round it, and its ring. */
const RIM_LIGHT: Mat = { c: [1.0, 0.94, 1.0], rough: 0.4, emit: 1.55, sat: 1 }
const RING_LIGHT: Mat = { c: [0.86, 0.72, 1.0], rough: 0.4, emit: 1.3, sat: 1 }
/** A point's facets, dark violet at the root and lit toward the tip, every other facet the brighter. */
const pointMat = (ring: number, side: number): Mat => {
  const lit = side % 2 === 0 ? 1 : 0.7
  if (ring <= 0) return { c: [0.3 * lit, 0.1 * lit, 0.72 * lit], rough: 0.25, emit: 0.45, sat: 1 }
  return { c: [0.5 * lit, 0.26 * lit, 1.0 * lit], rough: 0.25, emit: 0.85, sat: 1 }
}

/** A ring about c, `R` across, `w` thick, its plane square to `n`. */
function wellRing(k: Kit, c: V, n: V, R: number, w: number, m: Mat, segs: number): void {
  const [a, b] = perp([0, 0, 0], n), rings: V[][] = [], line: V[] = []
  for (let i = 0; i <= segs; i++) {
    const t = (i / segs) * Math.PI * 2, out = add(mul(a, Math.cos(t)), mul(b, Math.sin(t))), at = add(c, mul(out, R))
    line.push(at)
    rings.push([0, 1, 2, 3].map((j) => { const q = (j / 4) * Math.PI * 2 + Math.PI / 4; return add(at, add(mul(out, Math.cos(q) * w), mul(n, Math.sin(q) * w))) }))
  }
  // Each length of it faces out from the ring's own line there (the field draws front faces only: kit.ts Kit.face).
  for (let i = 0; i < segs; i++) k.facing({ at: mul(add(line[i], line[i + 1]), 0.5) }, () => k.loft([rings[i], rings[i + 1]], m))
}

/** One violet point from the heart's skin out along d, `L` from the middle. */
function wellPoint(k: Kit, c: V, d: V, r: number, L: number, w: number): void {
  const [x, y] = perp([0, 0, 0], d), root = add(c, mul(d, r * 0.9)), mid = add(c, mul(d, r + (L - r) * 0.3))
  const sq4 = (o: V, s: number): V[] => [add(o, mul(x, s)), add(o, mul(y, s)), add(o, mul(x, -s)), add(o, mul(y, -s))]
  k.facing({ line: [c, d] }, () => k.loft([sq4(root, w), sq4(mid, w * 0.62)], pointMat, null, add(c, mul(d, L))))
}

/** A Well Core alone in its cell. */
function wellCore(p: V, s: number, k: Kit, fine: boolean): void {
  const c = centre(p), r = wellHeart(s), points = WELL_POINTS[s], lat = fine ? 7 : 4, lon = fine ? 14 : 8
  // The heart: a ball of rings, closed at the poles.
  const rings: V[][] = []
  for (let i = 1; i < lat; i++) { const v = (i / lat) * Math.PI, y = Math.cos(v) * r, q = Math.sin(v) * r; rings.push(Array.from({ length: lon }, (_, j) => { const u = (j / lon) * Math.PI * 2; return add(c, [Math.cos(u) * q, y, Math.sin(u) * q]) })) }
  k.facing({ at: c }, () => k.loft(rings, HEART, add(c, [0, r, 0]), add(c, [0, -r, 0])))
  // The rim that bends the light round it, a little tipped; and the ring (two from 8 up) farther out.
  const tip = (deg: number, turn: number): V => { const a = (deg * Math.PI) / 180, t = (turn * Math.PI) / 180; return [Math.sin(a) * Math.cos(t), Math.cos(a), Math.sin(a) * Math.sin(t)] }
  wellRing(k, c, tip(16, 20), r * 1.1, 0.014, RIM_LIGHT, fine ? 24 : 12)
  wellRing(k, c, tip(22, 200), r * 1.9, 0.007 + 0.001 * s, RING_LIGHT, fine ? 28 : 14)
  if (WELL_RINGS[s] > 1) wellRing(k, c, tip(34, 110), r * 2.3, 0.006 + 0.001 * s, RING_LIGHT, fine ? 28 : 14)
  // The crown: the long pair up and down, then the rest round it, tipped up and down in turn, long and short in turn.
  const w = 0.024 + 0.002 * s
  wellPoint(k, c, [0, 1, 0], r, 0.49, w)
  wellPoint(k, c, [0, -1, 0], r, 0.49, w)
  const rest = points - 2
  for (let i = 0; i < rest; i++) {
    const u = (i / rest) * Math.PI * 2 + 0.35, up = rest <= 2 ? 0 : (i % 2 === 0 ? 0.38 : -0.38)
    const d = norm([Math.cos(u) * Math.cos(up), Math.sin(up), Math.sin(u) * Math.cos(up)])
    wellPoint(k, c, d, r, (i % 2 === 0 ? 0.43 : 0.34) + 0.008 * s, w * 0.85)
  }
}

// ---- The Wells (owner's design, 2026-12-31: onosendai/well-blueprint-2026-12-31/items.png) ----
// "A rounded housing of Chromeblade plates on a Cobaltine frame, corners cut. The Well Core shows through a round Coil vent
// on every side. Chrome blades and rings grow with x." The housing is the recipe's own shape, a cube with its corners cut;
// each size its own count of blades (2, 4, 6, then 8, 10, 12) and rings (one for 1, 2 and 4, two from 8 up), as the Well
// Core inside it has points and rings. Always a piece alone.

/** Half the housing's side, and how far along each edge its corners are cut. */
export const WELL_HOUSING = 0.19
const WELL_CUT = 0.075
const WELL_BLADES = [2, 4, 6, 8, 10, 12]
/** The frame under the plates and at the cut corners: Cobaltine, its faint blue lit. The plates: bright steel, as Chromeblade's edge. */
const FRAME: Mat = { c: [0.11, 0.2, 0.36], rough: 0.32, emit: 0.14, sat: 1 }
const PLATE: Mat = { c: [0.86, 0.88, 0.92], rough: 0.24 }
/** A vent's Coil bezel, the core's violet glow seen through it, and the black heart in the middle of the glow (its light kept violet, never white). */
const BEZEL: Mat = { c: [0.14, 0.24, 0.62], rough: 0.3, emit: 0.08, sat: 1 }
const VENT_GLOW: Mat = { c: [0.6, 0.3, 1.0], rough: 0.4, emit: 0.34, sat: 1 }
const WELL_RING: Mat = { c: [0.62, 0.38, 1.0], rough: 0.4, emit: 0.3, sat: 1 }
/** A blade's facets: mirror and bright steel in turn, so a blade reads silver at any angle. */
const BLADE_STEEL: Mat = { c: [0.86, 0.9, 1.0], rough: 0.35, emit: 0.1, sat: 0.3 }
const bladeMat = (_ring: number, side: number): Mat => (side % 2 === 0 ? MIRROR : BLADE_STEEL)

/** A flat polygon facing `out` (its corners in either order). */
function fanOut(k: Kit, pts: V[], out: V, m: Mat): void {
  const n = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))
  k.fan(n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? [...pts].reverse() : pts, m)
}

/** A ring of quads between two loops of the same count, every quad facing `out`. */
function bandOut(k: Kit, a: V[], b: V[], out: V, m: Mat): void {
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length, q = [a[i], a[j], b[j], b[i]]
    const n = cross(sub(q[1], q[0]), sub(q[2], q[0]))
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) k.quad(q[3], q[2], q[1], q[0], m); else k.quad(q[0], q[1], q[2], q[3], m)
  }
}

/** One chrome blade from inside the housing out along d, its tip `L` from the middle: a thin diamond. */
function wellBlade(k: Kit, c: V, d: V, root: number, L: number, w: number): void {
  const [x, y] = perp([0, 0, 0], d), base = add(c, mul(d, root)), mid = add(c, mul(d, root + (L - root) * 0.25))
  const diamond = (o: V, s: number): V[] => [add(o, mul(x, s)), add(o, mul(y, s * 0.34)), add(o, mul(x, -s)), add(o, mul(y, -s * 0.34))]
  // It faces out from its own line (the field draws front faces only: kit.ts Kit.face).
  k.facing({ line: [c, d] }, () => k.loft([diamond(base, w), diamond(mid, w * 0.8)], bladeMat, null, add(c, mul(d, L))))
}

/** A Well alone in its cell. */
function wellItem(p: V, s: number, k: Kit, fine: boolean): void {
  const c = centre(p), h = WELL_HOUSING, t = WELL_CUT, segs = fine ? 20 : 10
  // The housing: a Cobaltine frame, a cube with its corners cut; on each of its faces four mirror plates with a seam
  // between them and round the edge, and a vent in the middle.
  const inset = 0.016, gap = 0.007, hi = h - inset, tc = t - inset * 0.6
  for (let a = 0; a < 3; a++) for (const sg of [1, -1]) {
    const b = (a + 1) % 3, e = (a + 2) % 3, out: V = [0, 0, 0]
    out[a] = sg
    const at = (u: number, v: number, lift = 0): V => { const q: V = [0, 0, 0]; q[a] = sg * (h + lift); q[b] = u; q[e] = v; return add(c, q) }
    fanOut(k, [at(h, -h + t), at(h, h - t), at(h - t, h), at(-h + t, h), at(-h, h - t), at(-h, -h + t), at(-h + t, -h), at(h - t, -h)], out, FRAME)
    for (const su of [1, -1]) for (const sv of [1, -1]) {
      const q = (u: number, v: number): V => at(su * u, sv * v, 0.004)
      fanOut(k, [q(gap, gap), q(hi, gap), q(hi, hi - tc), q(hi - tc, hi), q(gap, hi)], out, PLATE)
    }
    // The vent: a Coil bezel standing proud of the plates, the core's violet glow in it, and its black heart; bigger as x grows.
    const ro = 0.118, ri = 0.082 + 0.004 * s, loop = (r: number, lift: number): V[] => Array.from({ length: segs }, (_, i) => { const q = (i / segs) * Math.PI * 2; return at(Math.cos(q) * r, Math.sin(q) * r, lift) })
    const outer = loop(ro, 0.007), crest = loop((ro + ri) / 2, 0.021), inner = loop(ri, 0.011)
    bandOut(k, outer, crest, out, BEZEL)
    bandOut(k, crest, inner, out, BEZEL)
    fanOut(k, inner, out, VENT_GLOW)
    fanOut(k, loop(ri * (0.5 + 0.03 * s), 0.013), out, HEART)
  }
  for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
    const q = (x: number, y: number, z: number): V => add(c, [sx * x, sy * y, sz * z])
    fanOut(k, [q(h, h, h - t), q(h, h - t, h), q(h - t, h, h)], norm([sx, sy, sz]), FRAME)
  }
  // The rings round it, tipped as the Well Core's are: one, and a second from 8 up.
  const tip = (deg: number, turn: number): V => { const a = (deg * Math.PI) / 180, u = (turn * Math.PI) / 180; return [Math.sin(a) * Math.cos(u), Math.cos(a), Math.sin(a) * Math.sin(u)] }
  wellRing(k, c, tip(18, 200), 0.335 + 0.006 * s, 0.009 + 0.001 * s, WELL_RING, fine ? 32 : 16)
  if (WELL_RINGS[s] > 1) wellRing(k, c, tip(30, 110), 0.385 + 0.006 * s, 0.008 + 0.001 * s, WELL_RING, fine ? 32 : 16)
  // The blades: the long pair straight up and down out of the top and bottom vents, then the rest round the waist, tipped
  // up and down in turn and long and short in turn, each out of the housing.
  const w = 0.032 + 0.002 * s
  wellBlade(k, c, [0, 1, 0], h * 0.7, 0.49, w)
  wellBlade(k, c, [0, -1, 0], h * 0.7, 0.49, w)
  const rest = WELL_BLADES[s] - 2
  for (let i = 0; i < rest; i++) {
    const u = (i / rest) * Math.PI * 2 + Math.PI / 4, up = rest <= 2 ? 0 : (i % 2 === 0 ? 0.42 : -0.42)
    const d = norm([Math.cos(u) * Math.cos(up), Math.sin(up), Math.sin(u) * Math.cos(up)])
    wellBlade(k, c, d, h * 1.05, (i % 2 === 0 ? 0.47 : 0.4) + 0.004 * s, w * 0.85)
  }
}
