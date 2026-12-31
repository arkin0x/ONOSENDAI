/**
 * ammoCanModel.ts - what an Ammo Can looks like (ammoCan.ts), made in code as the missile's dart and a Salvage are
 * (lib/swarm/missileModel.ts, lib/salvage/salvageModel.ts): its prize toy, its card's pictures, its picture in the bag.
 *
 * A big techy can, never a block (NOT BLOCK WORLD): a gunmetal case with every edge and corner cut, two raised bands
 * round it, a lid a little proud of it with a clasp, a bright steel handle on two posts, small feet, grip slots down the
 * back. On its face an armour plate with the Brawler's stepped danger lines and a small accent light in its ember
 * orange-red, in a dark bezel. Out of the feed slot in its side runs a belt of heavy, 50-calibre-looking rounds, brass
 * cases with dark pointed tips, linked, the belt drooping as it leaves.
 *
 * Render axes (three.js): up +Y, the face toward +Z, the feed toward +X; it stands on y = 0, about a unit across. Every
 * triangle is wound to face away from the middle of the part it belongs to, so each face is seen from outside.
 */

import type { ToyGeometry } from '../blueprint/toyModel'

type V = readonly [number, number, number]
type Rgb = readonly [number, number, number]

const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/** Its colours (sRGB): the Brawler's own metals and markings (brawler/brawlerData.ts PALETTE), and brass for the rounds. */
export const CAN_COLOURS = {
  // Dark gunmetal faces with bright steel on every cut edge, as the Brawler's frame and edges: the light runs along the
  // chamfers, so it reads as machined metal and never as a grey crate.
  case: rgb('#3d434b'), caseEdge: rgb('#dde2e8'),
  band: rgb('#23272d'), bandEdge: rgb('#a7b0ba'),
  lid: rgb('#58606a'), lidEdge: rgb('#eef1f4'),
  plate: rgb('#2b2f35'), plateEdge: rgb('#9aa4ae'),
  seam: rgb('#0b0d11'),
  handle: rgb('#e4e8ed'),
  hazard: rgb('#e6ab10'),
  light: rgb('#ff4010'), lightCore: rgb('#ffd6b0'),
  brass: rgb('#c9933a'), brassRim: rgb('#8f6224'),
  tip: rgb('#2a2c30'), link: rgb('#1d2025'),
} as const

class Soup {
  p: number[] = []
  c: number[] = []
  /** One triangle facing away from `mid`. */
  tri(a: V, b: V, d: V, k: Rgb, mid: V): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const out = (a[0] + b[0] + d[0]) / 3 - mid[0], outY = (a[1] + b[1] + d[1]) / 3 - mid[1], outZ = (a[2] + b[2] + d[2]) / 3 - mid[2]
    if (nx * out + ny * outY + nz * outZ < 0) this.p.push(...a, ...d, ...b)
    else this.p.push(...a, ...b, ...d)
    for (let i = 0; i < 3; i++) this.c.push(...k)
  }
  quad(a: V, b: V, d: V, e: V, k: Rgb, mid: V): void { this.tri(a, b, d, k, mid); this.tri(a, d, e, k, mid) }
}

/**
 * A box centred on `at`, `h` its half sizes, every edge and corner cut by `cut`: six faces in `face`, the twelve edge
 * bevels and eight corner facets in `edge`, the light catching them as it does the Brawler's bright edges.
 */
function chamferBox(s: Soup, at: V, h: V, cut: number, face: Rgb, edge: Rgb): void {
  const b = Math.min(cut, h[0] * 0.9, h[1] * 0.9, h[2] * 0.9)
  // A corner's three points, each out to the full extent on one axis and in by the cut on the other two.
  const pt = (sx: number, sy: number, sz: number, axis: 0 | 1 | 2): V => [
    at[0] + sx * (axis === 0 ? h[0] : h[0] - b),
    at[1] + sy * (axis === 1 ? h[1] : h[1] - b),
    at[2] + sz * (axis === 2 ? h[2] : h[2] - b),
  ]
  const S = [-1, 1]
  // The faces.
  for (const sx of S) s.quad(pt(sx, -1, -1, 0), pt(sx, 1, -1, 0), pt(sx, 1, 1, 0), pt(sx, -1, 1, 0), face, at)
  for (const sy of S) s.quad(pt(-1, sy, -1, 1), pt(1, sy, -1, 1), pt(1, sy, 1, 1), pt(-1, sy, 1, 1), face, at)
  for (const sz of S) s.quad(pt(-1, -1, sz, 2), pt(1, -1, sz, 2), pt(1, 1, sz, 2), pt(-1, 1, sz, 2), face, at)
  // The edge bevels, along each axis, between the two faces that meet there.
  for (const sy of S) for (const sz of S) s.quad(pt(-1, sy, sz, 1), pt(1, sy, sz, 1), pt(1, sy, sz, 2), pt(-1, sy, sz, 2), edge, at)
  for (const sx of S) for (const sz of S) s.quad(pt(sx, -1, sz, 0), pt(sx, 1, sz, 0), pt(sx, 1, sz, 2), pt(sx, -1, sz, 2), edge, at)
  for (const sx of S) for (const sy of S) s.quad(pt(sx, sy, -1, 0), pt(sx, sy, 1, 0), pt(sx, sy, 1, 1), pt(sx, sy, -1, 1), edge, at)
  // The corner facets.
  for (const sx of S) for (const sy of S) for (const sz of S) s.tri(pt(sx, sy, sz, 0), pt(sx, sy, sz, 1), pt(sx, sy, sz, 2), edge, at)
}

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

/** Two axes square to `n`. */
function across(n: V): [V, V] {
  const t: V = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
  const u = unit(cross(n, t))
  return [u, cross(n, u)]
}

/** A ring of `sides` points round `c`, radius `r`, square to `n`, turned by `turn` of a side. */
function ring(c: V, n: V, r: number, sides: number, turn = 0.5): V[] {
  const [u, v] = across(n)
  return Array.from({ length: sides }, (_, i): V => {
    const a = ((i + turn) * 2 * Math.PI) / sides
    return [c[0] + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * r, c[1] + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * r, c[2] + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * r]
  })
}

/** A faceted rod from `a` to `b`, radius `r`, its ends capped (a cap of `cap` colour, or the rod's). */
function rod(s: Soup, a: V, b: V, r: number, sides: number, k: Rgb, cap: Rgb = k): void {
  const n = unit(sub(b, a))
  const mid: V = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
  const ra = ring(a, n, r, sides), rb = ring(b, n, r, sides)
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides
    s.quad(ra[i], ra[j], rb[j], rb[i], k, mid)
    s.tri(a, ra[i], ra[j], cap, mid)
    s.tri(b, rb[i], rb[j], cap, mid)
  }
}

/** A faceted point from a base ring at `a`, radius `r`, to the tip `b`, swelling like an ogive (`swell` of the way along keeps 80% of the radius). */
function ogive(s: Soup, a: V, b: V, r: number, sides: number, k: Rgb): void {
  const n = unit(sub(b, a))
  const at = (f: number): V => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
  const mid = at(0.35)
  const r0 = ring(a, n, r, sides), r1 = ring(at(0.45), n, r * 0.78, sides)
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides
    s.quad(r0[i], r0[j], r1[j], r1[i], k, mid)
    s.tri(r1[i], r1[j], b, k, mid)
  }
}

/** One heavy round lying along +Z at `at` (the middle of its case): a brass case with a rim at its base, a dark point. */
function round(s: Soup, at: V, len: number, r: number, c: typeof CAN_COLOURS): void {
  const z0 = at[2] - len * 0.5, zNeck = at[2] + len * 0.12, zTip = at[2] + len * 0.5
  // The rim and the case, the case narrowing at its neck.
  rod(s, [at[0], at[1], z0], [at[0], at[1], z0 + len * 0.05], r * 1.06, 8, c.brassRim)
  rod(s, [at[0], at[1], z0 + len * 0.05], [at[0], at[1], zNeck - len * 0.08], r, 8, c.brass)
  rod(s, [at[0], at[1], zNeck - len * 0.08], [at[0], at[1], zNeck], r * 0.78, 8, c.brass)
  ogive(s, [at[0], at[1], zNeck], [at[0], at[1], zTip], r * 0.74, 8, c.tip)
}

/** The can's sizes, half sizes of its case and how far the belt runs out. */
const CASE = { hx: 0.42, hy: 0.31, hz: 0.24, cut: 0.05 } as const
/** Rounds out on the belt, and how far apart. */
export const BELT_ROUNDS = 5
const PITCH = 0.088

/** The Ammo Can as a prize geometry (render axes). */
export function ammoCanGeometry(): ToyGeometry {
  const s = new Soup(), c = CAN_COLOURS
  const { hx, hy, hz, cut } = CASE
  const cy = 0.05 + hy
  // Feet, then the case.
  for (const x of [-1, 1]) for (const z of [-1, 1]) chamferBox(s, [x * (hx - 0.08), 0.03, z * (hz - 0.07)], [0.07, 0.03, 0.055], 0.018, c.band, c.bandEdge)
  chamferBox(s, [0, cy, 0], [hx, hy, hz], cut, c.case, c.caseEdge)
  // Guards down its four upright edges, standing proud of the case, cut to points at both ends.
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const gx = x * (hx - 0.012), gz = z * (hz - 0.012)
    chamferBox(s, [gx, cy, gz], [0.03, hy * 0.86, 0.03], 0.018, c.lid, c.lidEdge)
    for (const y of [-1, 1]) s.tri([gx - 0.03, cy + y * hy * 0.86, gz], [gx + 0.03, cy + y * hy * 0.86, gz], [gx, cy + y * (hy * 0.86 + 0.05), gz + z * 0.03], c.lidEdge, [gx, cy, gz])
  }
  // Two raised bands round it.
  for (const y of [cy - hy * 0.55, cy + hy * 0.38]) chamferBox(s, [0, y, 0], [hx + 0.018, 0.032, hz + 0.018], 0.016, c.band, c.bandEdge)
  // The lid, a little proud of the case, and its clasp over the face.
  const top = cy + hy
  chamferBox(s, [0, top + 0.03, 0], [hx + 0.026, 0.035, hz + 0.026], 0.022, c.lid, c.lidEdge)
  // A raised ridge along the lid, and the hinge's knuckles along its back.
  chamferBox(s, [0, top + 0.072, 0], [hx * 0.72, 0.012, hz * 0.5], 0.01, c.band, c.bandEdge)
  for (let i = 0; i < 5; i++) rod(s, [-hx * 0.8 + i * hx * 0.4 - 0.05, top + 0.02, -hz - 0.03], [-hx * 0.8 + i * hx * 0.4 + 0.05, top + 0.02, -hz - 0.03], 0.022, 8, c.handle)
  chamferBox(s, [0, top - 0.035, hz + 0.034], [0.07, 0.055, 0.014], 0.01, c.lidEdge, c.handle)
  // The handle on two posts.
  const post = 0.2, hTop = top + 0.065 + 0.12
  for (const x of [-post, post]) rod(s, [x, top + 0.065, 0], [x, hTop, 0], 0.026, 8, c.handle)
  rod(s, [-post - 0.02, hTop, 0], [post + 0.02, hTop, 0], 0.034, 8, c.handle)
  // Grip slots down the back.
  for (let i = 0; i < 4; i++) chamferBox(s, [-0.22 + i * 0.147, cy, -hz - 0.004], [0.022, hy * 0.42, 0.012], 0.008, c.seam, c.band)
  // The face: an armour plate, the danger lines stepped at 45 degrees, and the accent light in its bezel.
  const fz = hz + 0.012
  chamferBox(s, [0.02, cy - 0.01, fz], [hx * 0.8, hy * 0.62, 0.014], 0.014, c.plate, c.plateEdge)
  const sz = fz + 0.016
  for (let i = 0; i < 4; i++) {
    const x0 = 0.0 + i * 0.075, y0 = cy - hy * 0.5, y1 = cy + hy * 0.12, lean = y1 - y0, w = 0.035
    const mid: V = [x0 + lean / 2 + w / 2, (y0 + y1) / 2, sz - 0.01]
    s.quad([x0, y0, sz], [x0 + w, y0, sz], [x0 + w + lean, y1, sz], [x0 + lean, y1, sz], c.hazard, mid)
  }
  // The accent light: a lit slit in a dark bezel, high on the left of the plate.
  const lx = -hx * 0.44, ly = cy + hy * 0.3
  chamferBox(s, [lx, ly, fz + 0.012], [0.14, 0.048, 0.012], 0.014, c.seam, c.plateEdge)
  chamferBox(s, [lx, ly, fz + 0.026], [0.118, 0.026, 0.008], 0.008, c.light, c.lightCore)
  // The left end, so no side of it is bare: a raised armour plate with three vent slots cut across it, and a latch.
  const ex = -hx - 0.012
  chamferBox(s, [ex, cy - 0.01, 0], [0.014, hy * 0.62, hz * 0.72], 0.014, c.plate, c.plateEdge)
  for (let i = 0; i < 3; i++) chamferBox(s, [ex - 0.014, cy - hy * 0.32 + i * hy * 0.22, 0], [0.006, 0.016, hz * 0.5], 0.005, c.seam, c.band)
  chamferBox(s, [ex - 0.02, cy + hy * 0.42, 0], [0.012, 0.03, 0.05], 0.008, c.lidEdge, c.handle)
  // The feed slot in the right side: a dark mouth in a bezel, and the belt out of it, drooping.
  const fx = hx + 0.004, fy = cy + 0.06
  chamferBox(s, [fx + 0.012, fy, 0.02], [0.016, 0.085, hz * 0.82], 0.012, c.band, c.bandEdge)
  chamferBox(s, [fx + 0.026, fy, 0.02], [0.006, 0.055, hz * 0.7], 0.004, c.seam, c.seam)
  const len = hz * 1.5, r = 0.032
  for (let i = 0; i < BELT_ROUNDS; i++) {
    const t = i + 0.35
    const x = fx + 0.02 + t * PITCH, y = fy - 0.004 * t * t
    round(s, [x, y, 0.02], len, r, c)
    // The link to the next round: a dark clip round the case.
    if (i < BELT_ROUNDS - 1) chamferBox(s, [x + PITCH / 2, y - 0.004 * (2 * t + 1) / 2, 0.02 - len * 0.12], [PITCH * 0.5, 0.012, len * 0.11], 0.006, c.link, c.band)
  }
  return { positions: new Float32Array(s.p), colors: new Float32Array(s.c), index: Array.from({ length: s.p.length / 3 }, (_, i) => i) }
}
