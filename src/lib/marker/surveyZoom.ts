/**
 * surveyZoom.ts - the numbers behind the Region Marker's size survey (regions/HANDOFF-TIER-PICKER-2026-12-31.md §3;
 * owner, 2026-12-31: "zoom out to 3rd person and then to the 2^x view and then outline it so the user sees the size").
 *
 * Pure: no store, no scene. The camera (scene/surveyCam.ts) and the outline (scene/MarkerSurveyBox.tsx) read these.
 *
 * THE ZOOM IS ONE NUMBER. How far the camera stands from what it looks at, in gibsons, is kept as a soft log,
 * z = log2(distance + 1): 0 at the eye, then one unit per doubling. Every move eases z, so each doubling takes about
 * as long as the last and a Sector (about 31 doublings out) does not rush past the small tiers.
 *
 * THE 2^X STEPS ARE SEAMLESS. The scene draws at an integer scale (useCyberspace scaleExp, a render cell is 2^scaleExp
 * gibsons), and a step rescales every render coordinate by two. splitZoom picks the scale for a distance so the camera
 * always stands RENDER_LOW to 2 * RENDER_LOW render cells out, and hands back the distance in render cells: the same
 * picture at either scale on the frame of a step, only the units change.
 *
 * FITTING A REGION. fitDistance is exact for the eight corners of a cube and a camera looking along -dir with the
 * picture centred in the band the HUD leaves uncovered (lib/coverBand.ts: the lens shift centres it there), so the
 * whole region sits in that band with a margin.
 */

/** A 3-vector, cyberspace gibsons or a unit direction. */
export type V3 = readonly [number, number, number]

/** The seven tiers (RULED 2026-12-30), smallest first: the region's edge is 2^height gibsons. */
export const SURVEY_TIERS = [
  { height: 5, name: 'Chunk' },
  { height: 8, name: 'Quarter' },
  { height: 12, name: 'Grid' },
  { height: 16, name: 'Strata' },
  { height: 20, name: 'Lattice' },
  { height: 24, name: 'Nexus' },
  { height: 30, name: 'Sector' },
] as const

/** The tier the picker opens on. */
export const DEFAULT_SURVEY_TIER = 12

/** The first public tier: Lattice and up are public name records, drawn amber; below, sealed, drawn cyan. */
export const FIRST_PUBLIC_TIER = 20

/** Whether a tier is one of the public ones. */
export function publicTier(height: number): boolean {
  return height >= FIRST_PUBLIC_TIER
}

/** The tiers smaller than `height`, smallest first: drawn nested inside it. */
export function tiersInside(height: number): number[] {
  return SURVEY_TIERS.map((t) => t.height).filter((h) => h < height)
}

/** Whether a height is one of the seven tiers. */
export function isSurveyTier(height: number): boolean {
  return SURVEY_TIERS.some((t) => t.height === height)
}

/**
 * A region's edge as the outline labels it, in gibsons: whole numbers with thousands commas up to 65,536, then three
 * figures with M or B ("32 g", "4,096 g", "1.05 M g", "16.8 M g", "1.07 B g").
 */
export function edgeLabel(height: number): string {
  const n = 2 ** height
  if (n < 1e6) return `${n.toLocaleString('en-US')} g`
  const [v, unit] = n < 1e9 ? [n / 1e6, 'M'] : [n / 1e9, 'B']
  const figures = v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)
  return `${figures} ${unit} g`
}

/** The low corner of the aligned cube of side 2^height holding `at`: each axis with its low `height` bits cleared. */
export function regionBase(at: { x: bigint; y: bigint; z: bigint }, height: number): { x: bigint; y: bigint; z: bigint } {
  const h = BigInt(height)
  return { x: (at.x >> h) << h, y: (at.y >> h) << h, z: (at.z >> h) << h }
}

/**
 * The region's centre as an offset from the middle of `at`'s own gibson, in gibsons (cyberspace x, y, z). Exact in
 * doubles for every tier: the offset is under 2^30.
 */
export function regionCentreOffset(at: { x: bigint; y: bigint; z: bigint }, height: number): [number, number, number] {
  const b = regionBase(at, height)
  const half = height > 0 ? 2 ** (height - 1) : 0.5
  return [Number(b.x - at.x) + half - 0.5, Number(b.y - at.y) + half - 0.5, Number(b.z - at.z) + half - 0.5]
}

// ---- the soft log ----

/** The zoom for a distance in gibsons. */
export function zoomOf(distance: number): number {
  return Math.log2(Math.max(0, distance) + 1)
}

/** The distance in gibsons for a zoom. */
export function distanceOf(zoom: number): number {
  return Math.max(0, 2 ** zoom - 1)
}

// ---- the 2^x steps ----

/** The nearest the camera stands in render cells once the scale has left its floor: it stands RENDER_LOW to twice that. */
export const RENDER_LOW = 32

/**
 * The scale to draw at for a camera `distance` gibsons out, and the distance in render cells there. Never below
 * `floor` (the scale the survey began at, 2^0 in MAIN), never above `ceiling`. At every distance the two give the same
 * picture: distance = render * 2^scaleExp.
 */
export function splitZoom(distance: number, floor = 0, ceiling = 85): { scaleExp: number; render: number } {
  const d = Math.max(0, distance)
  const want = d > 0 ? Math.floor(Math.log2(d / RENDER_LOW)) : floor
  const scaleExp = Math.max(floor, Math.min(ceiling, want))
  return { scaleExp, render: d / 2 ** scaleExp }
}

// ---- fitting ----

/** The margin the region keeps inside the band: its corners reach this share of the band's half-size. */
export const FIT_FILL = 0.84

/** A box in CSS pixels, as lib/coverBand.ts has them. */
export interface BandBox { left: number; top: number; right: number; bottom: number }

/**
 * On a screen taller than wide, the top share the HUD holds (the chips down the left, the compass on the right): the
 * region is framed below it, so its top edge and its label never sit under them.
 */
export const PORTRAIT_TOP_SHARE = 0.11
/** The least band worth framing in, as a share of the height: less, and the top inset is given up first, then the card. */
export const SURVEY_MIN_BAND = 0.2

/**
 * The part of a `width` by `height` canvas the survey frames the region in: above the place card (`card`, canvas
 * pixels, or null when it is not up) and, upright, below the HUD's top share. Null when that is the whole canvas.
 */
export function surveyBand(width: number, height: number, card: BandBox | null): BandBox | null {
  if (!(width > 0 && height > 0)) return null
  let bottom = card && card.bottom > height * 0.5 && card.top > 0 ? Math.min(height, card.top) : height
  let top = height > width ? Math.round(height * PORTRAIT_TOP_SHARE) : 0
  if (bottom - top < height * SURVEY_MIN_BAND) top = 0
  if (bottom - top < height * SURVEY_MIN_BAND) bottom = height
  if (top === 0 && bottom === height) return null
  return { left: 0, top, right: width, bottom }
}

/**
 * The tangents of the half-angles the band leaves the picture, across and up, for a camera of vertical field `fovDeg`
 * on a `width` by `height` canvas with the picture centred in `band` (the lens shift does the centring).
 */
export function bandTangents(fovDeg: number, width: number, height: number, band: BandBox | null): { tx: number; ty: number } {
  const t = Math.tan((fovDeg * Math.PI) / 360)
  const w = Math.max(1, width), h = Math.max(1, height)
  const hFrac = band ? Math.max(0.2, (band.bottom - band.top) / h) : 1
  const wFrac = band ? Math.max(0.2, (band.right - band.left) / w) : 1
  return { tx: t * (w / h) * wFrac, ty: t * hFrac }
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): [number, number, number] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V3): [number, number, number] => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

/** The camera's right and up for a camera at aim + dir * d looking along -dir, with `up` as the world's up. */
export function viewBasis(dir: V3, up: V3): { right: [number, number, number]; up: [number, number, number] } {
  const f = norm([-dir[0], -dir[1], -dir[2]])
  let r = cross(f, up)
  if (Math.hypot(r[0], r[1], r[2]) < 1e-6) r = cross(f, Math.abs(f[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1])
  r = norm(r)
  return { right: r, up: cross(r, f) }
}

/**
 * The least distance in gibsons from the cube's centre at which a camera looking along -dir (unit, from the centre out
 * to the camera) sees the whole cube of side `edge` inside the band's tangents `tx`, `ty`, its corners filling FIT_FILL
 * of them. Exact for the eight corners: a corner c is in shot when |c.right| <= t * (d - c.dir).
 */
export function fitDistance(edge: number, dir: V3, up: V3, tx: number, ty: number, fill = FIT_FILL): number {
  const d0 = norm(dir)
  const { right, up: u } = viewBasis(d0, up)
  const h = edge / 2
  const ax = tx * fill, ay = ty * fill
  let need = 0
  for (let i = 0; i < 8; i++) {
    const c: V3 = [i & 1 ? h : -h, i & 2 ? h : -h, i & 4 ? h : -h]
    const depth = dot(c, d0)
    need = Math.max(need, depth + Math.abs(dot(c, right)) / ax, depth + Math.abs(dot(c, u)) / ay)
  }
  return need
}

/**
 * The way the survey looks at a region, from the way the camera looked when it began: `back` is from the eye out to
 * where a camera behind you would be (the look reversed), `up` the world's up (unit). Level with the way you faced,
 * turned `yawDeg` to the side so two faces of the cube show, and raised `elevDeg` so its top does too.
 */
export function surveyDirection(back: V3, up: V3, yawDeg = 28, elevDeg = 32): [number, number, number] {
  const u = norm(up)
  let h: [number, number, number] = [back[0] - u[0] * dot(back, u), back[1] - u[1] * dot(back, u), back[2] - u[2] * dot(back, u)]
  if (Math.hypot(h[0], h[1], h[2]) < 1e-6) {
    // Looking straight up or down: any level way will do, the same one every time.
    const any: V3 = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]
    h = cross(u, cross(any, u))
  }
  h = norm(h)
  const side = cross(u, h)
  const y = (yawDeg * Math.PI) / 180, e = (elevDeg * Math.PI) / 180
  const turned: V3 = [h[0] * Math.cos(y) + side[0] * Math.sin(y), h[1] * Math.cos(y) + side[1] * Math.sin(y), h[2] * Math.cos(y) + side[2] * Math.sin(y)]
  return norm([turned[0] * Math.cos(e) + u[0] * Math.sin(e), turned[1] * Math.cos(e) + u[1] * Math.sin(e), turned[2] * Math.cos(e) + u[2] * Math.sin(e)])
}

// ---- easing ----

/** One move of the zoom: from z0 (moving at v0 zoom units a second) to z1, over `seconds`, begun at t0 (seconds). */
export interface ZoomMove { z0: number; z1: number; v0: number; t0: number; seconds: number }

/** How long a move of `dz` zoom units takes: a beat for a small one, longer for far ones, never over 2.4 s. */
export function moveSeconds(dz: number): number {
  return Math.min(2.4, 0.85 + 0.05 * Math.abs(dz))
}

/**
 * Where a move is at time `t`: its zoom and speed, and how far through it is (0 to 1). A cubic that starts at the
 * speed the last move had (so a new tier picked mid-move turns the zoom round smoothly, never a snap) and arrives at
 * rest.
 */
export function zoomAt(m: ZoomMove, t: number): { z: number; v: number; u: number } {
  const T = Math.max(1e-3, m.seconds)
  const u = Math.max(0, Math.min(1, (t - m.t0) / T))
  const m0 = m.v0 * T
  const u2 = u * u, u3 = u2 * u
  const z = m.z0 * (2 * u3 - 3 * u2 + 1) + m0 * (u3 - 2 * u2 + u) + m.z1 * (-2 * u3 + 3 * u2)
  const dzdu = m.z0 * (6 * u2 - 6 * u) + m0 * (3 * u2 - 4 * u + 1) + m.z1 * (-6 * u2 + 6 * u)
  return { z, v: u >= 1 ? 0 : dzdu / T, u }
}

/** Smoothstep: a shot of fixed length, at rest at both ends. */
export function smooth01(u: number): number {
  const k = Math.max(0, Math.min(1, u))
  return k * k * (3 - 2 * k)
}

/**
 * How far the point looked at has gone from where a move began toward where it ends, at zoom `z` of a move from z0
 * to z1: by the distance, so on screen it travels at an even pace whether the camera is a gibson out or a billion
 * (it moves while the camera is far and the move looks small). `u` (0 to 1) stands in when the zoom hardly changes.
 */
export function aimShare(z: number, z0: number, z1: number, u: number): number {
  const a = distanceOf(z0), b = distanceOf(z1)
  if (Math.abs(b - a) < 1e-9 + 0.05 * Math.max(a, b)) return smooth01(u)
  return Math.max(0, Math.min(1, (distanceOf(z) - a) / (b - a)))
}

/** `a` turned `w` of the way to `b` (unit vectors), along the great circle. */
export function slerpDir(a: V3, b: V3, w: number): [number, number, number] {
  const k = Math.max(0, Math.min(1, w))
  const c = Math.max(-1, Math.min(1, dot(a, b)))
  const ang = Math.acos(c)
  if (ang < 1e-6) return norm(a)
  if (Math.PI - ang < 1e-4) {
    // Opposite: round through any perpendicular.
    const p = norm(cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]))
    return k < 0.5 ? slerpDir(a, p, k * 2) : slerpDir(p, b, k * 2 - 1)
  }
  const s = Math.sin(ang)
  const wa = Math.sin((1 - k) * ang) / s, wb = Math.sin(k * ang) / s
  return norm([a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb])
}
