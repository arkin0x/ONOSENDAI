/**
 * codexView.ts - the CODEX's one view of cyberspace, shared by its Earth tile and its cube tile (hud/CodexArt.tsx;
 * owner, 2026-12-16: "the codex earth should probably be viewed from 45deg with black sun/z+ in the upper right
 * corner ... you can adjust the cyberspace grid to the same 45deg view so it feels consistent").
 *
 * The camera looks 45 degrees off the +Z axis, so +Z (where the black sun is) points to the tile's upper right, on
 * the diagonal. Of the ways round +Z that do that, the default is the one that keeps +Y (north, the cube's top)
 * straight up the tile. Axes are cyberspace's own (lib/earthSurface.ts latLonToCsMetres: X to 0 E on the equator,
 * Y to the north pole, Z to 90 E on the equator), so a place on the globe and a point in the cube are drawn the same
 * way. Cyberspace TV's minimap is not drawn through this: it keeps its own head-on, turning view.
 *
 * A view is the default turned about +Z in quarter turns, the sun behind the globe (sunFront false) or in front of
 * it (true). Either way +Z stays on the upper right diagonal, so the sun mark never moves.
 */

import { latLonToCsMetres } from './earthSurface'

export type Vec = readonly [number, number, number]

export interface CodexView {
  /** Quarter turns about +Z from the default, 0 to 3. */
  turn: 0 | 1 | 2 | 3
  /** The sun (+Z) on the viewer's side of the globe, not behind it. */
  sunFront: boolean
}

export const DEFAULT_VIEW: CodexView = { turn: 0, sunFront: false }

/** The default's way round +Z: the angle that puts +Y straight up the tile (the magic angle, atan of root 2). */
const UPRIGHT = Math.atan(Math.SQRT2)

const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a: Vec): Vec => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l] }
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

interface Basis { right: Vec; up: Vec; into: Vec }
const bases = new Map<string, Basis>()

/** The view's screen axes in cyberspace: right, up, and into the screen (away from the viewer). */
function basis(v: CodexView): Basis {
  const key = `${v.turn}${v.sunFront ? 'f' : 'b'}`
  const had = bases.get(key)
  if (had) return had
  const a = UPRIGHT + (v.turn * Math.PI) / 2
  const h = Math.SQRT1_2
  const into = norm([-h * Math.cos(a), -h * Math.sin(a), v.sunFront ? -h : h])
  const zOn = into[2]
  const diag = norm([-zOn * into[0], -zOn * into[1], 1 - zOn * into[2]])
  const across = cross(into, diag)
  const b: Basis = {
    right: [h * (diag[0] - across[0]), h * (diag[1] - across[1]), h * (diag[2] - across[2])],
    up: [h * (diag[0] + across[0]), h * (diag[1] + across[1]), h * (diag[2] + across[2])],
    into,
  }
  bases.set(key, b)
  return b
}

/** A direction or point in the view: across (right +), up (+), and toward the viewer (+, the front). */
export function viewOf(v: CodexView, p: Vec): { x: number; y: number; toward: number } {
  const b = basis(v)
  return { x: dot(p, b.right), y: dot(p, b.up), toward: -dot(p, b.into) }
}

/** A latitude and longitude as a unit vector in cyberspace's axes, through the code's own Earth mapping. */
export function earthUnit(lat: number, lon: number): Vec {
  const m = latLonToCsMetres(lat, lon)
  return norm([m.x, m.y, m.z])
}

/** How far toward the viewer a place must face to count as on the front: clear of the rim, its glow on the disc. */
export const FRONT_MIN = 0.2

/** Every view: the sun behind, then in front, each in four quarter turns. */
const ALL_VIEWS: readonly CodexView[] = [false, true].flatMap((sunFront) => ([0, 1, 2, 3] as const).map((turn) => ({ turn, sunFront })))

/**
 * The views tried for a place on the globe, in order: the default, then the other seven with north most nearly up
 * first (the sun behind before the sun in front where they tie), so a turned globe stays as upright as it can.
 */
export const GLOBE_VIEWS: readonly CodexView[] = [
  DEFAULT_VIEW,
  ...ALL_VIEWS
    .filter((v) => v.turn !== DEFAULT_VIEW.turn || v.sunFront !== DEFAULT_VIEW.sunFront)
    .map((v) => ({ v, up: Math.round(viewOf(v, [0, 1, 0]).y * 1e6) }))
    .sort((a, b) => b.up - a.up || Number(a.v.sunFront) - Number(b.v.sunFront) || a.v.turn - b.v.turn)
    .map(({ v }) => v),
]

/**
 * The view a place on the globe is drawn in: the first of GLOBE_VIEWS that has it on the front (FRONT_MIN). A place
 * on the near side keeps the default; one on the far side gets the most upright view that brings it round, which
 * may put the sun in front of the globe (a place within 45 degrees of +Z is never brought round with the sun behind).
 * +Z, the sun, stays on the upper right in every view, and the equator, a great circle, always has a front half.
 * Always the same view for the same place.
 */
export function globeViewFor(p: Vec): CodexView {
  let best = DEFAULT_VIEW
  let most = -Infinity
  for (const v of GLOBE_VIEWS) {
    const t = viewOf(v, p).toward
    if (t >= FRONT_MIN) return v
    if (t > most) { most = t; best = v }
  }
  return best
}
