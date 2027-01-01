/**
 * forms.ts - the crafted materials' single forms that curve: the Thruster's skirt, the Coil's spool, the Hullplate
 * alone, the Chromeblade alone. Flat facets as everything else, but where a form is a curve its corners carry how far
 * the true surface leans from the facet there (pattern SMOOTH, terrain/craftMaterial.ts), so a bell is a curve to the
 * eye with no more corners. Everything is in the field's own frame; nothing here uses Kit.in.
 *
 * Pure: runs in the blocks worker.
 */
import { add, AMBER, BLACK, cross, CUBE, FIRE, type Facing, type Kit, len, light, type Mat, MIRROR, mul, neg, norm, PANELS, SHADE, SMOOTH, STEEL, sub, type V, WINDING, type Frame } from './kit'

const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const W = (f: Frame, p: V): V => [f.o[0] + f.x[0] * p[0] + f.y[0] * p[1] + f.z[0] * p[2], f.o[1] + f.x[1] * p[0] + f.y[1] * p[1] + f.z[1] * p[2], f.o[2] + f.x[2] * p[0] + f.y[2] * p[1] + f.z[2] * p[2]]
const Dr = (f: Frame, p: V): V => norm([f.x[0] * p[0] + f.y[0] * p[1] + f.z[0] * p[2], f.x[1] * p[0] + f.y[1] * p[1] + f.z[1] * p[2], f.x[2] * p[0] + f.y[2] * p[1] + f.z[2] * p[2]])

/** A facet of four corners whose true normals are N: flat to the GPU, a curve to the eye. */
export function sq(k: Kit, P: V[], N: V[], m: Mat): void {
  let p = P, n = N
  const c0 = cross(sub(p[1], p[0]), sub(p[2], p[0]))
  if (len(c0) < 1e-9) return
  let nF = norm(c0)
  if (dot(nF, add(add(n[0], n[1]), add(n[2], n[3]))) < 0) { p = [P[3], P[2], P[1], P[0]]; n = [N[3], N[2], N[1], N[0]]; nF = neg(nF) }
  if (len(sub(p[1], p[0])) < 1e-6) return
  const eU = norm(sub(p[1], p[0])), eV = cross(nF, eU)
  const o = n.map((q) => sub(mul(q, 1 / Math.max(dot(q, nF), 0.3)), nF))
  const u = o.map((q) => dot(q, eU)), v = o.map((q) => dot(q, eV))
  // The shader leans the normal along the way each number grows; where it falls instead, 4 is added to say so.
  const cu = u[1] - u[0] + (u[2] - u[3]) < 0
  const sV = dot(sub(p[3], p[0]), eV) >= 0 ? 1 : -1
  const cv = (v[3] - v[0] + (v[2] - v[1])) * sV < 0
  k.quad(p[0], p[1], p[2], p[3], { ...m, mode: SMOOTH }, u.map((x, i) => [cu ? x + 4 : x, cv ? v[i] + 4 : v[i]] as [number, number]))
}

/** A ring of a flared shell about the frame's y: its points, and for each side the level normal at its two ends. */
interface Ring { y: number; p: [number, number][]; a: [number, number][]; b: [number, number][]; slope: number }
function square(y: number, r: number, slope: number, ch = 0): Ring {
  if (ch <= 0) { const h: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]]; return { y, p: [[r, -r], [r, r], [-r, r], [-r, -r]], a: h, b: h, slope } }
  const q = Math.max(r - ch, 0.001), s = Math.SQRT1_2, h: [number, number][] = [[1, 0], [s, s], [0, 1], [-s, s], [-1, 0], [-s, -s], [0, -1], [s, -s]]
  return { y, p: [[r, -q], [r, q], [q, r], [-q, r], [-r, q], [-r, -q], [-q, -r], [q, -r]], a: h, b: h, slope }
}
function round(y: number, r: number, sides: number, slope: number): Ring {
  const at = (i: number): [number, number] => [Math.cos(((i + 0.5) / sides) * Math.PI * 2), Math.sin(((i + 0.5) / sides) * Math.PI * 2)]
  const h = Array.from({ length: sides }, (_, i) => at(i))
  return { y, p: h.map(([x, z]) => [x * r, z * r] as [number, number]), a: h, b: h.map((_, i) => at(i + 1)), slope }
}
const P3 = (f: Frame, r: Ring, i: number): V => W(f, [r.p[i][0], r.y, r.p[i][1]])
const pts = (f: Frame, r: Ring): V[] => r.p.map((_, i) => P3(f, r, i))
/** Strips between rings, one material a strip. */
function shell(k: Kit, f: Frame, rings: Ring[], m: (strip: number) => Mat): void {
  const n = rings[0].p.length, N = (r: Ring, h: [number, number]): V => Dr(f, [h[0], -r.slope, h[1]])
  for (let r = 0; r < rings.length - 1; r++) for (let s = 0; s < n; s++) {
    const A = rings[r], B = rings[r + 1], t = (s + 1) % n
    sq(k, [P3(f, A, s), P3(f, A, t), P3(f, B, t), P3(f, B, s)], [N(A, A.a[s]), N(A, A.b[s]), N(B, B.b[s]), N(B, B.a[s])], m(r))
  }
}
const shine = (s: number, rough = 0.06): Mat => ({ ...BLACK, c: mul(BLACK.c, s), rough })
const hot = (e: number, white = 0): Mat => ({ c: [FIRE[0], FIRE[1] + 0.3 * white, FIRE[2] + 0.28 * white], rough: 0.5, emit: Math.min(e, 1.55) })
const RIM: Mat = { ...STEEL, rough: 0.12 }

// ---- A shape worked out once and stamped wherever it stands: the same corners in the same order, only moved. ----

type Stamp = (k: Kit, f: Frame) => void
type Mats = Mat | ((ring: number, side: number) => Mat)
const HOME: Frame = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
const STAMPS = new Map<string, Stamp[]>()
/** Draws what `make` draws in the frame `f`, from the list kept under `key` (made on first use, at the frame HOME). */
function stamp(key: string, k: Kit, f: Frame, make: (k: Kit, f: Frame) => void): void {
  let list = STAMPS.get(key)
  if (!list) {
    const made: Stamp[] = []
    const at = (g: Frame, p: V[]): V[] => p.map((q) => W(g, q))
    make({
      tri: (a: V, b: V, c: V, m: Mat, uv?: [number, number][]) => { made.push((kk, g) => kk.tri(W(g, a), W(g, b), W(g, c), m, uv)) },
      quad: (a: V, b: V, c: V, d: V, m: Mat, uv?: [number, number][]) => { made.push((kk, g) => kk.quad(W(g, a), W(g, b), W(g, c), W(g, d), m, uv)) },
      fan: (q: V[], m: Mat, uv?: [number, number][]) => { made.push((kk, g) => kk.fan(at(g, q), m, uv)) },
      loft: (rings: V[][], m: Mats, capA?: V | null, capB?: V | null, closed = true) => { made.push((kk, g) => kk.loft(rings.map((r) => at(g, r)), m, capA ? W(g, capA) : capA, capB ? W(g, capB) : capB, closed)) },
      face: (fc: Facing | null) => { made.push((kk, g) => kk.face(fc && { ...fc, at: fc.at && W(g, fc.at), line: fc.line && [W(g, fc.line[0]), Dr(g, fc.line[1])] })) },
      unface: () => { made.push((kk) => kk.unface()) },
    } as unknown as Kit, HOME)
    if (STAMPS.size > 600) STAMPS.clear()
    STAMPS.set(key, list = made)
  }
  for (const draw of list) draw(k, f)
}

// ---- Coil alone: a spool. The frame's y is its axis, the cell from 0 to 1. ----

/** Two sleeves of winding between two flanges, round a core that shows lit in the gap between them and at its tip. */
export function coilSpool(k: Kit, f: Frame, tc: V, emit: number, u0: number, fine = true): void { stamp(`coil ${tc} ${emit} ${u0} ${fine}`, k, f, (kk, g) => (fine ? spool : spoolFar)(kk, g, tc, emit, u0)) }
/** The same spool for far away: the same outline and the same bands of winding, core and flange, without the flanges' bevels and the core's collar. */
function spoolFar(k: Kit, f: Frame, tc: V, emit: number, u0: number): void {
  const N = 10, Rw = 0.3, Rf = 0.41, Rc = 0.13
  const wind: Mat = { c: mul(STEEL.c, 0.72), rough: 0.16, mode: WINDING }, dark = shine(0.4, 0.1), lit = light(tc, emit)
  const ring = (y: number, r: number): V[] => pts(f, round(y, r, N, 0))
  const sleeve = (ya: number, yb: number): void => {
    const A = ring(ya, Rw), B = ring(yb, Rw)
    for (let i = 0; i < N; i++) k.quad(A[i], A[(i + 1) % N], B[(i + 1) % N], B[i], wind, [[(ya + u0) * 0.5, i / N], [(ya + u0) * 0.5, (i + 1) / N], [(yb + u0) * 0.5, (i + 1) / N], [(yb + u0) * 0.5, i / N]])
  }
  k.loft([ring(0.015, Rf), ring(0.095, Rf), ring(0.095, Rw)], (r) => (r ? shine(0.45, 0.12) : RIM))
  sleeve(0.095, 0.44)
  k.loft([ring(0.44, Rw), ring(0.455, Rc), ring(0.545, Rc), ring(0.56, Rw)], (r) => (r === 1 ? lit : dark))
  sleeve(0.56, 0.905)
  k.loft([ring(0.905, Rw), ring(0.905, Rf), ring(0.985, Rf), ring(0.985, Rc)], (r) => (r === 1 ? RIM : shine(0.5, 0.08)))
  k.fan(ring(0.998, Rc), lit)
}
function spool(k: Kit, f: Frame, tc: V, emit: number, u0: number): void {
  const N = 10, Rw = 0.3, Rf = 0.41, Rc = 0.13
  const wind: Mat = { c: mul(STEEL.c, 0.72), rough: 0.16, mode: WINDING }, dark = shine(0.4, 0.1), lit = light(tc, emit)
  const sleeve = (ya: number, yb: number): void => {
    const A = pts(f, round(ya, Rw, N, 0)), B = pts(f, round(yb, Rw, N, 0))
    for (let i = 0; i < N; i++) k.quad(A[i], A[(i + 1) % N], B[(i + 1) % N], B[i], wind, [[(ya + u0) * 0.5, i / N], [(ya + u0) * 0.5, (i + 1) / N], [(yb + u0) * 0.5, (i + 1) / N], [(yb + u0) * 0.5, i / N]])
  }
  // Flanges: black, a steel rim.
  shell(k, f, [round(0.015, Rf - 0.02, N, 1), round(0.035, Rf, N, 0), round(0.075, Rf, N, 0), round(0.095, Rf - 0.02, N, -1)], (s) => (s === 1 ? RIM : shine(0.6, 0.08)))
  k.loft([pts(f, round(0.095, Rf - 0.02, N, 0)), pts(f, round(0.095, Rw, N, 0))], shine(0.45, 0.12))
  k.loft([pts(f, round(0.905, Rw, N, 0)), pts(f, round(0.905, Rf - 0.02, N, 0))], shine(0.45, 0.12))
  shell(k, f, [round(0.905, Rf - 0.02, N, 1), round(0.925, Rf, N, 0), round(0.965, Rf, N, 0), round(0.985, Rf - 0.02, N, -1)], (s) => (s === 1 ? RIM : shine(0.6, 0.08)))
  k.loft([pts(f, round(0.985, Rf - 0.02, N, 0)), pts(f, round(0.985, Rc + 0.035, N, 0))], shine(0.5, 0.06))
  // The core: its tip stands out of the top flange, a collar round it.
  shell(k, f, [round(0.985, Rc + 0.035, N, 0), round(1.0, Rc + 0.035, N, 0)], () => RIM)
  k.loft([pts(f, round(1.0, Rc + 0.035, N, 0)), pts(f, round(1.0, Rc, N, 0))], RIM)
  k.fan(pts(f, round(0.998, Rc, N, 0)), lit)
  sleeve(0.095, 0.44); sleeve(0.56, 0.905)
  k.loft([pts(f, round(0.44, Rw, N, 0)), pts(f, round(0.455, Rc, N, 0))], dark)
  shell(k, f, [round(0.455, Rc, N, 0), round(0.545, Rc, N, 0)], () => lit)
  k.loft([pts(f, round(0.545, Rc, N, 0)), pts(f, round(0.56, Rw, N, 0))], dark)
}

// ---- Hullplate alone: pressed armour. The frame's y stands out of what it lies on, from 0. ----

/** Three layers pressed into one thick plate: umber slate under, a line of bright Ferrovein, black armour over, its edge cut to a broad bevel. Two corners are cut off on a slant, as the wall's panels are. */
export function hullAlone(k: Kit, f: Frame, seed: number): void { stamp(`hull ${seed}`, k, f, (kk, g) => ingot(kk, g, seed)) }
function ingot(k: Kit, f: Frame, seed: number): void {
  const h = 0.46, c = 0.26, plan: [number, number][] = [[h, -h + c], [h, h], [-h + c, h], [-h, h - c], [-h, -h], [h - c, -h]]
  const loc = (inset: number): [number, number][] => plan.map(([x, z]) => { const l = Math.hypot(x, z); return [x - (x / l) * inset * 1.25, z - (z / l) * inset * 1.25] })
  const ring = (y: number, inset: number): V[] => loc(inset).map(([x, z]) => W(f, [x, y, z]))
  const umber: Mat = { c: [0.2, 0.15, 0.115], rough: 0.4 }, vein: Mat = { ...STEEL, c: [0.95, 0.96, 1.0], rough: 0.1 }
  const arm = (i: number): Mat => ({ ...BLACK, c: mul(BLACK.c, 0.45 + 0.4 * (((seed + i * 7) % 5) / 5)), rough: 0.05 })
  k.loft([ring(0.004, 0), ring(0.11, 0), ring(0.11, 0.035)], (r) => (r ? { ...umber, c: mul(umber.c, 1.3), rough: 0.3 } : umber))
  k.loft([ring(0.11, 0.035), ring(0.14, 0.035)], vein)
  k.loft([ring(0.14, 0.035), ring(0.14, 0.0)], { ...BLACK, c: mul(BLACK.c, 0.3), rough: 0.2 })
  k.loft([ring(0.14, 0.0), ring(0.24, 0.0), ring(0.32, 0.1)], (r, s) => (r ? arm(s) : { ...BLACK, c: mul(BLACK.c, 0.5), rough: 0.08 }))
  // The pressed crown: a bright reveal, then the top plate, cut into the wall's own panels.
  k.loft([ring(0.32, 0.1), ring(0.32, 0.135)], { ...STEEL, c: [0.8, 0.82, 0.86], rough: 0.22 })
  k.loft([ring(0.32, 0.135), ring(0.365, 0.16)], (_r, s) => arm(s + 3))
  k.fan(ring(0.365, 0.16), { ...BLACK, mode: PANELS }, loc(0.16).map(([x, z]) => [x + 0.5 + seed * 13, z + 0.5 + seed * 5] as [number, number]))
  // One hairline of light in a groove on the top, as one wall panel in twelve has.
  k.quad(W(f, [-0.16, 0.368, 0.17]), W(f, [-0.16, 0.368, 0.185]), W(f, [0.2, 0.368, 0.185]), W(f, [0.2, 0.368, 0.17]), light(AMBER, 0.9))
}

// ---- Thruster: the skirt on its plated housing (build.ts draws the housing); the frame's y is the way it blows, the housing's top at Y1. ----
export const Y1 = 0.04, SKIRT_HOLE = 0.27

/** One four-sided skirt out of the housing: straight where it leaves the plate, then flaring to a thin wide lip; the throat deep inside. */
export function thrusterSkirt(k: Kit, f: Frame, fine = true): void { stamp(fine ? 'skirt' : 'skirt far', k, f, (kk, g) => (fine ? skirt : skirtFar)(kk, g)) }
/** The same skirt for far away: its outer shell and lip as they are, and across its mouth one flat face of the glow that is seen inside, brightest in the middle. */
function skirtFar(k: Kit, f: Frame): void {
  const yT = 0.48, r0 = SKIRT_HOLE, r1 = 0.487, pw = 1.9, wall = 0.013
  const Rr = (t: number): number => r0 + (r1 - r0) * Math.pow(t, pw), S = (t: number): number => ((r1 - r0) * pw * Math.pow(Math.max(t, 1e-4), pw - 1)) / (yT - Y1), Y = (t: number): number => Y1 + (yT - Y1) * t
  const band: Mat = { ...STEEL, c: mul(STEEL.c, 0.6), rough: 0.2 }
  // Facing (Kit.face): the shell out from the axis, the mouth up out of the housing.
  k.face(OUT)
  shell(k, f, [0, 0.3, 0.36, 0.64, 0.7, 1].map((t) => square(Y(t), Rr(t), S(t))), (s) => (s === 1 || s === 3 ? band : shine(0.34, 0.04)))
  k.unface()
  const y = yT - 0.004
  k.face({ at: [0, 0, 0] })
  k.loft([pts(f, square(yT, r1, 0)), pts(f, square(yT, r1 - wall, 0)), pts(f, square(y, 0.36, 0)), pts(f, square(y, 0.2, 0)), pts(f, square(y, 0.09, 0))], (r) => (r === 0 ? RIM : r === 1 ? shine(0.25, 0.25) : hot([0.05, 0.3][r - 2])))
  k.fan(pts(f, square(y, 0.09, 0)), hot(1.3, 0.6))
  k.unface()
}
/** A skirt's facing, in its frame (HOME while it is stamped): out from its axis, or into it. */
const OUT: Facing = { line: [[0, 0, 0], [0, 1, 0]] }, IN: Facing = { ...OUT, inward: true }
function skirt(k: Kit, f: Frame): void {
  const yT = 0.48, r0 = SKIRT_HOLE, r1 = 0.487, pw = 1.9, wall = 0.013
  const Rr = (t: number): number => r0 + (r1 - r0) * Math.pow(t, pw), S = (t: number): number => ((r1 - r0) * pw * Math.pow(Math.max(t, 1e-4), pw - 1)) / (yT - Y1), Y = (t: number): number => Y1 + (yT - Y1) * t
  const band: Mat = { ...STEEL, c: mul(STEEL.c, 0.6), rough: 0.2 }
  // Facing (Kit.face): the shell out from the axis, the lip up, the inside into the axis, the throat's floor up the throat.
  k.face(OUT)
  shell(k, f, [0, 0.3, 0.36, 0.64, 0.7, 1].map((t) => square(Y(t), Rr(t), S(t))), (s) => (s === 1 || s === 3 ? band : shine(0.34, 0.04)))
  k.unface(); k.face({ at: [0, yT - 0.1, 0] })
  k.loft([pts(f, square(yT, r1, 0)), pts(f, square(yT, r1 - wall, 0))], RIM)
  const inner = [square(yT, r1 - wall, S(1)), square(Y(0.64), Rr(0.64) - wall, S(0.64)), square(Y(0.3), Rr(0.3) - wall, S(0.3)), square(Y1, r0 - wall, 0.1), square(-0.17, 0.185, 0.4), square(-0.37, 0.1, 0.45)]
  const im = (s: number): Mat => (s === 0 ? shine(0.25, 0.25) : hot([0, 0.03, 0.09, 0.32, 1.0][s], s === 4 ? 0.3 : 0))
  k.unface(); k.face(IN)
  shell(k, f, inner, im)
  k.unface(); k.face({ at: [0, -0.5, 0] })
  k.fan(pts(f, square(-0.368, 0.1, 0)), hot(1.55, 1))
  k.unface()
}

/** Chromeblade alone: one swept fin of mirror. A fine point at the nose, a ridge that climbs in one sweep to a fine point high at the back. Six large faces. */
export function chromeBlade(k: Kit, f: Frame): void {
  const P = (x: number, y: number, z: number): V => W(f, [x, y, z])
  const n = P(0, 0.004, -0.485), t = P(0, 0.004, 0.44), l = P(-0.17, 0.004, 0.12), r = P(0.17, 0.004, 0.12), a1 = P(0, 0.27, -0.04), a2 = P(0, 0.8, 0.4)
  k.tri(n, r, a1, MIRROR); k.tri(r, a2, a1, MIRROR); k.tri(r, t, a2, MIRROR)
  k.tri(l, n, a1, MIRROR); k.tri(a2, l, a1, MIRROR); k.tri(t, l, a2, MIRROR)
}

// ---- Darkglass alone: a cube of smoky glass, one corner sheared off to a bright mirror. ----

/** The cube's side, the width of the fine bevel on its free edges, how far along each edge the cut reaches, and how far its dusk reaches over the rock. The glass's shader holds the same numbers (terrain/craftMaterial.ts). */
export const CUBE_SIDE = 0.92, CUBE_BEVEL = 0.028, CUBE_CUT = 0.42, CUBE_DUSK = 0.3
interface Plane { n: V; c: number; draw: boolean; polish: number }
const FACES: V[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
const lerp = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** How far each face of a Darkglass block stands from its middle (FACES order), the middle half the cube's side above the cell's floor: a face against a block runs out to the cell's own face (blocks look), any other is the lone cube's. */
export function glassReach(join: readonly boolean[]): number[] {
  const h = CUBE_SIDE / 2
  return [join[0] ? 0.5 : h, join[1] ? 0.5 : h, join[2] ? 1 - h : h, h, join[4] ? 0.5 : h, join[5] ? 0.5 : h]
}
/** The bit in a cube facet's spare byte (sat) that says the block has no cut corner: all three faces round it are against blocks. The six below it say which faces are (FACES order). */
export const CUBE_NO_CUT = 64

/**
 * The blocks look of a Darkglass block (placed materials read as blocks, 2026-12-31): which faces meet a block, so run
 * out to the cell's own face and are not drawn (`join`); whether it keeps its cut corner (`cut`); and, for each face
 * that meets more Darkglass, how far that block's own faces reach and whether it has its cut (`glass`, null where the
 * face meets no Darkglass). Where two joined blocks do not cover each other (one is taller, or the other's cut corner is
 * there) this block draws the part of its face that shows.
 */
export interface GlassJoin { join: readonly boolean[]; cut: boolean; glass: ReadonlyArray<{ reach: readonly number[]; cut: boolean } | null> }

type Poly = V[]
/** What of a flat polygon lies where dot(n, q) <= c. */
function clipTo(poly: Poly, n: V, c: number): Poly {
  const next: Poly = []
  for (let e = 0; e < poly.length; e++) {
    const a = poly[e], b = poly[(e + 1) % poly.length], da = dot(n, a) - c, db = dot(n, b) - c
    if (da <= 1e-9) next.push(a)
    if ((da < -1e-9 && db > 1e-9) || (da > 1e-9 && db < -1e-9)) next.push(lerp(a, b, da / (da - db)))
  }
  return next
}

/**
 * The cube in cell p, standing on the cell's floor: its faces into the glass. The face on rock is not drawn and is seen
 * straight through. Each facet says which cell it is of in its colour bytes, which faces are open in its roughness and
 * how polished it is in its light, so the shader can follow a ray through the whole body from any one face.
 * `dusk` lays the one flat quad of shade on the rock under it. With `blocks`, the blocks look (GlassJoin): touching
 * blocks join into one body, and every block keeps its cut corner unless it is closed in on all three sides of it.
 */
export function glassCube(gk: Kit, p: V, onRock: boolean, dusk: boolean, blocks?: GlassJoin): void {
  const h = CUBE_SIDE / 2, o: V = [p[0] + 0.5, p[1] + h, p[2] + 0.5], open = [false, false, false, onRock, false, false]
  const join = blocks?.join ?? [false, false, false, false, false, false], off = (i: number): boolean => open[i] || join[i]
  const cs = glassReach(join)
  const planes: Plane[] = FACES.map((n, i) => ({ n, c: cs[i], draw: !off(i), polish: 0 }))
  for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) {
    if (i >> 1 === j >> 1 || off(i) || off(j)) continue
    planes.push({ n: norm(add(FACES[i], FACES[j])), c: (cs[i] + cs[j] - CUBE_BEVEL) / Math.SQRT2, draw: true, polish: 0.4 })
  }
  const cn = norm([1, 1, 1]), cut = blocks ? blocks.cut : true
  if (cut) planes.push({ n: cn, c: dot(cn, [cs[0] - CUBE_CUT, cs[2], cs[4]]), draw: true, polish: 1 })
  const cell: V = [(p[0] + 16) / 255, (p[1] + 16) / 255, (p[2] + 16) / 255], mask = onRock ? 8 : 0
  const bits = join.reduce((s, q, i) => s + (q ? 1 << i : 0), 0) + (cut ? 0 : CUBE_NO_CUT)
  const face = (poly: Poly, polish: number): void => { if (poly.length >= 3) gk.fan(poly.map((q) => add(o, q)), { c: cell, rough: mask / 255, emit: polish, mode: CUBE, sat: bits / 255 }) }
  /** A plane as a wide square, cut back by every other plane: what is left is its face. */
  const faceOf = (i: number): Poly => {
    const pl = planes[i], n = pl.n, u = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), v = cross(n, u), c = mul(n, pl.c)
    let poly: Poly = [[-2, -2], [2, -2], [2, 2], [-2, 2]].map(([a, b]) => add(c, add(mul(u, a), mul(v, b))))
    planes.forEach((q, j) => { if (j !== i && poly.length >= 3) poly = clipTo(poly, q.n, q.c) })
    return poly
  }
  planes.forEach((pl, i) => { if (pl.draw) face(faceOf(i), pl.polish) })
  // Where a joined block of Darkglass does not cover this one's face: past the edge of its face, and in its cut corner.
  if (blocks) for (let i = 0; i < 6; i++) {
    const nb = blocks.glass[i]
    if (!join[i] || !nb) continue
    const whole = faceOf(i), r = nb.reach, a = i >> 1, [u, w] = [0, 1, 2].filter((q) => q !== a), ax = (q: number, s: number): V => { const e: V = [0, 0, 0]; e[q] = s; return e }
    // Its face on this plane, in this block's frame: the same reach across (only the plane's own axis is moved).
    let rest = whole
    for (const [q, s] of [[u, 1], [u, -1], [w, 1], [w, -1]] as const) {
      const lim = r[2 * q + (s > 0 ? 0 : 1)]
      face(clipTo(rest, mul(ax(q, s), -1), -lim), 0)
      rest = clipTo(rest, ax(q, s), lim)
    }
    if (nb.cut) {
      // Its cut corner, moved into this block's frame by the step between the two.
      const step = FACES[i], cA = dot(cn, [r[0] - CUBE_CUT, r[2], r[4]]) + dot(cn, step)
      face(clipTo(rest, neg(cn), -cA), 0)
    }
  }
  if (dusk) {
    const y = p[1] + 0.004, a = 0.5 - h - CUBE_DUSK, b = 0.5 + h + CUBE_DUSK
    gk.fan([[p[0] + a, y, p[2] + a], [p[0] + a, y, p[2] + b], [p[0] + b, y, p[2] + b], [p[0] + b, y, p[2] + a]], { c: cell, rough: 0, mode: SHADE })
  }
}
