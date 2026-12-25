/**
 * bodyMeshes.ts - the designed sprite bodies on screen: one instanced mesh a design (bodyDesigns.ts), drawn straight
 * into the frame at full resolution with the shader in bodyShader.ts (line-work drawn into the lights' half-size buffer
 * goes soft: DESIGNS.md "Draw at full resolution"). The field (spriteField.ts) writes each design's instances into its
 * BodyBatch; this hands them to the GPU, sets the shared uniforms, and shows a mesh only while it has a body to draw.
 *
 * The meshes are in the world (iPos is a world position): the group they are in stands at the origin. They show in the
 * view they are drawn for and in no other (uOn: a portal's camera sees none of them, as it sees none of the lights).
 * With reduced motion their clock stands still: a body holds its pose, as a sprite's lights hold their breath.
 *
 * No React and no store here.
 */

import {
  AddEquation,
  MinEquation,
  CustomBlending,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  FloatType,
  Group,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NearestFilter,
  OneFactor,
  RedFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  ZeroFactor,
  type Camera,
  type TextureDataType,
} from 'three'
import { BODY_FRAG, BODY_VERT_HEAD, BODY_VERT_MAIN } from './bodyShader'
import { bodyTemplate } from './bodyDesigns'
import { LAMP_CELLS, LAMP_FRAMES } from './lampFrames'
import { lifeTexture } from './lifeShips'
import { BODY_CAP, newBodyBatches, type BodyBatch } from './spriteField'
import { SPRITE_ORDER } from './spriteLights'

/** A line's least half width, in CSS pixels (the lab's). */
export const BODY_MIN_LINE_PX = 0.62

/** What the meshes need of a frame. */
export interface BodyFrame {
  camera: Camera
  /** Drawing buffer, device pixels. */
  width: number
  height: number
  dpr: number
  /** Device pixels a world unit covers at a depth of one (spriteField FieldView pxPerUnit). */
  pxPerUnit: number
  /** Seconds, the bodies' clock. */
  t: number
  fog: { near: number; far: number } | null
}

export interface BodyMeshes {
  group: Group
  batches: Map<string, BodyBatch>
  /** After the field's fill: every batch to the GPU, the uniforms for this frame. */
  update(f: BodyFrame): void
  /** How many meshes and bodies are drawn now (for the dev stats). */
  drawn(): { meshes: number; bodies: number }
  dispose(): void
}

/** Whether the frame drawn into can hold the bloom mark: a float one (hudGlow.ts holdsBloomPart). */
export const bodyMarks = (type: TextureDataType): boolean => type === HalfFloatType || type === FloatType

export function newBodyMeshes(type: TextureDataType): BodyMeshes {
  const group = new Group()
  group.name = 'sprite-bodies'
  const batches = newBodyBatches()
  const life = lifeTexture()
  const lifeTex = new DataTexture(life.data as Uint8Array<ArrayBuffer>, life.width, life.height, RedFormat, UnsignedByteType)
  lifeTex.magFilter = lifeTex.minFilter = NearestFilter
  lifeTex.needsUpdate = true
  const gridBatch = batches.get('grid')
  const gridTex = new DataTexture((gridBatch?.lamp?.rows ?? new Uint8Array(LAMP_CELLS * LAMP_FRAMES)) as Uint8Array<ArrayBuffer>, LAMP_CELLS, gridBatch?.lamp ? BODY_CAP * LAMP_FRAMES : LAMP_FRAMES, RedFormat, UnsignedByteType)
  gridTex.magFilter = gridTex.minFilter = NearestFilter
  gridTex.needsUpdate = true
  const shared = {
    uTime: { value: 0 }, uOn: { value: 0 }, uRes: { value: new Vector2(1, 1) }, uPx: { value: 1 }, uMinPx: { value: 1 },
    uFog: { value: new Vector2(1e9, 2e9) }, uCamR: { value: new Vector3() }, uCamU: { value: new Vector3() }, uCamPos: { value: new Vector3() },
    uLife: { value: lifeTex }, uGrid: { value: gridTex },
  }
  const marks = bodyMarks(type)
  let drawnFor: Camera | null = null
  const meshes: { mesh: Mesh; geometry: InstancedBufferGeometry; batch: BodyBatch; attrs: InstancedBufferAttribute[] }[] = []
  for (const batch of batches.values()) {
    const tpl = bodyTemplate(batch.design)
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('aP', new Float32BufferAttribute(tpl.P, 4))
    geometry.setAttribute('aQ', new Float32BufferAttribute(tpl.Q, 4))
    geometry.setIndex(tpl.idx)
    const attrs: InstancedBufferAttribute[] = []
    const mk = (name: string, array: Float32Array, size: number): void => {
      const a = new InstancedBufferAttribute(array, size)
      a.setUsage(DynamicDrawUsage)
      geometry.setAttribute(name, a)
      attrs.push(a)
    }
    mk('iPos', batch.pos, 3); mk('iFwd', batch.fwd, 4); mk('iCol', batch.col, 4); mk('iDna', batch.dna, 4); mk('iDna2', batch.dna2, 4); mk('iState', batch.state, 4)
    geometry.instanceCount = 0
    const material = new ShaderMaterial({
      uniforms: shared,
      vertexShader: BODY_VERT_HEAD + batch.design.glsl + BODY_VERT_MAIN,
      fragmentShader: BODY_FRAG,
      defines: marks ? {} : { BODY_NO_MARK: 1 },
      depthWrite: false, depthTest: true, transparent: true, side: DoubleSide, forceSinglePass: true,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor,
      // In a float frame the least alpha wins: a core's mark (-2.22) holds however many of a body's own parts cross it,
      // and everything else writes an alpha far above any the frame holds, so what is behind a body keeps its own mark.
      // In an 8-bit frame the alpha is left alone.
      blendEquationAlpha: marks ? MinEquation : AddEquation, blendSrcAlpha: marks ? OneFactor : ZeroFactor, blendDstAlpha: OneFactor,
      // The bodies never rest, so their uniforms do not count as the view moving (lib/frameGate).
      userData: { ambient: true },
    })
    const mesh = new Mesh(geometry, material)
    mesh.name = `sprite-body-${batch.design.id}`
    mesh.frustumCulled = false
    mesh.renderOrder = SPRITE_ORDER
    mesh.visible = false
    mesh.userData = { ambientGeometry: true }
    mesh.raycast = () => {}
    mesh.onBeforeRender = (_r, _s, camera) => { shared.uOn.value = camera === drawnFor ? 1 : 0 }
    group.add(mesh)
    meshes.push({ mesh, geometry, batch, attrs })
  }

  return {
    group,
    batches,
    update(f) {
      drawnFor = f.camera
      const e = f.camera.matrixWorld.elements
      shared.uCamR.value.set(e[0], e[1], e[2])
      shared.uCamU.value.set(e[4], e[5], e[6])
      shared.uCamPos.value.set(e[12], e[13], e[14])
      shared.uRes.value.set(f.width, f.height)
      shared.uPx.value = f.pxPerUnit
      shared.uMinPx.value = BODY_MIN_LINE_PX * f.dpr
      shared.uTime.value = f.t
      if (f.fog) shared.uFog.value.set(f.fog.near, f.fog.far)
      else shared.uFog.value.set(1e9, 2e9)
      for (const m of meshes) {
        const n = m.batch.n
        if (n > 0 || m.geometry.instanceCount > 0) for (const a of m.attrs) { a.needsUpdate = true; a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize) }
        m.geometry.instanceCount = n
        m.mesh.visible = n > 0
      }
      if (gridBatch?.lamp?.dirty) { gridTex.needsUpdate = true; gridBatch.lamp.dirty = false }
    },
    drawn() {
      let ms = 0, bs = 0
      for (const m of meshes) if (m.batch.n > 0) { ms++; bs += m.batch.n }
      return { meshes: ms, bodies: bs }
    },
    dispose() {
      for (const m of meshes) { m.geometry.dispose(); (m.mesh.material as ShaderMaterial).dispose() }
      lifeTex.dispose()
      gridTex.dispose()
    },
  }
}
