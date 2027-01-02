/**
 * PrismFx.tsx - TRIARCH's dual PRISM laser in the scene (store/seatPrism.ts fires it, lib/ships/triarch/prism.ts
 * prismFx carries its rays): drawn in the TERRAIN field's frame (TerrainLayer fieldMatrix), as the chain gun's tracers
 * are (GatlingFx.tsx).
 *
 *   - the rays: ten soft beams, each from its emitter to where it ends, in its own colour of the spectrum, whitening
 *     as the hold focuses; a width that holds on the screen, a bright core and a soft fall either side. One instanced
 *     quad, ten instances;
 *   - the lights: a glow at each emitter, a spark where each ray strikes, and a white flash where a ray crossed another
 *     person (the hit you can see: nothing else happens to them). One draw of points.
 *
 * Both add their light and write alpha, so the world's bloom takes them. Every number leaving a shader is held in range
 * (onosendai/BUILDER-RULES.md, black squares). Nothing is made in a frame; nothing draws while the laser is dark.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, type Group, InstancedBufferAttribute, InstancedBufferGeometry, OneFactor, type PerspectiveCamera, ShaderMaterial } from 'three'
import { terrainSession } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { PRISM_RAYS, prismFx, prismGlow } from '../lib/ships/triarch/prism'
import { MAX_SCALE, drawnScale, fieldMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'
import { prefersReducedMotion } from '../hooks/useReducedMotion'

/** A ray's half width on the screen, CSS px: wide open, and at full focus. */
export const RAY_PX = 2.2, RAY_FOCUS_PX = 4.5
/** How long the flash where a ray crossed a person lasts, s. */
export const STRUCK_S = 0.35

const GLOW_ADD = { blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor } as const

const RAY_VERT = /* glsl */ `
attribute vec2 aCorner; attribute vec3 aFrom; attribute vec3 aTo; attribute vec3 aColour;
uniform float uPx; uniform float uWide;
varying float vAcross; varying float vAlong; varying vec3 vColour;
void main() {
  vec4 va = modelViewMatrix * vec4(aFrom, 1.0), vb = modelViewMatrix * vec4(aTo, 1.0);
  bool far = aCorner.x > 0.5;
  vec4 v = far ? vb : va;
  vec3 side = cross(vb.xyz - va.xyz, v.xyz);
  float l2 = dot(side, side);
  side = l2 > 1e-12 ? side * inversesqrt(l2) : vec3(1.0, 0.0, 0.0);
  float depth = max(1e-3, -v.z);
  vAcross = aCorner.y * 2.0 - 1.0;
  vAlong = aCorner.x;
  vColour = aColour;
  v.xyz += side * uWide * uPx * depth * vAcross;
  gl_Position = projectionMatrix * v;
}`
const RAY_FRAG = /* glsl */ `
uniform float uOn; uniform float uShimmer;
varying float vAcross; varying float vAlong; varying vec3 vColour;
void main() {
  // A bright core and a soft fall either side, never a hard edge.
  float a = clamp(abs(vAcross), 0.0, 1.0);
  float core = exp(-18.0 * a * a), halo = exp(-3.0 * a * a);
  float g = clamp(uOn, 0.0, 1.0) * (1.6 * core + 0.55 * halo) * (0.92 + 0.08 * uShimmer);
  vec3 c = mix(vColour, vec3(1.0), clamp(core * 0.6, 0.0, 1.0));
  gl_FragColor = vec4(clamp(c * g, vec3(0.0), vec3(8.0)), clamp(g, 0.0, 1.0));
}`

const LIGHT_VERT = /* glsl */ `
attribute vec3 aColour; attribute float aSize; uniform float uPx;
varying vec3 vColour;
void main() {
  vColour = aColour;
  vec4 v = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(uPx * aSize / max(0.5, -v.z), 0.0, 140.0) * step(0.0005, aSize);
  gl_Position = projectionMatrix * v;
}`
const LIGHT_FRAG = /* glsl */ `
varying vec3 vColour;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = clamp(1.0 - dot(q, q), 0.0, 1.0);
  float g = r * r * 1.8;
  gl_FragColor = vec4(clamp(mix(vColour, vec3(1.0), r * r * 0.7) * g, vec3(0.0), vec3(8.0)), clamp(g, 0.0, 1.0));
}`

/** The lights: each ray's end, the two emitters, and the person crossed. */
const LIGHTS = PRISM_RAYS + 2 + 1

export function PrismFx({ axes }: { axes: ViewAxes }): JSX.Element {
  const frame = useRef<Group>(null)
  const fx = useMemo(() => {
    const ray = new InstancedBufferGeometry()
    ray.setAttribute('position', new BufferAttribute(new Float32Array(12), 3))
    ray.setAttribute('aCorner', new BufferAttribute(new Float32Array([0, 0, 0, 1, 1, 0, 1, 1]), 2))
    ray.setIndex([0, 2, 1, 1, 2, 3])
    ray.setAttribute('aFrom', new InstancedBufferAttribute(new Float32Array(PRISM_RAYS * 3), 3))
    ray.setAttribute('aTo', new InstancedBufferAttribute(new Float32Array(PRISM_RAYS * 3), 3))
    ray.setAttribute('aColour', new InstancedBufferAttribute(new Float32Array(PRISM_RAYS * 3), 3))
    ray.instanceCount = PRISM_RAYS
    const rayMat = new ShaderMaterial({ vertexShader: RAY_VERT, fragmentShader: RAY_FRAG, uniforms: { uPx: { value: 0.001 }, uWide: { value: RAY_PX }, uOn: { value: 0 }, uShimmer: { value: 0 } }, side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, ...GLOW_ADD })
    const light = new BufferGeometry()
    light.setAttribute('position', new BufferAttribute(new Float32Array(LIGHTS * 3), 3))
    light.setAttribute('aColour', new BufferAttribute(new Float32Array(LIGHTS * 3), 3))
    light.setAttribute('aSize', new BufferAttribute(new Float32Array(LIGHTS), 1))
    const lightMat = new ShaderMaterial({ vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG, uniforms: { uPx: { value: 400 } }, transparent: true, depthWrite: false, ...GLOW_ADD })
    return { ray, rayMat, light, lightMat }
  }, [])
  useEffect(() => () => { fx.ray.dispose(); fx.rayMat.dispose(); fx.light.dispose(); fx.lightMat.dispose() }, [fx])

  useFrame((state) => {
    const f = frame.current
    if (!f) return
    const now = performance.now()
    const s = terrainSession
    const glow = prismGlow(now)
    const struck = (now - prismFx.struck.when) / 1000
    const flashing = Number.isFinite(struck) && struck >= 0 && struck < STRUCK_S
    const on = (glow > 0 || flashing) && !!s && s.plane === useCyberspace.getState().plane && drawnScale() <= MAX_SCALE
    f.visible = on
    if (!on || !s) return
    fieldMatrix(s, axes, drawnScale(), f.matrix)
    f.matrixWorldNeedsUpdate = true
    const calm = prefersReducedMotion()
    const from = fx.ray.getAttribute('aFrom') as InstancedBufferAttribute, to = fx.ray.getAttribute('aTo') as InstancedBufferAttribute, col = fx.ray.getAttribute('aColour') as InstancedBufferAttribute
    const lp = fx.light.getAttribute('position') as BufferAttribute, lc = fx.light.getAttribute('aColour') as BufferAttribute, ls = fx.light.getAttribute('aSize') as BufferAttribute
    const focus = Math.min(1, prismFx.t / 3)
    // The ten sparks fall on one block at full focus: each a share of the one light there.
    const spark = 1 - 0.8 * focus
    for (let i = 0; i < PRISM_RAYS; i++) {
      const r = prismFx.rays[i]
      from.setXYZ(i, r.from[0], r.from[1], r.from[2]); to.setXYZ(i, r.to[0], r.to[1], r.to[2]); col.setXYZ(i, r.colour[0], r.colour[1], r.colour[2])
      // A spark where it strikes.
      lp.setXYZ(i, r.to[0], r.to[1], r.to[2]); lc.setXYZ(i, r.colour[0] * spark, r.colour[1] * spark, r.colour[2] * spark); ls.setX(i, r.hit ? glow * (0.9 + 1.4 * focus) : 0)
    }
    // The two emitters: the first ray of each side leaves from it.
    for (let e = 0; e < 2; e++) {
      const r = prismFx.rays[e * 5 + 2], j = PRISM_RAYS + e
      lp.setXYZ(j, r.from[0], r.from[1], r.from[2]); lc.setXYZ(j, 0.75 + 0.25 * focus, 0.8 + 0.2 * focus, 1); ls.setX(j, glow * (0.8 + 0.6 * focus))
    }
    // A person a ray crossed: a white flash there, fading.
    const j = PRISM_RAYS + 2, k = flashing ? 1 - struck / STRUCK_S : 0
    lp.setXYZ(j, prismFx.struck.at[0], prismFx.struck.at[1], prismFx.struck.at[2]); lc.setXYZ(j, 1, 1, 1); ls.setX(j, 3.2 * k)
    from.needsUpdate = true; to.needsUpdate = true; col.needsUpdate = true; lp.needsUpdate = true; lc.needsUpdate = true; ls.needsUpdate = true
    const pc = state.camera as PerspectiveCamera
    const tanHalf = pc.isPerspectiveCamera ? Math.tan((pc.fov * Math.PI) / 360) / Math.max(1e-6, pc.zoom || 1) : 0.5
    fx.rayMat.uniforms.uPx.value = (2 * tanHalf) / Math.max(1, state.gl.domElement.clientHeight || state.size.height)
    fx.rayMat.uniforms.uWide.value = RAY_PX + (RAY_FOCUS_PX - RAY_PX) * focus
    // Ten rays laid on one another at full focus are one beam, not ten times the light.
    fx.rayMat.uniforms.uOn.value = glow * (1 - 0.62 * focus)
    fx.rayMat.uniforms.uShimmer.value = calm ? 0 : Math.sin(now * 0.05)
    fx.lightMat.uniforms.uPx.value = state.gl.domElement.height * 0.06
  })

  return (
    <group ref={frame} matrixAutoUpdate={false} visible={false} name="prism-fx">
      <mesh geometry={fx.ray} material={fx.rayMat} frustumCulled={false} renderOrder={6} />
      <points geometry={fx.light} material={fx.lightMat} frustumCulled={false} renderOrder={6} />
    </group>
  )
}
