/**
 * GatlingFx.tsx - the Brawler's gatling in the scene (owner, 2026-12-28: "flashes of yellow light and tracers";
 * store/seatGun.ts fires it, lib/ships/seatWeapon.ts gunFx carries each round): drawn in the TERRAIN field's frame
 * (TerrainLayer fieldMatrix), as the swarm's missiles are (SwarmFx.tsx).
 *
 *   - the tracers: a short bright yellow streak a round, flying from the barrels under the nose to where it went in
 *     under a tenth of a second, white at its head; one draw;
 *   - the flashes: a yellow flash at the barrels as each round leaves, and a hot spark where one strikes; one draw.
 *   - a block broken loose bursts into small pieces in its colour that fly off spinning and fade (round 5;
 *     lib/ships/brawler/blockBurst.ts), one instanced mesh;
 *   - where a round strikes a block (owner, 2026-12-28: "ricochets and sparks and smoke"): a burst of round sparks
 *     thrown off the face, slowing as they fly; two or three short ricochet streaks glancing off it the way the round
 *     would bounce; and a small dark puff of smoke that swells and drifts off the face. A fixed pool, a slot a round (the
 *     tracers' own), worked out in the shaders from where and when it struck; one draw each. The smoke never blooms.
 *
 * Both add their light and write alpha, so the world's bloom takes them. Every number leaving a shader is held in range
 * (onosendai/BUILDER-RULES.md, black squares): no bare power, normalize or division. Nothing draws while nothing flies.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, type Group, OneFactor, ShaderMaterial } from 'three'
import { NO_BLOOM_BLEND } from './shardFaces'
import { terrainSession } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { GUN_TRACERS, gunFx } from '../lib/ships/seatWeapon'
import { MAX_SCALE, drawnScale, fieldMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'
import { prefersReducedMotion } from '../hooks/useReducedMotion'
import { BURST_LIFE_S, buildBurstMesh } from '../lib/ships/brawler/blockBurst'

/** How long a tracer takes to reach where it went, and how long it lingers after, s. */
export const TRACER_FLY_S = 0.08, TRACER_AFTER_S = 0.05
/** How long a flash lasts: at the barrels, and where a round struck, s. */
export const MUZZLE_S = 0.05, SPARK_S = 0.14
/** A strike's sparks, ricochets and smoke: how many of each a round, and how long each lives, s. */
export const HIT_SPARKS = 8, HIT_RICOCHETS = 3, HIT_SPARK_S = 0.35, HIT_RICOCHET_S = 0.13, HIT_SMOKE_S = 0.75

const SAFE_GLSL = /* glsl */ `
vec3 safeN(vec3 v, vec3 or) { float l = dot(v, v); return l > 1e-12 ? v * inversesqrt(l) : or; }
`

const HIT_SPARK_VERT = /* glsl */ `
attribute float aAge; attribute vec3 aNormal; attribute vec4 aRand; uniform float uPx;
varying float vLeft; varying float vHot;
${SAFE_GLSL}
void main() {
  float life = ${HIT_SPARK_S.toFixed(3)} * (0.55 + 0.45 * aRand.w);
  float t = clamp(aAge, 0.0, life);
  vLeft = aAge < 0.0 ? 0.0 : clamp(1.0 - aAge / life, 0.0, 1.0);
  vec3 n = safeN(aNormal, vec3(0.0, 1.0, 0.0));
  // Off the face, never into it: a random way turned out of the block.
  vec3 d = safeN(aRand.xyz * 2.0 - 1.0, n);
  if (dot(d, n) < 0.0) d -= 2.0 * dot(d, n) * n;
  d = safeN(d + n * 0.6, n);
  float speed = 3.0 + 5.0 * aRand.w;
  // Slowing as it flies (drag): out (1 - e^-4t) / 4.
  vec3 p = position + n * 0.02 + d * speed * (1.0 - exp(-4.0 * t)) * 0.25;
  vHot = vLeft;
  vec4 v = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp(uPx * (0.28 + 0.22 * vLeft) / max(0.5, -v.z), 0.0, 24.0) * step(0.001, vLeft);
  gl_Position = projectionMatrix * v;
}`
const HIT_SPARK_FRAG = /* glsl */ `
varying float vLeft; varying float vHot;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = clamp(1.0 - dot(q, q), 0.0, 1.0);
  float g = r * r * clamp(vLeft, 0.0, 1.0) * 2.4;
  vec3 c = mix(vec3(1.0, 0.45, 0.08), vec3(1.0, 0.92, 0.6), clamp(vHot, 0.0, 1.0));
  gl_FragColor = vec4(clamp(c * g, vec3(0.0), vec3(8.0)), clamp(g, 0.0, 1.0));
}`

const RICOCHET_VERT = /* glsl */ `
attribute float aAge; attribute vec3 aNormal; attribute vec3 aIn; attribute vec4 aRand; attribute vec2 aCorner;
varying float vLeft; varying float vAlong;
${SAFE_GLSL}
void main() {
  float life = ${HIT_RICOCHET_S.toFixed(3)} * (0.7 + 0.3 * aRand.w);
  float t = clamp(aAge, 0.0, life);
  vLeft = aAge < 0.0 ? 0.0 : clamp(1.0 - aAge / life, 0.0, 1.0);
  vec3 n = safeN(aNormal, vec3(0.0, 1.0, 0.0));
  vec3 i = safeN(aIn, -n);
  // The way the round bounces off the face, scattered a little.
  vec3 r = i - 2.0 * dot(i, n) * n;
  r = safeN(r + (aRand.xyz * 2.0 - 1.0) * 0.45 + n * 0.25, n);
  float speed = 14.0 + 10.0 * aRand.w;
  vec3 head = position + n * 0.03 + r * speed * t;
  vec3 tail = head - r * min(speed * t, 0.9);
  vec4 va = modelViewMatrix * vec4(tail, 1.0), vb = modelViewMatrix * vec4(head, 1.0);
  vec4 v = aCorner.x < 0.5 ? va : vb;
  vec3 side = cross(vb.xyz - va.xyz, v.xyz);
  float l2 = dot(side, side);
  side = l2 > 1e-12 ? side * inversesqrt(l2) : vec3(1.0, 0.0, 0.0);
  v.xyz += side * 0.004 * max(0.5, -v.z) * (aCorner.y * 2.0 - 1.0);
  vAlong = aCorner.x;
  gl_Position = projectionMatrix * v;
}`
const RICOCHET_FRAG = /* glsl */ `
varying float vLeft; varying float vAlong;
void main() {
  float g = clamp(vLeft, 0.0, 1.0) * mix(0.3, 2.0, clamp(vAlong, 0.0, 1.0));
  vec3 c = mix(vec3(1.0, 0.6, 0.15), vec3(1.0, 0.97, 0.85), clamp(vAlong, 0.0, 1.0));
  gl_FragColor = vec4(clamp(c * g, vec3(0.0), vec3(8.0)), clamp(g, 0.0, 1.0));
}`

const SMOKE_VERT = /* glsl */ `
attribute float aAge; attribute vec3 aNormal; attribute vec4 aRand; uniform float uPx;
varying float vLeft; varying float vRand;
${SAFE_GLSL}
void main() {
  float life = ${HIT_SMOKE_S.toFixed(3)};
  float t = clamp(aAge, 0.0, life);
  float k = clamp(t / life, 0.0, 1.0);
  vLeft = aAge < 0.0 ? 0.0 : 1.0 - k;
  vRand = aRand.x;
  vec3 n = safeN(aNormal, vec3(0.0, 1.0, 0.0));
  vec3 drift = (aRand.xyz * 2.0 - 1.0) * 0.25;
  vec3 p = position + n * (0.15 + 0.5 * sqrt(k)) + drift * k;
  vec4 v = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp(uPx * (0.9 + 1.8 * sqrt(k)) / max(0.5, -v.z), 0.0, 160.0) * step(0.001, vLeft);
  gl_Position = projectionMatrix * v;
}`
const SMOKE_FRAG = /* glsl */ `
varying float vLeft; varying float vRand;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  // Soft and a little uneven, never a disc: a wisp.
  float soft = (1.0 - r2) * (1.0 - r2);
  float wisp = 0.75 + 0.25 * sin(q.x * 5.0 + vRand * 20.0) * sin(q.y * 4.0 - vRand * 13.0);
  float a = clamp(soft * wisp * clamp(vLeft, 0.0, 1.0) * 0.45, 0.0, 1.0);
  if (a < 0.003) discard;
  gl_FragColor = vec4(vec3(0.22, 0.22, 0.24), a);
}`

const GLOW_ADD = { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor } as const

const TRACER_VERT = /* glsl */ `
attribute vec3 aFrom; attribute vec3 aTo; attribute vec2 aCorner; attribute float aAge;
varying float vAlong; varying float vLeft;
void main() {
  // How far along its flight it is, 0 to 1, and how much of it is left to show.
  float fly = clamp(aAge / ${TRACER_FLY_S.toFixed(3)}, 0.0, 1.0);
  vLeft = aAge < 0.0 ? 0.0 : clamp(1.0 - (aAge - ${TRACER_FLY_S.toFixed(3)}) / ${TRACER_AFTER_S.toFixed(3)}, 0.0, 1.0);
  float head = fly, tail = max(0.0, fly - 0.35);
  vec3 a = mix(aFrom, aTo, tail), b = mix(aFrom, aTo, head);
  vec4 va = modelViewMatrix * vec4(a, 1.0), vb = modelViewMatrix * vec4(b, 1.0);
  vec4 v = aCorner.x < 0.5 ? va : vb;
  vec3 d = vb.xyz - va.xyz;
  vec3 side = cross(d, v.xyz);
  float l2 = dot(side, side);
  side = l2 > 1e-12 ? side * inversesqrt(l2) : vec3(1.0, 0.0, 0.0);
  // A width that stays about the same on screen, thin.
  float w = 0.0035 * max(0.5, -v.z);
  v.xyz += side * w * (aCorner.y * 2.0 - 1.0);
  vAlong = aCorner.x;
  gl_Position = projectionMatrix * v;
}`
const TRACER_FRAG = /* glsl */ `
varying float vAlong; varying float vLeft;
void main() {
  vec3 c = mix(vec3(1.0, 0.62, 0.12), vec3(1.0, 0.95, 0.75), clamp(vAlong, 0.0, 1.0));
  float g = clamp(vLeft, 0.0, 1.0) * mix(0.6, 2.4, clamp(vAlong, 0.0, 1.0));
  gl_FragColor = vec4(clamp(c * g, vec3(0.0), vec3(8.0)), clamp(g, 0.0, 1.0));
}`

const FLASH_VERT = /* glsl */ `
attribute float aAge; attribute float aKind; uniform float uPx;
varying float vLeft; varying float vKind;
void main() {
  float span = aKind > 0.5 ? ${SPARK_S.toFixed(3)} : ${MUZZLE_S.toFixed(3)};
  vLeft = aAge < 0.0 ? 0.0 : clamp(1.0 - aAge / span, 0.0, 1.0);
  vKind = aKind;
  vec4 v = modelViewMatrix * vec4(position, 1.0);
  float size = (aKind > 0.5 ? 0.9 : 1.4) * (0.6 + 0.4 * vLeft);
  gl_PointSize = clamp(uPx * size / max(0.5, -v.z), 0.0, 96.0) * step(0.001, vLeft);
  gl_Position = projectionMatrix * v;
}`
const FLASH_FRAG = /* glsl */ `
varying float vLeft; varying float vKind;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = clamp(1.0 - dot(q, q), 0.0, 1.0);
  float g = r * r * clamp(vLeft, 0.0, 1.0) * (vKind > 0.5 ? 2.2 : 1.6);
  vec3 c = mix(vec3(1.0, 0.7, 0.15), vec3(1.0, 0.97, 0.8), r * r);
  gl_FragColor = vec4(clamp(c * g, vec3(0.0), vec3(8.0)), clamp(g, 0.0, 1.0));
}`

export function GatlingFx({ axes }: { axes: ViewAxes }): JSX.Element {
  const frame = useRef<Group>(null)
  const fx = useMemo(() => {
    const n = GUN_TRACERS
    const tracer = new BufferGeometry()
    const corner = new Float32Array(n * 8), index: number[] = []
    for (let i = 0; i < n; i++) {
      corner.set([0, 0, 0, 1, 1, 0, 1, 1], i * 8)
      index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3)
    }
    tracer.setAttribute('position', new BufferAttribute(new Float32Array(n * 12), 3))
    tracer.setAttribute('aFrom', new BufferAttribute(new Float32Array(n * 12), 3))
    tracer.setAttribute('aTo', new BufferAttribute(new Float32Array(n * 12), 3))
    tracer.setAttribute('aCorner', new BufferAttribute(corner, 2))
    tracer.setAttribute('aAge', new BufferAttribute(new Float32Array(n * 4).fill(-1), 1))
    tracer.setIndex(index)
    const flash = new BufferGeometry()
    flash.setAttribute('position', new BufferAttribute(new Float32Array(n * 6), 3))
    flash.setAttribute('aAge', new BufferAttribute(new Float32Array(n * 2).fill(-1), 1))
    const kinds = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) kinds[i * 2 + 1] = 1
    flash.setAttribute('aKind', new BufferAttribute(kinds, 1))
    const tracerMat = new ShaderMaterial({ vertexShader: TRACER_VERT, fragmentShader: TRACER_FRAG, side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, ...GLOW_ADD })
    const flashMat = new ShaderMaterial({ vertexShader: FLASH_VERT, fragmentShader: FLASH_FRAG, uniforms: { uPx: { value: 400 } }, transparent: true, depthWrite: false, ...GLOW_ADD })
    // The strikes: each particle's own fixed random numbers, set once; where, which way and how old, each frame.
    const rnd = (k: number): Float32Array => { const a = new Float32Array(k * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random(); return a }
    const sparks = new BufferGeometry()
    sparks.setAttribute('position', new BufferAttribute(new Float32Array(n * HIT_SPARKS * 3), 3))
    sparks.setAttribute('aNormal', new BufferAttribute(new Float32Array(n * HIT_SPARKS * 3), 3))
    sparks.setAttribute('aAge', new BufferAttribute(new Float32Array(n * HIT_SPARKS).fill(-1), 1))
    sparks.setAttribute('aRand', new BufferAttribute(rnd(n * HIT_SPARKS), 4))
    const rico = new BufferGeometry()
    const rq = n * HIT_RICOCHETS
    const rCorner = new Float32Array(rq * 8), rIndex: number[] = [], rRand = new Float32Array(rq * 16), rr = rnd(rq)
    for (let i = 0; i < rq; i++) {
      rCorner.set([0, 0, 0, 1, 1, 0, 1, 1], i * 8)
      rIndex.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3)
      for (let k = 0; k < 4; k++) rRand.set(rr.subarray(i * 4, i * 4 + 4), (i * 4 + k) * 4)
    }
    rico.setAttribute('position', new BufferAttribute(new Float32Array(rq * 12), 3))
    rico.setAttribute('aNormal', new BufferAttribute(new Float32Array(rq * 12), 3))
    rico.setAttribute('aIn', new BufferAttribute(new Float32Array(rq * 12), 3))
    rico.setAttribute('aAge', new BufferAttribute(new Float32Array(rq * 4).fill(-1), 1))
    rico.setAttribute('aRand', new BufferAttribute(rRand, 4))
    rico.setAttribute('aCorner', new BufferAttribute(rCorner, 2))
    rico.setIndex(rIndex)
    const smoke = new BufferGeometry()
    smoke.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3))
    smoke.setAttribute('aNormal', new BufferAttribute(new Float32Array(n * 3), 3))
    smoke.setAttribute('aAge', new BufferAttribute(new Float32Array(n).fill(-1), 1))
    smoke.setAttribute('aRand', new BufferAttribute(rnd(n), 4))
    const sparkMat = new ShaderMaterial({ vertexShader: HIT_SPARK_VERT, fragmentShader: HIT_SPARK_FRAG, uniforms: { uPx: { value: 400 } }, transparent: true, depthWrite: false, ...GLOW_ADD })
    const ricoMat = new ShaderMaterial({ vertexShader: RICOCHET_VERT, fragmentShader: RICOCHET_FRAG, side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, ...GLOW_ADD })
    const smokeMat = new ShaderMaterial({ vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG, uniforms: { uPx: { value: 400 } }, transparent: true, depthWrite: false, ...NO_BLOOM_BLEND })
    // A block broken loose bursts into pieces (lib/ships/brawler/blockBurst.ts): one instanced mesh, made once.
    const burst = buildBurstMesh(undefined, NO_BLOOM_BLEND)
    return { tracer, flash, tracerMat, flashMat, sparks, rico, smoke, sparkMat, ricoMat, smokeMat, burst }
  }, [])
  useEffect(() => () => {
    fx.tracer.dispose(); fx.flash.dispose(); fx.tracerMat.dispose(); fx.flashMat.dispose()
    fx.sparks.dispose(); fx.rico.dispose(); fx.smoke.dispose(); fx.sparkMat.dispose(); fx.ricoMat.dispose(); fx.smokeMat.dispose()
    fx.burst.dispose()
  }, [fx])

  useFrame((state) => {
    const f = frame.current
    if (!f) return
    const now = performance.now()
    const s = terrainSession
    const zoom = drawnScale()
    const recent = now - gunFx.aim.firedAt < (TRACER_FLY_S + Math.max(TRACER_AFTER_S + SPARK_S, HIT_SMOKE_S, BURST_LIFE_S[1])) * 1000 + 50
    // On while rounds fly, and while a broken block's pieces do (they outlive the last round).
    const on = (recent || fx.burst.mesh.visible) && !!s && s.plane === useCyberspace.getState().plane && zoom <= MAX_SCALE
    f.visible = on
    if (!on || !s) return
    fieldMatrix(s, axes, zoom, f.matrix)
    f.matrixWorldNeedsUpdate = true
    const calm = prefersReducedMotion()
    const from = fx.tracer.getAttribute('aFrom') as BufferAttribute, to = fx.tracer.getAttribute('aTo') as BufferAttribute, age = fx.tracer.getAttribute('aAge') as BufferAttribute
    const fp = fx.flash.getAttribute('position') as BufferAttribute, fa = fx.flash.getAttribute('aAge') as BufferAttribute
    gunFx.tracers.forEach((t, i) => {
      const a = Number.isFinite(t.at) ? (now - t.at) / 1000 : -1
      for (let k = 0; k < 4; k++) {
        from.setXYZ(i * 4 + k, t.from[0], t.from[1], t.from[2]); to.setXYZ(i * 4 + k, t.to[0], t.to[1], t.to[2]); age.setX(i * 4 + k, a)
      }
      fp.setXYZ(i * 2, t.from[0], t.from[1], t.from[2]); fa.setX(i * 2, calm ? -1 : a)
      fp.setXYZ(i * 2 + 1, t.to[0], t.to[1], t.to[2]); fa.setX(i * 2 + 1, t.hit ? a - TRACER_FLY_S : -1)
    })
    from.needsUpdate = true; to.needsUpdate = true; age.needsUpdate = true; fp.needsUpdate = true; fa.needsUpdate = true
    fx.flashMat.uniforms.uPx.value = state.gl.domElement.height * 0.06
    // The strikes: each from the moment its round arrives; with less motion asked for, the smoke alone.
    const sp = fx.sparks.getAttribute('position') as BufferAttribute, sn = fx.sparks.getAttribute('aNormal') as BufferAttribute, sa = fx.sparks.getAttribute('aAge') as BufferAttribute
    const rp = fx.rico.getAttribute('position') as BufferAttribute, rn = fx.rico.getAttribute('aNormal') as BufferAttribute, ri = fx.rico.getAttribute('aIn') as BufferAttribute, ra = fx.rico.getAttribute('aAge') as BufferAttribute
    const mp = fx.smoke.getAttribute('position') as BufferAttribute, mn = fx.smoke.getAttribute('aNormal') as BufferAttribute, ma = fx.smoke.getAttribute('aAge') as BufferAttribute
    gunFx.tracers.forEach((t, i) => {
      const struck = t.hit && Number.isFinite(t.at) ? (now - t.at) / 1000 - TRACER_FLY_S : -1
      const [x, y, z] = t.to, [nx, ny, nz] = t.normal
      const dx = t.to[0] - t.from[0], dy = t.to[1] - t.from[1], dz = t.to[2] - t.from[2]
      for (let k = 0; k < HIT_SPARKS; k++) { const j = i * HIT_SPARKS + k; sp.setXYZ(j, x, y, z); sn.setXYZ(j, nx, ny, nz); sa.setX(j, calm ? -1 : struck) }
      for (let k = 0; k < HIT_RICOCHETS * 4; k++) { const j = i * HIT_RICOCHETS * 4 + k; rp.setXYZ(j, x, y, z); rn.setXYZ(j, nx, ny, nz); ri.setXYZ(j, dx, dy, dz); ra.setX(j, calm ? -1 : struck) }
      mp.setXYZ(i, x, y, z); mn.setXYZ(i, nx, ny, nz); ma.setX(i, struck)
    })
    for (const b of [sp, sn, sa, rp, rn, ri, ra, mp, mn, ma]) b.needsUpdate = true
    fx.sparkMat.uniforms.uPx.value = state.gl.domElement.height * 0.06
    fx.smokeMat.uniforms.uPx.value = state.gl.domElement.height * 0.06
    fx.burst.update(now)
  })

  return (
    <group ref={frame} matrixAutoUpdate={false} visible={false} name="gatling-fx">
      <mesh geometry={fx.tracer} material={fx.tracerMat} frustumCulled={false} renderOrder={6} />
      <points geometry={fx.flash} material={fx.flashMat} frustumCulled={false} renderOrder={6} />
      <points geometry={fx.smoke} material={fx.smokeMat} frustumCulled={false} renderOrder={5} />
      <points geometry={fx.sparks} material={fx.sparkMat} frustumCulled={false} renderOrder={6} />
      <mesh geometry={fx.rico} material={fx.ricoMat} frustumCulled={false} renderOrder={6} />
      <primitive object={fx.burst.mesh} />
    </group>
  )
}
