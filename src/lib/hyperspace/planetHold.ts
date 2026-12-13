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
 * Now the camera keeps its angle and its distance from the planet's centre, and the orbit comes in instead: the camera
 * stands where the line from the picked point back along the angle it looked from meets the sphere it was on, so the
 * planet stays the size it was and the pick is framed nearer (14 cells for a block facing the eye, 23 on the limb).
 * Never farther than the orbit it had (a point turned away from the eye keeps the orbit), and never nearer than
 * `min` (the orbit's own least, two cells: a block one cell across is never passed). Pure numbers, no three.js.
 */

export type Vec3 = readonly [number, number, number]

/**
 * The orbit distance to ease to after a pick on a planet: how far from `target` along `dir` (the camera's side of
 * it, any length) the camera is `cameraToCentre` from `centre`, held to [`min`, `orbit`]; `orbit` when that line
 * never comes so near the centre.
 */
export function planetHoldDistance(target: Vec3, dir: Vec3, centre: Vec3, cameraToCentre: number, orbit: number, min: number): number {
  const n = Math.hypot(dir[0], dir[1], dir[2])
  if (!(n > 0) || !(cameraToCentre > 0) || !(orbit > 0)) return orbit
  const u = [dir[0] / n, dir[1] / n, dir[2] / n]
  const w = [target[0] - centre[0], target[1] - centre[1], target[2] - centre[2]]
  // |w + s u| = D: s^2 + 2 b s + (|w|^2 - D^2) = 0, the far root (the camera's side).
  const b = w[0] * u[0] + w[1] * u[1] + w[2] * u[2]
  const c = w[0] * w[0] + w[1] * w[1] + w[2] * w[2] - cameraToCentre * cameraToCentre
  const disc = b * b - c
  if (!(disc >= 0)) return orbit
  const s = -b + Math.sqrt(disc)
  if (!(s > 0)) return orbit
  return Math.min(orbit, Math.max(min, s))
}

/** One frame of the orbit easing from `current` to `to` over `dt` seconds with time constant `tau`, never past `to`. Pure. */
export function easeOrbitTo(current: number, to: number, dt: number, tau: number): number {
  const k = 1 - Math.exp(-Math.max(0, dt) / Math.max(1e-6, tau))
  return current + (to - current) * k
}
