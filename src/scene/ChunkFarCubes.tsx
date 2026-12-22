/**
 * ChunkFarCubes.tsx - a dark grey box for each chunk with blocks past where
 * your field draws its blocks, all of them in one instanced draw (owner,
 * 2026-12-09: "when they disappear id like something to remain to indicate
 * they are there, maybe just a dark gray cube that fades in?"). Which chunks,
 * which box and how it fades are terrain/farCubes.ts's rules.
 *
 * Each box fades in where its chunk's blocks drop out: every pixel of it by
 * its own distance from the nearer of you and the look centre, across the band
 * the blocks drop in (terrain/fieldRing.ts fieldEdge), so blocks and box
 * cross over smoothly as you walk away, and a box never shows over blocks
 * still drawn in full. Past the boxes' reach (the fog's end) they are gone in
 * the fog, and fade away before it anyway. Near the camera they all but vanish
 * too (terrain/farCubes.ts cubeShareSeen), so a third-person view never looks
 * through a wall of them: past the band only, so the crossover is untouched.
 *
 * Subtle by design: one dark grey, a little see-through, each face shaded by
 * which way it looks as the blocks are (lib/terrain/mesh.ts SHADE), fogged
 * with the scene's own fog (radial, as everything else, scene/radialFog.ts)
 * and gone with it. No outline, no label. It never blooms: the bloom's tag
 * under it is dimmed by as much as it hides (scene/worldBloom.tsx). A box
 * takes no tap. Where a chunk's far copy comes (scene/FarCopies.tsx) its box
 * leaves over the same time the copy takes to come (FAR_COME_MS).
 *
 * A box never hides anything and never covers anything see-through. It draws
 * after the solid shard faces and before everything see-through
 * (CUBE_ORDER, between scene/shardFaces.ts's solid faces at 0 and
 * TRANSLUCENT_ORDER 1), depth tested and writing no depth. So solid things
 * behind a box (blocks, shards, placed items) are darkened by it, as fog
 * would, and still show; anything solid in front of it is untouched; and
 * everything see-through (vertex dots, glow halos, see-through faces and
 * blocks, the marks at MARK_ORDER) draws after it, over it, exactly as with no
 * box at all. Front faces only, the nearest drawn first (sorted by the camera
 * when it moves a few blocks). Where boxes stand in a row their shades stack
 * (two at 0.75 make about 0.94): near black either way, accepted over a
 * stencil pass.
 *
 * Nothing in a frame allocates: the boxes are picked again only when you or
 * the look centre change chunk, the field's blocks change (at most every
 * PICK_EVERY_MS), the reach or the band moves, or the field is new; the
 * instance buffers grow by doubling and never shrink.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  AddEquation, BoxGeometry, CustomBlending, DynamicDrawUsage, FrontSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, OneMinusSrcAlphaFactor, ShaderMaterial,
  SrcAlphaFactor, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4, ZeroFactor,
} from 'three'
import { headNow, offsetOf, terrainSession, type TerrainSession } from '../store/useTerrain'
import { othersRevision, othersVersion, sharedKeys } from '../store/terrainShare'
import { useCyberspace } from '../store/useCyberspace'
import { parseChunkKey } from '../lib/terrain/coords'
import { OPEN_GROUND } from '../lib/terrain/groundRevision'
import { SHADE } from '../lib/terrain/mesh'
import { TerrainWorld, type ChunkSlot } from '../lib/terrain/world'
import type { ViewAxes } from '../lib/space'
import { tvIsOn } from '../store/tvOn'
import { fieldEdge } from '../terrain/fieldRing'
import { FAR_COME_MS, farDrawn } from '../terrain/farTerrain'
import {
  CUBE_APPEAR_MS, CUBE_CAM_BLEND, CUBE_CAM_CLEAR, CUBE_CAM_LOOK_CLEAR, CUBE_CAM_LOOK_FULL, CUBE_FADE_OUT, CUBE_GREY, CUBE_OPACITY, ExtentMemory, boxFor, contentBox, cubeReach, pickCubes, smooth, type CellBox, type KnownChunk,
} from '../terrain/farCubes'
import { drawnAnchor, drawnScale, fieldMatrix, fieldVisible, lookCell } from './TerrainLayer'

/** How often at most the boxes are picked again while the field's blocks keep changing (mining, others' layers arriving). */
export const PICK_EVERY_MS = 500
/** The camera moves this far (blocks) before the boxes are sorted again, nearest first. */
export const SORT_MOVE_BLOCKS = 4
/** Each box stands this far out from its blocks (blocks), so its faces never fight theirs across the band. */
export const CUBE_PAD = 0.125
/**
 * The boxes' draw order: after the solid shard faces (scene/shardFaces.ts, at
 * 0), before everything see-through (TRANSLUCENT_ORDER 1 and up).
 */
export const CUBE_ORDER = 0.5
/** The first number of boxes the buffers hold. */
const FIRST_CAPACITY = 64

const vertex = /* glsl */ `
attribute float aAppear;
varying vec3 vField;
varying float vAppear;
varying float vShade;
#include <common>
#include <fog_pars_vertex>
void main() {
  // The box's place in the field, in blocks from the chunk you stand in (small numbers at any distance from the field's origin).
  vec4 field = instanceMatrix * vec4(position, 1.0);
  vField = field.xyz;
  vAppear = aAppear;
  // Which way the face looks, -x, +x, -y, +y, -z, +z, and its shade by that, as the blocks' faces (lib/terrain/mesh.ts SHADE).
  float shades[6] = float[6](${SHADE.map((v) => v.toFixed(3)).join(', ')});
  int f = abs(normal.x) > 0.5 ? (normal.x > 0.0 ? 1 : 0) : abs(normal.y) > 0.5 ? (normal.y > 0.0 ? 3 : 2) : (normal.z > 0.0 ? 5 : 4);
  vShade = shades[f];
  vec4 mvPosition = modelViewMatrix * field;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const fragment = /* glsl */ `
/** You and the look centre (you when there is none), in blocks from the chunk you stand in. */
uniform vec3 uYou;
uniform vec3 uLook;
/** The band's start and end, the boxes' reach and their fade out there, in blocks (terrain/farCubes.ts cubeShare). */
uniform vec4 uEdge;
/** The camera, in the same frame; its fade: clear, blend past the band's end; and the shares of its distance from the look that clear and fill (terrain/farCubes.ts cubeShareSeen). */
uniform vec3 uCam;
uniform vec2 uCamFade;
uniform vec2 uCamLook;
uniform vec3 uGrey;
uniform float uOpacity;
varying vec3 vField;
varying float vAppear;
varying float vShade;
#include <common>
#include <fog_pars_fragment>
float cheb(vec3 v) { vec3 a = abs(v); return max(a.x, max(a.y, a.z)); }
void main() {
  // Chebyshev from the nearer of you and the look centre, as the blocks drop (terrain/terrainMaterial.ts groupDropped).
  float d = min(cheb(vField - uYou), cheb(vField - uLook));
  float share = uOpacity * smoothstep(uEdge.x, uEdge.y, d) * (1.0 - smoothstep(uEdge.z - uEdge.w, uEdge.z, d)) * vAppear;
  // Near the camera, past the band: all but gone.
  float camLook = length(uCam - uLook);
  float cam = smoothstep(max(uCamFade.x, uCamLook.x * camLook), max(uEdge.y, uCamLook.y * camLook), length(vField - uCam));
  share *= mix(1.0, cam, smoothstep(uEdge.y, uEdge.y + uCamFade.y, d));
  // Where nothing of it shows, nothing is drawn, and nothing behind it is hidden.
  if (share < 0.004) discard;
  gl_FragColor = vec4(uGrey * vShade, share);
  #include <fog_fragment>
  #ifdef USE_FOG
  // Gone with the fog, as a shard is: never a dark shape over what lies past the fog's end.
  gl_FragColor.a *= 1.0 - fogFactor;
  #endif
}
`

/** The boxes' material: fogged, see-through, depth tested, writing no depth, never blooming. */
export function makeFarCubeMaterial(): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: UniformsUtils.merge([UniformsLib.fog, {
      uYou: { value: new Vector3() },
      uLook: { value: new Vector3() },
      uEdge: { value: new Vector4(1e9, 2e9, 3e9, CUBE_FADE_OUT) },
      uCam: { value: new Vector3() },
      uCamFade: { value: new Vector2(CUBE_CAM_CLEAR, CUBE_CAM_BLEND) },
      uCamLook: { value: new Vector2(CUBE_CAM_LOOK_CLEAR, CUBE_CAM_LOOK_FULL) },
      uGrey: { value: new Vector3(...CUBE_GREY) },
      uOpacity: { value: CUBE_OPACITY },
    }]),
    fog: true,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: FrontSide,
    // Its colour over what is behind; the alpha there (the bloom's tag) dimmed by as much as the box hides.
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: SrcAlphaFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
  })
  m.name = 'terrain-far-cubes'
  return m
}

/** The boxes' instanced mesh and the arrays under it, with room for `capacity` boxes. */
interface CubeBuffers { mesh: InstancedMesh; matrices: Float32Array; appear: Float32Array; capacity: number }

function cubeBuffers(capacity: number, material: ShaderMaterial): CubeBuffers {
  const geometry = new BoxGeometry(1, 1, 1)
  const mesh = new InstancedMesh(geometry, material, capacity)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  const appear = new Float32Array(capacity)
  geometry.setAttribute('aAppear', new InstancedBufferAttribute(appear, 1).setUsage(DynamicDrawUsage))
  mesh.count = 0
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  mesh.name = 'terrain-far-cubes'
  // After the solid faces it may darken, before everything see-through it must never cover (CUBE_ORDER).
  mesh.renderOrder = CUBE_ORDER
  mesh.raycast = () => {}
  return { mesh, matrices: mesh.instanceMatrix.array as Float32Array, appear, capacity }
}

/** What the boxes were picked for: picked again when any of it changes. */
interface Picked { field: TerrainSession | null; ref: string; look: string; version: number; others: number; reach: number; near: number; at: number; far: number }

export function ChunkFarCubes({ axes }: { axes: ViewAxes }): JSX.Element {
  const holder = useRef<Group>(null)
  const material = useMemo(makeFarCubeMaterial, [])
  const buf = useRef<CubeBuffers | null>(null)
  buf.current ??= cubeBuffers(FIRST_CAPACITY, material)
  /** Boxes of chunks the field held, kept after it lets them go (per field). */
  const extents = useMemo(() => new ExtentMemory(), [])
  /** Each held chunk's box, worked out again only when its blocks change. */
  const heldBoxes = useRef(new WeakMap<ChunkSlot, { version: number; box: CellBox | null }>())
  /** Each key's chunk offset in this field, or null (another plane, or too far to hold as numbers). */
  const offsets = useRef(new Map<string, readonly [number, number, number] | null>())
  /** The boxes drawn, nearest first as picked, and the order they are drawn in (nearest the camera first). */
  const picked = useRef<KnownChunk[]>([])
  const order = useRef<number[]>([])
  const pickedFor = useRef<Picked>({ field: null, ref: '', look: '', version: -1, others: -1, reach: 0, near: 0, at: 0, far: -1 })
  /** When each key first came into the set (its fade in), by key. */
  const born = useRef(new Map<string, number>())
  /** The chunk you stand in (its offset), what the boxes are placed from. */
  const ref = useRef<readonly number[]>([0, 0, 0])
  /** You (gibson's centre, cs offsets), the chunk you stand in and the look centre, for the head and field they were worked out from. */
  const where = useRef<{ head: unknown; field: unknown; you: [number, number, number]; chunk: [number, number, number]; chunkKey: string; look: unknown; lookKey: string }>({
    head: null, field: null, you: [0, 0, 0], chunk: [NaN, NaN, NaN], chunkKey: '', look: undefined, lookKey: '',
  })
  /** What the boxes' frame was placed for. */
  const placed = useRef<{ anchor: unknown; zoom: number; axes: unknown; chunk: unknown; field: unknown }>({ anchor: null, zoom: NaN, axes: null, chunk: null, field: null })
  const sortedAt = useRef(new Vector3(Infinity, 0, 0))
  const camField = useMemo(() => new Vector3(), [])
  const inverse = useMemo(() => new Matrix4(), [])
  const appearing = useRef(false)
  /** The boxes whose chunk's far copy has come in their place, and since when: each leaves as the copy comes (scene/FarCopies.tsx), never at once. */
  const leaving = useRef(new Map<string, { k: KnownChunk; t: number; from: number }>())

  useEffect(() => () => {
    const b = buf.current
    if (b) { b.mesh.removeFromParent(); b.mesh.geometry.dispose(); b.mesh.dispose() }
    material.dispose()
  }, [material])

  useFrame((state) => {
    const h = holder.current
    let b = buf.current!
    if (!h) return
    if (b.mesh.parent !== h) h.add(b.mesh)
    const s = terrainSession
    const cs = useCyberspace.getState()
    const zoom = drawnScale()
    if (!s || !fieldVisible(s, cs.plane, zoom, tvIsOn())) { h.visible = false; return }
    const p = pickedFor.current
    if (p.field !== s) {
      // Another field (identity, plane, far away): nothing of the old one stands.
      extents.clear(); offsets.current.clear(); born.current.clear(); leaving.current.clear(); picked.current.length = 0
      p.field = s; p.version = -1; p.ref = ''; placed.current.anchor = null
    }
    const now = performance.now()
    // You and the look centre, in cs offsets (gibsons' centres), and the chunk you stand in: worked out again only when they move.
    const head = headNow()
    const w = where.current
    if (head !== w.head || s !== w.field) {
      w.head = head; w.field = s
      const o = offsetOf(s, head)
      w.you[0] = o[0] + 0.5; w.you[1] = o[1] + 0.5; w.you[2] = o[2] + 0.5
      const c = TerrainWorld.chunkOf(o[0], o[1], o[2])
      if (c[0] !== w.chunk[0] || c[1] !== w.chunk[1] || c[2] !== w.chunk[2]) { w.chunk = c; w.chunkKey = c.join(',') }
    }
    const you = w.you
    const look = lookCell(s)
    if (look !== w.look) { w.look = look; w.lookKey = look ? TerrainWorld.chunkOf(look[0], look[1], look[2]).join(',') : '' }
    const c = w.chunk
    const [near, far] = fieldEdge()
    const fog = state.scene.fog as { far?: number } | null
    const reach = cubeReach(fog && typeof fog.far === 'number' ? fog.far * 2 ** zoom : Infinity)
    const others = othersVersion()
    // Where a chunk's far copy is drawn (scene/FarCopies.tsx) no box stands: picked again when those change.
    const changed = w.chunkKey !== p.ref || w.lookKey !== p.look || reach !== p.reach || near !== p.near || farDrawn.version !== p.far || ((s.version !== p.version || others !== p.others) && now - p.at >= PICK_EVERY_MS)
    if (changed) {
      p.far = farDrawn.version
      p.ref = w.chunkKey; p.look = w.lookKey; p.reach = reach; p.near = near; p.version = s.version; p.others = others; p.at = now
      ref.current = c
      const before = new Map(picked.current.map((k) => [k.key, k] as const))
      pickCubes(known(s), you, look, near, reach, picked.current)
      const now2 = new Set<string>()
      for (const k of picked.current) { now2.add(k.key); if (!born.current.has(k.key)) born.current.set(k.key, now) }
      const lv = leaving.current
      for (const key of now2) lv.delete(key)
      for (const [key, k] of before) if (!now2.has(key) && !lv.has(key) && farDrawn.keys.has(key)) lv.set(key, { k, t: now, from: smooth(0, 1, (now - (born.current.get(key) ?? 0)) / CUBE_APPEAR_MS) })
      for (const [key, l] of lv) if (now - l.t < FAR_COME_MS) picked.current.push(l.k); else lv.delete(key)
      for (const key of [...born.current.keys()]) if (!now2.has(key)) born.current.delete(key)
      const n = picked.current.length
      if (n > b.capacity) {
        let capacity = b.capacity
        while (capacity < n) capacity *= 2
        b.mesh.removeFromParent(); b.mesh.geometry.dispose(); b.mesh.dispose()
        b = buf.current = cubeBuffers(capacity, material)
        h.add(b.mesh)
        placed.current.anchor = null
      }
      b.mesh.count = n
      sortedAt.current.set(Infinity, 0, 0)
    }
    h.visible = picked.current.length > 0
    if (!h.visible) return
    // The boxes' frame: the field's, from the corner of the chunk you stand in, placed again when the anchor, zoom, axes or that chunk change.
    const a = drawnAnchor()
    const pl = placed.current
    if (a !== pl.anchor || zoom !== pl.zoom || axes !== pl.axes || c !== pl.chunk || s !== pl.field) {
      pl.anchor = a; pl.zoom = zoom; pl.axes = axes; pl.chunk = c; pl.field = s
      fieldMatrix(s, axes, zoom, b.mesh.matrix, [32 * c[0], 32 * c[1], 32 * c[2]])
      b.mesh.matrixWorldNeedsUpdate = true
      b.mesh.updateMatrixWorld()
      sortedAt.current.set(Infinity, 0, 0)
    }
    // You, the look centre and the band, in blocks from that corner.
    const u = material.uniforms
    const r = ref.current
    ;(u.uYou.value as Vector3).set(you[0] - 32 * r[0], you[1] - 32 * r[1], you[2] - 32 * r[2])
    const l = look ?? you
    ;(u.uLook.value as Vector3).set(l[0] - 32 * r[0], l[1] - 32 * r[1], l[2] - 32 * r[2])
    ;(u.uEdge.value as Vector4).set(near, far, reach, CUBE_FADE_OUT)
    // Nearest the camera first, sorted again when it has moved a few blocks (or the boxes changed).
    inverse.copy(b.mesh.matrixWorld).invert()
    camField.copy(state.camera.position).applyMatrix4(inverse)
    ;(u.uCam.value as Vector3).copy(camField)
    if (camField.distanceTo(sortedAt.current) > SORT_MOVE_BLOCKS) {
      sortedAt.current.copy(camField)
      writeSorted(b, picked.current, order.current, r, camField)
      appearing.current = true
    }
    // The boxes fading in, each from when it came.
    if (appearing.current) {
      let still = false
      const list = picked.current, ord = order.current, ap = b.appear
      for (let i = 0; i < ord.length; i++) {
        const key = list[ord[i]!]!.key
        const l = leaving.current.get(key)
        const v = l ? l.from * (1 - smooth(0, 1, (now - l.t) / FAR_COME_MS)) : smooth(0, 1, (now - (born.current.get(key) ?? 0)) / CUBE_APPEAR_MS)
        // Those that have left are dropped at the next pick, asked for now.
        if (l && v <= 0) p.ref = ''
        else if (v < 1) still = true
        ap[i] = v
      }
      b.mesh.geometry.getAttribute('aAppear').needsUpdate = true
      appearing.current = still
    }
  })

  /** Every chunk the boxes might stand for in this field: counted ones only, surveyed by you or holding others' layers (terrain/farCubes.ts boxFor). */
  function* known(s: TerrainSession): Generator<KnownChunk> {
    const seen = new Set<string>()
    const shared = sharedKeys()
    // Held now: from their blocks, remembered for when they are let go.
    const copied = farDrawn.keys
    for (const slot of s.world.chunks.values()) {
      if (!slot.blocks) continue
      seen.add(slot.key)
      let hb = heldBoxes.current.get(slot)
      if (!hb || hb.version !== slot.version) {
        hb = { version: slot.version, box: contentBox(slot.blocks) }
        heldBoxes.current.set(slot, hb)
        extents.note(slot.key, hb.box)
      }
      const box = copied.has(slot.key) ? null : boxFor(hb.box, undefined, s.surveyedKeys.has(slot.key) || shared.has(slot.key), false)
      if (box) yield { key: slot.key, off: slot.off, box }
    }
    // Not held: known by a survey (yours) or a layer (others'), as remembered or whole.
    for (const keys of [s.surveyedKeys.values(), shared.values()]) {
      for (const key of keys) {
        if (seen.has(key)) continue
        seen.add(key)
        if (copied.has(key)) continue
        const off = offsetOfKey(s, key)
        if (!off) continue
        const mine = s.surveyedKeys.has(key)
        const plot = mine ? s.revisions.get(key)?.revision === OPEN_GROUND : othersRevision(key) === OPEN_GROUND
        const box = boxFor(undefined, extents.get(key), true, plot)
        if (box) yield { key, off, box }
      }
    }
  }

  /** A chunk key's offset in the field (chunks), cached; null when it is another plane's or too far to hold as numbers. */
  function offsetOfKey(s: TerrainSession, key: string): readonly [number, number, number] | null {
    const had = offsets.current.get(key)
    if (had !== undefined) return had
    const base = parseChunkKey(key)
    let off: [number, number, number] | null = null
    if (base && base.plane === s.plane) {
      const o = s.world.origin
      const d = [base.x - o.x, base.y - o.y, base.z - o.z].map((v) => v / 32n)
      if (d.every((v) => v >= -(1n << 25n) && v <= 1n << 25n)) off = [Number(d[0]), Number(d[1]), Number(d[2])]
    }
    offsets.current.set(key, off)
    return off
  }

  return <group ref={holder} name="terrain-far-cubes-holder" />
}

/** The boxes' instance matrices written nearest the camera first (`cam`, blocks from the corner of chunk `r`), and `ord` the picked index of each. */
function writeSorted(b: CubeBuffers, list: readonly KnownChunk[], ord: number[], r: readonly number[], cam: Vector3): void {
  const n = list.length
  ord.length = n
  const dist = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    ord[i] = i
    const k = list[i]!
    const x0 = 32 * (k.off[0] - r[0]) + k.box[0], x1 = 32 * (k.off[0] - r[0]) + k.box[3]
    const y0 = 32 * (k.off[1] - r[1]) + k.box[1], y1 = 32 * (k.off[1] - r[1]) + k.box[4]
    const z0 = 32 * (k.off[2] - r[2]) + k.box[2], z1 = 32 * (k.off[2] - r[2]) + k.box[5]
    const dx = Math.max(x0 - cam.x, 0, cam.x - x1), dy = Math.max(y0 - cam.y, 0, cam.y - y1), dz = Math.max(z0 - cam.z, 0, cam.z - z1)
    dist[i] = dx * dx + dy * dy + dz * dz
  }
  ord.sort((a, c) => dist[a]! - dist[c]!)
  const m = b.matrices
  for (let i = 0; i < n; i++) {
    const k = list[ord[i]!]!
    const sx = k.box[3] - k.box[0] + 2 * CUBE_PAD, sy = k.box[4] - k.box[1] + 2 * CUBE_PAD, sz = k.box[5] - k.box[2] + 2 * CUBE_PAD
    const tx = 32 * (k.off[0] - r[0]) + (k.box[0] + k.box[3]) / 2
    const ty = 32 * (k.off[1] - r[1]) + (k.box[1] + k.box[4]) / 2
    const tz = 32 * (k.off[2] - r[2]) + (k.box[2] + k.box[5]) / 2
    const j = i * 16
    m[j] = sx; m[j + 1] = 0; m[j + 2] = 0; m[j + 3] = 0
    m[j + 4] = 0; m[j + 5] = sy; m[j + 6] = 0; m[j + 7] = 0
    m[j + 8] = 0; m[j + 9] = 0; m[j + 10] = sz; m[j + 11] = 0
    m[j + 12] = tx; m[j + 13] = ty; m[j + 14] = tz; m[j + 15] = 1
  }
  b.mesh.instanceMatrix.needsUpdate = true
}
