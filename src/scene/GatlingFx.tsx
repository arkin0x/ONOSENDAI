/**
 * GatlingFx.tsx - the Brawler's gatling in the scene (owner, 2026-12-28: "flashes of yellow light and tracers";
 * store/seatGun.ts fires it, lib/ships/seatWeapon.ts gunFx carries each round): drawn in the TERRAIN field's frame
 * (TerrainLayer fieldMatrix), as the swarm's missiles are (SwarmFx.tsx).
 *
 *   - the tracers: a short bright yellow streak a round, flying from the barrels under the nose to where it went in
 *     under a tenth of a second, white at its head; one draw;
 *   - the flashes: a yellow flash at the barrels as each round leaves, and a hot spark where one strikes; one draw.
 *
 * Both add their light and write alpha, so the world's bloom takes them. Every number leaving a shader is held in range
 * (onosendai/BUILDER-RULES.md, black squares): no bare power, normalize or division. Nothing draws while nothing flies.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, type Group, OneFactor, ShaderMaterial } from 'three'
import { terrainSession } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { GUN_TRACERS, gunFx } from '../lib/ships/seatWeapon'
import { MAX_SCALE, drawnScale, fieldMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'
import { prefersReducedMotion } from '../hooks/useReducedMotion'

/** How long a tracer takes to reach where it went, and how long it lingers after, s. */
export const TRACER_FLY_S = 0.08, TRACER_AFTER_S = 0.05
/** How long a flash lasts: at the barrels, and where a round struck, s. */
export const MUZZLE_S = 0.05, SPARK_S = 0.14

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
    return { tracer, flash, tracerMat, flashMat }
  }, [])
  useEffect(() => () => { fx.tracer.dispose(); fx.flash.dispose(); fx.tracerMat.dispose(); fx.flashMat.dispose() }, [fx])

  useFrame((state) => {
    const f = frame.current
    if (!f) return
    const now = performance.now()
    const s = terrainSession
    const zoom = drawnScale()
    const recent = now - gunFx.aim.firedAt < (TRACER_FLY_S + TRACER_AFTER_S + SPARK_S) * 1000 + 50
    const on = recent && !!s && s.plane === useCyberspace.getState().plane && zoom <= MAX_SCALE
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
  })

  return (
    <group ref={frame} matrixAutoUpdate={false} visible={false} name="gatling-fx">
      <mesh geometry={fx.tracer} material={fx.tracerMat} frustumCulled={false} renderOrder={6} />
      <points geometry={fx.flash} material={fx.flashMat} frustumCulled={false} renderOrder={6} />
    </group>
  )
}
