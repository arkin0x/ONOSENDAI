/**
 * codexView.ts - the CODEX's view of cyberspace, shared by its Earth tile and its cube tile (hud/CodexArt.tsx;
 * owner, 2026-12-16: "the codex earth should probably be viewed from 45deg with black sun/z+ in the upper right
 * corner ... you can adjust the cyberspace grid to the same 45deg view so it feels consistent"; and, of a turned
 * globe: "the black sun is in the same location even when the globe is clearly rotated").
 *
 * Axes are cyberspace's own (lib/earthSurface.ts latLonToCsMetres: X to 0 E on the equator, Y to the north pole, Z to
 * 90 E on the equator), so a place on the globe and a point in the cube are drawn the same way. The camera always
 * looks down from the same height above the equator's plane, and north (+Y) is always straight up the tile. What
 * changes from view to view is only where round the north-south axis the camera stands (its azimuth).
 *
 * The default stands where +Z (the black sun) points to the tile's upper right, 45 degrees off the line of sight. A
 * place on the far side of it gets one of AZIMUTH_STEPS fixed azimuths, the one that faces it best; a place too far
 * south to face a camera looking down is seen from as far below instead, north still up. The black sun's mark goes
 * wherever +Z points in the view chosen, so it moves when the globe turns. Cyberspace TV's minimap is not drawn
 * through this: it keeps its own turning view.
 */

import { latLonToCsMetres } from './earthSurface'

export type Vec = readonly [number, number, number]

export interface CodexView {
  /** The camera's azimuth round the north-south axis, in AZIMUTH_STEPS steps from the default's, 0 to 7. */
  step: number
  /** Seen from below the equator's plane (looking up), not above it. North stays up either way. */
  below: boolean
}

export const DEFAULT_VIEW: CodexView = { step: 0, below: false }
export const AZIMUTH_STEPS = 8

const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a: Vec): Vec => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l] }
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/**
 * The default line of sight (into the screen): 45 degrees off +Z, turned round +Z so that north comes out straight
 * up. Its fall below the level (its height, about 35 degrees) is kept by every view; its heading is the default azimuth.
 */
const DEFAULT_INTO: Vec = ((): Vec => {
  const a = Math.atan(Math.SQRT2)
  const h = Math.SQRT1_2
  return norm([-h * Math.cos(a), -h * Math.sin(a), h])
})()
const FALL = -DEFAULT_INTO[1]
const LEVEL = Math.hypot(DEFAULT_INTO[0], DEFAULT_INTO[2])
const HEADING = Math.atan2(DEFAULT_INTO[2], DEFAULT_INTO[0])

interface Basis { right: Vec; up: Vec; into: Vec }
const bases = new Map<string, Basis>()

/** The view's screen axes in cyberspace: right, up (always toward north), and into the screen. */
function basis(v: CodexView): Basis {
  const key = `${v.step}${v.below ? 'u' : 'd'}`
  const had = bases.get(key)
  if (had) return had
  const heading = HEADING + (v.step * 2 * Math.PI) / AZIMUTH_STEPS
  const into: Vec = [LEVEL * Math.cos(heading), v.below ? FALL : -FALL, LEVEL * Math.sin(heading)]
  const y = into[1]
  const up = norm([-y * into[0], 1 - y * into[1], -y * into[2]])
  const b: Basis = { right: cross(up, into), up, into }
  bases.set(key, b)
  return b
}

/** A direction or point in the view: across (right +), up (+), and toward the viewer (+, the front). */
export function viewOf(v: CodexView, p: Vec): { x: number; y: number; toward: number } {
  const b = basis(v)
  return { x: dot(p, b.right), y: dot(p, b.up), toward: -dot(p, b.into) }
}

/** A view's name, for the picture's data-view: its step, then d (from above) or u (from below). */
export function viewName(v: CodexView): string {
  return `${v.step}${v.below ? 'u' : 'd'}`
}

/** A latitude and longitude as a unit vector in cyberspace's axes, through the code's own Earth mapping. */
export function earthUnit(lat: number, lon: number): Vec {
  const m = latLonToCsMetres(lat, lon)
  return norm([m.x, m.y, m.z])
}

/** How far toward the viewer a place must face to count as on the front: clear of the rim, its glow on the disc. */
export const FRONT_MIN = 0.2

/** The views a turned globe may take: the eight azimuths from above, then from below. */
export const GLOBE_VIEWS: readonly CodexView[] = [false, true].flatMap((below) => Array.from({ length: AZIMUTH_STEPS }, (_, step) => ({ step, below })))

/**
 * The view a place on the globe is drawn in. On the front of the default (FRONT_MIN): the default. Otherwise the
 * azimuth from above that faces it best, and only if none faces it (a place far south) the one from below that does;
 * the lowest step wins a tie. Always the same view for the same place.
 */
export function globeViewFor(p: Vec): CodexView {
  if (viewOf(DEFAULT_VIEW, p).toward >= FRONT_MIN) return DEFAULT_VIEW
  const best = (below: boolean): { v: CodexView; t: number } => {
    let out = { v: { step: 0, below }, t: -Infinity }
    for (let step = 0; step < AZIMUTH_STEPS; step++) {
      const v = { step, below }
      const t = viewOf(v, p).toward
      if (t > out.t + 1e-9) out = { v, t }
    }
    return out
  }
  const above = best(false)
  if (above.t >= FRONT_MIN) return above.v
  const under = best(true)
  return under.t > above.t ? under.v : above.v
}
