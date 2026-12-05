/**
 * PortalArrow.tsx - SELECT's arrow (owner, 2026-11-30: "it would render a
 * shimmery arrow from the portal to the cursor and you would select the point
 * and press CONFIRM"): while a portal being placed is held where HIDE put it
 * (store/portalDraft.ts `selecting`), a shaft and a head from the portal to
 * the centre of the cursor's cell, live, in the window's cyan and violet,
 * with bands that run toward the cursor. Drawn over everything, so a wall
 * never hides where it points. Nothing of it is anyone else's to see.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AdditiveBlending, ConeGeometry, CylinderGeometry, Group, Quaternion, ShaderMaterial, Vector3, type Mesh } from 'three'
import { buildAt, buildStepOf } from '../lib/buildCursor'
import { deployPoint, itemCentre, MAX_SCALE_EXP, type ViewAxes } from '../lib/space'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { usePortalDraft } from '../store/portalDraft'
import { keepOutOfViews } from './portalRegistry'

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

// Bands run along the shaft (uv.y from the portal at 0 to the cursor at 1), on continuous time.
const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uLength;
varying vec2 vUv;
void main() {
  float run = vUv.y * uLength * 1.5 - uTime * 2.2;
  float band = 0.5 + 0.5 * sin(run * 6.2831853);
  vec3 col = mix(vec3(0.48, 0.95, 1.0), vec3(0.72, 0.42, 1.0), 0.5 + 0.5 * sin(run * 1.7 + vUv.x * 6.2831853));
  gl_FragColor = vec4(col * (0.55 + 0.45 * band), 0.55 + 0.35 * band);
}
`

/** The arrow's material: the shimmer's palette, banded along its length. */
export function arrowMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { uTime: { value: 0 }, uLength: { value: 1 } },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
    toneMapped: false,
  })
}

/** The shaft's radius and the head's size, in render cells, whatever the zoom. */
const SHAFT_R = 0.06
const HEAD_R = 0.22
const HEAD_LEN = 0.6

export function PortalArrow({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const on = usePortalDraft((s) => s.selecting !== null)
  const shaftGeo = useMemo(() => new CylinderGeometry(1, 1, 1, 12, 1, true).translate(0, 0.5, 0), [])
  const headGeo = useMemo(() => new ConeGeometry(1, 1, 16).translate(0, -0.5, 0), [])
  const shaftMat = useMemo(arrowMaterial, [])
  const headMat = useMemo(arrowMaterial, [])
  useEffect(() => () => { shaftGeo.dispose(); headGeo.dispose(); shaftMat.dispose(); headMat.dispose() }, [shaftGeo, headGeo, shaftMat, headMat])
  const group = useRef<Group>(null)
  const shaft = useRef<Mesh>(null)
  const head = useRef<Mesh>(null)
  const tmp = useMemo(() => ({ a: new Vector3(), b: new Vector3(), d: new Vector3(), up: new Vector3(0, 1, 0), q: new Quaternion() }), [])
  // Yours alone: never drawn into a window's live view (scene/PortalMirrors.tsx).
  useEffect(() => (on && group.current ? keepOutOfViews(group.current) : undefined), [on])

  useFrame((state) => {
    const held = usePortalDraft.getState().selecting
    const g = group.current
    if (!held || !g || !shaft.current || !head.current) return
    const cs = useCyberspace.getState()
    const origin = alignedOrigin(cs.anchor, cs.scaleExp)
    const pa = itemCentre(held.at, origin, cs.scaleExp, axes)
    // Over MAIN the endpoint is picked with the aim, not the walker (lib/buildCursor.ts buildAt).
    const pb = itemCentre(deployPoint(buildAt(cs), buildStepOf(cs), MAX_SCALE_EXP), origin, cs.scaleExp, axes)
    tmp.a.set(pa[0], pa[1], pa[2])
    tmp.b.set(pb[0], pb[1], pb[2])
    tmp.d.subVectors(tmp.b, tmp.a)
    const len = tmp.d.length()
    g.visible = len > 1e-6
    if (!g.visible) return
    tmp.d.divideScalar(len)
    tmp.q.setFromUnitVectors(tmp.up, tmp.d)
    const shaftLen = Math.max(0, len - HEAD_LEN)
    shaft.current.position.copy(tmp.a)
    shaft.current.quaternion.copy(tmp.q)
    shaft.current.scale.set(SHAFT_R, shaftLen, SHAFT_R)
    head.current.position.copy(tmp.b)
    head.current.quaternion.copy(tmp.q)
    head.current.scale.set(HEAD_R, HEAD_LEN, HEAD_R)
    const t = state.clock.elapsedTime
    shaftMat.uniforms.uTime.value = t
    shaftMat.uniforms.uLength.value = shaftLen
    headMat.uniforms.uTime.value = t
  })

  if (!on) return null
  return (
    <group ref={group}>
      <mesh ref={shaft} geometry={shaftGeo} material={shaftMat} frustumCulled={false} renderOrder={20} />
      <mesh ref={head} geometry={headGeo} material={headMat} frustumCulled={false} renderOrder={20} />
    </group>
  )
}
