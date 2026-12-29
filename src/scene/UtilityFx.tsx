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
 *     its rim; floating metal guards round its edge, slim pointed spindles, hovering clear of the glass.
 *
 * Every number leaving a shader is held in range (onosendai/BUILDER-RULES.md, black squares): no power of a number
 * that can go under zero, no bare normalize or division, the final colour clamped.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, ConeGeometry, CustomBlending, AddEquation, OneFactor, DoubleSide, type Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, ShaderMaterial, Vector2, Vector3, BoxGeometry } from 'three'
import { NO_BLOOM_BLEND } from './shardFaces'
import { terrainSession } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { useShip } from '../store/useShip'
import { useUltra, useWorkPad } from '../store/useSeatUtility'
import { gatherBeam } from '../lib/ships/gatherBeam'
import { chargeShare } from '../lib/ships/ultrasurvey'
import { terrainCursor } from '../lib/terrain/terrainCursor'
import { MAX_SCALE, drawnScale, fieldMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'
import { prefersReducedMotion } from '../hooks/useReducedMotion'
import type { PadBox } from '../lib/ships/workPad'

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

/** A guard rail: a slim spindle along +Y from 0 to 1, pointed at both ends, six-sided. */
function spindle(): LatheGeometry {
  const pts = [new Vector2(0, 0), new Vector2(0.05, 0.08), new Vector2(0.075, 0.3), new Vector2(0.075, 0.7), new Vector2(0.05, 0.92), new Vector2(0, 1)]
  return new LatheGeometry(pts, 6)
}

/** How many guard spindles a pad has: four along each edge and one standing at each corner. */
const GUARDS_A_SIDE = 4
const GUARDS = 4 * GUARDS_A_SIDE + 4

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
    const glassMat = new ShaderMaterial({ vertexShader: PAD_VERT, fragmentShader: PAD_FRAG, uniforms: { uSize: { value: new Vector2(16, 16) }, uTime: { value: 0 }, uOn: { value: 1 } }, side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, ...NO_BLOOM_BLEND })
    const rail = spindle()
    const metal = new MeshStandardMaterial({ color: '#9aa8b2', metalness: 0.9, roughness: 0.32, emissive: '#0c161b', emissiveIntensity: 0.4 })
    const guards = new InstancedMesh(rail, metal, GUARDS)
    guards.frustumCulled = false
    return { cone, coneMat, motes, moteMat, cube, boxMat, glass, glassMat, rail, metal, guards }
  }, [])
  useEffect(() => () => {
    fx.cone.dispose(); fx.coneMat.dispose(); fx.motes.dispose(); fx.moteMat.dispose(); fx.cube.dispose(); fx.boxMat.dispose()
    fx.glass.dispose(); fx.glassMat.dispose(); fx.rail.dispose(); fx.metal.dispose(); fx.guards.dispose()
  }, [fx])
  const shown = useRef({ beam: 0, doneAt: -Infinity, wasCharging: false, pad: null as PadBox | null })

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
        if (st.pad !== padBox) {
          st.pad = padBox
          // The glass's own frame: its x along `ba`, its normal along `a` (toward the ship), its z along `ca`.
          const ex = new Vector3(), ey = new Vector3(), ez = new Vector3()
          ex.setComponent(ba, 1); ey.setComponent(a, n); ez.setComponent(ca, 1)
          // Keep the frame right-handed: flip z if needed.
          if (new Vector3().crossVectors(ex, ey).dot(ez) < 0) ez.multiplyScalar(-1)
          const origin = new Vector3(); origin.setComponent(ba, padBox.lo[ba]); origin.setComponent(a, face); origin.setComponent(ca, padBox.lo[ca])
          if (ez.getComponent(ca) < 0) origin.setComponent(ca, padBox.hi[ca] + 1)
          p.matrix.makeBasis(ex, ey, ez).setPosition(origin)
          p.matrixWorldNeedsUpdate = true
          // The guards, in the glass's frame: hovering 0.55 over it, a little in from its rim.
          let i = 0
          const lift = 0.55, inset = 0.35, gap = 0.5
          const put = (x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number): void => {
            q.setFromUnitVectors(up, v3.set(dx, dy, dz))
            m4.compose(new Vector3(x, y, z), q, sc.set(1, len, 1))
            fx.guards.setMatrixAt(i++, m4)
          }
          const spanW = (w - 2 * inset) / GUARDS_A_SIDE, spanH = (h - 2 * inset) / GUARDS_A_SIDE
          for (let k = 0; k < GUARDS_A_SIDE; k++) {
            const x0 = inset + k * spanW + gap / 2, z0 = inset + k * spanH + gap / 2
            put(x0, lift, inset, 1, 0, 0, spanW - gap)
            put(x0, lift, h - inset, 1, 0, 0, spanW - gap)
            put(inset, lift, z0, 0, 0, 1, spanH - gap)
            put(w - inset, lift, z0, 0, 0, 1, spanH - gap)
          }
          for (const [x, z] of [[inset, inset], [w - inset, inset], [inset, h - inset], [w - inset, h - inset]]) put(x, 0.15, z, 0, 1, 0, 1.2)
          fx.guards.instanceMatrix.needsUpdate = true
        }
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
        <primitive object={fx.guards} />
      </group>
    </group>
  )
}
