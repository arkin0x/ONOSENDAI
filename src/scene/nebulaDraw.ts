/**
 * nebulaDraw.ts - how the terrain's nebulas are drawn each frame
 * (scene/TerrainNebula.tsx): the small buffer the puffs are added into, the
 * composite that lays it over the screen first of everything, and their
 * materials. No React and no store here, so a browser test can draw it alone.
 */

import {
  Color,
  CustomBlending,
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
  WebGLRenderTarget,
  type Camera,
  type Mesh,
  type TextureDataType,
  type WebGLRenderer,
} from 'three'
import { composerBufferType } from './composerBudget'
import { BG } from '../lib/palette'
import {
  COMPOSITE_FRAGMENT, COMPOSITE_VERTEX, makeNoise, NEBULA_COLOURS, NEBULA_PUFFS, NOISE_SIZE, PUFF_FRAGMENT, PUFF_VERTEX,
} from './nebulaPuffs'

/**
 * The cloud's place in the frame: before everything else drawn, opaque or
 * not, so nothing is ever behind it. The lowest order in the scene is the
 * hyperspace cone's lines at -10 (HyperspaceCone.tsx), and those are
 * see-through, drawn after every opaque thing anyway.
 */
export const NEBULA_ORDER = -20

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

/** The puffs' material: each adds its light into the buffer. */
export function puffMaterial(scale: number, radius: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: PUFF_VERTEX,
    fragmentShader: PUFF_FRAGMENT,
    uniforms: {
      uNow: { value: performance.now() / 1000 },
      uFadeIn: { value: FADE_IN_S },
      uTime: { value: 0 },
      // The dots' own ball (ShaderPointField): full out to here, nothing by the volume's radius.
      uFadeStart: { value: radius * 0.45 },
      uFadeRadius: { value: radius },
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
      uResolution: { value: new Vector2(1, 1) },
      // See COMPOSITE_FRAGMENT: the mark in a half-float buffer, the page's colour in an 8-bit one.
      uMark: { value: lowPrecision ? 0 : BLOOM_BLIND_ALPHA },
      uFloor: { value: lowPrecision ? new Color(BG) : new Color(0, 0, 0) },
      // The ball the puffs fade out by, and a little for a merged puff's reach past it.
      uBallRadius: { value: radius * 1.15 },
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

/** What the nebula keeps from frame to frame: its buffer and materials (made at the first frame that draws), and scratch, so a frame allocates nothing. */
export interface NebulaRig {
  gpu: { target: WebGLRenderTarget; puffs: ShaderMaterial; composite: ShaderMaterial; type: TextureDataType } | null
  /** The volume's radius in cells, which the puffs fade out by. */
  radius: number
  size: Vector2
  clear: Color
  /** The camera the buffer was drawn from this frame: the composite shows it only in that camera's view, never a portal's. */
  drawnFor: Camera | null
}

export function newNebulaRig(radius: number): NebulaRig {
  return { gpu: null, radius, size: new Vector2(), clear: new Color(), drawnFor: null }
}

export function disposeNebulaRig(rig: NebulaRig): void {
  rig.gpu?.target.dispose()
  rig.gpu?.puffs.dispose()
  rig.gpu?.composite.dispose()
  rig.gpu = null
  rig.drawnFor = null
}

/** The renderer as a frame of the nebula uses it. */
export type NebulaRenderer = Pick<WebGLRenderer, 'getDrawingBufferSize' | 'getContext' | 'getRenderTarget' | 'setRenderTarget' | 'getClearColor' | 'getClearAlpha' | 'setClearColor' | 'clear' | 'render' | 'autoClear'>

/**
 * One frame: the puffs added into the nebula buffer from `camera`, and the
 * composite shown or hidden. Nothing while there are no puffs. Leaves the
 * renderer's target, clear colour and autoClear as it found them.
 */
export function drawNebulaBuffer(rig: NebulaRig, gl: NebulaRenderer, camera: Camera, time: number, puffs: Mesh, composite: Mesh, count: number, walk = 0): void {
  const empty = count === 0
  if (composite.visible === empty) composite.visible = !empty
  rig.drawnFor = null
  if (empty) return

  gl.getDrawingBufferSize(rig.size)
  const w = Math.max(1, Math.ceil(rig.size.x / NEBULA_DIV))
  const h = Math.max(1, Math.ceil(rig.size.y / NEBULA_DIV))
  if (!rig.gpu) {
    const type = composerBufferType(gl.getContext())
    const low = type === UnsignedByteType
    const scale = low ? LOW_PRECISION_SCALE : 1
    const target = new WebGLRenderTarget(w, h, { type, depthBuffer: false, stencilBuffer: false, magFilter: LinearFilter, minFilter: LinearFilter, generateMipmaps: false })
    rig.gpu = { target, puffs: puffMaterial(scale, rig.radius), composite: compositeMaterial(target, scale, low, rig.radius), type }
  }
  const g = rig.gpu
  if (g.target.width !== w || g.target.height !== h) g.target.setSize(w, h)
  if (puffs.material !== g.puffs) puffs.material = g.puffs
  if (composite.material !== g.composite) composite.material = g.composite

  const pu = g.puffs.uniforms
  pu.uTime.value = time
  // VIEW's near range to WALK's as the camera glides onto the eye (walk: camera.ts walkEyeMix, 0 to 1), never in one
  // frame: the walking flag flips at once while the camera takes several to arrive.
  const k = walk <= 0 ? 0 : walk >= 1 ? 1 : walk
  ;(pu.uNearFade.value as Vector3).set(
    NEAR_VIEW[0] + (NEAR_WALK[0] - NEAR_VIEW[0]) * k,
    NEAR_VIEW[1] + (NEAR_WALK[1] - NEAR_VIEW[1]) * k,
    NEAR_VIEW[2] + (NEAR_WALK[2] - NEAR_VIEW[2]) * k,
  )
  // The births' clock (TerrainNebula nebulaGeometry), which the r3f clock is not.
  pu.uNow.value = performance.now() / 1000
  g.composite.uniforms.uResolution.value.copy(rig.size)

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
    // This frame's pose: a landing or a settled cursor moves the group, and the main render, which would bring its
    // matrices up to date, comes after this one (as HxWall, PointBillboards and Flares do).
    puffs.updateWorldMatrix(true, false)
    gl.render(puffs, camera)
    rig.drawnFor = camera
  } finally {
    camera.layers.disable(NEBULA_LAYER)
    gl.setRenderTarget(was)
    gl.setClearColor(rig.clear, alpha)
    gl.autoClear = autoClear
  }
}

