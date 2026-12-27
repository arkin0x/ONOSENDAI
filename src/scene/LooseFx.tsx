/**
 * LooseFx.tsx - taking a placed block, in the scene (owner, 2026-12-26; store/useLooseFx.ts holds the shows). Drawn in
 * the TERRAIN field's frame (TerrainLayer fieldMatrix), so a cell is one unit here at any zoom:
 *
 * - stuck: a copy of the block over it, a hair larger so the block itself never shows through, rocking and jolting
 *   in its cell as something stuck fast does when pulled, dying away over WIGGLE_MS;
 * - loose: a copy holds the cell until the quick hit's blow (the block is in the bag already), then pops a little out
 *   of its cell toward you and flies in, turning, shrinking and fading, over LOOSE_MS.
 *
 * A block's copy wears its kind's own tiles, the top's on its top, the sides' on its sides and the bottom's below, as
 * the block itself is drawn (lib/terrain/tiles.ts; owner, 2026-12-26: Mossveil's copy wore its side tile on top), shaded
 * by its faces as the drops are (scene/quarryDrops.ts). A crafted material's is the piece that stands in that cell,
 * joined to the blocks round it as the world draws it (a Darkglass wedge in a slope, not a cube: owner, 2026-12-26), in
 * the field's metal. Nothing is drawn with no show.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, Group, Matrix4, ShaderMaterial, Vector3, type DataTexture, type Mesh, type Object3D } from 'three'
import { terrainSession } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { LOOSE_MS, WIGGLE_MS, fxNow, pruneLooseFx, useLooseFx, type LooseShow } from '../store/useLooseFx'
import { readBody } from '../store/quarryHoming'
import { blockKind, clearTable, kindId, type BlockKind } from '../lib/terrain/blocks'
import type { TerrainWorld } from '../lib/terrain/world'
import { crafted } from '../lib/materials/craft/cells'
import { onePiece, pieceAt } from '../lib/materials/craft/one'
import type { CraftPiece } from '../lib/materials/craft/build'
import { craftMaterials, craftMeshes, FIELD_LOOK, HAND_LOOK } from '../terrain/craftMaterial'
import { tileTexture } from './quarryDrops'
import { NO_BLOOM_BLEND } from './shardFaces'
import { MAX_SCALE, chunkLights, drawnScale, fieldMatrix } from './TerrainLayer'
import { SHADE } from '../lib/terrain/mesh'
import { shineAt } from '../lib/terrain/light'
import type { TerrainSession } from '../store/useTerrain'
import type { ViewAxes } from '../lib/space'

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying float vShade;
  void main() {
    vUv = uv;
    vec3 n = normalize(normal);
    // Each face as the block's own is shaded (lib/terrain/mesh.ts SHADE: -x, +x, -y, +y, -z, +z).
    vShade = n.y > 0.5 ? ${SHADE[3]!.toFixed(3)} : n.y < -0.5 ? ${SHADE[2]!.toFixed(3)} : n.x > 0.5 ? ${SHADE[1]!.toFixed(3)} : n.x < -0.5 ? ${SHADE[0]!.toFixed(3)} : n.z > 0.5 ? ${SHADE[5]!.toFixed(3)} : ${SHADE[4]!.toFixed(3)};
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uLevel;
  uniform vec3 uShine;
  varying vec2 vUv;
  varying float vShade;
  void main() {
    vec3 t = texture2D(uMap, vUv).rgb;
    gl_FragColor = vec4(t * vShade * uShine, uLevel);
  }
`

const BOX = new BoxGeometry(1, 1, 1)

/** The faintest a copy is drawn, as the blocks' own floor and the glimmer at your eye (terrainMaterial.ts). */
const SHINE_FLOOR = 0.05
/**
 * The light on the block at `cell` as you see it: the light of the open cell beside it on your side (the chunk's own,
 * lib/terrain/light.ts shineAt), so its copy is drawn as dark or as bright as the block itself. Full light where the
 * chunk has none worked out (Block shading off).
 */
export function shineFor(s: Pick<TerrainSession, 'world'>, cell: readonly [number, number, number], from: { x: number; y: number; z: number }, out: Vector3): Vector3 {
  const d = [from.x - (cell[0] + 0.5), from.y - (cell[1] + 0.5), from.z - (cell[2] + 0.5)]
  const ax = Math.abs(d[0]!) >= Math.abs(d[1]!) && Math.abs(d[0]!) >= Math.abs(d[2]!) ? 0 : Math.abs(d[1]!) >= Math.abs(d[2]!) ? 1 : 2
  const at = [cell[0], cell[1], cell[2]]
  at[ax]! += d[ax]! >= 0 ? 1 : -1
  const slot = s.world.slotAtCs(cell[0], cell[1], cell[2])
  const light = slot ? chunkLights.get(slot) : undefined
  if (!slot || !light) return out.set(1, 1, 1)
  const [r, g, b] = shineAt(light, at[0]! - 32 * slot.off[0], at[1]! - 32 * slot.off[1], at[2]! - 32 * slot.off[2])
  const c = (v: number): number => Math.min(1.2, Math.max(SHINE_FLOOR, v))
  return out.set(c(r), c(g), c(b))
}
const clamp01 = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t)

/** Which of a kind's tiles (lib/terrain/tiles.ts: 0 top, 1 side, 2 bottom) each face of a box wears, in BoxGeometry's order (+x, -x, +y, -y, +z, -z). */
export const BOX_FACE_TILES: readonly number[] = [1, 1, 0, 2, 1, 1]

/** A block's copy: a material for each face of its box, each with its kind's tile for that face, as the block is drawn. */
export function copyLook(kind: BlockKind): { maps: DataTexture[]; materials: ShaderMaterial[] } {
  const maps = [0, 1, 2].map((face) => tileTexture(kind, face))
  const made = maps.map((map) => new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uMap: { value: map }, uLevel: { value: 1 }, uShine: { value: new Vector3(1, 1, 1) } }, transparent: true, depthWrite: true, toneMapped: false, ...NO_BLOOM_BLEND }))
  return { maps, materials: BOX_FACE_TILES.map((t) => made[t]!) }
}

/**
 * The crafted piece that stands in `cell` (cs offsets) of `world` as the world draws it, joined to the blocks round it
 * (as the placing ghost is: scene/CraftGhost.ts), with where the cell's low corner is in it and whether it is all that
 * cell's own; on its own, its loose piece. Null for a block that is not crafted.
 */
export function copyPiece(world: Pick<TerrainWorld, 'origin' | 'blockCs'> | null, cell: readonly [number, number, number], id: number): { piece: CraftPiece | null; corner: number; whole: boolean } | null {
  if (!crafted(id)) return null
  if (!world) return { piece: onePiece(id), corner: 0, whole: true }
  const [x, y, z] = cell, o = world.origin, place = (v: bigint, d: number): number => Number((v + BigInt(d)) & 255n)
  return pieceAt(id, [place(o.x, x), place(o.y, y), place(o.z, z)], (i, j, k) => world.blockCs(x + i, y + j, z + k), clearTable())
}

/**
 * A stuck copy's place at `e` ms into its wiggle, in cell `cell`: rocking about two axes at once and jolting, dying
 * away (pulled, it will not come); a crafted piece just over its own size, a block a little more.
 */
export function stuckPose(g: Object3D, e: number, cell: readonly [number, number, number], isCraft: boolean): void {
  const [cx, cy, cz] = [cell[0] + 0.5, cell[1] + 0.5, cell[2] + 0.5]
  const t = clamp01(e / WIGGLE_MS)
  const fade = (1 - t) * (1 - t)
  const sec = e / 1000
  g.position.set(cx + 0.035 * fade * Math.sin(sec * 71), cy + 0.02 * fade * Math.sin(sec * 53 + 1.1), cz + 0.03 * fade * Math.sin(sec * 64 + 2.3))
  g.rotation.set(0.07 * fade * Math.sin(sec * 58), 0.05 * fade * Math.sin(sec * 47 + 0.7), 0.08 * fade * Math.sin(sec * 66 + 1.9))
  g.scale.setScalar(isCraft ? 1.02 : 1.09)
}

/** One show: a copy of the block, moved each frame. */
function Show({ show, body }: { show: LooseShow; body: { x: number; y: number; z: number; ok: boolean } }): JSX.Element | null {
  const group = useRef<Group>(null)
  const kind = blockKind(kindId(show.id))
  const isCraft = crafted(kindId(show.id))
  const look = useMemo(() => {
    if (isCraft || !kind) return null
    const l = copyLook(kind)
    // One shine for every face (set below, once you can be read).
    const shine = new Vector3(1, 1, 1)
    for (const m of new Set(l.materials)) m.uniforms.uShine.value = shine
    return { ...l, shine }
  }, [isCraft, kind])
  useEffect(() => () => { if (look) { for (const m of look.maps) m.dispose(); for (const m of new Set(look.materials)) m.dispose() } }, [look])
  const piece = useMemo(() => {
    // The piece in that cell as drawn, read while it is still there (a stuck block never goes; a loose one's show is made as it is struck).
    const world = (show.field as { world?: TerrainWorld }).world ?? null
    const at = isCraft ? copyPiece(world, show.cell, kindId(show.id)) : null
    if (!at?.piece) return null
    // In the field's metal, as the world wears it (the hand's only with no field to read); among others, only its cell.
    const look = world ? FIELD_LOOK : HAND_LOOK
    const wear = at.whole ? craftMaterials({ look }) : craftMaterials({ look, ghost: 1 })
    if (!at.whole) wear.showCell(at.corner + 0.5, at.corner + 0.5, at.corner + 0.5, 0.499)
    const g = new Group()
    const meshes: Mesh[] = craftMeshes(at.piece, wear)
    for (const m of meshes) {
      m.position.set(-at.corner - 0.5, -at.corner - 0.5, -at.corner - 0.5)
      m.frustumCulled = false
      m.onBeforeRender = () => wear.turnTo(m)
      g.add(m)
    }
    return { g, wear, meshes }
  }, [isCraft, show])
  useEffect(() => () => { if (piece) { for (const m of piece.meshes) m.geometry.dispose(); piece.wear.dispose() } }, [piece])
  // The direction it first pops, toward you, worked out once; and the light on it, once you can be read.
  const pop = useRef<Vector3 | null>(null)
  const lit = useRef(false)

  useFrame(() => {
    const g = group.current
    if (!g) return
    const e = fxNow() - show.t
    const [cx, cy, cz] = [show.cell[0] + 0.5, show.cell[1] + 0.5, show.cell[2] + 0.5]
    const s = terrainSession
    if (!lit.current && look && body.ok && s) { shineFor(s, show.cell, body, look.shine); lit.current = true }
    if (show.kind === 'stuck') {
      stuckPose(g, e, show.cell, isCraft)
      if (look) for (const m of look.materials) m.uniforms.uLevel.value = 1
      return
    }
    // Loose: in its cell until the blow (the block is taken already; this copy stands in for it), then out of its cell
    // toward you, then into you.
    if (e < 0) {
      g.position.set(cx, cy, cz)
      g.rotation.set(0, 0, 0)
      g.scale.setScalar(1.004)
      if (look) for (const m of look.materials) m.uniforms.uLevel.value = 1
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
    if (look) for (const m of look.materials) m.uniforms.uLevel.value = t > 0.7 ? (1 - t) / 0.3 : 1
    if (piece) g.visible = t < 0.95
  })

  if (!look && !piece) return null
  return (
    <group ref={group} renderOrder={4}>
      {look && <mesh geometry={BOX} material={look.materials} frustumCulled={false} raycast={() => {}} />}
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
