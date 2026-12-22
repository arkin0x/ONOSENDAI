/**
 * wellMirror.ts - a gravity well's live reflection (owner, 2026-12-18: "reflecting your avatar would be super fun, maybe
 * make it low res like the portals"; 2026-12-20: "why doesnt my avatar show up in the gravity well reflection? And why
 * is the reflection centered in the well and not covering the whole thing?").
 *
 * A mirror ball shows everything round it: its middle the way back to you, its rim the way on past it. So the scene is
 * drawn from the well's centre all the way round, small, into the six faces of a cube (a CubeCamera's own cameras), and
 * the core's shader (scene/GravityWells.tsx) looks each pixel's reflected ray up in it. One face at a time, never two in
 * a frame: the well stands still and so does the world round it, so a face drawn a while ago is still right, and only
 * what moves near it needs drawing often. That is you, so every other turn goes to the faces you are in (yourFaces),
 * and the rest take the turns between.
 *
 * In WALK the camera is inside you and your body is drawn for that eye alone (scene/Avatar.tsx: its backs cut away, and
 * the plain marker not drawn at all). A view is drawn from outside you, so while one is drawn that body is hidden and
 * your whole avatar is shown in its place (showOnlyInMirror).
 *
 * The budget:
 *
 * | Rule | Value |
 * |---|---|
 * | how many wells reflect | one: the one that covers the most of the screen, on screen, the camera outside its core. It keeps the mirror until another is CLEARLY larger, or it has been out of view for KEEP_MS with another in it, so two alike never trade as you turn |
 * | near enough | its core at least MIN_PX across on screen (radius in CSS pixels); fully reflecting from FULL_PX |
 * | the target | six faces, SIZE square (SIZE_TOUCH on a touch screen), made once, linear, no mipmaps |
 * | how often | one face every EVERY-th frame; the others are kept |
 * | a well newly picked | plain silver while its six faces are drawn, at the same pace, then faded in over FADE_MS; one it takes the mirror from fades out first |
 * | the same well back in view | shown at once with the faces it had, drawn again as their turns come |
 * | no well near or on screen | nothing drawn, nothing worked out past the pick |
 *
 * Every frame reads the camera and writes numbers in place: nothing allocated in a frame. wellMirrorStats counts the
 * faces drawn and the time spent drawing them, for the probe (the perf numbers in #1345).
 */

import { CubeCamera, Frustum, Matrix4, Sphere, Vector3, WebGLCoordinateSystem, WebGLCubeRenderTarget, type Camera, type Object3D, type PerspectiveCamera, type Scene, type ShaderMaterial, type WebGLRenderer } from 'three'
import { ownOnly } from './portalRegistry'
import { withEverySeam } from '../terrain/terrainMaterial'
import { discView } from './pointDisc'

export const WELL_MIRROR = {
  size: 128,
  sizeTouch: 96,
  every: 4,
  /** The core's radius on screen, CSS pixels, below which nothing is reflected, and from which it is fully. */
  minPx: 28,
  fullPx: 56,
  /** How many times larger on screen another well must be to take the mirror. */
  clearly: 1.25,
  /** How long a well out of view keeps the mirror from one in view, ms, and how long a reflection takes to fade in or out. */
  keepMs: 2000,
  fadeMs: 350,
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
  /** Its core's material: uReflOn, uRefl, uReflD. */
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

/** Your whole avatar, never drawn but in a mirror's view, and what is drawn of you for the eye inside you, never drawn there. */
const inMirror: Object3D[] = []
const outOfMirror: Object3D[] = []

function join(list: Object3D[], o: Object3D): () => void {
  list.push(o)
  return () => { const i = list.indexOf(o); if (i >= 0) list.splice(i, 1) }
}
/** Draw an object in the wells' reflections alone: it stays invisible otherwise. The return takes it off. */
export function showOnlyInMirror(o: Object3D): () => void {
  o.visible = false
  return join(inMirror, o)
}
/** Leave an object out of the wells' reflections. The return lets it in again. */
export function keepOutOfMirror(o: Object3D): () => void {
  return join(outOfMirror, o)
}

/** Off for a probe's comparison (the frame cost with and without). */
export const wellMirrorSwitch = { on: true }

/**
 * How strongly a well of core radius `rc` at distance `d` reflects, for a camera of vertical field `fovDeg` on a
 * viewport `heightPx` CSS pixels tall: 0 below MIN_PX across on screen or with the camera at or inside its core, 1 from
 * FULL_PX. Its radius on screen in CSS pixels is (rc / d) / tan(fov / 2) * height / 2 (a sphere's apparent size).
 */
export function mirrorWeight(rc: number, d: number, fovDeg: number, heightPx: number): number {
  return weightOf(radiusPx(rc, d, fovDeg, heightPx))
}

/** A core's radius on screen, in the pixels `heightPx` is given in, as if looked at; 0 with the camera at or inside it. */
export function radiusPx(rc: number, d: number, fovDeg: number, heightPx: number): number {
  if (!(d > rc) || !(rc > 0)) return 0
  return (rc / Math.sqrt(d * d - rc * rc)) / Math.tan((fovDeg * Math.PI) / 360) * heightPx / 2
}
function weightOf(px: number): number {
  if (px <= WELL_MIRROR.minPx) return 0
  if (px >= WELL_MIRROR.fullPx) return 1
  return (px - WELL_MIRROR.minPx) / (WELL_MIRROR.fullPx - WELL_MIRROR.minPx)
}

/** The live view's parts, made once per scene (WellMirror in scene/GravityWells.tsx). */
export interface MirrorKit {
  target: WebGLCubeRenderTarget
  cube: CubeCamera
  frustum: Frustum
  m: Matrix4
  sphere: Sphere
  /** What was visible before a face was drawn: the wells' groups, what is drawn for you alone, your first person body. */
  hidden: boolean[]
  own: boolean[]
  body: boolean[]
  /** The way from the well to you, by the cube's axes. */
  to: Vector3
  frame: number
  turn: number
  /** The faces drawn since this well was picked, one bit each: shown once all six are. */
  drawn: number
  /** The well the target holds, or null: kept while it is out of view. */
  last: MirrorWell | null
  /** How far its reflection is faded in, 0 to 1; when it was last in view, and the last frame's time, ms. */
  show: number
  seenAt: number
  at: number
}

export function makeMirrorKit(touch: boolean): MirrorKit {
  const target = new WebGLCubeRenderTarget(touch ? WELL_MIRROR.sizeTouch : WELL_MIRROR.size)
  target.texture.generateMipmaps = false
  const cube = new CubeCamera(0.01, 1000, target)
  // WebGL's six faces, once: the renderer never changes its coordinates.
  cube.coordinateSystem = WebGLCoordinateSystem
  cube.updateCoordinateSystem()
  // three draws each face with a field of view of -90 degrees, which turns the picture half round, as a cube's faces are
  // stored. What sizes itself by the projection (the glow halos, the points: glowHalos.ts, pointDisc.ts) then gets a
  // size below nothing. The same picture with the field the right way: the camera itself half round.
  for (const child of cube.children) {
    const v = child as PerspectiveCamera
    const way = v.getWorldDirection(new Vector3())
    v.fov = 90
    v.up.negate()
    v.lookAt(way)
    v.updateProjectionMatrix()
  }
  return { target, cube, frustum: new Frustum(), m: new Matrix4(), sphere: new Sphere(), hidden: [], own: [], body: [], to: new Vector3(), frame: 0, turn: 0, drawn: 0, last: null, show: 0, seenAt: -Infinity, at: NaN }
}

const ALL_FACES = 0b111111
/** You are taken to be in every face whose side comes within this of the way to you: a share of the longest part of that way (1 is the edge between two faces). */
const NEAR_FACE = 0.6

/** The faces you are in, one bit each (+x, -x, +y, -y, +z, -z, the cube's own order), for the way `to` you from the well: the one you are most in, and any other you reach into. */
export function yourFaces(to: Readonly<Vector3>): number {
  const ax = Math.abs(to.x), ay = Math.abs(to.y), az = Math.abs(to.z)
  const most = Math.max(ax, ay, az)
  if (!(most > 0)) return ALL_FACES
  let faces = 0
  if (ax >= NEAR_FACE * most) faces |= to.x > 0 ? 1 : 2
  if (ay >= NEAR_FACE * most) faces |= to.y > 0 ? 4 : 8
  if (az >= NEAR_FACE * most) faces |= to.z > 0 ? 16 : 32
  return faces
}

/** The `n`-th face of those in the bits `faces`, going round. */
function faceAt(faces: number, n: number): number {
  let count = 0
  for (let f = 0; f < 6; f++) if (faces & (1 << f)) count++
  let k = n % count
  for (let f = 0; f < 6; f++) if (faces & (1 << f) && k-- === 0) return f
  return 0
}

/**
 * The face to draw: the first not drawn yet, else on every other turn one of yours (yourFaces), and between them one of
 * the rest.
 */
export function nextFace(drawn: number, yours: number, turn: number): number {
  if (drawn !== ALL_FACES) return faceAt(ALL_FACES & ~drawn, 0)
  const rest = ALL_FACES & ~yours
  return faceAt(turn % 2 === 0 || rest === 0 ? yours : rest, turn >> 1)
}

function hide(list: readonly Object3D[], was: boolean[]): void {
  was.length = 0
  for (let i = 0; i < list.length; i++) { was.push(list[i].visible); list[i].visible = false }
}
function putBack(list: readonly Object3D[], was: readonly boolean[]): void {
  for (let i = 0; i < was.length && i < list.length; i++) list[i].visible = was[i]
}

/** The well that should have the mirror now: the one that has it, unless another in view is clearly larger or it has been out of view too long. */
function pick(kit: MirrorKit, cam: PerspectiveCamera, heightPx: number, now: number): MirrorWell | null {
  let best: MirrorWell | null = null
  let most = 0
  let held = 0
  for (let i = 0; i < wells.length; i++) {
    const w = wells[i]
    if (!w.shown || !wellMirrorSwitch.on) continue
    const px = radiusPx(w.rc, cam.position.distanceTo(w.centre), cam.fov ?? 60, heightPx)
    if (px <= WELL_MIRROR.minPx) continue
    kit.sphere.center.copy(w.centre)
    kit.sphere.radius = w.rc
    const inView = kit.frustum.intersectsSphere(kit.sphere)
    if (w === kit.last) {
      if (inView) kit.seenAt = now
      if (inView || now - kit.seenAt < WELL_MIRROR.keepMs) held = px
    }
    if (inView && px > most) { most = px; best = w }
  }
  if (best === null) return kit.last
  return held > 0 && most < held * WELL_MIRROR.clearly ? kit.last : best
}

/**
 * One frame of the mirror at `now` (ms): the well to reflect picked, its weight set and every other well's cleared, and at
 * most one face of its view drawn. Nothing drawn, and only the pick worked out, when it is not near and on screen.
 */
export function mirrorFrame(kit: MirrorKit, gl: WebGLRenderer, scene: Scene, camera: Camera, heightPx: number, now: number = performance.now()): void {
  if (wells.length === 0) return
  const cam = camera as PerspectiveCamera
  kit.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
  kit.frustum.setFromProjectionMatrix(kit.m)
  const fade = Number.isNaN(kit.at) ? 0 : Math.max(0, now - kit.at) / WELL_MIRROR.fadeMs
  kit.at = now
  if (kit.last && !wells.includes(kit.last)) { kit.last = null; kit.show = 0 }
  const want = pick(kit, cam, heightPx, now)
  if (want !== kit.last) {
    // The one that has it fades out first, when it can be seen to.
    if (kit.last && kit.seenAt === now && kit.show > 0) kit.show = Math.max(0, kit.show - fade)
    else { kit.last = want; kit.drawn = 0; kit.show = 0; kit.seenAt = now }
  } else if (kit.drawn === ALL_FACES) kit.show = Math.min(1, kit.show + fade)
  const w = kit.last
  let weight = 0
  if (w && kit.seenAt === now && wellMirrorSwitch.on) {
    kit.to.copy(cam.position).sub(w.centre)
    weight = mirrorWeight(w.rc, kit.to.length(), cam.fov ?? 60, heightPx)
    if (weight > 0 && kit.frame++ % WELL_MIRROR.every === 0) drawFace(kit, gl, scene, cam, w, heightPx)
  }
  for (let i = 0; i < wells.length; i++) if (wells[i] !== w) wells[i].mat.uniforms.uReflOn.value = 0
  if (!w) return
  const u = w.mat.uniforms
  u.uReflOn.value = weight * kit.show
  u.uRefl.value = kit.target.texture
  u.uReflD.value = kit.to.length()
}

/** One face of the view from `well`, drawn without any well (none shows in a silver) nor what is drawn for you alone (portalRegistry ownOnly), and with your whole avatar. */
function drawFace(kit: MirrorKit, gl: WebGLRenderer, scene: Scene, cam: PerspectiveCamera, well: MirrorWell, heightPx: number): void {
  const t0 = performance.now()
  const face = nextFace(kit.drawn, yourFaces(kit.to), kit.turn++)
  const v = kit.cube.children[face] as PerspectiveCamera
  kit.cube.position.copy(well.centre)
  // From close to the centre: ground the core sinks into is drawn inside it too, or its reflection would have a hole where the two meet.
  v.near = Math.max(1e-4, well.rc * 0.05)
  v.far = cam.far
  v.updateProjectionMatrix()
  kit.cube.updateMatrixWorld()
  kit.hidden.length = 0
  for (let i = 0; i < wells.length; i++) { const g = wells[i].group; kit.hidden.push(!!g && g.visible); if (g) g.visible = false }
  hide(ownOnly, kit.own)
  hide(outOfMirror, kit.body)
  for (let i = 0; i < inMirror.length; i++) inMirror[i].visible = true
  const was = gl.getRenderTarget()
  discView.value = kit.target.height / Math.max(1, heightPx * (gl.getPixelRatio?.() ?? 1))
  try {
    gl.setRenderTarget(kit.target, face)
    gl.clear()
    withEverySeam(() => gl.render(scene, v))
  } finally {
    discView.value = 1
    gl.setRenderTarget(was)
    for (let i = 0; i < inMirror.length; i++) inMirror[i].visible = false
    putBack(outOfMirror, kit.body)
    putBack(ownOnly, kit.own)
    for (let i = 0; i < wells.length; i++) { const g = wells[i].group; if (g) g.visible = kit.hidden[i] }
  }
  kit.drawn |= 1 << face
  wellMirrorStats.views++
  wellMirrorStats.picked = wells.indexOf(well)
  wellMirrorStats.ms += performance.now() - t0
}

/** For tests: the wells listed now. */
export function mirrorWellsForTest(): readonly MirrorWell[] {
  return wells
}

/** A scratch vector for callers that need one (none allocated in a frame). */
export const MIRROR_SCRATCH = new Vector3()
