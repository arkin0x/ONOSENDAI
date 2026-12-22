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
import { sharedChunkMask, viewChunkMask } from './nebulaChunkMask'
import { BG } from '../lib/palette'
import {
  COMPOSITE_FRAGMENT, COMPOSITE_FRONT_FRAGMENT, COMPOSITE_VERTEX, makeNoise, NEBULA_COLOURS, NEBULA_PUFFS, NEBULA_WEAK, nebulaColour, NOISE_SIZE,
  PUFF_FRAGMENT, PUFF_VERTEX, type NebulaImmersion,
} from './nebulaPuffs'
import { MARK_ORDER } from './shardFaces'
import { farBand } from '../terrain/farTerrain'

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
  // Field by field, not out.set: a fraction handed to a call that is not inlined is boxed, and this runs every frame.
  out.x = level === 0 ? -2 : inner * OUT_FADE[0]
  out.y = level === 0 ? -1 : inner * OUT_FADE[1]
  out.z = r * a
  out.w = r * b
  return out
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
 * The far levels the cloud was tuned with (hooks/useNebulaFar.ts NEBULA_FAR_LEVELS): out to their reach everything is
 * as it was. With more (terrain/farTerrain.ts nebulaExtraLevels: flying a ship, the cloud is a landmark a long way
 * off), FAR_DIM alone would leave a cloud 500 cells away at a five-hundredth of its light, so from the old reach on
 * the darkening is slower by this power: its light falls as the square root of the distance from there.
 */
export const FAR_HOLD_LEVELS = 4
export const FAR_HOLD_POWER = FAR_DIM - 0.5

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
/** From one strong nebula's sky to the next's (another side or depth), in seconds: the colour fades, never jumps. */
export const SKY_HUE_S = 0.8
/**
 * The front composite coming in or going out as shards or blocks come into or
 * leave reach (a zoom moves the reach), in seconds: its share and the first
 * composite's fade across, so the cloud over a block never pops.
 */
export const FRONT_FADE_S = 0.3
/** No band of fading far terrain: farther than any cloud. And where, as a share of the band's start, the front composite begins to give its cloud up. */
const NO_BAND = 1e9
const BEHIND_FROM = 0.7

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
 * The shards and blocks drawn now, each owner its own count: the shards in
 * reach (WorldShards), your field's chunks of blocks (TerrainLayer) and a far
 * focus's or Cyberspace TV's (TvTerrain, which FarTerrain draws). With none,
 * there is nothing opaque for the cloud to be in front of, and the front
 * composite is not drawn at all (the first carries the whole cloud). The
 * rooms' walls and the far chunks' boxes (Rooms, ChunkFarCubes) write no
 * depth, so never hide the cloud and need no front composite; BuildOccluders
 * draws nothing of its own (it dims shards, counted already).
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

/**
 * What an 8-bit frame's faint light is lifted to, so it never reads darker than the page round it: the page's own
 * colour, and inside a strong nebula the sky over it, in the middle of the screen and at its corners (the 8-bit
 * composite's floor, below). Kept here for whatever else lays faint light into an 8-bit frame (sprites/spriteLights).
 */
export const pageFloor = { mid: PAGE.clone(), edge: PAGE.clone() }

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
      // Where the slower darkening of the levels past the usual four begins, and its power (FAR_HOLD_POWER); none to start.
      uFarHold: { value: new Vector2(NO_FOG, 0) },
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
      uBlueWeak: { value: new Color().fromArray(NEBULA_WEAK.blue) },
      uRedWeak: { value: new Color().fromArray(NEBULA_WEAK.red) },
      uRedCore: { value: new Color().fromArray(NEBULA_COLOURS.red.core) },
      uLight: { value: NEBULA_PUFFS.map((p) => p.light * scale) },
      uNoise: { value: noiseTexture() },
      // The chunks that hold blocks, where the cloud thins (nebulaChunkMask): the page's one mask, shared by every level.
      ...sharedChunkMask().uniforms,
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
      uBehind: { value: new Vector2(NO_BAND, NO_BAND * 2) },
      uResolution: { value: new Vector2(1, 1) },
      // See COMPOSITE_FRAGMENT: the mark in a half-float buffer, the page's colour in an 8-bit one.
      uMark: { value: lowPrecision ? 0 : BLOOM_BLIND_ALPHA },
      uFloor: { value: lowPrecision ? new Color(BG) : new Color(0, 0, 0) },
      // The floor at the screen's corners, as the sky's gradient there (SKY_EDGE); the page's alone outside a nebula.
      uFloorEdge: { value: lowPrecision ? new Color(BG) : new Color(0, 0, 0) },
      // The ball the puffs fade out by, and a little for a merged puff's reach past it.
      uBallRadius: { value: radius * 1.15 },
      // The scene's fog, after the shoulder (FOG_GLSL; drawNebulaBuffer shares the puffs'); in an 8-bit buffer the puffs take it instead.
      uFog: { value: new Vector2(NO_FOG, NO_FOG * 2) },
      uFogLate: { value: lowPrecision ? 0 : 1 },
      // The chunks that hold blocks, read after the shoulder (nebulaChunkMask); the page's one mask.
      ...sharedChunkMask().uniforms,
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
      uBehind: { value: new Vector2(NO_BAND, NO_BAND * 2) },
      uResolution: { value: new Vector2(1, 1) },
      uBallRadius: { value: radius * 1.15 },
      // Half-float buffers only, so always after the shoulder (FOG_GLSL).
      uFog: { value: new Vector2(NO_FOG, NO_FOG * 2) },
      uFogLate: { value: 1 },
      ...sharedChunkMask().uniforms,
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
  /** The last frame's performance.now() seconds (0: none yet), for the fades' steps; in an array, so a frame's store boxes nothing. */
  insideAt: Float64Array
  /** How much of NEBULA_FRONT the front composite lays now: 0 none, 1 all of it (FRONT_FADE_S). */
  front: number
  /** The outermost level the composites' ball was last sized for (-1: not yet). */
  top: number
  /** The sky's colour at full strength now: fading from skyFrom to skyTarget over SKY_HUE_S (skyHue the way along), kept to fade out with. */
  skyColour: Color
  skyFrom: Color
  skyTarget: Color
  skyHue: number
  /** The veil the sky was last worked out with (NebulaFrameState veil). */
  veil: number
  /** The sky behind everything this frame, linear: skyColour times `inside`; black outside a strong nebula. */
  sky: Color
  /** The page's own colour, linear, and over it the sky (the 8-bit composite's floor): in the middle and at the corners (SKY_EDGE). */
  floor: Color
  floorEdge: Color
}

export function newNebulaRig(radius: number): NebulaRig {
  return {
    gpu: null, radius, size: new Vector2(), clear: new Color(), centre: new Vector3(), drawnFor: null,
    inside: 0, insideAt: new Float64Array(1), front: 0, top: -1,
    skyColour: new Color(0, 0, 0), skyFrom: new Color(0, 0, 0), skyTarget: new Color(0, 0, 0), skyHue: 1, veil: 1,
    sky: new Color(0, 0, 0), floor: PAGE.clone(), floorEdge: PAGE.clone(),
  }
}

/** What a frame is told besides its meshes, kept by the caller and changed in place (a frame allocates nothing). */
export interface NebulaFrameState {
  /** Shards or blocks are drawn (nebulaFrontTargets): the front composite has something to lie over. */
  fronts: boolean
  /** Inside a strong nebula, its sky (nebulaSky); null outside one. */
  inside: Color | null
  /**
   * How much of the sky's veil shows (1 when absent): CHUNK_DIM from inside a chunk with blocks, as the cloud there
   * (nebulaChunkMask chunkMaskAt at the camera), eased as the mask eases. The 8-bit floor's sky takes it; the page's
   * underlay takes the same (nebulaSkyUnderlay showSkyUnderlay).
   */
  veil?: number
}

export function disposeNebulaRig(rig: NebulaRig): void {
  rig.inside = 0
  rig.insideAt[0] = 0
  rig.front = 0
  rig.top = -1
  rig.skyHue = 1
  rig.veil = 1
  rig.sky.setRGB(0, 0, 0)
  pageFloor.mid.copy(PAGE)
  pageFloor.edge.copy(PAGE)
  rig.gpu?.target.dispose()
  for (const m of rig.gpu?.levels ?? []) m.dispose()
  rig.gpu?.composite.dispose()
  rig.gpu?.front.dispose()
  rig.gpu = null
  rig.drawnFor = null
}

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
  // real time, so a view that drew no frames for a while is where it would have been. From one nebula's sky to
  // another's, the colour over SKY_HUE_S; out of sight (none of it shown), at once.
  // Each stored only when it changes, as the uniforms below: a frame that stores a new fraction boxes it.
  const inside = !empty && !!state?.inside
  const at = rig.insideAt[0]
  const dt = at > 0 ? now - at : 1e3
  rig.insideAt[0] = now
  let changed = false
  const want = state ? state.inside : null
  // As the page's sky does (nebulaSkyUnderlay paintSkyUnderlay): a sky that comes while one still fades in on show
  // waits for it to end, so the 8-bit composite's floor is the sky under it at every moment.
  if (want && !rig.skyTarget.equals(want) && (rig.skyHue >= 1 || rig.inside <= 0)) {
    rig.skyTarget.copy(want)
    rig.skyFrom.copy(rig.skyColour)
    rig.skyHue = rig.inside > 0 ? 0 : 1
  }
  if (rig.skyHue < 1) {
    rig.skyHue = Math.min(1, rig.skyHue + dt / SKY_HUE_S)
    const t = rig.skyHue, c = rig.skyColour, a = rig.skyFrom, b = rig.skyTarget
    if (t >= 1) c.copy(b)
    else {
      c.r = a.r + (b.r - a.r) * t
      c.g = a.g + (b.g - a.g) * t
      c.b = a.b + (b.b - a.b) * t
    }
    changed = true
  } else if (!rig.skyColour.equals(rig.skyTarget)) {
    rig.skyColour.copy(rig.skyTarget)
    changed = true
  }
  const step = dt / INSIDE_FADE_S
  const next = inside ? Math.min(1, rig.inside + step) : Math.max(0, rig.inside - step)
  if (next !== rig.inside) {
    rig.inside = next
    changed = true
  }
  const veil = state?.veil ?? 1
  if (veil !== rig.veil) {
    rig.veil = veil
    changed = true
  }
  if (changed) {
    const c = rig.skyColour, k = rig.inside * rig.veil
    rig.sky.setRGB(c.r * k, c.g * k, c.b * k)
  }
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
    laid.uniforms.uBehind = over.uniforms.uBehind
    rig.gpu = { target, puffs: own, levels: [own], composite: laid, front: over, type, low, scale }
    rig.top = -1
    changed = true
  }
  const g = rig.gpu
  if (g.target.width !== w || g.target.height !== h) g.target.setSize(w, h)
  if (composite.material !== g.composite) composite.material = g.composite
  // The front composite only where the buffer can carry the cloud's depth, and only while there are shards or blocks
  // for it to lie over; there the open shows the two together. It comes and goes over FRONT_FADE_S, the first
  // composite giving up what it takes, so the open stays whole and the cloud over a block never pops.
  // With no front composite at all (none given, or an 8-bit buffer), the first carries the whole cloud at once.
  const can = !!front && !g.low
  const fronted = can && (state ? state.fronts : true)
  const fr = !can ? 0 : fronted ? Math.min(1, rig.front + dt / FRONT_FADE_S) : Math.max(0, rig.front - dt / FRONT_FADE_S)
  if (fr !== rig.front) rig.front = fr
  const shown = rig.front > 0
  if (front) {
    if (front.visible !== shown) front.visible = shown
    if (front.material !== g.front) front.material = g.front
  }
  // Each number stored only when it changes: a store of a new fraction boxes it, and this runs every frame.
  const lays = NEBULA_FRONT * rig.front
  if (g.front.uniforms.uFront.value !== lays) g.front.uniforms.uFront.value = lays
  // Cloud from where the far terrain begins to fade on is all laid by the first composite, so a copy coming in fades over
  // the whole of it (terrain/farTerrain.ts farBand).
  const behind = g.front.uniforms.uBehind.value as Vector2, band = farBand.start < NO_BAND ? farBand.start : NO_BAND
  if (behind.y !== band) { behind.x = band * BEHIND_FROM; behind.y = band }
  const keep = 1 - lays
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
  if (g.low && changed) {
    // The 8-bit composite shows its faint tail opaque, so lifts it to what is under it: the page, and the sky over that,
    // its middle and its corners as the page's gradient (COMPOSITE_FRAGMENT's floor).
    const s = rig.sky
    rig.floor.setRGB(PAGE.r + s.r, PAGE.g + s.g, PAGE.b + s.b)
    rig.floorEdge.setRGB(PAGE.r + s.r * SKY_EDGE, PAGE.g + s.g * SKY_EDGE, PAGE.b + s.b * SKY_EDGE)
    ;(g.composite.uniforms.uFloor.value as Color).copy(rig.floor)
    ;(g.composite.uniforms.uFloorEdge.value as Color).copy(rig.floorEdge)
    pageFloor.mid.copy(rig.floor)
    pageFloor.edge.copy(rig.floorEdge)
  }
  // Worked out only when the outermost level changes: a number handed back from a call is boxed (and the frame
  // allocates nothing; nor does any call below take a fraction worked out here).
  if (top !== rig.top) {
    rig.top = top
    const ball = ballOf(top, rig.radius)
    g.composite.uniforms.uBallRadius.value = ball
    g.front.uniforms.uBallRadius.value = ball
  }
  g.composite.uniforms.uResolution.value.copy(rig.size)
  g.front.uniforms.uResolution.value.copy(rig.size)

  // VIEW's near range to WALK's as the camera glides onto the eye (walk: camera.ts walkEyeMix, 0 to 1), never in one
  // frame: the walking flag flips at once while the camera takes several to arrive.
  const k = walk <= 0 ? 0 : walk >= 1 ? 1 : walk
  const fogNear = fog ? fog.near : NO_FOG
  // With levels past the usual four the cloud's own fog ends where its outermost level does: the scene's (black at 300
  // in WALK) would hide all of them. Up close it is the scene's, as ever.
  const fogFar = fog ? Math.max(fog.far, top > FAR_HOLD_LEVELS ? rig.radius * 2 ** top : 0, fogNear + 1e-3) : NO_FOG * 2
  // What every level's material shares (levelMaterial), set once for them all.
  // Written field by field: a fraction handed to a call that is not inlined is boxed, every frame.
  const pu = g.puffs.uniforms
  pu.uTime.value = time
  const nf = pu.uNearFade.value as Vector3
  nf.x = NEAR_VIEW[0] + (NEAR_WALK[0] - NEAR_VIEW[0]) * k
  nf.y = NEAR_VIEW[1] + (NEAR_WALK[1] - NEAR_VIEW[1]) * k
  nf.z = NEAR_VIEW[2] + (NEAR_WALK[2] - NEAR_VIEW[2]) * k
  pu.uNow.value = now
  ;(pu.uCentre.value as Vector3).copy(rig.centre)
  const fv = pu.uFog.value as Vector2
  fv.x = fogNear
  fv.y = fogFar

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
      const hold = m.uniforms.uFarHold.value as Vector2
      hold.x = top > FAR_HOLD_LEVELS ? rig.radius * 2 ** FAR_HOLD_LEVELS : NO_FOG
      hold.y = top > FAR_HOLD_LEVELS ? FAR_HOLD_POWER : 0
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
    // The composites read the chunk mask along their sight lines: from this frame's camera, as the puffs were drawn.
    viewChunkMask(sharedChunkMask(), camera.matrixWorld)
  } finally {
    camera.layers.disable(NEBULA_LAYER)
    gl.setRenderTarget(was)
    gl.setClearColor(rig.clear, alpha)
    gl.autoClear = autoClear
  }
}
