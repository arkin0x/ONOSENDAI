/**
 * UtilityFx.tsx - a seat's UTILITY and WORK PAD in the scene (store/useSeatUtility.ts), drawn in the TERRAIN field's
 * frame (TerrainLayer fieldMatrix), as the gatling's are (GatlingFx.tsx):
 *
 *   - GATHER's tractor light: a soft cone from under the nose along the ship's aim, its walls brightest at the rim and
 *     fading toward the far end, slow bands of light flowing in toward the ship, and motes streaming in along it. One
 *     draw for the cone, one for the motes.
 *   - ULTRASURVEY charging: the 3 x 3 x 3 chunks round the ship outlined in the dash's amber, their edges and the chunk
 *     lines between them brightening as the charge fills, a flash as it completes.
 *   - The WORK PAD: a floor of floating glass, a faint cyan grid a gibson apart, a slow shimmer across it, brighter at
 *     its rim, a hair over the blocks it lies on (lib/ships/workPad.ts PAD_RAISE, and drawn toward the eye) so it never
 *     tears against them; round its edge, floating guards (owner, 2026-12-29: "the metal guards need to be improved and
 *     maybe have some continuous floating motion. Maybe a holographic warning 45deg lines in blueish green"): faceted
 *     chamfered rails with pointed ends and a keel, pylons at the corners, each bobbing slowly a little out of step with
 *     the next, and over each rail a strip of hologram, 45 degree lines in blue green drifting along it.
 *
 * Every number leaving a shader is held in range (onosendai/BUILDER-RULES.md, black squares): no power of a number
 * that can go under zero, no bare normalize or division, the final colour clamped.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, ConeGeometry, CustomBlending, AddEquation, OneFactor, DoubleSide, type Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, ShaderMaterial, Vector2, Vector3, BoxGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { NO_BLOOM_BLEND } from './shardFaces'
import { terrainSession } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { useShip } from '../store/useShip'
import { useUltra } from '../store/useSeatUtility'
import { useWorkPad } from '../store/workPadStore'
import { gatherBeam } from '../lib/ships/gatherBeam'
import { chargeShare } from '../lib/ships/ultrasurvey'
import { terrainCursor } from '../lib/terrain/terrainCursor'
import { MAX_SCALE, drawnScale, fieldMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'
import { prefersReducedMotion } from '../hooks/useReducedMotion'
import { PAD_RAISE, type PadBox } from '../lib/ships/workPad'

const GLOW_ADD = { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor } as const

/** Where the beam leaves from, from the eye: forward and down, cells (the bay under the nose). */
const MOUTH_AHEAD = 2.2, MOUTH_DOWN = 1.1
/** How many motes stream in along the beam. */
export const BEAM_MOTES = 96
/** How long ULTRASURVEY's completion flash lasts, s. */
const FLASH_S = 0.6

const CONE_VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vN; varying vec3 vView;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalMatrix * normal; vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`
const CONE_FRAG = /* glsl */ `
uniform float uTime; uniform float uOn;
varying vec2 vUv; varying vec3 vN; varying vec3 vView;
void main() {
  float ln = dot(vN, vN), lv = dot(vView, vView);
  vec3 n = ln > 1e-12 ? vN * inversesqrt(ln) : vec3(0.0, 0.0, 1.0);
  vec3 v = lv > 1e-12 ? vView * inversesqrt(lv) : vec3(0.0, 0.0, 1.0);
  float rim = 1.0 - clamp(abs(dot(n, v)), 0.0, 1.0);
  rim = rim * rim;
  // uv.y: 1 at the ship's mouth, 0 at the far end.
  float along = clamp(vUv.y, 0.0, 1.0);
  float fade = smoothstep(0.0, 0.55, along) * (0.35 + 0.65 * along) * (1.0 - 0.7 * smoothstep(0.8, 1.0, along));
  float bands = 0.5 + 0.5 * sin(along * 26.0 + uTime * 7.0);
  bands = 0.55 + 0.45 * bands * bands;
  float a = clamp((0.012 + 0.3 * rim) * fade * bands * uOn, 0.0, 1.0);
  vec3 col = mix(vec3(0.12, 0.62, 1.0), vec3(0.45, 0.92, 1.0), rim) * a;
  gl_FragColor = vec4(clamp(col, 0.0, 64.0), a * 0.5);
}`

const MOTE_VERT = /* glsl */ `
attribute vec4 aRand;
uniform float uTime; uniform float uPx; uniform float uSpread;
varying float vA;
void main() {
  float f = fract(aRand.x - uTime * (0.35 + 0.25 * aRand.w));
  float ang = aRand.y * 6.2831853 + uTime * 0.6 * (aRand.w - 0.5);
  float r = f * uSpread * (0.15 + 0.85 * sqrt(clamp(aRand.z, 0.0, 1.0)));
  vec3 p = vec3(cos(ang) * r, f, sin(ang) * r);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = max(0.5, -mv.z);
  gl_PointSize = clamp(uPx * (0.06 + 0.06 * aRand.w) / d, 1.0, 18.0);
  vA = smoothstep(0.0, 0.12, f) * (1.0 - smoothstep(0.85, 1.0, f));
  gl_Position = projectionMatrix * mv;
}`
const MOTE_FRAG = /* glsl */ `
uniform float uOn;
varying float vA;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r = clamp(1.0 - dot(q, q) * 4.0, 0.0, 1.0);
  float a = clamp(r * r * vA * uOn, 0.0, 1.0);
  gl_FragColor = vec4(clamp(vec3(0.7, 0.97, 1.0) * a * 0.8, 0.0, 64.0), a * 0.4);
}`

const BOX_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const BOX_FRAG = /* glsl */ `
uniform float uShare; uniform float uFlash; uniform float uTime;
varying vec2 vUv;
float line(float x, float w) { float d = min(x, 1.0 - x); return 1.0 - smoothstep(0.0, w, d); }
void main() {
  vec2 c = vec2(fract(vUv.x * 3.0), fract(vUv.y * 3.0));
  float edge = max(line(vUv.x, 0.006), line(vUv.y, 0.006));
  float inner = max(line(c.x, 0.012), line(c.y, 0.012)) * 0.35;
  float sweep = 1.0 - smoothstep(0.0, 0.04, abs(vUv.y - fract(uTime * 0.25)));
  float a = clamp((edge + inner) * (0.15 + 0.85 * uShare) + sweep * 0.12 * uShare + uFlash * 0.5 * (edge + inner + 0.08), 0.0, 1.0);
  vec3 col = mix(vec3(1.0, 0.54, 0.14), vec3(1.0, 0.94, 0.82), clamp(uShare * 0.6 + uFlash, 0.0, 1.0)) * a;
  gl_FragColor = vec4(clamp(col, 0.0, 64.0), a * 0.5);
}`

const PAD_VERT = /* glsl */ `varying vec2 vXY; uniform vec2 uSize; void main() { vXY = uv * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const PAD_FRAG = /* glsl */ `
uniform vec2 uSize; uniform float uTime; uniform float uOn;
varying vec2 vXY;
void main() {
  vec2 g = fract(vXY);
  float d = min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y));
  float grid = 1.0 - smoothstep(0.0, 0.04, d);
  vec2 e = min(vXY, uSize - vXY);
  float toRim = min(e.x, e.y);
  float rim = 1.0 - smoothstep(0.0, 0.6, toRim);
  float glow = 1.0 - smoothstep(0.0, 3.0, toRim);
  float shimmer = 0.5 + 0.5 * sin((vXY.x + vXY.y) * 0.45 - uTime * 1.3);
  shimmer = shimmer * shimmer * shimmer;
  float a = clamp((0.10 + 0.10 * glow + 0.22 * grid + 0.5 * rim + 0.08 * shimmer) * uOn, 0.0, 0.85);
  vec3 col = mix(vec3(0.45, 0.88, 1.0), vec3(0.92, 1.0, 1.0), clamp(rim + shimmer * 0.3, 0.0, 1.0));
  gl_FragColor = vec4(clamp(col, 0.0, 64.0), a);
}`

/**
 * A section across a guard: a rectangle `w` wide and `h` tall with its corners cut by `c`, eight points round its middle
 * (y up, z across), as a ring at `x` scaled by `k`.
 */
function ring(x: number, w: number, h: number, c: number, k: number, cy = 0): number[][] {
  const a = (w / 2) * k, b = (h / 2) * k, d = c * k
  return [[x, cy + b, -a + d], [x, cy + b, a - d], [x, cy + b - d, a], [x, cy - b + d, a], [x, cy - b, a - d], [x, cy - b, -a + d], [x, cy - b + d, -a], [x, cy + b - d, -a]]
}

/** Rings joined in order into a faceted solid, capped at both ends; flat shaded, so every chamfer catches the light on its own. */
function loft(rings: number[][][]): BufferGeometry {
  const pos: number[] = []
  const tri = (p: number[], q: number[], r: number[]): void => { pos.push(...p, ...q, ...r) }
  for (let i = 0; i + 1 < rings.length; i++) {
    const A = rings[i], B = rings[i + 1]
    for (let j = 0; j < A.length; j++) {
      const n = (j + 1) % A.length
      tri(A[j], B[j], B[n]); tri(A[j], B[n], A[n])
    }
  }
  const cap = (R: number[][], flip: boolean): void => {
    const m = R.reduce((o, p) => [o[0] + p[0] / R.length, o[1] + p[1] / R.length, o[2] + p[2] / R.length], [0, 0, 0])
    for (let j = 0; j < R.length; j++) { const n = (j + 1) % R.length; if (flip) tri(m, R[n], R[j]); else tri(m, R[j], R[n]) }
  }
  cap(rings[0], false); cap(rings[rings.length - 1], true)
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.computeVertexNormals()
  return g
}

/**
 * A guard rail `len` long along +x from 0: a chamfered bar drawn to a point at each end, a thinner keel under its
 * middle, and a raised spine along its top: sleek, faceted metal in the Brawler's way, never a block.
 */
export function guardRail(len: number): BufferGeometry {
  const tip = Math.min(0.55, len * 0.18)
  const bar = loft([
    ring(0, 0.2, 0.12, 0.045, 0.12), ring(tip * 0.45, 0.2, 0.12, 0.045, 0.72), ring(tip, 0.2, 0.12, 0.045, 1),
    ring(len - tip, 0.2, 0.12, 0.045, 1), ring(len - tip * 0.45, 0.2, 0.12, 0.045, 0.72), ring(len, 0.2, 0.12, 0.045, 0.12),
  ])
  const k0 = len * 0.22, k1 = len * 0.78
  const keel = loft([ring(k0, 0.07, 0.1, 0.025, 0.2, -0.1), ring(k0 + 0.3, 0.07, 0.1, 0.025, 1, -0.1), ring(k1 - 0.3, 0.07, 0.1, 0.025, 1, -0.1), ring(k1, 0.07, 0.1, 0.025, 0.2, -0.1)])
  const s0 = tip * 1.1, s1 = len - tip * 1.1
  const spine = loft([ring(s0, 0.05, 0.05, 0.015, 0.2, 0.075), ring(s0 + 0.2, 0.05, 0.05, 0.015, 1, 0.075), ring(s1 - 0.2, 0.05, 0.05, 0.015, 1, 0.075), ring(s1, 0.05, 0.05, 0.015, 0.2, 0.075)])
  const out = mergeGeometries([bar, keel, spine]) ?? bar
  if (out !== bar) bar.dispose()
  keel.dispose(); spine.dispose()
  return out
}

/** A corner pylon, `tall` high along +y from 0: a chamfered column narrowing to a point, a collar near its foot and one near its head. */
export function guardPylon(tall: number): BufferGeometry {
  const up = (y: number, w: number, k: number): number[][] => ring(y, w, w, w * 0.28, k).map(([x, a, b]) => [a, x, b])
  const column = loft([up(0, 0.2, 0.35), up(0.08, 0.2, 1), up(tall * 0.7, 0.2, 0.85), up(tall, 0.2, 0.08)])
  const collar = (y: number): BufferGeometry => loft([up(y - 0.04, 0.3, 0.75), up(y, 0.3, 1), up(y + 0.04, 0.3, 0.75)])
  const a = collar(0.2), b = collar(tall * 0.62)
  const out = mergeGeometries([column, a, b]) ?? column
  if (out !== column) column.dispose()
  a.dispose(); b.dispose()
  return out
}

/** A rail's light seam: a thin glowing line along both its flanks, between its points. */
function railSeam(len: number): BoxGeometry {
  const tip = Math.min(0.55, len * 0.18)
  const g = new BoxGeometry(Math.max(0.1, len - 2 * tip * 1.1), 0.008, 0.208)
  g.translate(len / 2, 0.005, 0)
  return g
}

/** The hologram over a rail: a strip `len` long and HOLO_H tall standing on +x from 0, its uv across it in gibsons. */
const HOLO_H = 0.2
function holoStrip(len: number): PlaneGeometry {
  const g = new PlaneGeometry(len, HOLO_H)
  g.translate(len / 2, HOLO_H / 2, 0)
  const uv = g.getAttribute('uv') as BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len, uv.getY(i) * HOLO_H)
  return g
}

// Each strip where its rail is (three gives an instanced mesh's ShaderMaterial its instanceMatrix; it is applied here).
const HOLO_VERT = /* glsl */ `varying vec2 vXY;
void main() {
  vXY = uv;
#ifdef USE_INSTANCING
  vec4 p = instanceMatrix * vec4(position, 1.0);
#else
  vec4 p = vec4(position, 1.0);
#endif
  gl_Position = projectionMatrix * modelViewMatrix * p;
}`
const HOLO_FRAG = /* glsl */ `
uniform float uTime; uniform float uLen; uniform float uH;
varying vec2 vXY;
void main() {
  // 45 degree lines a fifth of a gibson apart, drifting along the strip.
  float d = fract((vXY.x + vXY.y) * 5.0 - uTime * 0.35);
  float line = smoothstep(0.0, 0.08, d) * (1.0 - smoothstep(0.42, 0.5, d));
  // Faded toward its ends and its top, bright along its foot.
  float ends = smoothstep(0.0, 0.35, vXY.x) * smoothstep(0.0, 0.35, uLen - vXY.x);
  float y = clamp(vXY.y / max(uH, 1e-4), 0.0, 1.0);
  float edge = 1.0 - smoothstep(0.0, 0.14, min(y, 1.0 - y));
  float breathe = 0.82 + 0.18 * sin(uTime * 1.7);
  float a = clamp((0.42 * line + 0.35 * edge) * ends * breathe, 0.0, 0.9);
  vec3 col = mix(vec3(0.12, 0.92, 0.78), vec3(0.55, 1.0, 0.95), clamp(edge * 0.6, 0.0, 1.0)) * a;
  gl_FragColor = vec4(clamp(col, 0.0, 64.0), a);
}`

/** How many guard rails a pad has along each edge, and its four corner pylons. */
const RAILS_A_SIDE = 4
const RAILS = 4 * RAILS_A_SIDE
const PYLONS = 4
/** The guards' float: how far each bobs, gibsons; how long one bob takes, s; how far out of step the next is, radians. */
export const BOB_GIBSONS = 0.06
export const BOB_S = 4.6
const BOB_STEP = 0.9
/** How high the rails float over the glass, and how far in from its rim, gibsons. */
const RAIL_LIFT = 0.5, RAIL_INSET = 0.35, RAIL_GAP = 0.5

/** The guards' bob at `t` s for guard `i`, gibsons along the pad's up: slow and small, a sine, never a jolt. */
export const guardBob = (t: number, i: number): number => BOB_GIBSONS * Math.sin((2 * Math.PI * t) / BOB_S + i * BOB_STEP)

const AX = { x: 0, y: 1, z: 2 } as const
const m4 = new Matrix4(), q = new Quaternion(), v3 = new Vector3(), up = new Vector3(0, 1, 0), sc = new Vector3()

/** The pad's frame: its glass at `face` (field cells) with its normal `n`, and its two other axes, in order. */
function padFrame(p: PadBox): { a: number; b: number; c: number; face: number; n: number } {
  const a = AX[p.down.axis]
  const others = [0, 1, 2].filter((i) => i !== a)
  // The glass is the floor layer's face toward the ship.
  const face = p.down.dir < 0 ? p.lo[a] + 1 : p.lo[a]
  return { a, b: others[0], c: others[1], face, n: -p.down.dir }
}

export function UtilityFx({ axes }: { axes: ViewAxes }): JSX.Element {
  const frame = useRef<Group>(null)
  const beam = useRef<Group>(null)
  const box = useRef<Mesh>(null)
  const pad = useRef<Group>(null)
  const glass = useRef<Mesh>(null)
  const fx = useMemo(() => {
    const cone = new ConeGeometry(1, 1, 40, 1, true)
    cone.translate(0, -0.5, 0)
    cone.rotateX(Math.PI)
    const coneMat = new ShaderMaterial({ vertexShader: CONE_VERT, fragmentShader: CONE_FRAG, uniforms: { uTime: { value: 0 }, uOn: { value: 0 } }, side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, ...GLOW_ADD })
    const motes = new BufferGeometry()
    motes.setAttribute('position', new BufferAttribute(new Float32Array(BEAM_MOTES * 3), 3))
    const r = new Float32Array(BEAM_MOTES * 4)
    for (let i = 0; i < r.length; i++) r[i] = Math.random()
    motes.setAttribute('aRand', new BufferAttribute(r, 4))
    const moteMat = new ShaderMaterial({ vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG, uniforms: { uTime: { value: 0 }, uPx: { value: 400 }, uSpread: { value: 0.92 }, uOn: { value: 0 } }, transparent: true, depthWrite: false, ...GLOW_ADD })
    const cube = new BoxGeometry(1, 1, 1)
    const boxMat = new ShaderMaterial({ vertexShader: BOX_VERT, fragmentShader: BOX_FRAG, uniforms: { uShare: { value: 0 }, uFlash: { value: 0 }, uTime: { value: 0 } }, side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, ...GLOW_ADD })
    const glass = new PlaneGeometry(1, 1)
    glass.rotateX(-Math.PI / 2)
    glass.translate(0.5, 0, 0.5)
    // Drawn toward the eye as well as a hair over the blocks (polygon offset): no tearing against their tops at a grazing look.
    const glassMat = new ShaderMaterial({ vertexShader: PAD_VERT, fragmentShader: PAD_FRAG, uniforms: { uSize: { value: new Vector2(16, 16) }, uTime: { value: 0 }, uOn: { value: 1 } }, side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, ...NO_BLOOM_BLEND })
    const metal = new MeshStandardMaterial({ color: '#8d9aa5', metalness: 0.92, roughness: 0.26, emissive: '#0a1e1c', emissiveIntensity: 0.55, flatShading: true })
    const rails = new InstancedMesh(guardRail(3), metal, RAILS)
    rails.frustumCulled = false
    const pylons = new InstancedMesh(guardPylon(1.3), metal, PYLONS)
    pylons.frustumCulled = false
    const holoMat = new ShaderMaterial({ vertexShader: HOLO_VERT, fragmentShader: HOLO_FRAG, uniforms: { uTime: { value: 0 }, uLen: { value: 3 }, uH: { value: HOLO_H } }, side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, ...GLOW_ADD })
    const holos = new InstancedMesh(holoStrip(3), holoMat, RAILS)
    holos.frustumCulled = false
    const seamMat = new MeshBasicMaterial({ color: '#17a891', transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false, ...GLOW_ADD })
    const seams = new InstancedMesh(railSeam(3), seamMat, RAILS)
    seams.frustumCulled = false
    return { cone, coneMat, motes, moteMat, cube, boxMat, glass, glassMat, metal, rails, pylons, holoMat, holos, seamMat, seams, railLen: 3 }
  }, [])
  useEffect(() => () => {
    fx.cone.dispose(); fx.coneMat.dispose(); fx.motes.dispose(); fx.moteMat.dispose(); fx.cube.dispose(); fx.boxMat.dispose()
    fx.glass.dispose(); fx.glassMat.dispose(); fx.metal.dispose(); fx.holoMat.dispose(); fx.seamMat.dispose()
    fx.rails.geometry.dispose(); fx.pylons.geometry.dispose(); fx.holos.geometry.dispose(); fx.seams.geometry.dispose()
    fx.rails.dispose(); fx.pylons.dispose(); fx.holos.dispose(); fx.seams.dispose()
  }, [fx])
  const shown = useRef({ beam: 0, doneAt: -Infinity, wasCharging: false, pad: null as PadBox | null, rails: [] as Array<{ at: Vector3; q: Quaternion }>, pylons: [] as Vector3[] })

  useFrame((state, dt) => {
    const f = frame.current
    if (!f) return
    const s = terrainSession
    const zoom = drawnScale()
    const on = !!s && s.plane === useCyberspace.getState().plane && zoom <= MAX_SCALE
    const st = shown.current
    const now = performance.now()
    const t = state.clock.elapsedTime
    const calm = prefersReducedMotion()
    const ultra = useUltra.getState()
    const padBox = useWorkPad.getState().pad
    // The beam eases in and out.
    st.beam = Math.max(0, Math.min(1, st.beam + (gatherBeam.held ? 1 : -1) * Math.min(0.1, dt) * 5))
    if (st.wasCharging && ultra.since === null && ultra.left > 0) st.doneAt = now
    st.wasCharging = ultra.since !== null
    const flash = Math.max(0, 1 - (now - st.doneAt) / (FLASH_S * 1000))
    const any = st.beam > 0 || ultra.since !== null || flash > 0 || !!padBox
    f.visible = on && any
    if (!on || !any || !s) return
    fieldMatrix(s, axes, zoom, f.matrix)
    f.matrixWorldNeedsUpdate = true
    const eye = terrainCursor.eye, look = terrainCursor.look
    // GATHER
    const b = beam.current
    if (b) {
      b.visible = st.beam > 0 && !!eye && !!look
      if (b.visible && eye && look) {
        const ux = -look[1] * look[0], uy = 1 - look[1] * look[1], uz = -look[1] * look[2]
        const ul = Math.hypot(ux, uy, uz) || 1
        b.position.set(eye[0] + 0.5 + look[0] * MOUTH_AHEAD - (ux / ul) * MOUTH_DOWN, eye[1] + 0.5 + look[1] * MOUTH_AHEAD - (uy / ul) * MOUTH_DOWN, eye[2] + 0.5 + look[2] * MOUTH_AHEAD - (uz / ul) * MOUTH_DOWN)
        b.quaternion.setFromUnitVectors(up, v3.set(look[0], look[1], look[2]))
        const reach = gatherBeam.reach
        const wide = Math.sqrt(Math.max(0, 1 - gatherBeam.cosHalf * gatherBeam.cosHalf)) / Math.max(0.05, gatherBeam.cosHalf)
        // Drawn a little narrower than it pulls, so its light reads as a beam, not a wall of light in a tunnel.
        b.scale.set(reach * wide * 0.85, reach, reach * wide * 0.85)
        fx.coneMat.uniforms.uTime.value = calm ? 0 : t
        fx.coneMat.uniforms.uOn.value = st.beam
        fx.moteMat.uniforms.uTime.value = calm ? 0 : t
        fx.moteMat.uniforms.uOn.value = calm ? 0 : st.beam
        fx.moteMat.uniforms.uPx.value = state.gl.domElement.height * 0.9
      }
    }
    // ULTRASURVEY
    const bx = box.current
    if (bx) {
      const k = useShip.getState().seated
      const side = k?.ultrasurvey?.side ?? 3
      bx.visible = (ultra.since !== null || flash > 0) && !!eye
      if (bx.visible && eye) {
        const r = Math.floor(side / 2)
        const c = [Math.floor(eye[0] / 32), Math.floor(eye[1] / 32), Math.floor(eye[2] / 32)]
        bx.position.set((c[0] - r) * 32 + side * 16, (c[1] - r) * 32 + side * 16, (c[2] - r) * 32 + side * 16)
        bx.scale.set(side * 32, side * 32, side * 32)
        fx.boxMat.uniforms.uShare.value = ultra.since !== null ? chargeShare(now - ultra.since, k?.ultrasurvey?.holdMs ?? 10_000) : 1
        fx.boxMat.uniforms.uFlash.value = flash
        fx.boxMat.uniforms.uTime.value = calm ? 0 : t
      }
    }
    // WORK PAD
    const p = pad.current
    if (p) {
      p.visible = !!padBox
      if (padBox) {
        const { a, b: ba, c: ca, face, n } = padFrame(padBox)
        const w = padBox.hi[ba] - padBox.lo[ba] + 1, h = padBox.hi[ca] - padBox.lo[ca] + 1
        fx.glassMat.uniforms.uSize.value.set(w, h)
        glass.current?.scale.set(w, 1, h)
        fx.glassMat.uniforms.uTime.value = calm ? 0 : t
        fx.holoMat.uniforms.uTime.value = calm ? 0 : t
        if (st.pad !== padBox) {
          st.pad = padBox
          // The glass's own frame: its x along `ba`, its normal along `a` (toward the ship), its z along `ca`.
          const ex = new Vector3(), ey = new Vector3(), ez = new Vector3()
          ex.setComponent(ba, 1); ey.setComponent(a, n); ez.setComponent(ca, 1)
          // Keep the frame right-handed: flip z if needed.
          if (new Vector3().crossVectors(ex, ey).dot(ez) < 0) ez.multiplyScalar(-1)
          // A hair over the floor's face, where WALK's floor is too (lib/ships/workPad.ts PAD_RAISE).
          const origin = new Vector3(); origin.setComponent(ba, padBox.lo[ba]); origin.setComponent(a, face + n * PAD_RAISE); origin.setComponent(ca, padBox.lo[ca])
          if (ez.getComponent(ca) < 0) origin.setComponent(ca, padBox.hi[ca] + 1)
          p.matrix.makeBasis(ex, ey, ez).setPosition(origin)
          p.matrixWorldNeedsUpdate = true
          // The guards, in the glass's frame: rails floating over it a little in from its rim, pylons at its corners.
          const spanW = (w - 2 * RAIL_INSET) / RAILS_A_SIDE, spanH = (h - 2 * RAIL_INSET) / RAILS_A_SIDE
          const len = Math.max(0.5, Math.min(spanW, spanH) - RAIL_GAP)
          if (Math.abs(len - fx.railLen) > 1e-6) {
            fx.rails.geometry.dispose(); fx.rails.geometry = guardRail(len)
            fx.holos.geometry.dispose(); fx.holos.geometry = holoStrip(len)
            fx.seams.geometry.dispose(); fx.seams.geometry = railSeam(len)
            fx.holoMat.uniforms.uLen.value = len
            fx.railLen = len
          }
          const alongX = new Quaternion(), alongZ = new Quaternion().setFromAxisAngle(up, -Math.PI / 2)
          st.rails = []
          for (let k = 0; k < RAILS_A_SIDE; k++) {
            const x0 = RAIL_INSET + k * spanW + (spanW - len) / 2, z0 = RAIL_INSET + k * spanH + (spanH - len) / 2
            st.rails.push({ at: new Vector3(x0, RAIL_LIFT, RAIL_INSET), q: alongX })
            st.rails.push({ at: new Vector3(w - RAIL_INSET, RAIL_LIFT, z0), q: alongZ })
            st.rails.push({ at: new Vector3(w - x0 - len, RAIL_LIFT, h - RAIL_INSET), q: alongX })
            st.rails.push({ at: new Vector3(RAIL_INSET, RAIL_LIFT, h - z0 - len), q: alongZ })
          }
          st.pylons = [[RAIL_INSET, RAIL_INSET], [w - RAIL_INSET, RAIL_INSET], [w - RAIL_INSET, h - RAIL_INSET], [RAIL_INSET, h - RAIL_INSET]].map(([x, z]) => new Vector3(x, 0.06, z))
        }
        // Each guard bobs slowly, a little out of step with the one before it round the rim; still with reduced motion.
        const one = sc.set(1, 1, 1)
        st.rails.forEach((r, i) => {
          v3.copy(r.at); v3.y += calm ? 0 : guardBob(t, i)
          m4.compose(v3, r.q, one)
          fx.rails.setMatrixAt(i, m4)
          fx.seams.setMatrixAt(i, m4)
          // Its hologram over it.
          v3.y += 0.14
          m4.compose(v3, r.q, one)
          fx.holos.setMatrixAt(i, m4)
        })
        st.pylons.forEach((at, i) => {
          v3.copy(at); v3.y += calm ? 0 : guardBob(t, i * RAILS_A_SIDE + 0.5) * 0.6
          m4.compose(v3, q.identity(), one)
          fx.pylons.setMatrixAt(i, m4)
        })
        fx.rails.instanceMatrix.needsUpdate = true
        fx.seams.instanceMatrix.needsUpdate = true
        fx.holos.instanceMatrix.needsUpdate = true
        fx.pylons.instanceMatrix.needsUpdate = true
      } else st.pad = null
    }
  })

  return (
    <group ref={frame} matrixAutoUpdate={false} visible={false} name="utility-fx">
      <group ref={beam} visible={false}>
        <mesh geometry={fx.cone} material={fx.coneMat} frustumCulled={false} renderOrder={6} />
        <points geometry={fx.motes} material={fx.moteMat} frustumCulled={false} renderOrder={6} />
      </group>
      <mesh ref={box} geometry={fx.cube} material={fx.boxMat} frustumCulled={false} visible={false} renderOrder={5} />
      <group ref={pad} matrixAutoUpdate={false} visible={false}>
        <mesh ref={glass} geometry={fx.glass} material={fx.glassMat} frustumCulled={false} renderOrder={4} />
        <primitive object={fx.rails} />
        <primitive object={fx.seams} />
        <primitive object={fx.pylons} />
        <primitive object={fx.holos} renderOrder={5} />
      </group>
    </group>
  )
}
