/**
 * PortalWindow.tsx - a portal surface drawn as a window (DECK-0003 §1.19).
 *
 * A shard marked PORTAL in the workshop draws its own faces with this
 * instead of their colours, in the world: alone, or as a part inside a frame
 * (ShardMesh hands it every portal model, at any depth). The window is a
 * shimmer of cyan and violet that swirls and sparkles, so a portal reads as
 * one before anyone steps in; when the far end is in the scene, it shows the
 * live view from there (scene/PortalMirrors.tsx), the shimmer faint over it.
 *
 * Which portal a window belongs to (for its live view) is the hidden item it
 * was drawn for (PortalItem, set by WorldShards around each shard).
 */

import { createContext, useContext, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferGeometry, DoubleSide, Float32BufferAttribute, ShaderMaterial, Vector2, type Mesh, type Texture } from 'three'
import { flatten, type ShardModel } from 'sno-core/shards'
import type { Pose } from '../lib/pose'
import { boxContains, clipMesh, type Box } from '../lib/clip'
import { registerWindow } from './portalRegistry'

/**
 * The hidden item a shard is drawn for, so its windows know their portal; the
 * empty string for a window with no item (the bench's LOOK). Null, the
 * default, draws no windows at all: an avatar, a chest's look, loot and the
 * rest are never portals (DECK-0003 §1.19: a reader ignores `portal` on an
 * avatar), only what WorldShards draws and the bench previews.
 */
export const PortalItem = createContext<string | null>(null)

const VERTEX = /* glsl */ `
varying vec3 vPos;
uniform float uSpan;
void main() {
  vPos = position / uSpan;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform sampler2D uMap;
uniform float uHasMap;
uniform vec2 uRes;
varying vec3 vPos;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 p = vPos.xy + vPos.z * vec2(0.37, -0.23);
  float t = uTime * 0.55;
  float r = length(p);
  float a = atan(p.y, p.x);
  float swirl = noise(vec2(a * 1.6 + t + r * 4.0, r * 6.0 - t * 1.4));
  float grain = noise(p * 9.0 + vec2(t * 0.8, -t * 0.6));
  vec3 cyan = vec3(0.48, 0.95, 1.0);
  vec3 violet = vec3(0.72, 0.42, 1.0);
  vec3 col = mix(cyan, violet, smoothstep(0.2, 0.8, swirl));
  float sparkle = step(0.988, hash(floor(p * 40.0) + floor(uTime * 5.0)));
  float ring = 0.5 + 0.5 * sin(r * 22.0 - uTime * 2.4);
  // Kept under the bloom's threshold but for the sparkles, so it reads as tinted glass, not glare.
  vec3 shimmer = col * (0.3 + 0.28 * grain + 0.14 * ring) + vec3(sparkle) * 0.9;
  if (uHasMap > 0.5) {
    vec2 uv = gl_FragCoord.xy / uRes + (vec2(grain, swirl) - 0.5) * 0.008;
    vec3 view = min(texture2D(uMap, uv).rgb, vec3(0.85));
    gl_FragColor = vec4(mix(view, shimmer, 0.14 + 0.08 * swirl), 0.96);
  } else {
    gl_FragColor = vec4(shimmer, 0.55 + 0.25 * grain);
  }
}
`

/** A window's material: the shimmer, with a live view when one is handed it (setWindowView). */
export function windowMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: null },
      uHasMap: { value: 0 },
      uRes: { value: new Vector2(1, 1) },
      uSpan: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  })
}

/** Show a live view in a window, or the shimmer alone (null). */
export function setWindowView(m: ShaderMaterial, view: Texture | null): void {
  m.uniforms.uMap.value = view
  m.uniforms.uHasMap.value = view ? 1 : 0
}

/** A window's triangles, posed as the shard's own faces are drawn (sno-core flatten), and cut at its region as they are (`clip`). */
export function windowGeometry(shard: ShardModel, pose?: Pose, clip?: Box): BufferGeometry {
  const f = flatten(shard, pose)
  const cut = clip && !boxContains(clip, f.positions) ? clipMesh(f, clip) : f
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(cut.positions, 3))
  g.setIndex(cut.index)
  g.computeBoundingSphere()
  return g
}

export function PortalWindow({ shard, scale = 1, pose, clip }: { shard: ShardModel; scale?: number; pose?: Pose; clip?: Box }): JSX.Element | null {
  const item = useContext(PortalItem)
  const geometry = useMemo(() => windowGeometry(shard, pose, clip), [shard, pose, clip])
  const empty = (geometry.index?.count ?? 0) === 0
  useEffect(() => () => geometry.dispose(), [geometry])
  const material = useMemo(windowMaterial, [])
  useEffect(() => () => material.dispose(), [material])
  const mesh = useRef<Mesh>(null)
  useEffect(() => {
    material.uniforms.uSpan.value = Math.max(geometry.boundingSphere?.radius ?? 1, 1e-6)
  }, [geometry, material])
  // Registered once its mesh is drawn: a geometry that fills later (a region cut, an edit) registers then.
  // Only the world's windows: the bench's LOOK preview (no item) animates on its own canvas, and in the
  // world's list it would keep the world's frames coming and be measured against the world's camera.
  useEffect(() => {
    const m = mesh.current
    if (!m || empty || !item) return
    return registerWindow({ item, mesh: m, material })
  }, [item, material, empty])
  useFrame((state) => {
    material.uniforms.uTime.value = state.clock.elapsedTime
    const dpr = state.gl.getPixelRatio()
    ;(material.uniforms.uRes.value as Vector2).set(state.size.width * dpr, state.size.height * dpr)
  })
  if (empty) return null
  return (
    <group scale={scale}>
      <mesh ref={mesh} name="portal-window" geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
    </group>
  )
}
