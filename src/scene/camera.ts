/**
 * camera.ts: the scene camera's fixed optics, shared by the Canvas that
 * creates the camera and by anything that reasons about what it can show.
 */

/** The field of view the Canvas is created with, and what the sphere is framed against. */
export const FOV = 55

/**
 * The near clipping plane, in render cells: nothing closer to the camera than
 * this is drawn, which bounds how large anything can ever appear.
 */
export const CAMERA_NEAR = 0.05

/**
 * The far clipping plane, in render cells. The fog is black well inside it
 * (fog.ts FOG_FAR_MAX): 496 at HOP's and VIEW's 96-cell limit, 4640 at
 * BUILD's farthest pull-back (buildZoom.ts).
 */
export const CAMERA_FAR = 6000

/**
 * The orbit's closest approach outside WALK, in render cells (OrbitControls'
 * minDistance in Scene.tsx). Also how far ahead of the camera VIEW's flight
 * brings the view's centre, and so the cursor, when it stops (ViewFly.ts):
 * any nearer and the controls would push the camera back out to this.
 */
export const ORBIT_MIN_DISTANCE = 2

/**
 * How far the camera is onto WALK's eye: 0 out of WALK, 1 in it, glided
 * between with the camera (Scene.tsx eyeMix, written each frame it moves).
 * Read by what must follow the glide rather than the walking flag, which
 * flips in one frame (the nebulas' near range, nebulaDraw.ts).
 */
export const walkEyeMix = { value: 0 }

/**
 * The orbit's farthest pull-back outside BUILD, in render cells (OrbitControls'
 * maxDistance in Scene.tsx): HOP, VIEW, spectating and TV's shots. BUILD goes
 * further at fine zooms (buildZoom.ts orbitMaxDistance).
 */
export const ORBIT_MAX_DISTANCE = 96

/**
 * The narrowest vertical angle the main view's camera is ever given, degrees
 * (the Settings slider for a screen taller than wide, store/portraitFov.ts).
 * The far cull's worst case is worked out at this angle (TapTarget
 * farCullDoublings): at 35 it still gives the same 22 doublings that 55 does,
 * so no lens setting can show a shard the cull has dropped.
 */
export const FOV_VERTICAL_MIN = 35

/**
 * The widest vertical angle the main view's camera is ever given, degrees:
 * well short of 180, where the picture would turn inside out.
 */
export const FOV_VERTICAL_MAX = 120

const RAD = Math.PI / 360

/**
 * The angle across, degrees, of a camera whose vertical angle is `vertical`
 * on a screen of `aspect` (width over height).
 */
export function acrossFov(vertical: number, aspect: number): number {
  return (Math.atan(Math.tan(vertical * RAD) * aspect) * 360) / Math.PI
}

/**
 * The vertical angle, degrees, that gives `across` degrees across on a screen
 * of `aspect` (width over height), kept between FOV_VERTICAL_MIN and
 * FOV_VERTICAL_MAX.
 */
export function verticalFov(across: number, aspect: number): number {
  if (!(aspect > 0) || !(across > 0)) return FOV
  const v = (Math.atan(Math.tan(across * RAD) / aspect) * 360) / Math.PI
  return Math.min(FOV_VERTICAL_MAX, Math.max(FOV_VERTICAL_MIN, v))
}
