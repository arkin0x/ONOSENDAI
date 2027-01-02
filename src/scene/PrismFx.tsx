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
import { PRISM_RAYS, prismFx, prismGlow, prismAt } from '../lib/ships/triarch/prism'
import { MAX_SCALE, drawnScale, fieldMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'
import { prefersReducedMotion } from '../hooks/useReducedMotion'

/** A ray's half width on the screen, CSS px: wide open, and at full focus. */
export const RAY_PX = 1.25, RAY_FOCUS_PX = 2.6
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
uniform float uOn; uniform float uShimmer; uniform float uFocus; uniform float uBurn;
varying float vAcross; varying float vAlong; varying vec3 vColour;
void main() {
  // Open, a thin line in its own colour, all of it: a hard bright core, hardly any fall, hardly any bloom, so ten
  // lines read as ten. Focused, the core whitens and the fall and the bloom come up: the burner.
  float a = clamp(abs(vAcross), 0.0, 1.0);
  float core = exp(-14.0 * a * a), halo = exp(-3.0 * a * a);
  // uFocus pales the colour through the hold (pale rainbow, near white, white); uBurn, which only comes up near the
  // end, brings the fall and the bloom, so the lines stay thin lines until they are nearly one.
  float f = clamp(uFocus, 0.0, 1.0), b = clamp(uBurn, 0.0, 1.0);
  float g = clamp(uOn, 0.0, 1.0) * (1.35 * core + (0.12 + 0.35 * b) * halo) * (0.94 + 0.06 * uShimmer);
  // Five rays leave each emitter from one place: each is faint there and whole a little way out, so the fan's root is
  // five lines and never one white blot over the bow.
  float root = 0.22 + 0.78 * smoothstep(0.0, 0.14, vAlong);
  g *= root;
  vec3 c = mix(vColour, vec3(1.0), clamp((0.35 + 0.65 * core) * f, 0.0, 1.0));
  gl_FragColor = vec4(clamp(c * g, vec3(0.0), vec3(8.0)), clamp(g * root * (0.02 + 0.64 * b * b), 0.0, 1.0));
}`

const LIGHT_VERT = /* glsl */ `
attribute vec3 aColour; attribute float aSize; attribute float aStar; uniform float uPx;
varying vec3 vColour; varying float vStar;
void main() {
  vColour = aColour; vStar = aStar;
  vec4 v = modelViewMatrix * vec4(position, 1.0);
  // A light's size falls with its distance; the star's is its own on the screen, a share of the picture's height (aSize px).
  gl_PointSize = (aStar > 0.5 ? clamp(aSize, 0.0, 440.0) : clamp(uPx * aSize / max(0.5, -v.z), 0.0, 140.0)) * step(0.0005, aSize);
  gl_Position = projectionMatrix * v;
}`
const LIGHT_FRAG = /* glsl */ `
varying vec3 vColour; varying float vStar;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(q, q);
  float r = clamp(1.0 - d2, 0.0, 1.0);
  float g = r * r * 1.8;
  // A light whitens at its heart to its own strength, so a dimmed spark is dim all through.
  vec3 c = mix(vColour, vec3(max(vColour.r, max(vColour.g, vColour.b))), r * r * 0.7);
  if (vStar > 0.5) {
    // The burner's point: a white-hot core and long thin sparks out of it, some longer than others.
    float a = atan(q.y, q.x), d = sqrt(d2);
    float fall = clamp(1.0 - d, 0.0, 1.0);
    float long4 = pow(abs(cos(a * 2.0 + 0.5)), 240.0) * fall * fall;
    float short6 = pow(abs(cos(a * 3.0 - 0.9)), 160.0) * clamp(1.0 - d * 1.7, 0.0, 1.0);
    float thin = pow(abs(cos(a * 5.5 + 2.1)), 300.0) * clamp(1.0 - d * 1.3, 0.0, 1.0);
    g = exp(-d2 * 55.0) * 3.0 + exp(-d2 * 9.0) * 0.45 + 1.6 * long4 + 1.1 * short6 + 0.8 * thin;
    c = vec3(1.0);
  }
  // Only the star is given whole to the bloom: the sparks and the emitters are small lights, never a white cloud.
  gl_FragColor = vec4(clamp(c * g, vec3(0.0), vec3(8.0)), clamp(g * (vStar > 0.5 ? 1.0 : 0.1), 0.0, 1.0));
}`

/** The lights: each ray's end, the two emitters, the person crossed, and the star where the focused rays meet. */
const LIGHTS = PRISM_RAYS + 2 + 1 + 1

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
    const rayMat = new ShaderMaterial({ vertexShader: RAY_VERT, fragmentShader: RAY_FRAG, uniforms: { uPx: { value: 0.001 }, uWide: { value: RAY_PX }, uOn: { value: 0 }, uShimmer: { value: 0 }, uFocus: { value: 0 }, uBurn: { value: 0 } }, side: DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, ...GLOW_ADD })
    const light = new BufferGeometry()
    light.setAttribute('position', new BufferAttribute(new Float32Array(LIGHTS * 3), 3))
    light.setAttribute('aColour', new BufferAttribute(new Float32Array(LIGHTS * 3), 3))
    light.setAttribute('aSize', new BufferAttribute(new Float32Array(LIGHTS), 1))
    const star = new Float32Array(LIGHTS); star[LIGHTS - 1] = 1
    light.setAttribute('aStar', new BufferAttribute(star, 1))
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
    // The sparks fall on fewer blocks as the fan closes (2 on one at 1 s, 4 at 2 s, all ten at 3 s): each a share of
    // the light there, so a closing fan never stacks into a white slab on the wall.
    const spark = 1 / (1 + 9 * focus * focus)
    // How white and how wide the rays are: the hold's own curve (lib/ships/triarch/prism.ts prismAt white).
    const white = prismAt(prismFx.t).white
    // The burner comes up late: hardly any at 2 s, whole at 3 s.
    const hot = white * white * white
    for (let i = 0; i < PRISM_RAYS; i++) {
      const r = prismFx.rays[i]
      from.setXYZ(i, r.from[0], r.from[1], r.from[2]); to.setXYZ(i, r.to[0], r.to[1], r.to[2]); col.setXYZ(i, r.colour[0], r.colour[1], r.colour[2])
      // A spark where it strikes.
      lp.setXYZ(i, r.to[0], r.to[1], r.to[2]); lc.setXYZ(i, r.colour[0] * spark, r.colour[1] * spark, r.colour[2] * spark); ls.setX(i, r.hit ? glow * (0.3 + 0.8 * hot) : 0)
    }
    // The two emitters: the first ray of each side leaves from it.
    for (let e = 0; e < 2; e++) {
      const r = prismFx.rays[e * 5 + 2], j = PRISM_RAYS + e
      lp.setXYZ(j, r.from[0], r.from[1], r.from[2]); lc.setXYZ(j, 0.75 + 0.25 * focus, 0.8 + 0.2 * focus, 1); ls.setX(j, glow * (0.2 + 0.45 * hot))
    }
    // A person a ray crossed: a white flash there, fading.
    const j = PRISM_RAYS + 2, k = flashing ? 1 - struck / STRUCK_S : 0
    lp.setXYZ(j, prismFx.struck.at[0], prismFx.struck.at[1], prismFx.struck.at[2]); lc.setXYZ(j, 1, 1, 1); ls.setX(j, 3.2 * k)
    // The star where the ten meet, once they are nearly one: on the block they burn, or at the point ahead.
    const mid = prismFx.rays[2], burn = Math.min(1, Math.max(0, (focus - 0.8) / 0.2)), n = PRISM_RAYS + 3
    lp.setXYZ(n, mid.to[0], mid.to[1], mid.to[2]); lc.setXYZ(n, 1, 1, 1); ls.setX(n, glow * burn * (mid.hit ? 0.24 : 0.12) * state.gl.domElement.height * (calm ? 1 : 0.92 + 0.08 * Math.sin(now * 0.09)))
    from.needsUpdate = true; to.needsUpdate = true; col.needsUpdate = true; lp.needsUpdate = true; lc.needsUpdate = true; ls.needsUpdate = true
    const pc = state.camera as PerspectiveCamera
    const tanHalf = pc.isPerspectiveCamera ? Math.tan((pc.fov * Math.PI) / 360) / Math.max(1e-6, pc.zoom || 1) : 0.5
    fx.rayMat.uniforms.uPx.value = (2 * tanHalf) / Math.max(1, state.gl.domElement.clientHeight || state.size.height)
    fx.rayMat.uniforms.uWide.value = RAY_PX + (RAY_FOCUS_PX - RAY_PX) * hot
    fx.rayMat.uniforms.uFocus.value = white
    fx.rayMat.uniforms.uBurn.value = hot
    // Ten rays laid on one another at full focus are one beam, not ten times the light.
    fx.rayMat.uniforms.uOn.value = glow / (1 + 1.3 * focus * focus)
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
