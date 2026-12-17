/**
 * FarShardDots.tsx: the world shards and seeds too small on screen to draw:
 * a world shard as one glint, a seed as one dot, each kind in one points draw
 * (scene/farCull.ts, FarShardGlints.tsx). Also the one place the size cull
 * runs, once a frame, for every world shard and seed.
 *
 * A world shard under 2 px across on screen is hidden and is a glint from
 * that frame (owner, 2026-12-17: "the shards are too small to draw at 2^14";
 * the glint used to wait for WorldShards' own cull, about 22 doublings past
 * the shard's unit, and the plain dot below in between). The same draw
 * carries the glints of the shards WorldShards does not mount at all
 * (culledGlints), so a town half hidden and half culled is grouped and flares
 * as one. At rest a glint is the dot described below, to the pixel. A seed
 * keeps the plain dot: the owner asked for shards.
 *
 * Mounted beside WorldShards and WorldSeeds in the scene's root group, so a
 * shard's positioned group and its dot share a frame: the dot is drawn at the
 * group's position. The dots' colours and count are written again only when
 * the set of hidden shards changes; their places are checked each frame (a
 * landing moves every shard) and sent to the GPU only when one moved. The
 * buffers grow by doubling and are never made smaller; nothing else is
 * allocated in a frame.
 *
 * Each dot is as wide as its shard's sphere is on screen, from 2 px (where a
 * shard is hidden, a radius of HIDE_BELOW_PX) to 4 px (where it is shown
 * again, SHOW_ABOVE_PX): as the camera comes in the dot grows to the size the
 * shard appears at, so the shard taking its place does not pop.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, BufferAttribute, BufferGeometry, DynamicDrawUsage, FrontSide, InstancedBufferAttribute, InstancedMesh, MeshBasicMaterial, Vector2, type Group, type PerspectiveCamera, type Points, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three'
import { projScaleOf } from '../lib/markerSize'
import { FOV } from './camera'
import { createDiscMaterial, sizeDisc, withDiscColors, type DiscProfile } from './pointDisc'
import { DOTS_ORDER, basicFaceProps } from './shardFaces'
import { SHARD_FACES_TONE_MAPPED } from './shardLight'
import { patchHeadlamp } from './headlamp'
import { BOX_FADE_STEPS, DOT_STEPS_MAX, DOT_STEPS_MIN, DOT_STEP_PX, dotSteps, farCull, type FarCull } from './farCull'
import { FarGlints, glintFitter, glintMaterial, type GlintEye } from './FarShardGlints'

/** A dot from as wide as the shard was when it was hidden to as wide as it is when shown again (twice each radius), at any distance. */
export const FAR_SHARD_DOT: DiscProfile = { size: 0, minPx: DOT_STEPS_MIN * DOT_STEP_PX, maxPx: DOT_STEPS_MAX * DOT_STEP_PX, glow: 0.6 }

/** A dot's width, CSS px, for a shard `radiusPx` in radius on screen (farCull dotSteps). */
export function dotPx(radiusPx: number): number {
  return dotSteps(radiusPx) * DOT_STEP_PX
}

/** The disc shader's size line (scene/pointDisc.ts), which the dots' material replaces with a size of each dot's own. */
export const DISC_SIZE_LINE = 'vPx = clamp(uSize * attenuation, uMinPx * uDpr, uMaxPx * uDpr);'

/**
 * The disc material with each dot's width read from its `aSteps` (steps of
 * DOT_STEP_PX, held to the profile's floor and ceiling) instead of the
 * profile's world size.
 * The rest of the disc (feather, glow, headlamp, fog) as every shard's dots.
 */
export function dotMaterial(): ReturnType<typeof createDiscMaterial> {
  const m = createDiscMaterial(FAR_SHARD_DOT, 1, true)
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('attribute vec3 aColor;', 'attribute vec3 aColor;\n  attribute float aSteps;')
      .replace(DISC_SIZE_LINE, `vPx = clamp(aSteps * ${DOT_STEP_PX.toFixed(4)}, uMinPx, uMaxPx) * uDpr;`)
  }
  return m
}

/** The first number of dots the buffers hold. */
const FIRST_CAPACITY = 64

/** The canvas's CSS size, read into one vector. */
const canvasSize = new Vector2()

/** The dots' buffers: a geometry and the arrays under it, with room for `capacity` dots. */
export interface DotBuffers {
  geometry: BufferGeometry
  positions: Float32Array
  colors: Float32Array
  /** Each dot's width in steps of DOT_STEP_PX (farCull dotSteps). */
  sizes: Float32Array
  capacity: number
}

export function dotBuffers(capacity: number): DotBuffers {
  const positions = new Float32Array(capacity * 3)
  const colors = new Float32Array(capacity * 3)
  const sizes = new Float32Array(capacity)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage))
  withDiscColors(geometry, new BufferAttribute(colors, 3).setUsage(DynamicDrawUsage))
  geometry.setAttribute('aSteps', new BufferAttribute(sizes, 1).setUsage(DynamicDrawUsage))
  geometry.setDrawRange(0, 0)
  return { geometry, positions, colors, sizes, capacity }
}

/**
 * The dots for `cull`'s hidden shards written into `buf`: colours and count
 * when `changed` (the set changed), places and widths always, each attribute marked for
 * upload only when something in it changed. Returns the buffers to draw,
 * new ones (the old disposed) when the set outgrew them.
 */
export function writeDots(cull: FarCull, buf: DotBuffers, changed: boolean): DotBuffers {
  const dots = cull.dots
  const n = cull.dotCount
  if (n > buf.capacity) {
    let capacity = buf.capacity
    while (capacity < n) capacity *= 2
    buf.geometry.dispose()
    buf = dotBuffers(capacity)
    changed = true
  }
  const pos = buf.positions
  const sizes = buf.sizes
  let moved = changed
  let grew = changed
  for (let i = 0; i < n; i++) {
    const e = dots[i]!
    const p = e.at!.position
    const j = i * 3
    if (pos[j] !== Math.fround(p.x) || pos[j + 1] !== Math.fround(p.y) || pos[j + 2] !== Math.fround(p.z)) {
      pos[j] = p.x; pos[j + 1] = p.y; pos[j + 2] = p.z
      moved = true
    }
    // Whole steps, so nothing here is a fraction (DOT_STEP_PX is applied in the shader).
    const steps = e.dotSteps
    if (sizes[i] !== steps) { sizes[i] = steps; grew = true }
  }
  if (moved) buf.geometry.getAttribute('position').needsUpdate = true
  if (grew) buf.geometry.getAttribute('aSteps').needsUpdate = true
  if (changed) {
    const col = buf.colors
    for (let i = 0; i < n; i++) {
      const e = dots[i]!
      col[i * 3] = e.r; col[i * 3 + 1] = e.g; col[i * 3 + 2] = e.b
    }
    buf.geometry.getAttribute('aColor').needsUpdate = true
    buf.geometry.setDrawRange(0, n)
  }
  return buf
}

/**
 * The boxes' material: a world face's (opaque, bloom-blind, front faces only:
 * a closed box needs no backs), shaded by the headlamp, with each instance's
 * share (`aFade`, 0..1) dithered: a pixel is drawn where a fixed noise of its
 * screen position is under the share, so a box half faded is every other
 * pixel, needing no sort and no blend.
 */
export const BOX_FADE_LINE = 'if (vFade < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= vFade) discard;'
export function boxMaterial(): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ side: FrontSide, toneMapped: SHARD_FACES_TONE_MAPPED, ...basicFaceProps(1, { ghost: false, world: true }) })
  m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    patchHeadlamp(shader, true)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vFade;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvFade = aFade;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFade;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n\t${BOX_FADE_LINE}`)
  }
  m.customProgramCacheKey = () => 'far-boxes-1'
  return m
}

/** The first number of boxes the buffers hold. */
const FIRST_BOXES = 64

/** The boxes' instanced mesh and the arrays under it, with room for `capacity` boxes. */
export interface BoxBuffers {
  mesh: InstancedMesh
  /** Each box's matrix: a scale and a place, column-major. */
  matrices: Float32Array
  colors: Float32Array
  /** Each box's share, 0..1 (BOX_FADE_STEPS steps). */
  fades: Float32Array
  capacity: number
}

export function boxBuffers(capacity: number, material: MeshBasicMaterial): BoxBuffers {
  const geometry = new BoxGeometry(1, 1, 1)
  const mesh = new InstancedMesh(geometry, material, capacity)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  const matrices = mesh.instanceMatrix.array as Float32Array
  const colors = new Float32Array(capacity * 3)
  mesh.instanceColor = new InstancedBufferAttribute(colors, 3).setUsage(DynamicDrawUsage)
  const fades = new Float32Array(capacity)
  geometry.setAttribute('aFade', new InstancedBufferAttribute(fades, 1).setUsage(DynamicDrawUsage))
  mesh.count = 0
  mesh.frustumCulled = false
  mesh.name = 'far-shard-boxes'
  mesh.raycast = noRaycast
  return { mesh, matrices, colors, fades, capacity }
}

/**
 * The boxes for `cull`'s boxed shards written into `buf`: colours and count
 * when the set changed (`changed`), places, sizes and shares always, each
 * marked for upload only when something in it changed. Returns the buffers
 * to draw: new ones (the old geometry disposed) when the set outgrew them.
 */
export function writeBoxes(cull: FarCull, buf: BoxBuffers, changed: boolean): BoxBuffers {
  const list = cull.boxes
  const n = cull.boxCount
  if (n > buf.capacity) {
    let capacity = buf.capacity
    while (capacity < n) capacity *= 2
    buf.mesh.geometry.dispose()
    buf.mesh.dispose()
    buf = boxBuffers(capacity, buf.mesh.material as MeshBasicMaterial)
    changed = true
  }
  const m = buf.matrices
  const fades = buf.fades
  let moved = changed
  let faded = changed
  for (let i = 0; i < n; i++) {
    const e = list[i]!
    const p = e.at!.position
    const k = e.scale
    const sx = (e.bx1 - e.bx0) * k, sy = (e.by1 - e.by0) * k, sz = (e.bz1 - e.bz0) * k
    const tx = p.x + ((e.bx0 + e.bx1) / 2) * k, ty = p.y + ((e.by0 + e.by1) / 2) * k, tz = p.z + ((e.bz0 + e.bz1) / 2) * k
    const j = i * 16
    if (m[j] !== Math.fround(sx) || m[j + 5] !== Math.fround(sy) || m[j + 10] !== Math.fround(sz) || m[j + 12] !== Math.fround(tx) || m[j + 13] !== Math.fround(ty) || m[j + 14] !== Math.fround(tz) || m[j + 15] !== 1) {
      m[j] = sx; m[j + 1] = 0; m[j + 2] = 0; m[j + 3] = 0
      m[j + 4] = 0; m[j + 5] = sy; m[j + 6] = 0; m[j + 7] = 0
      m[j + 8] = 0; m[j + 9] = 0; m[j + 10] = sz; m[j + 11] = 0
      m[j + 12] = tx; m[j + 13] = ty; m[j + 14] = tz; m[j + 15] = 1
      moved = true
    }
    // Whole steps in the entry; the share is written as a float32 here only.
    const share = e.fade / BOX_FADE_STEPS
    if (fades[i] !== Math.fround(share)) { fades[i] = share; faded = true }
  }
  if (moved) buf.mesh.instanceMatrix.needsUpdate = true
  if (faded) buf.mesh.geometry.getAttribute('aFade').needsUpdate = true
  if (changed) {
    const col = buf.colors
    for (let i = 0; i < n; i++) {
      const e = list[i]!
      col[i * 3] = e.fr; col[i * 3 + 1] = e.fg; col[i * 3 + 2] = e.fb
    }
    buf.mesh.instanceColor!.needsUpdate = true
    buf.mesh.count = n
  }
  return buf
}

/** A dot takes no taps: the shard it replaces is too small to aim at (TapTarget MIN_VISIBLE_PX). */
function noRaycast(): void {}

export function FarShardDots(): JSX.Element {
  // The hidden seeds' dots (farCull `dots`).
  const points = useRef<Points>(null)
  const buf = useRef<DotBuffers | null>(null)
  buf.current ??= dotBuffers(FIRST_CAPACITY)
  const material = useMemo(dotMaterial, [])
  const fit = useMemo(() => (renderer: WebGLRenderer) => { sizeDisc(material, renderer.getPixelRatio(), renderer.getSize(canvasSize).y) }, [material])
  // The hidden world shards' glints, with the glints of those WorldShards does not mount (FarShardGlints.tsx): one draw.
  const glintPoints = useRef<Points>(null)
  const glints = useRef<FarGlints | null>(null)
  glints.current ??= new FarGlints()
  const glintMat = useMemo(glintMaterial, [])
  const glintFit = useMemo(() => glintFitter(glintMat, glints), [glintMat])
  const eye = useMemo<GlintEye>(() => ({ x: 0, y: 0, z: 0, radPerPx: 0 }), [])
  const boxHolder = useRef<Group>(null)
  const boxMat = useMemo(boxMaterial, [])
  const boxes = useRef<BoxBuffers | null>(null)
  boxes.current ??= boxBuffers(FIRST_BOXES, boxMat)

  useFrame((state) => {
    const cam = state.camera as PerspectiveCamera
    const projScale = projScaleOf(state.size.height, cam.fov ?? FOV)
    const now = performance.now()
    const changed = farCull.frame(cam.position, projScale, now)
    const was = buf.current!
    const dots = writeDots(farCull, was, changed)
    buf.current = dots
    eye.x = cam.position.x; eye.y = cam.position.y; eye.z = cam.position.z
    eye.radPerPx = 1 / projScale
    const g = glints.current!
    const glintBuf = g.frame(farCull, eye, now)
    const wasBoxes = boxes.current!
    const nowBoxes = writeBoxes(farCull, wasBoxes, farCull.boxesChanged)
    boxes.current = nowBoxes
    const holder = boxHolder.current
    if (holder && nowBoxes.mesh.parent !== holder) {
      if (wasBoxes.mesh.parent) wasBoxes.mesh.parent.remove(wasBoxes.mesh)
      holder.add(nowBoxes.mesh)
    }
    const anyBoxes = farCull.boxCount > 0
    if (nowBoxes.mesh.visible !== anyBoxes) nowBoxes.mesh.visible = anyBoxes
    const gp = glintPoints.current
    if (gp) {
      if (gp.geometry !== glintBuf.geometry) gp.geometry = glintBuf.geometry
      // Drawn while any slot is: a freed slot's width 0 must reach the GPU (three sends nothing for points it does not draw).
      const anyGlints = g.slots > 0
      if (gp.visible !== anyGlints) gp.visible = anyGlints
    }
    const p = points.current
    if (!p) return
    if (p.geometry !== dots.geometry) p.geometry = dots.geometry
    const any = farCull.dotCount > 0
    if (p.visible !== any) p.visible = any
  })

  // Gone: every shard shown again, and the buffers freed.
  useEffect(() => () => {
    farCull.restore()
    buf.current?.geometry.dispose()
    glints.current?.buf.geometry.dispose()
    const b = boxes.current
    if (b) { b.mesh.removeFromParent(); b.mesh.geometry.dispose(); b.mesh.dispose() }
  }, [])
  useEffect(() => () => material.dispose(), [material])
  useEffect(() => () => glintMat.dispose(), [glintMat])
  useEffect(() => () => boxMat.dispose(), [boxMat])

  // DOTS_ORDER: after the blocks' cubes (order 0), which a glint inside one is drawn over (blockShells.ts).
  return (
    <>
      <points ref={points} name="far-shard-dots" geometry={buf.current.geometry} material={material} visible={false} frustumCulled={false} renderOrder={DOTS_ORDER} raycast={noRaycast} onBeforeRender={fit} />
      <points ref={glintPoints} name="far-shard-glints" geometry={glints.current.buf.geometry} material={glintMat} visible={false} frustumCulled={false} renderOrder={DOTS_ORDER} raycast={noRaycast} onBeforeRender={glintFit} />
      <group ref={boxHolder} name="far-shard-boxes-holder" />
    </>
  )
}
