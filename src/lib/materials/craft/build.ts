/**
 * build.ts - the crafted materials' shapes (design: the materials lab, round two, 2026-12-22). One section a material.
 * Geometry gives only the outline: points, knife edges, spines. Panels, seams, facets and windings are the shader's
 * (terrain/craftMaterial.ts), from two numbers a corner that come from where the corner is in cyberspace, so a pattern
 * runs on across cells and never shows the grid.
 *
 * Each piece belongs to one cell and is built with that cell's chunk, however far it reaches past the wall between two
 * chunks; a long row is cut at places fixed in cyberspace, not counted from its end, so two chunks agree where.
 *
 * Pure: runs in the blocks worker.
 */

import { Cells, CHROME, COIL, crafted, GLASS, HULL, LENS, RUN_REACH, STRUT, THRUSTER, type CraftField, type Shape } from './cells'
import { CORNERS_HARD, cubeAt, planOf, sealed } from './limit'
import {
  add, along, AMBER, AX, axisOf, bead, BLACK, cross, DIAMOND, DIRS, DULL, FACETS, FIRE, GLASSM, GUN, H, Kit, LAMP_REACH, light, MATTE, MIRROR, mul, neg, ngon, norm, PANELS, perp, RIDGE_U, RIDGE_V,
  ringXY, spar, spike, STEEL, sub, toward, vary, WINDING, type CraftFacets, type Frame, type Lamp, type Mat, type V,
} from './kit'

/** What a field's crafted cells are drawn as, or 'blocks' where there is more than a chunk may ask for even in sealed blocks: draw them as any other block (limit.ts). */
export interface CraftPiece { solid: CraftFacets; glass: CraftFacets }

/** The light glowing blocks throw on the pieces beside them. */
const GLOW: Readonly<Record<number, V>> = { 8: [0.64, 0.3, 1.0], 12: [1.0, 0.35, 0.0], 13: [0.49, 1.0, 0.81], 42: [0.0, 0.9, 1.0], 43: [1.0, 0.0, 1.0], 192: [1.0, 0.23, 0.42], 193: [0.62, 0.3, 1.0], 194: [0.43, 1.0, 0.85], 195: [1.0, 0.88, 0.54], 196: [1, 1, 1], 197: [1.0, 0.76, 0.23] }
const marked = (test: (id: number) => boolean): Uint8Array => Uint8Array.from({ length: 256 }, (_, id) => Number(test(id)))
const CRAFTED = marked(crafted), LIGHTS = marked((id) => !!GLOW[id] || id === THRUSTER || id === LENS || id === STRUT)
/** Lamps are looked for this far past the field's own cells. */
const LAMP_PAD = 5
/** A row with nothing to cut it is built in lengths of this many cells, at fixed places. */
const LENGTH = 4

/** Half the thickness of a plate, how far its knife edge runs in, and a mass's own wedge and chamfer. */
export const PLATE_HALF = 0.13
const KB = 0.2, KN = 0.38, CH = 0.055

const centre = (p: V): V => [p[0] + 0.5, p[1] + 0.5, p[2] + 0.5]

/** The build of every crafted cell in the field, or null when it has none. With `only`, just the cells it takes. */
export function buildCraft(field: CraftField, see: Uint8Array, only?: (p: V) => boolean): CraftPiece | 'blocks' | null {
  const g = new Cells(field, see), fine = field.look !== 'far', plan = only ? null : planOf(field, see)
  if (plan === 'blocks') return plan
  const lamps = new LampField(g), near = (c: V): readonly Lamp[] => lamps.near(c), solid = new Kit(near), glass = new Kit(near)
  let any = false, over = false
  if (plan) { sealed(field, plan, (id) => id !== 0 && !crafted(id) && see[id] === 0, solid, (p, na, plane) => uvOf(g, p, na, plane)); if (solid.corners > CORNERS_HARD) return 'blocks' }
  g.each(0, CRAFTED, (p) => {
    if (over || (only && !only(p))) return
    any = true
    if (plan && plan[cubeAt(p[0], p[1], p[2])] && !runsOut(g, plan, p)) return
    solid.cell(p); glass.cell(p)
    cellOf(g, p, solid, glass, fine)
    over = !only && solid.corners + glass.corners > CORNERS_HARD
  })
  if (!any) return null
  return over ? 'blocks' : { solid: solid.done(), glass: glass.done() }
}

/** Whether a cell of a plain cube stands in a row that runs on into one that is not: a length of a row is its first cell's, so it is made all the same and no gap shows. */
function runsOut(g: Cells, plan: Uint8Array, p: V): boolean {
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
      else if (v === THRUSTER) l.push({ p: add(centre(p), mul(g.fires(p), 0.1)), c: FIRE, k: 0.5, at })
      else if (v === LENS) {
        const { ways, thru } = g.shines(p), a = g.longest(p, LENS)
        for (const w of ways) l.push({ p: add(centre(p), mul(w, thru || g.flush(p, w) ? 0.6 : -0.3)), c: AMBER, k: a >= 0 && w[a] === 0 ? 0.22 : 0.5, at })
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
  switch (g.id(p)) {
    case HULL: case CHROME: metal(g, p, k, fine); break
    case GLASS: darkglass(g, p, k, gk, fine); break
    case STRUT: strut(g, p, k, fine); break
    case COIL: coil(g, p, k, fine); break
    case THRUSTER: thruster(g, p, k, fine); break
    case LENS: lens(g, p, k); break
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
    if (v === HULL) k.in(f, () => leaf(k, H(...g.place(c), 3) * 100, fine))
    // Chromeblade alone: an arrowhead of mirror with one hard ridge and swept barbs.
    else k.in(f, () => shard(k, [[0, -0.5], [0.07, -0.16], [0.33, 0.44], [0.1, 0.2], [0, 0.36]], -0.2, 0.22, 0.2, 0.004, () => MIRROR))
  } else row(g, c, v, cls.axis, k, fine)
}

/** A cell of a thick mass: the faces that show, with a bright chamfer at each corner and a long bevel to a ridge where the mass is one cell thick. */
function faces(g: Cells, c: V, v: number, k: Kit): void {
  const C = centre(c), full = (q: V): boolean => g.full(q)
  /** The exposed end of a mass one cell thick has no face: the two beside it run to a ridge. Its thin axis, or -1. */
  const knife = (q: V, e: V): number => {
    if (full(add(q, e)) || !full(sub(q, e))) return -1
    for (let a = 0; a < 3; a++) if (e[a] === 0 && !full(add(q, AX[a])) && !full(sub(q, AX[a]))) return a
    return -1
  }
  const same = v === CHROME ? g.sameAxes(c, v) : []
  const runAxis = same.length === 1 ? same[0] : -1
  for (const n of DIRS) {
    if (full(add(c, n))) continue
    const na = axisOf(n), end = knife(c, n)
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
    const [t1, t2] = [0, 1, 2].filter((q) => q !== na).map((q) => AX[q])
    // Each edge: 0 flat or an inside corner, 1 a chamfer, 2 a knife, 3 the profile of a wedge.
    const edge = (e: V): number => {
      if (full(add(add(c, e), n)) || full(add(c, e))) return 0
      const a = knife(c, e)
      return a < 0 ? 1 : a === na ? 2 : 3
    }
    const E = [edge(t1), edge(neg(t1)), edge(t2), edge(neg(t2))]
    const ins = E.map((q) => (q === 1 ? CH : q === 2 ? KN : 0))
    const P = (s: number, t: number, h = 0): V => add(add(add(C, mul(n, 0.5 - h)), mul(t1, s)), mul(t2, t))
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
    const [ua, va] = na === 0 ? [2, 1] : na === 2 ? [0, 1] : [0, 2]
    const top: Mat = v === HULL ? { ...BLACK, mode: PANELS } : { ...MIRROR, mode: runAxis === ua ? RIDGE_U : runAxis === va ? RIDGE_V : DIAMOND }
    const uvs = (q: V[]): [number, number][] => q.map((w) => uvOf(g, w, na, C[na] + n[na] * 0.5))
    const pts = poly.map(([s, t]) => P(s, t))
    k.fan(pts, top, uvs(pts))
    const strip = (e: number, sgn: number, isS: boolean): void => {
      const kind = E[e]
      if (kind !== 1 && kind !== 2) return
      const lo = isS ? T0 : s0, hi = isS ? T1 : s1, eLo = isS ? E[3] : E[1], eHi = isS ? E[2] : E[0]
      const inner = sgn * (0.5 - ins[e]), outer = kind === 1 ? sgn * (0.5 - CH / 2) : sgn * 0.5, h = kind === 1 ? CH / 2 : 0.5
      const Q = (a: number, b: number, hh: number): V => (isS ? P(a, b, hh) : P(b, a, hh))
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
  const top: Mat = v === HULL ? { ...BLACK, mode: PANELS } : { ...MIRROR, mode: DIAMOND }
  const edgeM: Mat = v === HULL ? { ...BLACK, c: mul(BLACK.c, 0.75), rough: 0.07 } : MIRROR
  for (const s of [1, -1]) {
    const mine = th[s > 0 ? 0 : 1], h = s * mine, q = [P(x0, y0, h), P(x1, y0, h), P(x1, y1, h), P(x0, y1, h)]
    k.fan(q, top, q.map((w) => uvOf(g, w, t, c[t] + (s > 0 ? 1 : 0))))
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

/** A knapped scale: an outline (its right half, nose to tail) rising to a spine. */
function shard(k: Kit, out: [number, number][], s0: number, s1: number, h: number, edge: number, m: (i: number) => Mat, base = 0): void {
  const w = out.reduce((b, p, i) => (p[0] > out[b][0] ? i : b), 0)
  for (const side of [1, -1]) {
    const P = out.map(([x, z]): V => [x * side, base + edge, z]), S0: V = [0, base + h, s0], S1: V = [0, base + h, s1]
    for (let i = 0; i < out.length - 1; i++) k.tri(P[i], P[i + 1], i < w ? S0 : S1, m(i * 2 + (side > 0 ? 0 : 1)))
    k.tri(P[w], S1, S0, m(40 + side))
    for (let i = 0; i < out.length - 1; i++) k.tri(P[i], P[i + 1], [0, base, (s0 + s1) / 2], DULL)
  }
}

/** Hullplate alone: a long dark leaf with a spine, a shorter bright scale riding it, one line of light beside the spine. */
function leaf(k: Kit, s: number, fine: boolean): void {
  shard(k, [[0, -0.5], [0.08, -0.36], [0.21, -0.13], [0.25, 0.08], [0.17, 0.3], [0, 0.5]], -0.36, 0.36, 0.1, 0.012, (i) => ({ ...BLACK, c: mul(BLACK.c, 0.3 + 0.35 * H(s, i, 4)), rough: 0.1 + 0.25 * H(s, i, 5) }))
  shard(k, [[0, -0.33], [0.085, -0.18], [0.125, 0.04], [0.07, 0.2], [0, 0.29]], -0.2, 0.16, 0.19, 0.1, (i) => (i === 2 || i === 5 ? STEEL : { ...BLACK, c: mul(BLACK.c, 0.55 + 0.45 * H(s, i, 1)), rough: 0.04 + 0.1 * H(s, i, 2) }))
  if (fine) k.quad([0.04, 0.175, -0.15], [0.05, 0.169, -0.15], [0.05, 0.169, 0.11], [0.04, 0.175, 0.11], light(AMBER, 0.9))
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
    // Alone: a long eight-sided gem on its point, a bright girdle round its middle.
    const f: Frame = { o: C, x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] }
    gk?.in(f, () => gk.loft([ngon(8, 0.17, -0.3, 0.5), ngon(8, 0.27, -0.02, 0.5), ngon(8, 0.27, 0.02, 0.5), ngon(8, 0.2, 0.27, 0.5)], GLASSM, [0, 0, -0.48], [0, 0, 0.47]))
    k.in(f, () => k.loft([ngon(8, 0.272, -0.022, 0.5), ngon(8, 0.284, 0, 0.5), ngon(8, 0.272, 0.022, 0.5)], STEEL))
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
  const W = 0.05, C = centre(p), at = g.place(p), s = H(...at, 8), arms = g.arms(p)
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
      spar(k, base, cnr, 0.035, STEEL, 0.022); spike(k, cnr, add(cnr, add(mul(d, 0.3), mul(dg, 0.02))), 0.03, STEEL)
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
    spar(k, add(add(C, mul(AX[a], -0.5)), mul(AX[b], -0.5 * flip)), add(add(C, mul(AX[a], 0.5)), mul(AX[b], 0.5 * flip)), 0.028, GUN)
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
  const z0 = lo + start(ka), z1 = hi - start(kb), L = lineOf(g, p, a), one = back + on === 0
  const cuts = !fine ? cutsNear(g, p, a, z0, z1, (i, h) => (h % LENGTH === 0 ? i : null), [0, 0])
    : one ? [z0, lo + 0.46, z1]
    : cutsNear(g, p, a, z0, z1, (i, h) => (h % 2 === 0 || H(L[0] + h, L[1], L[2], 21) > 0.45 ? i + 0.2 + 0.6 * H(L[0] + h, L[1], L[2], 22) : null), [0.3, 0.4])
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
      if (fine && j > 0) { band(z, Rs, z + 0.018, Rc, dark); band(z + 0.018, Rc, z + 0.062, Rc, light(tc, 0.6)); band(z + 0.062, Rc, z + 0.08, Rs, dark); z += 0.08 }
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
  const d = g.fires(p), f = toward(centre(p), d), at = g.place(p), s = H(...at, 6) * 40, na = axisOf(d)
  const same = (e: V): boolean => { const q = add(p, e); if (g.id(q) !== THRUSTER) return false; const w = g.fires(q); return w[0] === d[0] && w[1] === d[1] && w[2] === d[2] }
  const sx = [same(f.x), same(neg(f.x)), same(f.z), same(neg(f.z))], both = (sx[0] || sx[1]) && (sx[2] || sx[3])
  // In a block of them the nozzles sit in an offset honeycomb.
  const zc = at[axisOf(f.z)], ox = both ? (zc % 2 ? 0.13 : -0.13) : 0, sc = both ? 0.82 : 1
  k.in(f, () => {
    // The manifold they share: a deep plate that runs on under its neighbours, the bell sunk into it.
    const i = sx.map((q) => (q ? 0 : 0.07)), y0 = -0.5, y1 = THRUSTER_TOP, pm: Mat = { ...BLACK, mode: PANELS }
    const sq: V[] = [[-0.5 + i[1], y1, -0.5 + i[3]], [0.5 - i[0], y1, -0.5 + i[3]], [0.5 - i[0], y1, 0.5 - i[2]], [-0.5 + i[1], y1, 0.5 - i[2]]]
    const bot: V[] = [[-0.5, y0, -0.5], [0.5, y0, -0.5], [0.5, y0, 0.5], [-0.5, y0, 0.5]]
    const wpt = (q: V): V => add(add(add(f.o, mul(f.x, q[0])), mul(f.y, q[1])), mul(f.z, q[2]))
    const N = 8, R = 0.4 * sc, li = (r: number, y: number): V[] => ngon(N, r, 0, 0.5).map((q): V => [q[0] + ox, y, q[1]])
    const oc = li(R, y1)
    const T = (...q: V[]): void => k.fan(q, pm, q.map((e) => uvOf(g, wpt(e), na, p[na])))
    T(sq[2], oc[0], oc[1]); T(sq[3], oc[2], oc[3]); T(sq[0], oc[4], oc[5]); T(sq[1], oc[6], oc[7])
    T(sq[1], sq[2], oc[0], oc[7]); T(sq[2], sq[3], oc[2], oc[1]); T(sq[3], sq[0], oc[4], oc[3]); T(sq[0], sq[1], oc[6], oc[5])
    const open = [sx[3], sx[0], sx[2], sx[1]]
    for (let e = 0; e < 4; e++) if (!open[e]) { const q = [bot[e], bot[(e + 1) % 4], sq[(e + 1) % 4], sq[e]], sn = axisOf(e % 2 === 0 ? f.z : f.x); k.quad(q[0], q[1], q[2], q[3], pm, q.map((t) => uvOf(g, wpt(t), sn, p[sn] + e))) }
    // The bell's rim: a bright ring a little proud of the plate, a low crown of points on it.
    const lip = li(R * 1.05, y1 + 0.045), inr = li(R * 0.93, y1 + 0.045)
    if (fine) k.loft([oc, lip], { ...STEEL, c: mul(STEEL.c, 0.75), rough: 0.2 })
    k.loft([fine ? lip : oc, inr], STEEL)
    for (let j = 0; j < N; j++) {
      const a = ((j + 1) / N) * Math.PI * 2, tall = j % 2 === 0
      if (!fine && !tall) continue
      k.tri(lip[j], lip[(j + 1) % N], [Math.cos(a) * R * 1.02 + ox, y1 + (tall ? 0.2 : 0.1), Math.sin(a) * R * 1.02], j === 3 ? STEEL : { ...BLACK, c: mul(BLACK.c, 0.45 + 0.5 * H(s, j, 2)), rough: 0.05 + 0.15 * H(s, j, 3) })
    }
    // Inside: a dark mirror lining, the glow climbing it, the throat white hot at the bottom.
    k.loft([inr, li(R * 0.66, y1 - 0.17)], light(FIRE, 0.07)); k.loft([li(R * 0.66, y1 - 0.17), li(R * 0.36, y1 - 0.4)], light(FIRE, 0.5))
    k.fan(li(R * 0.36, y1 - 0.4), light([1.0, 0.62, 0.3], 1.5))
  })
}

// ---- Lens ----

function lens(g: Cells, p: V, k: Kit): void {
  const C = centre(p), ra = g.longest(p, LENS), { ways, thru } = g.shines(p), at = g.place(p)
  for (const n of ways) {
    const f = toward(C, n), flush = g.flush(p, n), set = flush || thru
    // Which way the blade of light runs across this face, if the cell is in a line.
    const run: V | null = ra >= 0 && n[ra] === 0 ? AX[ra] : null
    const y0 = thru ? PLATE_HALF : flush ? 0.4 : -0.5
    if (set) k.in(f, () => {
      // Set into a wall: a dark recess that closes the cell, bevelled down from the face.
      const shut = (e: V): boolean => g.id(add(p, e)) === LENS || (thru && g.solid(add(p, e)))
      const i = [shut(f.x) ? 0 : 0.06, shut(neg(f.x)) ? 0 : 0.06, shut(f.z) ? 0 : 0.06, shut(neg(f.z)) ? 0 : 0.06]
      const oy = thru ? 0 : 0.5, o: V[] = [[-0.5, oy, -0.5], [0.5, oy, -0.5], [0.5, oy, 0.5], [-0.5, oy, 0.5]]
      const q: V[] = [[-0.5 + i[1], y0, -0.5 + i[3]], [0.5 - i[0], y0, -0.5 + i[3]], [0.5 - i[0], y0, 0.5 - i[2]], [-0.5 + i[1], y0, 0.5 - i[2]]]
      const na = axisOf(n), wq = (e: V): V => add(add(add(f.o, mul(f.x, e[0])), mul(f.y, e[1])), mul(f.z, e[2]))
      // Through a wall the plate is the wall's own black metal, its panels running on across it.
      if (thru) k.fan(q, { ...BLACK, mode: PANELS }, q.map((e) => uvOf(g, wq(e), na, p[na] + (n[na] > 0 ? 1 : 0))))
      else k.fan(q, { c: [0.05, 0.053, 0.06], rough: 0.5 })
      const side = [i[3], i[0], i[2], i[1]]
      for (let e = 0; e < 4; e++) if (side[e] > 0) k.quad(o[e], o[(e + 1) % 4], q[(e + 1) % 4], q[e], e % 2 ? { ...GUN, c: [0.16, 0.165, 0.18] } : { ...BLACK, c: mul(BLACK.c, 0.6), rough: 0.1 })
    })
    if (run) {
      const fa = g.id(sub(p, run)) !== LENS, fb = g.id(add(p, run)) !== LENS, pa = fa && !g.solid(sub(p, run)), pb = fb && !g.solid(add(p, run))
      const za = pa ? -0.08 : -0.5, zb = pb ? 0.08 : 0.5, hw = thru ? 0.11 : 0.17, tw = 0.03, hh = thru ? 0.05 : set ? 0.075 : 0.1
      const sec = (z: number): V[] => [[-hw, y0, z], [-tw, y0 + hh, z], [tw, y0 + hh, z], [hw, y0, z]]
      k.in({ o: C, y: n, z: run, x: cross(n, run) }, () => {
        k.loft([sec(za), sec(zb)], (_r, s) => (s === 1 ? MATTE : s === 0 ? { ...BLACK, c: mul(BLACK.c, 0.8) } : GUN), pa ? [0, y0, -0.46] : null, pb ? [0, y0, 0.46] : null, false)
        const la = pa ? -0.1 : fa ? -0.42 : -0.5, lb = pb ? 0.1 : fb ? 0.42 : 0.5, y = y0 + hh + 0.003
        k.quad([-0.011, y, la], [0.011, y, la], [0.011, y, lb], [-0.011, y, lb], light(AMBER, 1.2))
      })
    } else k.in(f, () => {
      // Alone: a faceted lamp in a four-pointed bezel.
      const bezel = Array.from({ length: 8 }, (_, i): V => { const a = (i / 8) * Math.PI * 2, r = i % 2 ? 0.15 : 0.4; return [Math.cos(a) * r, y0 + 0.004, Math.sin(a) * r] })
      const rim = Array.from({ length: 8 }, (_, i): V => { const a = (i / 8) * Math.PI * 2; return [Math.cos(a) * 0.13, y0 + 0.1, Math.sin(a) * 0.13] })
      k.loft([bezel, rim], (_r, s) => (s % 4 === 0 ? STEEL : vary(s + at[0] * 5 + at[2] * 3)))
      for (let i = 0; i < 8; i++) k.tri(rim[i], rim[(i + 1) % 8], [0, y0 + 0.2, 0], light(AMBER, 0.75 + 0.5 * (i % 3 === 0 ? 1 : i % 2 ? 0.55 : 0.2)))
    })
  }
}
