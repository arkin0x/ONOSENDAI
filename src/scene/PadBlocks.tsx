/**
 * PadBlocks.tsx - the blocks a ship's WORK PAD holds (store/workPadStore.ts; owner, RULED 2026-12-29: "blocks the pad
 * holds itself"): drawn here, by this device, never in the chunks. Each wears its kind's own tiles as the world's blocks
 * do (scene/LooseFx.tsx copyLook); a crafted material is the piece that stands in its cell, joined to the pad's blocks
 * and the world's round it (LooseFx copyPiece), in the field's metal. Drawn in the TERRAIN field's frame (TerrainLayer
 * fieldMatrix), so a cell is one unit here at any zoom. A plain block kind is one mesh for all its blocks (kindBoxes),
 * brought up to date in place when the pad or its blocks change.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, BufferAttribute, BufferGeometry, Group, Mesh, type DataTexture, type ShaderMaterial } from 'three'
import { terrainSession, useTerrain } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { useWorkPad } from '../store/workPadStore'
import { blockKind, kindId } from '../lib/terrain/blocks'
import { crafted } from '../lib/materials/craft/cells'
import { layoutBlocks, padCell, padSide, withPadBlocks } from '../lib/ships/workPad'
import { craftMaterials, craftMeshes, FIELD_LOOK } from '../terrain/craftMaterial'
import { BOX_FACE_TILES, copyLook, copyPiece } from './LooseFx'
import { MAX_SCALE, drawnScale, fieldMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'

const BOX = new BoxGeometry(1, 1, 1)
/** The box's faces (BoxGeometry's order: +x, -x, +y, -y, +z, -z), each six indices into its 24 corners, in tile order. */
const FACE_INDEX = 6, BOX_CORNERS = 24

/**
 * One kind's blocks as one geometry (review of 2026-12-29, finding 5): every block's box, moved to its cell, the faces
 * grouped by the tile they wear (0 top, 1 side, 2 bottom), each group drawn with the material copyLook gives that face.
 * Three draw calls a kind however many blocks, where a mesh a block made six each. The same boxes, normals and tiles:
 * the same look.
 */
export function kindBoxes(cells: readonly (readonly number[])[]): BufferGeometry {
  const pos = BOX.getAttribute('position').array as ArrayLike<number>
  const nor = BOX.getAttribute('normal').array as ArrayLike<number>
  const uv = BOX.getAttribute('uv').array as ArrayLike<number>
  const idx = BOX.getIndex()!.array as ArrayLike<number>
  const n = cells.length
  const P = new Float32Array(n * BOX_CORNERS * 3), N = new Float32Array(n * BOX_CORNERS * 3), U = new Float32Array(n * BOX_CORNERS * 2)
  for (let b = 0; b < n; b++) {
    const c = cells[b]
    for (let i = 0; i < BOX_CORNERS; i++) {
      const o = (b * BOX_CORNERS + i) * 3
      P[o] = pos[i * 3] + c[0] + 0.5; P[o + 1] = pos[i * 3 + 1] + c[1] + 0.5; P[o + 2] = pos[i * 3 + 2] + c[2] + 0.5
      N[o] = nor[i * 3]; N[o + 1] = nor[i * 3 + 1]; N[o + 2] = nor[i * 3 + 2]
      U[(b * BOX_CORNERS + i) * 2] = uv[i * 2]; U[(b * BOX_CORNERS + i) * 2 + 1] = uv[i * 2 + 1]
    }
  }
  const I = new Uint32Array(n * BOX_FACE_TILES.length * FACE_INDEX)
  const g = new BufferGeometry()
  let at = 0
  for (const tile of [0, 1, 2]) {
    const start = at
    for (let b = 0; b < n; b++) for (let f = 0; f < BOX_FACE_TILES.length; f++) {
      if (BOX_FACE_TILES[f] !== tile) continue
      for (let k = 0; k < FACE_INDEX; k++) I[at++] = idx[f * FACE_INDEX + k] + b * BOX_CORNERS
    }
    // The material copyLook gives a face wearing this tile (its materials are by face, in the box's order).
    if (at > start) g.addGroup(start, at - start, BOX_FACE_TILES.indexOf(tile))
  }
  g.setAttribute('position', new BufferAttribute(P, 3))
  g.setAttribute('normal', new BufferAttribute(N, 3))
  g.setAttribute('uv', new BufferAttribute(U, 2))
  g.setIndex(new BufferAttribute(I, 1))
  return g
}

/** How many of the pad's blocks are drawn now: for the pictures' checks (scripts/brawler-workpad-shots.mjs). */
export const padBlocksDrawn = { n: 0 }

type Look = { maps: DataTexture[]; materials: ShaderMaterial[] }

export function PadBlocks({ axes }: { axes: ViewAxes }): JSX.Element {
  const placed = useWorkPad((s) => s.placed)
  const pad = useWorkPad((s) => s.pad)
  const layout = useTerrain((s) => (placed ? s.inventory.pads?.[placed.kind] ?? null : null))
  // Kept while mounted: each kind's look (its tiles' materials) and its one mesh, its geometry made again only when
  // that kind's cells change. A block placed or mined touches one kind's mesh; the rest stand as they were.
  const kept = useMemo(() => {
    const root = new Group(), blocks = new Group()
    root.add(blocks)
    return { root, blocks, looks: new Map<number, Look>(), meshes: new Map<number, { mesh: Mesh; key: string }>(), drawn: 0 }
  }, [])
  // Gone: every mesh and look let go (declared first, so a remount's update below runs after it and makes them again).
  useEffect(() => () => {
    for (const { mesh } of kept.meshes.values()) { kept.blocks.remove(mesh); mesh.geometry.dispose() }
    kept.meshes.clear()
    for (const l of kept.looks.values()) { for (const t of l.maps) t.dispose(); for (const m of new Set(l.materials)) m.dispose() }
    kept.looks.clear()
    kept.drawn = 0
  }, [kept])
  useEffect(() => {
    const s = terrainSession
    const craft = new Group()
    const own: Array<{ dispose: () => void }> = []
    const byKind = new Map<number, number[][]>()
    let drawn = 0
    let wear: ReturnType<typeof craftMaterials> | null = null
    if (pad && layout && s) {
      const read = withPadBlocks(s)
      const world = { origin: s.world.origin, blockCs: read }
      for (const [u, h, v, id] of layoutBlocks(layout, padSide(pad))) {
        const cell = padCell(pad, u, h, v)
        const k = kindId(id)
        if (crafted(k)) {
          const at = copyPiece(world, cell, k)
          if (!at?.piece) continue
          wear ??= craftMaterials({ look: FIELD_LOOK })
          const w = wear
          for (const m of craftMeshes(at.piece, w)) {
            m.position.set(cell[0] - at.corner, cell[1] - at.corner, cell[2] - at.corner)
            m.frustumCulled = false
            m.onBeforeRender = () => w.turnTo(m)
            own.push(m.geometry)
            craft.add(m)
          }
          drawn++
          continue
        }
        if (!blockKind(k)) continue
        let cells = byKind.get(k)
        if (!cells) { cells = []; byKind.set(k, cells) }
        cells.push(cell)
        drawn++
      }
    }
    // Each kind's mesh brought up to date in place: made, its geometry swapped when its cells changed, or taken away.
    for (const [k, entry] of kept.meshes) {
      if (byKind.has(k)) continue
      kept.blocks.remove(entry.mesh)
      entry.mesh.geometry.dispose()
      kept.meshes.delete(k)
    }
    for (const [k, cells] of byKind) {
      const key = cells.map((c) => c.join(',')).join(';')
      const entry = kept.meshes.get(k)
      if (entry?.key === key) continue
      let look = kept.looks.get(k)
      if (!look) { look = copyLook(blockKind(k)!); kept.looks.set(k, look) }
      const geometry = kindBoxes(cells)
      if (entry) { entry.mesh.geometry.dispose(); entry.mesh.geometry = geometry; entry.key = key; continue }
      const mesh = new Mesh(geometry, look.materials)
      mesh.frustumCulled = false
      kept.blocks.add(mesh)
      kept.meshes.set(k, { mesh, key })
    }
    kept.root.add(craft)
    kept.drawn = drawn
    padBlocksDrawn.n = drawn
    return () => {
      kept.root.remove(craft)
      for (const o of own) o.dispose()
      wear?.dispose()
    }
  }, [pad, layout, kept])
  const group = useRef<Group>(null)

  useFrame(() => {
    const g = group.current
    if (!g) return
    const s = terrainSession
    const zoom = drawnScale()
    const on = !!pad && !!s && s.plane === useCyberspace.getState().plane && zoom <= MAX_SCALE && kept.drawn > 0
    g.visible = on
    if (!on || !s) return
    fieldMatrix(s, axes, zoom, g.matrix)
    g.matrixWorldNeedsUpdate = true
  })

  return (
    <group ref={group} matrixAutoUpdate={false} visible={false} name="pad-blocks">
      <primitive object={kept.root} />
    </group>
  )
}
