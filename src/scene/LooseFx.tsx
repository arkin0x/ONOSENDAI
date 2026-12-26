/**
 * LooseFx.tsx - taking a placed block, in the scene (owner, 2026-12-26; store/useLooseFx.ts holds the shows). Drawn in
 * the TERRAIN field's frame (TerrainLayer fieldMatrix), so a cell is one unit here at any zoom:
 *
 * - stuck: a copy of the block over it, a hair larger so the block itself never shows through, rocking and jolting
 *   in its cell as something stuck fast does when pulled, dying away over WIGGLE_MS;
 * - loose: a copy holds the cell until the quick hit's blow (the block is in the bag already), then pops a little out
 *   of its cell toward you and flies in, turning, shrinking and fading, over LOOSE_MS.
 *
 * A block's copy wears its kind's tile, shaded by its faces as the drops are (scene/quarryDrops.ts); a crafted
 * material's is its own piece in its own metal (scene/CraftToy.tsx), never a cube. Nothing is drawn with no show.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, Group, Matrix4, ShaderMaterial, Vector3, type Mesh } from 'three'
import { terrainSession } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { LOOSE_MS, WIGGLE_MS, fxNow, pruneLooseFx, useLooseFx, type LooseShow } from '../store/useLooseFx'
import { readBody } from '../store/quarryHoming'
import { blockKind, kindId } from '../lib/terrain/blocks'
import { crafted } from '../lib/materials/craft/cells'
import { onePiece } from '../lib/materials/craft/one'
import { craftMaterials, craftMeshes, HAND_LOOK } from '../terrain/craftMaterial'
import { tileTexture } from './quarryDrops'
import { NO_BLOOM_BLEND } from './shardFaces'
import { MAX_SCALE, drawnScale, fieldMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying float vShade;
  void main() {
    vUv = uv;
    vec3 n = normalize(normal);
    // Top brightest, sides a little under, the bottom darkest: as the drops are shaded (scene/quarryDrops.ts).
    vShade = n.y > 0.5 ? 1.0 : n.y < -0.5 ? 0.5 : abs(n.x) > 0.5 ? 0.78 : 0.66;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uLevel;
  varying vec2 vUv;
  varying float vShade;
  void main() {
    vec3 t = texture2D(uMap, vUv).rgb;
    gl_FragColor = vec4(t * vShade * 0.85, uLevel);
  }
`

const BOX = new BoxGeometry(1, 1, 1)
const clamp01 = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t)

/** One show: a copy of the block, moved each frame. */
function Show({ show, body }: { show: LooseShow; body: { x: number; y: number; z: number; ok: boolean } }): JSX.Element | null {
  const group = useRef<Group>(null)
  const kind = blockKind(kindId(show.id))
  const craft = crafted(kindId(show.id)) ? onePiece(kindId(show.id)) : null
  const look = useMemo(() => {
    if (craft || !kind) return null
    const map = tileTexture(kind)
    const material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uMap: { value: map }, uLevel: { value: 1 } }, transparent: true, depthWrite: true, toneMapped: false, ...NO_BLOOM_BLEND })
    return { map, material }
  }, [craft, kind])
  useEffect(() => () => { look?.map.dispose(); look?.material.dispose() }, [look])
  const piece = useMemo(() => {
    if (!craft) return null
    const wear = craftMaterials({ look: HAND_LOOK })
    const g = new Group()
    const meshes: Mesh[] = craftMeshes(craft, wear)
    for (const m of meshes) {
      m.position.set(-0.5, -0.5, -0.5)
      m.frustumCulled = false
      m.onBeforeRender = () => wear.turnTo(m)
      g.add(m)
    }
    return { g, wear, meshes }
  }, [craft])
  useEffect(() => () => { if (piece) { for (const m of piece.meshes) m.geometry.dispose(); piece.wear.dispose() } }, [piece])
  // The direction it first pops, toward you, worked out once.
  const pop = useRef<Vector3 | null>(null)

  useFrame(() => {
    const g = group.current
    if (!g) return
    const e = fxNow() - show.t
    const [cx, cy, cz] = [show.cell[0] + 0.5, show.cell[1] + 0.5, show.cell[2] + 0.5]
    if (show.kind === 'stuck') {
      // Rocking about two axes at once and jolting, dying away: pulled, it will not come.
      const t = clamp01(e / WIGGLE_MS)
      const fade = (1 - t) * (1 - t)
      const s = e / 1000
      g.position.set(cx + 0.035 * fade * Math.sin(s * 71), cy + 0.02 * fade * Math.sin(s * 53 + 1.1), cz + 0.03 * fade * Math.sin(s * 64 + 2.3))
      g.rotation.set(0.07 * fade * Math.sin(s * 58), 0.05 * fade * Math.sin(s * 47 + 0.7), 0.08 * fade * Math.sin(s * 66 + 1.9))
      g.scale.setScalar(craft ? 1.02 : 1.09)
      if (look) look.material.uniforms.uLevel.value = 1
      return
    }
    // Loose: in its cell until the blow (the block is taken already; this copy stands in for it), then out of its cell
    // toward you, then into you.
    if (e < 0) {
      g.position.set(cx, cy, cz)
      g.rotation.set(0, 0, 0)
      g.scale.setScalar(1.004)
      if (look) look.material.uniforms.uLevel.value = 1
      return
    }
    const t = clamp01(e / LOOSE_MS)
    // Into you a little under your middle, where the bag is: never through the eye.
    const to = body.ok ? new Vector3(body.x, body.y - 0.3, body.z) : new Vector3(cx, cy + 1, cz)
    if (!pop.current) {
      const d = to.clone().sub(new Vector3(cx, cy, cz))
      const len = d.length()
      pop.current = len > 1e-6 ? d.multiplyScalar(1 / len) : new Vector3(0, 1, 0)
    }
    const POP = 0.25
    const start = new Vector3(cx, cy, cz)
    const out = start.clone().addScaledVector(pop.current, 0.45).add(new Vector3(0, 0.2, 0))
    if (t < POP) {
      const k = 1 - (1 - t / POP) ** 3
      g.position.copy(start).lerp(out, k)
      g.scale.setScalar(1 - 0.35 * k)
    } else {
      const k = ((t - POP) / (1 - POP)) ** 2
      // Most of the way, never all of it: gone before it is close enough to fill the screen.
      g.position.copy(out).lerp(to, 0.85 * k)
      g.scale.setScalar(0.65 - 0.5 * k)
    }
    g.rotation.set(e * 0.006, e * 0.009, 0)
    if (look) look.material.uniforms.uLevel.value = t > 0.7 ? (1 - t) / 0.3 : 1
    if (piece) g.visible = t < 0.95
  })

  if (!look && !piece) return null
  return (
    <group ref={group} renderOrder={4}>
      {look && <mesh geometry={BOX} material={look.material} frustumCulled={false} raycast={() => {}} />}
      {piece && <primitive object={piece.g} />}
    </group>
  )
}

export function LooseFx({ axes }: { axes: ViewAxes }): JSX.Element {
  const frame = useRef<Group>(null)
  const shows = useLooseFx((s) => s.shows)
  const body = useMemo(() => ({ x: 0, y: 0, z: 0, ok: false }), [])
  const m = useMemo(() => new Matrix4(), [])
  useFrame(() => {
    const f = frame.current
    if (!f) return
    const s = terrainSession
    const zoom = drawnScale()
    const on = !!s && s.plane === useCyberspace.getState().plane && zoom <= MAX_SCALE && shows.length > 0
    f.visible = on
    if (!s || !on) { body.ok = false; return }
    fieldMatrix(s, axes, zoom, m)
    f.matrix.copy(m)
    f.matrixWorldNeedsUpdate = true
    readBody(s, body)
    body.ok = true
    const now = fxNow()
    if (shows.some((x) => now - x.t >= (x.kind === 'stuck' ? WIGGLE_MS : LOOSE_MS))) pruneLooseFx(now)
  })
  return (
    <group ref={frame} name="loose-fx" visible={false} matrixAutoUpdate={false}>
      {shows.filter((x) => x.field === terrainSession).map((x) => <Show key={x.key} show={x} body={body} />)}
    </group>
  )
}
