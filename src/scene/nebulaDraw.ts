/**
 * nebulaDraw.ts - how the terrain's nebulas are drawn each frame
 * (scene/TerrainNebula.tsx): the small buffer the puffs of every level are
 * added into, the composite that lays it over the screen first of
 * everything, the second that lays a share of it over whatever opaque thing
 * is behind the cloud, and their materials. No React and no store here, so
 * a browser test can draw it alone.
 */

import {
  Color,
  CustomBlending,
  type Fog,
  DataTexture,
  LinearFilter,
  OneFactor,
  PlaneGeometry,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type Camera,
  type InstancedBufferGeometry,
  type Mesh,
  type TextureDataType,
  type WebGLRenderer,
} from 'three'
import { composerBufferType } from './composerBudget'
import { BG } from '../lib/palette'
import {
  COMPOSITE_FRAGMENT, COMPOSITE_FRONT_FRAGMENT, COMPOSITE_VERTEX, makeNoise, NEBULA_COLOURS, NEBULA_PUFFS, nebulaColour, NOISE_SIZE,
  PUFF_FRAGMENT, PUFF_VERTEX, type NebulaImmersion,
} from './nebulaPuffs'
import { MARK_ORDER } from './shardFaces'

/**
 * The cloud's place in the frame: before everything else drawn, opaque or
 * not, so nothing is ever behind it. The lowest order in the scene is the
 * hyperspace cone's lines at -10 (HyperspaceCone.tsx), and those are
 * see-through, drawn after every opaque thing anyway.
 */
export const NEBULA_ORDER = -20

/**
 * The front composite's place: as a mark that writes no depth and must show
 * over the faces behind it (shardFaces MARK_ORDER), just before those marks.
 * A city's faces are not all opaque: a see-through one, and a face sorted
 * with see-through ones, draws after anything at a lower order and would
 * paint over the cloud in front of it. Drawn here, the depth the faces wrote
 * decides, and the cloud shows over every face it is in front of.
 */
export const NEBULA_FRONT_ORDER = MARK_ORDER - 0.25

/** The three.js layer the puffs are on: drawn into the nebula buffer only, never by the main view (or by a portal's, which copies its layers). */
export const NEBULA_LAYER = 7

/** The nebula buffer is the view's size divided by this, on each side. */
export const NEBULA_DIV = 4

/**
 * When the buffer is drawn: after everything that poses the camera,
 * SmashKick's shake (0.95) the last of them, and before the composer draws
 * the frame at 1, so the cloud sits where this frame's camera sees it.
 */
export const NEBULA_PRIORITY = 0.97

/** As the dots (ShaderPointField FADE_IN_S): a newly seen cell resolves in over a quarter second. */
export const FADE_IN_S = 0.25

/**
 * Light into the shoulder, and the most the thickest cloud is ever shown at,
 * linear. Low on purpose: a nebula is a glow behind the world, never a wash
 * over it.
 */
export const NEBULA_EXPOSURE = 1.1
export const NEBULA_LEVEL = 0.35

/**
 * The 8-bit buffer's scale, where the device cannot draw into a half-float
 * one (composerBudget.ts): the puffs add at a quarter of their light so a
 * dense cloud does not clip at 1, and the composite gives it back.
 */
export const LOW_PRECISION_SCALE = 0.25

/**
 * The cloud near the camera, in cells: thinnest nearer than the first, whole
 * from the second, and how much is left at its thinnest. In VIEW a haze stays
 * all round you, so a cloud you steer into stays a cloud (owner, 2026-12-14:
 * "the nebulas disappear when you zoom closer to them ... I'm trying to
 * navigate inside of a nebula"); in WALK your eye is clear and the cloud
 * gathers a few cells out, so walking through one never fogs the way.
 */
export const NEAR_VIEW: readonly [number, number, number] = [0.4, 2.5, 0.5]
export const NEAR_WALK: readonly [number, number, number] = [0.8, 3.5, 0]

/**
 * The cloud round the cursor (the volume's middle), in cells: thinnest within
 * the first, whole from the second, and how much is left. Barely thinned: a
 * puff on the cursor keeps most of its light, so a spark you put the cursor on
 * stays (it was a third, and read as gone), and the cursor, drawn over it,
 * keeps its edge.
 */
export const NEBULA_CLEAR: readonly [number, number, number] = [0.3, 1.2, 0.8]

/** The composite's alpha in a half-float buffer: above 0, so not a shard face's tag, and under the bloom's 0.0005 (COMPOSITE_FRAGMENT). */
export const BLOOM_BLIND_ALPHA = 0.0002

/**
 * How much of the cloud shows over a shard or a block behind it (owner,
 * 2026-12-16: "dim the transparency of the nebulas when they are in front of
 * shards or blocks, so they are still visible and their classification is
 * still obvious, but they are not interfering when you're inside a chunk").
 * In the open the whole cloud shows, as before.
 */
export const NEBULA_FRONT = 0.4

/**
 * Where each level's cloud comes in and goes out, as shares of its own
 * radius in render cells (the volume's radius times 2^level) from your
 * cursor. A level goes out over OUT_FADE of its radius while the next comes
 * in over the same distances, so the two add to the whole there. A far
 * level's middle is its own cell, up to 2^level render cells per axis off
 * your cursor's, so its shell stays inside its ball. The outermost level
 * goes out to black over LAST_FADE ("When they're farther away they can be
 * darkened by a black shadow until they can't be seen"); with no far level
 * that is the volume's own fade, as the dots' (ShaderPointField).
 */
export const OUT_FADE: readonly [number, number] = [0.5, 0.78]
export const LAST_FADE: readonly [number, number] = [0.4, 0.8]
export const ONLY_FADE: readonly [number, number] = [0.45, 1]

/**
 * Level `level`'s shell (uShell: in from x to y, out from z to w, in render cells from your cursor) with `top` the
 * outermost level drawn. `alone` (0 to 1): how far the far levels have gone out inside a strong nebula (INSIDE_FADE_S),
 * the volume's own cloud going out as it does with no far level at all (ONLY_FADE).
 */
export function shellOf(level: number, top: number, radius: number, out: Vector4, alone = 0): Vector4 {
  const r = radius * 2 ** level
  const inner = radius * 2 ** (level - 1)
  // Indexed, not destructured: a destructure takes an iterator, and this runs for every level every frame.
  const ends = level !== top ? OUT_FADE : top === 0 ? ONLY_FADE : LAST_FADE
  let a = ends[0], b = ends[1]
  if (level === 0 && alone > 0) {
    a += (ONLY_FADE[0] - a) * alone
    b += (ONLY_FADE[1] - b) * alone
  }
  return level === 0
    ? out.set(-2, -1, r * a, r * b)
    : out.set(inner * OUT_FADE[0], inner * OUT_FADE[1], r * a, r * b)
}

/** The ball every level's cloud is inside of, in render cells from your cursor, with `top` the outermost level (the composites cover only it on screen). */
export function ballOf(top: number, radius: number): number {
  return radius * 2 ** top * 1.15
}

/**
 * How fast the cloud past the volume round you darkens: its light times
 * (radius / distance from your cursor) to this power. The far levels' cloud is
 * as dense as the near one's (farOptions' boost), so with no darkening a sky
 * inside a wide nebula sums to many times the cloud beside you; at 1.5 all four
 * far levels together sum to about as much as the near cloud's own half, and a
 * cloud 60 cells thick 100 cells away still shows, dimly.
 */
export const FAR_DIM = 1.5

/**
 * Far puffs, all far levels together, past which only a share of them is
 * drawn (uFarKeep: FAR_BUDGET over their number, each puff kept or not by
 * its own seed, so the same ones every frame). A distant cloud is a few
 * hundred; inside a wide strong nebula every far level is cloud all round, a
 * couple of thousand, and drawn whole they would lay one flat glow over the
 * screen that hides the cloud beside you, and cost the most pixels exactly
 * where the sky is already full. Kept to about this many, the sky there is
 * the nebula's colour, dimmer than the near cloud, still with its shapes,
 * and it costs about what a distant cloud does.
 */
export const FAR_BUDGET = 500

/** The share of the far puffs drawn (FAR_BUDGET) when there are `far` of them. */
export function farKeep(far: number): number {
  return far > FAR_BUDGET ? FAR_BUDGET / far : 1
}

/**
 * Inside a strong nebula (12-17 review of pass 2: the cloud all round cost the
 * most exactly where the sky is already full). Where the soft tier and
 * stronger is at least INSIDE_ON of the ball round you (nebulaImmersion), and
 * until it falls under INSIDE_OFF, the far levels go out over INSIDE_FADE_S
 * and a sky of the nebula's own deep colour comes in behind everything in
 * their place, its hue at SKY_LEVEL and darker toward the screen's edges
 * (nebulaSky, SKY_EDGE), drawn by the page under the canvas, so it costs no
 * pixel. The composites then cover only the ball round you again, as before
 * pass 2. A strong nebula is about seven tenths of its ball, a weak one about
 * a tenth.
 */
export const INSIDE_ON = 0.5
export const INSIDE_OFF = 0.35
export const INSIDE_FADE_S = 0.8
export const SKY_LEVEL = 0.09
export const SKY_EDGE = 0.5

/**
 * The sky inside a nebula, linear, at the middle of the screen: its side's
 * colour half way from its mean tier to the core, so deep, its hue at
 * SKY_LEVEL (about what the far levels' cloud summed to there; a third of
 * the thickest cloud's). SKY_EDGE of it at the screen's corners.
 */
export function nebulaSky(immersion: Pick<NebulaImmersion, 'side' | 'tier'>, out: Color): Color {
  const c = nebulaColour(immersion.tier + (4 - immersion.tier) / 2, immersion.side)
  const k = SKY_LEVEL / Math.max(c[0], c[1], c[2])
  return out.setRGB(c[0] * k, c[1] * k, c[2] * k)
}

/**
 * The shards and blocks drawn now, by whoever draws them (WorldShards): with
 * none, there is nothing opaque for the cloud to be in front of, and the
 * front composite is not drawn at all (the first carries the whole cloud).
 */
const frontOwners = new Map<object, number>()
let frontTotal = 0
export function setNebulaFrontTargets(owner: object, count: number): void {
  frontTotal += count - (frontOwners.get(owner) ?? 0)
  if (count > 0) frontOwners.set(owner, count)
  else frontOwners.delete(owner)
}
export function nebulaFrontTargets(): number {
  return frontTotal
}

/** The page's own colour behind the canvas, linear. */
const PAGE = new Color(BG)

/** Fog distances that never darken anything: where the scene has no fog. */
const NO_FOG = 1e9

/** The scene's fog as the puffs take it: three's Fog, or none. */
export type NebulaFog = Pick<Fog, 'near' | 'far'> | null | undefined

/** One quad, corners at -1 and 1: the composite's, and copied for each build's puffs. */
export const QUAD = new PlaneGeometry(2, 2)

let noise: DataTexture | null = null
/** The puffs' noise, made once for the page. */
function noiseTexture(): DataTexture {
  if (noise) return noise
  noise = new DataTexture(makeNoise(), NOISE_SIZE, NOISE_SIZE, RGBAFormat, UnsignedByteType)
  noise.wrapS = noise.wrapT = RepeatWrapping
  noise.magFilter = noise.minFilter = LinearFilter
  noise.needsUpdate = true
  return noise
}

/** The puffs' material, one per level (its shell): each adds its light into the buffer. */
export function puffMaterial(scale: number, radius: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: PUFF_VERTEX,
    fragmentShader: PUFF_FRAGMENT,
    uniforms: {
      uNow: { value: performance.now() / 1000 },
      uFadeIn: { value: FADE_IN_S },
      uTime: { value: 0 },
      // Where this level comes in and goes out round your cursor (shellOf), set each frame; to start, the volume alone.
      uShell: { value: shellOf(0, 0, radius, new Vector4()) },
      // Your cursor, in the world: the volume's middle.
      uCentre: { value: new Vector3() },
      // The share of this level's puffs drawn (farKeep): 1 for the volume's own, set each frame for a far level's.
      uFarKeep: { value: 1 },
      // This level's light: 1, or a far level's going out inside a strong nebula (INSIDE_FADE_S).
      uFade: { value: 1 },
      // Darker past the volume's own radius, as (radius / distance from your cursor) to this power (FAR_DIM).
      uDistance: { value: new Vector2(radius, FAR_DIM) },
      // The scene's fog (near, far), straight out from the camera; none, far beyond anything, where the scene has none.
      uFog: { value: new Vector2(NO_FOG, NO_FOG * 2) },
      // 1: the composites lay the fog on after their shoulder (a half-float buffer); 0: each puff takes it (8-bit).
      uFogLate: { value: 1 },
      // Cells from the camera: thinnest within x, whole from y, and how thin (PUFF_VERTEX); VIEW's or WALK's, each frame.
      uNearFade: { value: new Vector3(...NEAR_VIEW) },
      // Cells from the volume's middle, where your cursor is (NEBULA_CLEAR).
      uClear: { value: new Vector3(...NEBULA_CLEAR) },
      uBlueFaint: { value: new Color().fromArray(NEBULA_COLOURS.blue.faint) },
      uBlueCore: { value: new Color().fromArray(NEBULA_COLOURS.blue.core) },
      uRedFaint: { value: new Color().fromArray(NEBULA_COLOURS.red.faint) },
      uRedCore: { value: new Color().fromArray(NEBULA_COLOURS.red.core) },
      uLight: { value: NEBULA_PUFFS.map((p) => p.light * scale) },
      uNoise: { value: noiseTexture() },
    },
    depthTest: false,
    depthWrite: false,
    // Light adds, without limit in a half-float buffer; the composite's shoulder tames it.
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneFactor,
    // Its slow drift never stops, so its uniforms do not count as the view moving (lib/frameGate).
    userData: { ambient: true },
  })
}

/** The composite's material: the buffer over the screen, colour added, the alpha under it kept. */
export function compositeMaterial(target: WebGLRenderTarget, scale: number, lowPrecision: boolean, radius: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: COMPOSITE_VERTEX,
    fragmentShader: COMPOSITE_FRAGMENT,
    uniforms: {
      uNebula: { value: target.texture },
      uExposure: { value: NEBULA_EXPOSURE / scale },
      uLevel: { value: NEBULA_LEVEL },
      uOn: { value: 0 },
      // The share it lays itself: the rest is the front composite's, which shows in the open too.
      uKeep: { value: 1 },
      uResolution: { value: new Vector2(1, 1) },
      // See COMPOSITE_FRAGMENT: the mark in a half-float buffer, the page's colour in an 8-bit one.
      uMark: { value: lowPrecision ? 0 : BLOOM_BLIND_ALPHA },
      uFloor: { value: lowPrecision ? new Color(BG) : new Color(0, 0, 0) },
      // The ball the puffs fade out by, and a little for a merged puff's reach past it.
      uBallRadius: { value: radius * 1.15 },
      // The scene's fog, after the shoulder (FOG_GLSL; drawNebulaBuffer shares the puffs'); in an 8-bit buffer the puffs take it instead.
      uFog: { value: new Vector2(NO_FOG, NO_FOG * 2) },
      uFogLate: { value: lowPrecision ? 0 : 1 },
    },
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneFactor,
    userData: { ambient: true },
  })
}

/**
 * The front composite's material: NEBULA_FRONT of the buffer, at the cloud's
 * depth, over whatever opaque thing is behind it (COMPOSITE_FRONT_FRAGMENT).
 * Transparent, so three draws it after every opaque thing, and depth tested
 * against them; it writes no depth, so nothing drawn after it is hidden.
 */
export function frontMaterial(target: WebGLRenderTarget, scale: number, radius: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: COMPOSITE_VERTEX,
    fragmentShader: COMPOSITE_FRONT_FRAGMENT,
    uniforms: {
      uNebula: { value: target.texture },
      uExposure: { value: NEBULA_EXPOSURE / scale },
      uLevel: { value: NEBULA_LEVEL },
      uOn: { value: 0 },
      uFront: { value: NEBULA_FRONT },
      uResolution: { value: new Vector2(1, 1) },
      uBallRadius: { value: radius * 1.15 },
      // Half-float buffers only, so always after the shoulder (FOG_GLSL).
      uFog: { value: new Vector2(NO_FOG, NO_FOG * 2) },
      uFogLate: { value: 1 },
    },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneFactor,
    userData: { ambient: true },
  })
}

/** What the nebula keeps from frame to frame: its buffer and materials (made at the first frame that draws), and scratch, so a frame allocates nothing. */
export interface NebulaRig {
  gpu: {
    target: WebGLRenderTarget
    /** The volume's own puffs' material (level 0). */
    puffs: ShaderMaterial
    /** Each level's, by level: [0] is `puffs`; a far level's is made the first time it draws. */
    levels: ShaderMaterial[]
    composite: ShaderMaterial
    front: ShaderMaterial
    type: TextureDataType
    /** An 8-bit buffer: no front composite (its alpha would clip). */
    low: boolean
    scale: number
  } | null
  /** The volume's radius in cells, which the puffs fade out by. */
  radius: number
  size: Vector2
  clear: Color
  /** Your cursor's place in the world this frame (the composite's), for every level's shell. */
  centre: Vector3
  /** The camera the buffer was drawn from this frame: the composites show it only in that camera's view, never a portal's. */
  drawnFor: Camera | null
  /** How far inside a strong nebula the view is drawn: 0 the far levels whole, 1 gone and the sky in (INSIDE_FADE_S). */
  inside: number
  /** The last frame's performance.now() seconds (0: none yet), for `inside`'s step; in an array, so a frame's store boxes nothing. */
  insideAt: Float64Array
  /** The last strong nebula's sky (nebulaSky), kept to fade out with. */
  skyColour: Color
  /** The sky behind everything this frame, linear: skyColour times `inside`; black outside a strong nebula. */
  sky: Color
  /** The page's own colour, linear, and under it the sky (the 8-bit composite's floor). */
  floor: Color
}

export function newNebulaRig(radius: number): NebulaRig {
  return {
    gpu: null, radius, size: new Vector2(), clear: new Color(), centre: new Vector3(), drawnFor: null,
    inside: 0, insideAt: new Float64Array(1), skyColour: new Color(0, 0, 0), sky: new Color(0, 0, 0), floor: PAGE.clone(),
  }
}

/** What a frame is told besides its meshes, kept by the caller and changed in place (a frame allocates nothing). */
export interface NebulaFrameState {
  /** Shards or blocks are drawn (nebulaFrontTargets): the front composite has something to lie over. */
  fronts: boolean
  /** Inside a strong nebula, its sky (nebulaSky); null outside one. */
  inside: Color | null
}

export function disposeNebulaRig(rig: NebulaRig): void {
  rig.inside = 0
  rig.insideAt[0] = 0
  rig.sky.setRGB(0, 0, 0)
  rig.gpu?.target.dispose()
  for (const m of rig.gpu?.levels ?? []) m.dispose()
  rig.gpu?.composite.dispose()
  rig.gpu?.front.dispose()
  rig.gpu = null
  rig.drawnFor = null
}

/** The front composite's share taken from the composite's (uKeep), once. */
const KEEP_FRONTED = 1 - NEBULA_FRONT

/** Uniforms every level's puffs take from the volume's own material, so a frame sets them once (all but uShell). */
const SHARED_UNIFORMS = ['uTime', 'uNow', 'uNearFade', 'uCentre', 'uFog', 'uFogLate'] as const

/** A far level's puff material: its own shell, everything else the volume's own (SHARED_UNIFORMS, and the same values otherwise). */
function levelMaterial(own: ShaderMaterial, scale: number, radius: number): ShaderMaterial {
  const m = puffMaterial(scale, radius)
  for (const name of SHARED_UNIFORMS) m.uniforms[name] = own.uniforms[name]
  return m
}

/** A puff mesh's level: 0 for the volume round you, m for the far level m (its userData.nebulaLevel). */
export function levelOf(mesh: Mesh): number {
  const l = (mesh.userData as { nebulaLevel?: number }).nebulaLevel
  return typeof l === 'number' ? l : 0
}

/** The renderer as a frame of the nebula uses it. */
export type NebulaRenderer = Pick<WebGLRenderer, 'getDrawingBufferSize' | 'getContext' | 'getRenderTarget' | 'setRenderTarget' | 'getClearColor' | 'getClearAlpha' | 'setClearColor' | 'clear' | 'render' | 'autoClear'>

/**
 * One frame: the puffs of every level added into the nebula buffer from
 * `camera`, and the composites shown or hidden. `puffs` is the volume's own
 * mesh, or every level's (each its level in userData.nebulaLevel); `front`
 * the front composite, if there is one; `fog` the scene's; `state` whether
 * there is anything for the front composite to lie over and whether the view
 * is inside a strong nebula (none: drawn as if there is and it is not).
 * Nothing while there are no puffs. Sets rig.sky, the sky behind everything.
 * Leaves the renderer's target, clear colour and autoClear as it found them.
 */
export function drawNebulaBuffer(
  rig: NebulaRig, gl: NebulaRenderer, camera: Camera, time: number, puffs: Mesh | readonly Mesh[], composite: Mesh, count: number,
  walk = 0, front: Mesh | null = null, fog: NebulaFog = null, state: NebulaFrameState | null = null,
): void {
  const empty = count === 0
  if (composite.visible === empty) composite.visible = !empty
  rig.drawnFor = null
  // The births' clock (TerrainNebula nebulaGeometry), which the r3f clock is not; and the far levels' fade's.
  const now = performance.now() / 1000
  // Into a strong nebula the far levels go out and its sky comes in; out of one, the other way, over INSIDE_FADE_S of
  // real time, so a view that drew no frames for a while is where it would have been.
  // Each stored only when it changes, as the uniforms below: a frame that stores a new fraction boxes it.
  const inside = !empty && !!state?.inside
  let changed = false
  if (state?.inside && !rig.skyColour.equals(state.inside)) {
    rig.skyColour.copy(state.inside)
    changed = true
  }
  const at = rig.insideAt[0]
  const step = at > 0 ? (now - at) / INSIDE_FADE_S : 1
  rig.insideAt[0] = now
  const next = inside ? Math.min(1, rig.inside + step) : Math.max(0, rig.inside - step)
  if (next !== rig.inside) {
    rig.inside = next
    changed = true
  }
  if (changed) rig.sky.copy(rig.skyColour).multiplyScalar(rig.inside)
  if (empty) {
    if (front && front.visible) front.visible = false
    return
  }

  gl.getDrawingBufferSize(rig.size)
  const w = Math.max(1, Math.ceil(rig.size.x / NEBULA_DIV))
  const h = Math.max(1, Math.ceil(rig.size.y / NEBULA_DIV))
  if (!rig.gpu) {
    const type = composerBufferType(gl.getContext())
    const low = type === UnsignedByteType
    const scale = low ? LOW_PRECISION_SCALE : 1
    const target = new WebGLRenderTarget(w, h, { type, depthBuffer: false, stencilBuffer: false, magFilter: LinearFilter, minFilter: LinearFilter, generateMipmaps: false })
    const own = puffMaterial(scale, rig.radius)
    own.uniforms.uFogLate.value = low ? 0 : 1
    const laid = compositeMaterial(target, scale, low, rig.radius)
    const over = frontMaterial(target, scale, rig.radius)
    // The scene's fog, one uniform for the puffs and both composites, so a frame sets it once.
    laid.uniforms.uFog = over.uniforms.uFog = own.uniforms.uFog
    rig.gpu = { target, puffs: own, levels: [own], composite: laid, front: over, type, low, scale }
  }
  const g = rig.gpu
  if (g.target.width !== w || g.target.height !== h) g.target.setSize(w, h)
  if (composite.material !== g.composite) composite.material = g.composite
  // The front composite only where the buffer can carry the cloud's depth, and only while there are shards or blocks
  // for it to lie over; there the open shows the two together.
  const fronted = !!front && !g.low && (state ? state.fronts : true)
  if (front) {
    if (front.visible !== fronted) front.visible = fronted
    if (front.material !== g.front) front.material = g.front
  }
  // Each number stored only when it changes: a store of a new fraction boxes it, and this runs every frame.
  const keep = fronted ? KEEP_FRONTED : 1
  if (g.composite.uniforms.uKeep.value !== keep) g.composite.uniforms.uKeep.value = keep

  // The outermost level drawn, and your cursor in the world (the composite sits on it). Inside a strong nebula, once
  // the far levels have gone out, none are drawn: the volume's own cloud alone, in its own ball, over the sky.
  const list = Array.isArray(puffs) ? (puffs as readonly Mesh[]) : null
  const n = list ? list.length : 1
  const farOn = rig.inside < 1
  let top = 0, far = 0
  for (let i = 0; i < n; i++) {
    const mesh = list ? list[i] : (puffs as Mesh)
    const l = levelOf(mesh)
    if (l > 0 && !farOn) continue
    if (l > top) top = l
    if (l > 0) far += (mesh.geometry as InstancedBufferGeometry).instanceCount ?? 0
  }
  const share = farKeep(far)
  const farLight = 1 - rig.inside
  composite.updateWorldMatrix(true, false)
  rig.centre.setFromMatrixPosition(composite.matrixWorld)
  if (g.low) {
    // The 8-bit composite shows its faint tail opaque, so lifts it to what is under it: the page, and the sky over that.
    rig.floor.copy(PAGE).add(rig.sky)
    const fl = g.composite.uniforms.uFloor.value as Color
    if (!fl.equals(rig.floor)) fl.copy(rig.floor)
  }
  const ball = ballOf(top, rig.radius)
  if (g.composite.uniforms.uBallRadius.value !== ball) g.composite.uniforms.uBallRadius.value = ball
  if (g.front.uniforms.uBallRadius.value !== ball) g.front.uniforms.uBallRadius.value = ball
  g.composite.uniforms.uResolution.value.copy(rig.size)
  g.front.uniforms.uResolution.value.copy(rig.size)

  // VIEW's near range to WALK's as the camera glides onto the eye (walk: camera.ts walkEyeMix, 0 to 1), never in one
  // frame: the walking flag flips at once while the camera takes several to arrive.
  const k = walk <= 0 ? 0 : walk >= 1 ? 1 : walk
  const fogNear = fog ? fog.near : NO_FOG
  const fogFar = fog ? Math.max(fog.far, fogNear + 1e-3) : NO_FOG * 2
  // What every level's material shares (levelMaterial), set once for them all.
  const pu = g.puffs.uniforms
  pu.uTime.value = time
  ;(pu.uNearFade.value as Vector3).set(
    NEAR_VIEW[0] + (NEAR_WALK[0] - NEAR_VIEW[0]) * k,
    NEAR_VIEW[1] + (NEAR_WALK[1] - NEAR_VIEW[1]) * k,
    NEAR_VIEW[2] + (NEAR_WALK[2] - NEAR_VIEW[2]) * k,
  )
  pu.uNow.value = now
  ;(pu.uCentre.value as Vector3).copy(rig.centre)
  ;(pu.uFog.value as Vector2).set(fogNear, fogFar)

  const was = gl.getRenderTarget()
  gl.getClearColor(rig.clear)
  const alpha = gl.getClearAlpha()
  const autoClear = gl.autoClear
  try {
    camera.layers.enable(NEBULA_LAYER)
    gl.setRenderTarget(g.target)
    gl.setClearColor(0x000000, 0)
    gl.autoClear = false
    gl.clear(true, false, false)
    for (let i = 0; i < n; i++) {
      const mesh = list ? list[i] : (puffs as Mesh)
      const level = levelOf(mesh)
      if (level > 0 && !farOn) continue
      let m = g.levels[level]
      if (!m) m = g.levels[level] = levelMaterial(g.puffs, g.scale, rig.radius)
      if (mesh.material !== m) mesh.material = m
      shellOf(level, top, rig.radius, m.uniforms.uShell.value as Vector4, rig.inside)
      const k1 = level === 0 ? 1 : share
      if (m.uniforms.uFarKeep.value !== k1) m.uniforms.uFarKeep.value = k1
      const f1 = level === 0 ? 1 : farLight
      if (m.uniforms.uFade.value !== f1) m.uniforms.uFade.value = f1
      // This frame's pose: a landing or a settled cursor moves the group, and the main render, which would bring its
      // matrices up to date, comes after this one (as HxWall, PointBillboards and Flares do).
      mesh.updateWorldMatrix(true, false)
      gl.render(mesh, camera)
    }
    rig.drawnFor = camera
  } finally {
    camera.layers.disable(NEBULA_LAYER)
    gl.setRenderTarget(was)
    gl.setClearColor(rig.clear, alpha)
    gl.autoClear = autoClear
  }
}
