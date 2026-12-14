/**
 * planetHold.ts - a block or a place picked on Earth never backs the camera away from the planet (owner, 2026-12-13:
 * "tapping on 3D compass > Earth > a block, it will zoom way out when tapped. it zooms out too far. it shouldnt zoom
 * out, if anything it should zoom in a bit").
 *
 * A pick at the zoom you are at moves the view's centre and keeps the orbit (scene/Scene.tsx, its focus-glide): the
 * camera moved with the centre by the same step, its angle and distance kept. From EARTH (the planet's centre, 2^52,
 * the camera 26 cells off) the centre comes forward to the crust, about 12 cells toward the eye, so the camera went
 * 12 cells back with it: 38 cells from the planet's centre, the globe two thirds the size on screen. That was the zoom
 * out.
 *
 * Now the camera keeps its angle and its distance from the planet's centre, and the orbit changes instead: the camera
 * stands where the line from the picked point back along the angle it looked from meets the sphere it was on, so the
 * planet stays the size it was. A block facing the eye is framed nearer (14 cells from EARTH's 26 for one facing the
 * eye, 23 on the limb); a block on the far side frames from as far out as the camera is from the centre, never from
 * inside the planet. The distance kept is the camera's, not the orbit's: a pick after a pick never shortens it further
 * (review of #1275: the orbit held at 14 carried a far-side pick to 3 cells from the centre, inside Earth). Held to
 * [`min`, `max`], the orbit's own limits (two cells: a block one cell across is never passed). Pure numbers, no three.js.
 */

export type Vec3 = readonly [number, number, number]

/** How far outside the planet's radius the camera is always kept, as a share of the radius. */
export const PLANET_CLEARANCE = 1.05

/** The far root s of |w + s u| = d (u a unit vector), or NaN when the line never comes so near. Pure. */
function farRoot(w: Vec3, u: Vec3, d: number): number {
  const b = w[0] * u[0] + w[1] * u[1] + w[2] * u[2]
  const c = w[0] * w[0] + w[1] * w[1] + w[2] * w[2] - d * d
  const disc = b * b - c
  return disc >= 0 ? -b + Math.sqrt(disc) : NaN
}

/**
 * The orbit distance to ease to after a pick on a planet: how far from `target` along `dir` (the camera's side of
 * it, any length) the camera is `cameraToCentre` from `centre` (never less than `radius` times PLANET_CLEARANCE), held
 * to [`min`, `max`]; null when there is no such point on the camera's side (no hold: the orbit stays as it is).
 */
export function planetHoldDistance(target: Vec3, dir: Vec3, centre: Vec3, cameraToCentre: number, radius: number, min: number, max: number): number | null {
  const n = Math.hypot(dir[0], dir[1], dir[2])
  if (!(n > 0) || !(cameraToCentre > 0) || !(radius >= 0) || !(max >= min)) return null
  const u: Vec3 = [dir[0] / n, dir[1] / n, dir[2] / n]
  const w: Vec3 = [target[0] - centre[0], target[1] - centre[1], target[2] - centre[2]]
  const s = farRoot(w, u, Math.max(cameraToCentre, radius * PLANET_CLEARANCE))
  if (!(s > 0)) return null
  return Math.min(max, Math.max(min, s))
}

/**
 * The orbit distance that frames a planet from its centre: `standard` (EARTH's 26 cells), never inside the planet
 * (`radius` times PLANET_CLEARANCE), held to [`min`, `max`]. Pure.
 */
export function planetFrameDistance(standard: number, radius: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, standard, radius * PLANET_CLEARANCE))
}

/** One frame of the orbit easing from `current` to `to` over `dt` seconds with time constant `tau`, never past `to`. Pure. */
export function easeOrbitTo(current: number, to: number, dt: number, tau: number): number {
  const k = 1 - Math.exp(-Math.max(0, dt) / Math.max(1e-6, tau))
  return current + (to - current) * k
}
