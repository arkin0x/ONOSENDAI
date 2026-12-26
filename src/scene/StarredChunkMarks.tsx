/**
 * StarredChunkMarks.tsx - your saved (starred) chunks in the world (owner,
 * 2026-11-28: "I don't want to lose track of myself while I'm navigating
 * around and forget what chunk had the glowcore"; store/starredChunks.ts).
 *
 * - THE OUTLINES. A saved chunk within NEAR_CHUNKS of the chunk you are in
 *   shows its twelve edges faintly in gold. The one you are in is lit
 *   brighter, with a stronger glow, and the one being guided to
 *   between the two, held steady (a breath would keep a still view at the
 *   display's full rate, lib/frameGate.ts). The visual language is SurveyGlow's (the chunk's edges as one
 *   screen-space line, a wide faint line under it for the glow, a hair
 *   outside the chunk so it never fights the blocks on its border), in the
 *   saved chunk's gold instead of the SURVEY hold's mint. No filled faces:
 *   from inside, even a 2% gold face over the black sky reads as an olive
 *   wash once it is brought to the screen's colours (seen in the screenshots).
 * - THE BEACON (SET WAYPOINT). Six long beams of gold light from the middle
 *   of the chunk, one along each axis (+X, -X, +Y, -Y, +Z, -Z), a five-pointed
 *   star at the end of the one going up, so the way to it reads from far off
 *   whichever side you come from (owner, 2026-12-03: "the light beam needs to
 *   travel outward along all axes, not just Y+"). Each beam is brightest at
 *   the chunk and fades along its length. Specks of light flow along every
 *   beam toward the chunk ("particles traveling toward the chunk that you
 *   follow"): one points draw for all six, moved in its shader by a clock
 *   uniform, so a frame changes one number and makes nothing. The flow and the
 *   beams' breath are ambient (lib/frameGate.ts): a still view with a waypoint
 *   set runs at the idle rate, and the flow reads the same there. With reduced
 *   motion the specks hold still. Drawn like a distant
 *   marker: past BEACON_FAR render units it is brought in along its own line
 *   of sight and scaled down to match, so it keeps its true size on screen,
 *   and never smaller on screen than BEACON_MIN_SHARE of its distance tall,
 *   so it never dwindles to nothing. Drawn after the blocks and depth tested:
 *   a hill in front hides its foot, never its top.
 *
 * Local only: neither is ever published (the HUD TARGET marker is
 * hooks/useTargets.ts). Drawn while TERRAIN is on, in the plane of the chunk.
 *
 * Everything is made once and kept; a frame moves, scales and fades it and
 * makes nothing new. The field's frame (TerrainLayer.tsx fieldMatrix) is
 * worked out again only when the anchor, the zoom or the field changes; the
 * chunks near you are looked for four times a second, not every frame.
 * Nothing here blooms (NO_BLOOM_BLEND).
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { holdUpright } from './viewTurnUpright'
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Group, Matrix4, Mesh, MeshBasicMaterial, Points, Quaternion, Shape, ShapeGeometry, ShaderMaterial, Color, Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { headNow, terrainSession, useTerrain, type TerrainSession } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { useStarredChunks } from '../store/starredChunks'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { parseChunkKey, type ChunkBase } from '../lib/terrain/coords'
import { STAR_GOLD } from '../lib/terrain/starredChunk'
import type { ViewAxes } from '../lib/space'
import { NO_BLOOM_BLEND } from './shardFaces'
import { ChunkOutlines } from './ChunkOutlines'
import { edgeSegments, outlineLines, outlineMaterial, sizeOutline } from './hiddenParts'
import { drawnAnchor, drawnScale, fieldMatrix } from './TerrainLayer'

/** A chunk's side, in blocks. */
const SIDE = 32
/** Saved chunks this many chunks from yours (on every axis) show their outline. */
export const NEAR_CHUNKS = 2
/** The most outlines drawn at once. */
const POOL = 8
/** How far outside the chunk its outline is drawn, in blocks (as SurveyGlow's). */
const PAD = 0.06
/** Each beam: how long and how wide, in blocks. */
export const BEACON_HEIGHT = 224
const CORE_RADIUS = 0.9
const HALO_RADIUS = 4.5
const STAR_SIZE = 9
/** Past this many render units the beacon is brought in along its line of sight (the camera's far plane is 6000). */
export const BEACON_FAR = 1500
/** The beacon is never shorter on screen than this share of its distance (about a fifth of a phone's height). */
export const BEACON_MIN_SHARE = 0.32
/** One breath of the beacon's beams, ms. */
const BREATH_MS = 2400
/** How often the chunks near you are looked for, ms. */
const LOOK_MS = 250
/** The six ways the beams go from the chunk's middle, in render space (the field's axes, each way). */
export const BEAM_DIRS: ReadonlyArray<readonly [number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
/** Specks flowing along each beam. 6 x 16 = 96 points in one draw. */
export const FLOW_PER_BEAM = 16
/** Seconds a speck takes from a beam's far end to the chunk (about 32 blocks a second). */
export const FLOW_PERIOD_S = 7
/** A speck's size, in blocks, and the least and most it is drawn on screen, in CSS pixels. */
const FLOW_SIZE = 1.4
const FLOW_MIN_PX = 1.5
const FLOW_MAX_PX = 6
/**
 * Close to the camera the beams and specks fade out, gone nearer than the first of these render units and whole past
 * the second (about blocks while you walk): a beam passing by you, or the chunk's own when you stand in it, never
 * washes the screen gold.
 */
export const NEAR_FADE: readonly [number, number] = [16, 64]
/** How far a speck rides off the beam's axis, at most, in blocks (inside the glow). */
const FLOW_SPREAD = 1.6

/**
 * Where along its beam a speck is at `timeS`, as a share of the beam's length from the chunk (0) to the far end (1).
 * It falls as time goes on: every speck travels toward the chunk, and comes round again from the far end. The
 * vertex shader works this out the same way (flowMaterial).
 */
export function flowT(phase: number, timeS: number): number {
  const v = phase - timeS / FLOW_PERIOD_S
  return v - Math.floor(v)
}

/**
 * A speck's light at `t` along its beam: none at the far end, growing toward the chunk as the beam does (fading with
 * distance from it), and gone again in the last few blocks so it never pops out at the chunk. As in the shader.
 */
export function flowAlpha(t: number): number {
  const ss = (a: number, b: number, x: number): number => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k) }
  return Math.pow(Math.max(0, 1 - t), 1.2) * ss(1, 0.85, t) * ss(0, 0.06, t)
}

/** The five beams other than the one going up: this share of its width and of its light, so they read as subtle. */
export const SIDE_BEAM_WIDTH = 0.5
export const SIDE_BEAM_LIGHT = 0.6

/**
 * All six beams as one geometry: each a cylinder from the origin out along its way, `length` long. The one going up
 * keeps the full width; the other five are SIDE_BEAM_WIDTH of it. `aLight` carries each beam's share of the light
 * (1 going up, SIDE_BEAM_LIGHT for the rest), read by pillarMaterial.
 */
export function beamGeometry(radiusFoot: number, radiusEnd: number, length: number, segments: number): BufferGeometry {
  const up = new Vector3(0, 1, 0)
  const turn = new Quaternion()
  const parts = BEAM_DIRS.map(([x, y, z]) => {
    const side = !(x === 0 && y === 1 && z === 0)
    const k = side ? SIDE_BEAM_WIDTH : 1
    // Open ended, foot at the origin, rising along +Y; uv.y is 0 at the foot and 1 at the far end.
    const g = new CylinderGeometry(radiusEnd * k, radiusFoot * k, length, segments, 1, true)
    g.translate(0, length / 2, 0)
    g.applyQuaternion(turn.setFromUnitVectors(up, new Vector3(x, y, z)))
    g.setAttribute('aLight', new BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(side ? SIDE_BEAM_LIGHT : 1), 1))
    return g
  })
  const merged = mergeGeometries(parts)
  for (const g of parts) g.dispose()
  return merged
}

/**
 * The specks: FLOW_PER_BEAM on each of the six beams, made once. `position` holds each speck's beam (a unit way),
 * `aPhase` where it starts along it, `aAround` its turn about the beam's axis; the shader does the rest.
 */
export function flowGeometry(): BufferGeometry {
  const n = BEAM_DIRS.length * FLOW_PER_BEAM
  const dir = new Float32Array(n * 3), phase = new Float32Array(n), around = new Float32Array(n)
  for (let b = 0; b < BEAM_DIRS.length; b++) {
    for (let k = 0; k < FLOW_PER_BEAM; k++) {
      const i = b * FLOW_PER_BEAM + k
      dir.set(BEAM_DIRS[b], i * 3)
      // Evenly spaced along the beam, each nudged a little, and the beams out of step with each other.
      const j = Math.sin((i + 1) * 12.9898) * 43758.5453
      phase[i] = ((k + 0.5 + 0.35 * (j - Math.floor(j) - 0.5)) / FLOW_PER_BEAM + b * 0.137) % 1
      around[i] = i * 2.399963
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(dir, 3))
  g.setAttribute('aPhase', new BufferAttribute(phase, 1))
  g.setAttribute('aAround', new BufferAttribute(around, 1))
  return g
}

/** The specks' light: round soft dots of the beam's gold, placed and faded in the shader by `uTime`. Ambient. */
export function flowMaterial(color: string): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(color) },
      uOpacity: { value: 0.85 },
      uTime: { value: 0 },
      uPeriod: { value: FLOW_PERIOD_S },
      uLength: { value: BEACON_HEIGHT },
      uSize: { value: FLOW_SIZE },
      uSpread: { value: FLOW_SPREAD },
      uPxScale: { value: 400 },
      uDpr: { value: 1 },
    },
    vertexShader: `
      uniform float uTime; uniform float uPeriod; uniform float uLength; uniform float uSize; uniform float uSpread;
      uniform float uPxScale; uniform float uDpr; uniform float uOpacity;
      attribute float aPhase; attribute float aAround;
      varying float vA;
      void main() {
        vec3 dir = position;
        float t = fract(aPhase - uTime / uPeriod);
        vec3 side = abs(dir.y) > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
        vec3 p1 = normalize(cross(dir, side));
        vec3 p2 = cross(dir, p1);
        float r = uSpread * (0.35 + 0.65 * fract(aAround * 0.618034));
        vec3 local = dir * (t * uLength) + (p1 * cos(aAround) + p2 * sin(aAround)) * r;
        vec4 mv = modelViewMatrix * vec4(local, 1.0);
        gl_Position = projectionMatrix * mv;
        float k = length(modelViewMatrix[0].xyz);
        float px = uSize * k * projectionMatrix[1][1] * uPxScale / max(-mv.z, 0.001);
        gl_PointSize = clamp(px, ${FLOW_MIN_PX.toFixed(1)}, ${FLOW_MAX_PX.toFixed(1)}) * uDpr;
        vA = uOpacity * pow(1.0 - t, 1.2) * smoothstep(1.0, 0.85, t) * smoothstep(0.0, 0.06, t) * smoothstep(${NEAR_FADE[0].toFixed(1)}, ${NEAR_FADE[1].toFixed(1)}, -mv.z);
      }`,
    fragmentShader: `
      uniform vec3 uColor; varying float vA;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = dot(c, c) * 4.0;
        if (d > 1.0 || vA <= 0.0) discard;
        gl_FragColor = vec4(uColor, vA * (1.0 - d) * (1.0 - d));
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    forceSinglePass: true,
    toneMapped: false,
    ...NO_BLOOM_BLEND,
    // Its flow never stops, so its clock does not count as the view moving: it runs at the idle rate (lib/frameGate.ts).
    userData: { ambient: true },
  })
}

/** The chunk's twelve edges, worked out once from a box that is then let go. */
const EDGES = edgeSegments(new BoxGeometry(SIDE + PAD, SIDE + PAD, SIDE + PAD))

/** The look per state: the edges and the glow under them. */
const LOOK = {
  near: { edge: 0.32, halo: 0.08 },
  guided: { edge: 0.62, halo: 0.2 },
  here: { edge: 0.95, halo: 0.36 },
} as const

/** A five-pointed star, flat, pointing up, `r` across from its middle to a point. */
export function starShape(r: number, inner = 0.42): Shape {
  const s = new Shape()
  for (let k = 0; k < 10; k++) {
    const a = (Math.PI / 5) * k + Math.PI / 2
    const rr = k % 2 === 0 ? r : r * inner
    const x = rr * Math.cos(a), y = rr * Math.sin(a)
    if (k === 0) s.moveTo(x, y)
    else s.lineTo(x, y)
  }
  s.closePath()
  return s
}

/** A beam's pixel fainter than this is not drawn at all (on a phone, the wide faint glow is most of the fill). */
export const BEAM_DISCARD_ALPHA = 0.004

/** The pillar's light: bright at its foot and along its axis, fading up its height and out to its sides. */
function pillarMaterial(color: string, strength: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uOpacity: { value: 0 }, uStrength: { value: strength } },
    vertexShader: 'attribute float aLight; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vDepth; varying float vLight; void main() { vUv = uv; vLight = aLight; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; uniform float uStrength; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vDepth; varying float vLight; void main() { float up = pow(1.0 - vUv.y, 1.6); float edge = pow(abs(dot(vN, vV)), 1.4); float a = uOpacity * uStrength * vLight * up * edge * smoothstep(${NEAR_FADE[0].toFixed(1)}, ${NEAR_FADE[1].toFixed(1)}, vDepth); if (a < ${BEAM_DISCARD_ALPHA}) discard; gl_FragColor = vec4(uColor, a); }`,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
    ...NO_BLOOM_BLEND,
    // Its breath never stops while a waypoint is set: ambient, so a still view runs at the idle rate (lib/frameGate.ts).
    userData: { ambient: true },
  })
}

interface Slot {
  group: Group
  edges: LineMaterial
  halo: LineMaterial
  edgeLines: LineSegments2
  haloLines: LineSegments2
}

/** The outlines' and the beacon's parts, made once. */
function makeParts(): { slots: Slot[]; beacon: Group; core: ShaderMaterial; glow: ShaderMaterial; flow: ShaderMaterial; starMat: MeshBasicMaterial; star: Mesh; geos: Array<{ dispose: () => void }> } {

  const slots: Slot[] = Array.from({ length: POOL }, () => {
    const edges = Object.assign(outlineMaterial({ color: STAR_GOLD, opacity: 0, px: 2 }), NO_BLOOM_BLEND, { side: DoubleSide })
    const halo = Object.assign(outlineMaterial({ color: STAR_GOLD, opacity: 0, px: 8 }), NO_BLOOM_BLEND, { side: DoubleSide })
    const edgeLines = outlineLines(EDGES, edges)
    const haloLines = outlineLines(EDGES, halo)
    haloLines.renderOrder = 4
    edgeLines.renderOrder = 5
    const group = new Group()
    group.visible = false
    group.add(haloLines, edgeLines)
    return { group, edges, halo, edgeLines, haloLines }
  })
  // The beacon, in blocks, its middle at the origin: six beams out along the axes (one draw for the cores, one for
  // the glow), the specks on them (one draw), the star at the end of the one going up.
  const coreGeo = beamGeometry(CORE_RADIUS, CORE_RADIUS, BEACON_HEIGHT, 10)
  const glowGeo = beamGeometry(HALO_RADIUS * 0.6, HALO_RADIUS, BEACON_HEIGHT, 16)
  const flowGeo = flowGeometry()
  const starGeo = new ShapeGeometry(starShape(STAR_SIZE))
  const core = pillarMaterial('#fff1c2', 1)
  const glow = pillarMaterial(STAR_GOLD, 0.55)
  const flow = flowMaterial('#fff1c2')
  // Steady: a breath on the star's opacity would hold a still view at the display's full rate (lib/frameGate.ts).
  const starMat = new MeshBasicMaterial({ color: STAR_GOLD, transparent: true, opacity: 0.92, depthWrite: false, side: DoubleSide, forceSinglePass: true, toneMapped: false, ...NO_BLOOM_BLEND })
  const beacon = new Group()
  beacon.name = 'starred-chunk-beacon'
  beacon.visible = false
  const coreMesh = new Mesh(coreGeo, core)
  const glowMesh = new Mesh(glowGeo, glow)
  const specks = new Points(flowGeo, flow)
  const star = new Mesh(starGeo, starMat)
  star.position.set(0, BEACON_HEIGHT + STAR_SIZE * 0.6, 0)
  for (const m of [coreMesh, glowMesh, specks, star]) { m.raycast = () => {}; m.frustumCulled = false; m.renderOrder = 6 }
  specks.renderOrder = 7
  beacon.add(glowMesh, coreMesh, specks, star)
  return { slots, beacon, core, glow, flow, starMat, star, geos: [coreGeo, glowGeo, flowGeo, starGeo] }
}

/**
 * Where the beacon is this frame, and its scale, written into `out`:
 * `at` is the chunk's floor in render space, `eye` the camera. Brought in to
 * BEACON_FAR along the line of sight (and scaled to match) when further, then
 * held at least BEACON_MIN_SHARE of its distance tall. `unit` is one block in
 * render units. Returns the scale.
 */
export function beaconPlacement(out: Vector3, at: Vector3, eye: Vector3, unit: number): number {
  out.copy(at).sub(eye)
  const d = out.length()
  if (!(d > 0)) { out.copy(at); return unit }
  const near = Math.min(d, BEACON_FAR)
  const along = near / d
  out.multiplyScalar(along).add(eye)
  const floor = (near * BEACON_MIN_SHARE) / BEACON_HEIGHT
  return Math.max(unit * along, floor)
}

/** The field-frame offset of a chunk's corner from the field's origin, in blocks; null when the numbers would not be exact. */
function cornerOffset(s: TerrainSession, c: ChunkBase): [number, number, number] | null {
  const o = s.world.origin
  const dx = c.x - o.x, dy = c.y - o.y, dz = c.z - o.z
  const lim = 1n << 52n
  if (dx > lim || dx < -lim || dy > lim || dy < -lim || dz > lim || dz < -lim) return null
  return [Number(dx), Number(dy), Number(dz)]
}

export function StarredChunkMarks({ axes }: { axes: ViewAxes }): JSX.Element {
  const reduced = useReducedMotion()
  const calm = useRef(reduced)
  calm.current = reduced
  const parts = useMemo(() => makeParts(), [])
  useEffect(() => () => {
    for (const s of parts.slots) { s.edges.dispose(); s.halo.dispose(); s.edgeLines.geometry.dispose(); s.haloLines.geometry.dispose() }
    parts.core.dispose(); parts.glow.dispose(); parts.flow.dispose(); parts.starMat.dispose()
    for (const g of parts.geos) g.dispose()
  }, [parts])
  const outlines = useRef<Group>(null)
  // The field's frame, kept until what it depends on changes.
  const frame = useRef({ m: new Matrix4(), s: null as TerrainSession | null, anchor: null as unknown, scale: NaN, axes: null as ViewAxes | null })
  // The beacon's chunk, parsed once per guide, and its floor's offset in the field.
  const target = useRef({ key: null as string | null, s: null as TerrainSession | null, base: null as ChunkBase | null, off: null as [number, number, number] | null })
  // The outlines in use, and each one's state, looked for every LOOK_MS.
  const near = useRef({ at: -Infinity, n: 0, here: -1, guided: -1 })
  // The saved chunks' keys parsed once per list (a new list only when one is starred, renamed or removed), and each one's chunk steps.
  const parsed = useRef({ from: null as unknown, list: [] as Array<{ key: string; c: ChunkBase; cx: bigint; cy: bigint; cz: bigint }> })
  const scratch = useMemo(() => ({ at: new Vector3(), pos: new Vector3() }), [])

  useFrame((state) => {
    const og = outlines.current
    if (!og) return
    const s = terrainSession
    const cs = useCyberspace.getState()
    const on = !!s && useTerrain.getState().active && s.plane === cs.plane
    const st = useStarredChunks.getState()
    if (!s || !on) { og.visible = false; parts.beacon.visible = false; return }
    // The field's frame, again only when it changed.
    const f = frame.current
    const anchor = drawnAnchor(), scale = drawnScale()
    if (f.s !== s || f.anchor !== anchor || f.scale !== scale || f.axes !== axes) {
      fieldMatrix(s, axes, scale, f.m)
      f.s = s; f.anchor = anchor; f.scale = scale; f.axes = axes
      og.matrix.copy(f.m)
      og.matrixWorldNeedsUpdate = true
    }
    og.visible = true
    const now = performance.now()
    const breath = calm.current ? 1 : 0.5 - 0.5 * Math.cos((2 * Math.PI * (now % BREATH_MS)) / BREATH_MS)
    const guideKey = st.guide ? st.guide.key : null

    // The saved chunks near you, four times a second.
    const nr = near.current
    if (now - nr.at >= LOOK_MS) {
      nr.at = now
      const head = headNow()
      const hx = head.x >> 5n, hy = head.y >> 5n, hz = head.z >> 5n
      const lim = BigInt(NEAR_CHUNKS)
      const pl = parsed.current
      if (pl.from !== st.entries) {
        pl.from = st.entries
        pl.list = []
        for (const e of st.entries) {
          const c = parseChunkKey(e.c)
          if (c) pl.list.push({ key: e.c, c, cx: c.x >> 5n, cy: c.y >> 5n, cz: c.z >> 5n })
        }
      }
      let n = 0
      nr.here = -1; nr.guided = -1
      for (const { key, c, cx, cy, cz } of pl.list) {
        if (n >= POOL) break
        if (c.plane !== s.plane) continue
        const ax = cx - hx, ay = cy - hy, az = cz - hz
        if (ax > lim || ax < -lim || ay > lim || ay < -lim || az > lim || az < -lim) continue
        const off = cornerOffset(s, c)
        if (!off) continue
        const slot = parts.slots[n]
        slot.group.position.set(off[0] + SIDE / 2, off[1] + SIDE / 2, off[2] + SIDE / 2)
        if (ax === 0n && ay === 0n && az === 0n && cs.headPlane === c.plane) nr.here = n
        else if (key === guideKey) nr.guided = n
        n++
      }
      nr.n = n
    }
    for (let i = 0; i < POOL; i++) {
      const slot = parts.slots[i]
      if (i >= nr.n) { slot.group.visible = false; continue }
      const look = i === nr.here ? LOOK.here : i === nr.guided ? LOOK.guided : LOOK.near
      // Steady: a breath here (a material the idle gate reads) would hold a still view near it at full rate (lib/frameGate.ts).
      const lift = 1
      slot.edges.opacity = look.edge * lift
      slot.halo.opacity = look.halo * lift
      sizeOutline(slot.edges, state.size)
      sizeOutline(slot.halo, state.size)
      slot.group.visible = true
    }

    // The beacon, while SET WAYPOINT is on, in the chunk's plane.
    const b = parts.beacon
    const tg = target.current
    if (!st.guide?.waypoint) { b.visible = false; return }
    if (tg.key !== st.guide.key || tg.s !== s) {
      tg.key = st.guide.key; tg.s = s
      tg.base = parseChunkKey(tg.key)
      tg.off = tg.base && tg.base.plane === s.plane ? cornerOffset(s, tg.base) : null
    }
    if (!tg.off) { b.visible = false; return }
    // The middle of the chunk, in render space: the six beams go out from there.
    const o = tg.off
    scratch.at.set(o[0] + SIDE / 2, o[1] + SIDE / 2, o[2] + SIDE / 2).applyMatrix4(f.m)
    const unit = f.m.getMaxScaleOnAxis()
    const k = beaconPlacement(scratch.pos, scratch.at, state.camera.position, unit)
    b.position.copy(scratch.pos)
    b.scale.setScalar(k)
    // The beam going up, and the star at its end, are up for the view: they come round with it (viewTurnUpright.ts),
    // where they would have gone from the old up to the new in one frame.
    holdUpright(b, now)
    // The star faces you wherever you look from, whatever the beacon's turn.
    parts.star.quaternion.copy(b.quaternion).invert().multiply(state.camera.quaternion)
    const glow = 0.75 + 0.25 * breath
    parts.core.uniforms.uOpacity.value = 0.9 * glow
    parts.glow.uniforms.uOpacity.value = 0.6 * glow
    // The specks: the clock (held still with reduced motion), and their size on screen for this view.
    const fu = parts.flow.uniforms
    // Wrapped on a whole number of trips, so the clock stays small for the GPU's floats and the flow never jumps.
    if (!calm.current) fu.uTime.value = (now / 1000) % (FLOW_PERIOD_S * 100)
    fu.uPxScale.value = state.size.height / 2
    fu.uDpr.value = state.viewport.dpr
    b.visible = true
  })

  return (
    <>
      {/* Settings > Chunk outlines hides the outlines, never the beacon (ChunkOutlines.tsx). */}
      <ChunkOutlines name="starred-chunk-outlines-shown">
        <group ref={outlines} name="starred-chunk-outlines" visible={false} matrixAutoUpdate={false}>
          {parts.slots.map((s, i) => <primitive key={i} object={s.group} />)}
        </group>
      </ChunkOutlines>
      <primitive object={parts.beacon} name="starred-chunk-beacon" />
    </>
  )
}
