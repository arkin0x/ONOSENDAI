/**
 * walkEye.ts: where the WALK camera's eye is, in render space.
 *
 * In WALK the camera is inside your avatar, so the avatar has to be drawn
 * exactly where the eye is on every frame, not where the store says you
 * stand: the eye runs ahead of the chain (store/useWalk.ts), and an avatar
 * drawn one ease behind the eye would put the camera in its wall. The rig
 * (Scene.tsx Rig) writes this each frame, before anything else in the scene
 * runs its frame, and the avatar reads it.
 *
 * A module-level mutable vector for the same reason travelOffset is one: it
 * changes every frame, and nothing should re-render because of it.
 */

import { Quaternion, Vector3 } from 'three'
import type { AxisName, ViewAxes } from './space'

/**
 * The walker's point in render cells: the predicted head the walk is easing
 * toward, where the avatar is drawn. The camera itself sits at the avatar's
 * eye, above or about this point (scene/walkEyeRig.ts).
 */
export const walkEye = new Vector3()

/**
 * The body's turn in WALK, render space: the camera's heading about up only
 * (lib/avatarEye.ts yawOnly), so the avatar turns left and right with you and
 * does not tip when you look up or down. Written once a frame by the rig.
 */
export const walkBody = new Quaternion()

/**
 * A fall in WALK (store/useWalk.ts), as the rig draws it: while `active`,
 * the eye is `offset` gibsons up from the cursor (negative below it), along
 * walkFallUp, and follows that height exactly instead of easing to it.
 * Written once a frame by the fall (tickFall), read once a frame by the rig:
 * two numbers, so a fall allocates nothing per frame.
 */
export const walkFall = { active: false, offset: 0 }

/**
 * The WALK body in contact with a moving object (store/useWalk.ts, the
 * ride): while `active`, the walker is drawn `x`, `y`, `z` gibsons (by
 * cyberspace axis) from the middle of the cursor's gibson, where the body
 * really is, and the rig follows it exactly every frame, never easing: a
 * lift lowers you as smoothly as it lowers itself. Written once a frame by
 * tickRide, read once a frame by the rig. `took` is set when contact began
 * with the body where fluid WALK drew the walker (its smooth position taken
 * into the body), for fluid WALK to let its own go (store/walkFluid.ts).
 */
export const walkRide = { active: false, x: 0, y: 0, z: 0, took: false }

/**
 * Fluid WALK (store/walkFluid.ts): the eye is `x`, `y`, `z` steps (2^zoom
 * gibsons) from the cursor's middle, by cyberspace axis, while `active`.
 * While `exact` (fluid WALK running) the rig follows it exactly every frame,
 * never easing and never snapping to the grid; after it (leaving WALK, the
 * switch turned off) the offset fades to nothing, the glide onto the
 * anchor. Written once a frame by tickFluid, read once a frame by the rig.
 */
export const walkGlide = { active: false, exact: false, x: 0, y: 0, z: 0 }

/**
 * Fluid WALK's smooth position from the anchor's middle, in steps (store/walkFluid.ts writeEye): walkGlide without the eye's glide onto a
 * moved anchor. Where the walker is for contact with a moving object (store/useWalk.ts drawnOffset): the glide is the eye catching up, never
 * where the body is.
 */
export const walkFrac = { x: 0, y: 0, z: 0 }

/**
 * Fluid WALK's rise onto a riser (store/walkFluid.ts groundFluid): the
 * drawn feet are stood on a stair's top the frame they pass over its edge,
 * and the camera trails them by `offset` gibsons (zero or negative) along
 * `up`, which fades over GLIDE_TAU_S. The rig (Scene.tsx) lowers the camera
 * by it, never nearer the feet's height than the near plane's room, so a
 * stair is climbed smoothly and never looked at from inside. The avatar is
 * drawn on the step itself.
 *
 * `well`: on a gravity well's curved surface (`?wellbuild=1`, a build's
 * layer stepped up onto: store/walkFluid.ts wellRise), the trail is along
 * `well.up` instead, a unit vector in cyberspace axes (the step's own up, out
 * from the core's centre), while `well.on`; `up` is then not used.
 */
export const walkRise: { offset: number; up: { axis: AxisName; dir: 1 | -1 }; well: { on: boolean; up: [number, number, number] } } = { offset: 0, up: { axis: 'y', dir: 1 }, well: { on: false, up: [0, 1, 0] } }

/**
 * Which way a fall's up is (walkFall): cyberspace `axis` in direction `dir`,
 * against the fall's gravity (lib/walkDown.ts), +Y unless the view is
 * turned. Written when a fall begins or the view turns its gravity.
 */
export const walkFallUp: { axis: AxisName; dir: 1 | -1 } = { axis: 'y', dir: 1 }

/**
 * Which way the WALK camera looks, in cyberspace axes (lib/walkSlide.ts
 * walkHeading reads it for a forward or backward press): `forward` is where
 * it looks and `right` its right, unit vectors. Written once a frame by the
 * scene (Scene.tsx ScreenAxes) while walking; `valid` is false until then and
 * outside WALK, and a press then steps along the screen's axes as it always
 * has. Plain numbers, so a frame allocates nothing.
 */
export const walkFacing = { valid: false, forward: { x: 0, y: 0, z: -1 }, right: { x: 1, y: 0, z: 0 } }

/**
 * Where the WALK camera's eye is from the walker's point as drawn (the
 * avatar's origin, on its feet), in cyberspace gibsons: the avatar's eye
 * (lib/avatarEye.ts walkEyeLocal) turned with the body, before any wall
 * pulls it back. Written once a frame by the rig (scene/walkEyeRig.ts) while
 * walking, `valid` false otherwise. Fluid WALK reads it so the eye, when it
 * is ahead of the avatar's centre line, is what meets a wall in front
 * (store/walkFluid.ts eyeLimit; arkinox, 2026-12-11). Plain numbers, so a
 * frame allocates nothing.
 */
export const walkEyeLead = { valid: false, x: 0, y: 0, z: 0 }

/** `v`, in the scene's local frame (whose x, y, z are `local`'s right, up and out), as cyberspace axes, into `out` and scaled by `k`. */
function toCyberspace(v: { x: number; y: number; z: number }, local: ViewAxes, k: number, out: { x: number; y: number; z: number }): void {
  const c = [v.x, v.y, v.z]
  const slots = [local.right, local.up, local.out]
  for (let i = 0; i < 3; i++) out[slots[i].axis] = slots[i].dir * c[i] * k
}

/**
 * Set walkFacing from the camera's right and out (its +Z, toward the viewer)
 * in the scene's local frame `local`: the camera looks along -out.
 */
export function setWalkFacing(right: { x: number; y: number; z: number }, out: { x: number; y: number; z: number }, local: ViewAxes): void {
  toCyberspace(out, local, -1, walkFacing.forward)
  toCyberspace(right, local, 1, walkFacing.right)
  walkFacing.valid = true
}
