/**
 * bodySnapshot.ts - a still of a sprite's designed body for the CODEX's picture (hud/SpriteArt.tsx): the same shader
 * and the same genome as in the scene (scene/sprites/bodyShader.ts, bodyDesigns.ts), drawn once into a small canvas of
 * its own, in its design's pose (the lab's), at rest. So a Wire jelly's tile is a Wire jelly, not a scatter of lights.
 *
 * One small WebGL canvas, made when a picture is first asked for and let go a few seconds after the last; each
 * sprite's picture kept by its id. Where there is no WebGL (a test, an old browser) there is no picture, and the tile
 * keeps its lights.
 */

import {
  AddEquation,
  CustomBlending,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NearestFilter,
  OneFactor,
  PerspectiveCamera,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderer,
  ZeroFactor,
} from 'three'
import { kindById } from '../lib/sprites/kinds'
import { bodyById } from '../scene/sprites/bodies'
import { BODY_DESIGNS, bodyTemplate } from '../scene/sprites/bodyDesigns'
import { BODY_FRAG, BODY_VERT_HEAD, BODY_VERT_MAIN } from '../scene/sprites/bodyShader'
import { LAMP_CELLS, LAMP_FRAMES, lampFrames, lampRung } from '../scene/sprites/lampFrames'
import { lifeTexture } from '../scene/sprites/lifeShips'

/** The picture's side in pixels: the tile's 58 CSS pixels, twice over. */
export const SNAPSHOT_PX = 116
/** The moment of its motion it is pictured at, seconds: past the start of every cycle, so nothing is folded away. */
const POSE_T = 2.3
/** The canvas is let go this long after the last picture. */
const IDLE_MS = 5000

export interface SnapshotSprite {
  id: string
  kindId?: string
  digest: Uint8Array
  lights: number
  side: 'pale' | 'blue' | 'red'
  hardness: number
  hue: number
}

const pictures = new Map<string, string | null>()
let gl: { renderer: WebGLRenderer; scene: Scene; camera: PerspectiveCamera; life: DataTexture } | null = null
let idle: ReturnType<typeof setTimeout> | null = null
let failed = false

/** The design a sprite is drawn with, or none (the Lights). */
export const snapshotDesign = (s: Pick<SnapshotSprite, 'kindId'>): string | undefined => (s.kindId ? bodyById(kindById(s.kindId)?.body).design : undefined)

function context(): typeof gl {
  if (gl || failed) return gl
  try {
    if (typeof document === 'undefined') throw new Error('no document')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = SNAPSHOT_PX
    const renderer = new WebGLRenderer({ canvas, alpha: false, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' })
    renderer.setPixelRatio(1)
    renderer.setSize(SNAPSHOT_PX, SNAPSHOT_PX, false)
    renderer.setClearColor(0x000000, 1)
    const camera = new PerspectiveCamera(32, 1, 0.1, 100)
    camera.position.set(0, 0, 6.2)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const life = lifeTexture()
    const lifeTex = new DataTexture(life.data as Uint8Array<ArrayBuffer>, life.width, life.height, RedFormat, UnsignedByteType)
    lifeTex.magFilter = lifeTex.minFilter = NearestFilter
    lifeTex.needsUpdate = true
    gl = { renderer, scene: new Scene(), camera, life: lifeTex }
  } catch {
    failed = true
    gl = null
  }
  return gl
}

function letGo(): void {
  if (!gl) return
  gl.life.dispose()
  gl.renderer.dispose()
  gl.renderer.forceContextLoss()
  gl = null
}

/**
 * The still of a sprite's body as a data URL, black where it has no light (the tile lays it on with `screen`), or null:
 * no designed body, no WebGL. Kept by the sprite's id.
 */
export function bodySnapshot(s: SnapshotSprite): string | null {
  const have = pictures.get(s.id)
  if (have !== undefined) return have
  const id = snapshotDesign(s)
  const design = id !== undefined ? BODY_DESIGNS[id] : undefined
  if (!design || s.digest.length < 32) { pictures.set(s.id, null); return null }
  const c = context()
  if (!c) return null
  const body = bodyById(design.id)
  const tone = body.tone ? body.tone(s) : [1, 1, 1, 1]
  const d = s.digest
  const tpl = bodyTemplate(design)
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('aP', new Float32BufferAttribute(tpl.P, 4))
  geometry.setAttribute('aQ', new Float32BufferAttribute(tpl.Q, 4))
  geometry.setIndex(tpl.idx)
  const f = new Vector3(...design.pose).normalize()
  const one = (name: string, v: number[]): void => { geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(v), v.length)) }
  one('iPos', [0, 0, 0])
  one('iFwd', [f.x, f.y, f.z, 0])
  one('iCol', [tone[0], tone[1], tone[2], tone[3]])
  one('iDna', [d[20] / 255, d[21] / 255, d[22] / 255, d[23] / 255])
  one('iDna2', [d[25] / 255, d[26] / 255, d[27] / 255, d[28] / 255])
  // Large kinds pictured smaller, so each fills the frame about alike.
  const scale = 1.05 / Math.max(1, design.size * 0.75)
  one('iState', [(d[29] / 255) * Math.PI * 2, 0, scale, design.extra ? design.extra({ dna: d, lights: s.lights, sinceBlockS: 1e6 }) : 0])
  geometry.instanceCount = 1
  const grid = new DataTexture(design.id === 'grid' ? lampFrames(d, lampRung(d[25])) as Uint8Array<ArrayBuffer> : new Uint8Array(LAMP_CELLS * LAMP_FRAMES), LAMP_CELLS, LAMP_FRAMES, RedFormat, UnsignedByteType)
  grid.magFilter = grid.minFilter = NearestFilter
  grid.needsUpdate = true
  const cam = c.camera
  const e = cam.matrixWorld.elements
  const material = new ShaderMaterial({
    uniforms: {
      uTime: { value: POSE_T }, uOn: { value: 1 }, uRes: { value: new Vector2(SNAPSHOT_PX, SNAPSHOT_PX) },
      uPx: { value: (SNAPSHOT_PX / 2) * cam.projectionMatrix.elements[5] }, uMinPx: { value: 0.9 },
      uFog: { value: new Vector2(1e9, 2e9) }, uCamR: { value: new Vector3(e[0], e[1], e[2]) }, uCamU: { value: new Vector3(e[4], e[5], e[6]) },
      uCamPos: { value: new Vector3(e[12], e[13], e[14]) }, uLife: { value: c.life }, uGrid: { value: grid },
    },
    vertexShader: BODY_VERT_HEAD + design.glsl + BODY_VERT_MAIN,
    fragmentShader: BODY_FRAG,
    defines: { BODY_NO_MARK: 1 },
    depthWrite: false, depthTest: false, transparent: true, side: DoubleSide, forceSinglePass: true,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  c.scene.add(mesh)
  let url: string | null = null
  try {
    c.renderer.render(c.scene, cam)
    url = c.renderer.domElement.toDataURL('image/png')
  } catch {
    url = null
  }
  c.scene.remove(mesh)
  geometry.dispose(); material.dispose(); grid.dispose()
  pictures.set(s.id, url)
  if (idle) clearTimeout(idle)
  idle = setTimeout(letGo, IDLE_MS)
  return url
}
