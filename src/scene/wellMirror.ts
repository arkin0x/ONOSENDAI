/**
 * wellMirror.ts - a gravity well's live reflection (owner, 2026-12-18: "reflecting your avatar would be super fun, maybe
 * make it low res like the portals").
 *
 * As a portal's window does (scene/PortalMirrors.tsx), the scene is drawn again, small and every few frames, into a
 * render target: here from a camera at the well's centre looking back at your camera, so what stands in front of the
 * well (your avatar first) is what its silver shows. The core's shader (scene/GravityWells.tsx) turns each pixel's
 * reflected ray into that camera's view and lays what it finds over the baked silver sky (scene/silverEnv.ts); rays the
 * view does not cover keep the baked sky alone.
 *
 * The budget, for the grant review's freeze (performance first):
 *
 * | Rule | Value |
 * |---|---|
 * | how many wells reflect | one: the one that covers the most of the screen, on screen, the camera outside its core |
 * | near enough | its core at least MIN_PX across on screen (radius in CSS pixels); fully reflecting from FULL_PX |
 * | the target | SIZE square (SIZE_TOUCH on a touch screen), made once, linear, no mipmaps, no depth beyond its own |
 * | how often | every EVERY-th frame; the last view is kept between |
 * | no well near or on screen | nothing drawn, nothing worked out past the pick |
 *
 * Every frame reads the camera and writes numbers in place: nothing allocated in a frame. wellMirrorStats counts the
 * views drawn and the time spent drawing them, for the probe (the perf numbers in #1345).
 */

import { Frustum, Matrix4, PerspectiveCamera, Sphere, Vector3, WebGLRenderTarget, type Camera, type Object3D, type Scene, type ShaderMaterial, type WebGLRenderer } from 'three'
import { ownOnly } from './portalRegistry'
import { withEverySeam } from '../terrain/terrainMaterial'

export const WELL_MIRROR = {
  size: 128,
  sizeTouch: 96,
  every: 4,
  /** The core's radius on screen, CSS pixels, below which nothing is reflected, and from which it is fully. */
  minPx: 28,
  fullPx: 56,
  /** The reflection camera's field of view, degrees: wide, so most of the side facing you shows it. */
  fov: 130,
} as const

/** One well as the mirror weighs it: written by its look each frame (scene/GravityWells.tsx WellLook). */
export interface MirrorWell {
  /** Its group, hidden while a view is drawn (a well never shows in its own silver, nor in another's). */
  group: Object3D | null
  /** Its centre in the scene and its core's radius there, this frame. */
  centre: Vector3
  rc: number
  /** Drawn this frame (seen from here, faded in). */
  shown: boolean
  /** Its core's material: uReflOn, uRefl, uReflVP. */
  mat: ShaderMaterial
}

const wells: MirrorWell[] = []

/** A well's look joins the mirror's list while it is mounted; the return takes it off. */
export function registerMirrorWell(w: MirrorWell): () => void {
  wells.push(w)
  return () => {
    const i = wells.indexOf(w)
    if (i >= 0) wells.splice(i, 1)
    w.mat.uniforms.uReflOn.value = 0
  }
}

/** Views drawn and the milliseconds spent drawing them, since the page loaded (the probe reads and resets them). */
export const wellMirrorStats = { views: 0, ms: 0, picked: 0 }

/** Off for a probe's comparison (the frame cost with and without). */
export const wellMirrorSwitch = { on: true }

/**
 * How strongly a well of core radius `rc` at distance `d` reflects, for a camera of vertical field `fovDeg` on a
 * viewport `heightPx` CSS pixels tall: 0 below MIN_PX across on screen or with the camera at or inside its core, 1 from
 * FULL_PX. Its radius on screen in CSS pixels is (rc / d) / tan(fov / 2) * height / 2 (a sphere's apparent size).
 */
export function mirrorWeight(rc: number, d: number, fovDeg: number, heightPx: number): number {
  if (!(d > rc * 1.05) || !(rc > 0)) return 0
  const px = (rc / Math.sqrt(d * d - rc * rc)) / Math.tan((fovDeg * Math.PI) / 360) * heightPx / 2
  if (px <= WELL_MIRROR.minPx) return 0
  if (px >= WELL_MIRROR.fullPx) return 1
  return (px - WELL_MIRROR.minPx) / (WELL_MIRROR.fullPx - WELL_MIRROR.minPx)
}

/** The live view's parts, made once per scene (WellMirror in scene/GravityWells.tsx). */
export interface MirrorKit {
  target: WebGLRenderTarget
  cam: PerspectiveCamera
  frustum: Frustum
  m: Matrix4
  sphere: Sphere
  hidden: boolean[]
  own: boolean[]
  frame: number
  /** The well whose view the target holds, or null. */
  last: MirrorWell | null
}

export function makeMirrorKit(touch: boolean): MirrorKit {
  const size = touch ? WELL_MIRROR.sizeTouch : WELL_MIRROR.size
  const target = new WebGLRenderTarget(size, size, { depthBuffer: true })
  target.texture.generateMipmaps = false
  const cam = new PerspectiveCamera(WELL_MIRROR.fov, 1, 0.01, 1000)
  return { target, cam, frustum: new Frustum(), m: new Matrix4(), sphere: new Sphere(), hidden: [], own: [], frame: 0, last: null }
}

/**
 * One frame of the mirror: the well to reflect picked, its weight set and every other well's cleared, and every EVERY-th
 * frame its view drawn. Nothing drawn, and only the pick worked out, when no well is near and on screen.
 */
export function mirrorFrame(kit: MirrorKit, gl: WebGLRenderer, scene: Scene, camera: Camera, heightPx: number): void {
  if (wells.length === 0) return
  const cam = camera as PerspectiveCamera
  kit.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
  kit.frustum.setFromProjectionMatrix(kit.m)
  let best: MirrorWell | null = null
  let most = 0
  for (let i = 0; i < wells.length; i++) {
    const w = wells[i]
    if (!w.shown || !wellMirrorSwitch.on) continue
    kit.sphere.center.copy(w.centre)
    kit.sphere.radius = w.rc
    if (!kit.frustum.intersectsSphere(kit.sphere)) continue
    const weight = mirrorWeight(w.rc, cam.position.distanceTo(w.centre), cam.fov ?? 60, heightPx)
    if (weight > most) { most = weight; best = w }
  }
  for (let i = 0; i < wells.length; i++) {
    const u = wells[i].mat.uniforms
    u.uReflOn.value = wells[i] === best && kit.last === best ? most : 0
  }
  if (!best) { kit.last = null; return }
  kit.frame++
  // A new well's first view is drawn at once; then every EVERY-th frame.
  if (kit.last === best && kit.frame % WELL_MIRROR.every !== 0) return
  const t0 = performance.now()
  const v = kit.cam
  v.position.copy(best.centre)
  v.lookAt(cam.position)
  v.near = Math.max(1e-4, best.rc * 0.98)
  v.far = cam.far
  v.updateProjectionMatrix()
  v.updateMatrixWorld()
  // Drawn without any well (none shows in a silver), nor what is drawn for you alone (portalRegistry ownOnly).
  kit.hidden.length = 0
  for (let i = 0; i < wells.length; i++) { const g = wells[i].group; kit.hidden.push(!!g && g.visible); if (g) g.visible = false }
  kit.own.length = 0
  for (let i = 0; i < ownOnly.length; i++) { kit.own.push(ownOnly[i].visible); ownOnly[i].visible = false }
  const was = gl.getRenderTarget()
  try {
    gl.setRenderTarget(kit.target)
    gl.clear()
    withEverySeam(() => gl.render(scene, v))
  } finally {
    gl.setRenderTarget(was)
    for (let i = 0; i < wells.length; i++) { const g = wells[i].group; if (g) g.visible = kit.hidden[i] }
    for (let i = 0; i < kit.own.length && i < ownOnly.length; i++) ownOnly[i].visible = kit.own[i]
  }
  const u = best.mat.uniforms
  ;(u.uReflVP.value as Matrix4).multiplyMatrices(v.projectionMatrix, v.matrixWorldInverse)
  u.uRefl.value = kit.target.texture
  u.uReflOn.value = most
  kit.last = best
  wellMirrorStats.views++
  wellMirrorStats.picked = wells.indexOf(best)
  wellMirrorStats.ms += performance.now() - t0
}

/** For tests: the wells listed now. */
export function mirrorWellsForTest(): readonly MirrorWell[] {
  return wells
}

/** A scratch vector for callers that need one (none allocated in a frame). */
export const MIRROR_SCRATCH = new Vector3()
