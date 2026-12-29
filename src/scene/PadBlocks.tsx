/**
 * PadBlocks.tsx - the blocks a ship's WORK PAD holds (store/workPadStore.ts; owner, RULED 2026-12-29: "blocks the pad
 * holds itself"): drawn here, by this device, never in the chunks. Each wears its kind's own tiles as the world's blocks
 * do (scene/LooseFx.tsx copyLook); a crafted material is the piece that stands in its cell, joined to the pad's blocks
 * and the world's round it (LooseFx copyPiece), in the field's metal. Drawn in the TERRAIN field's frame (TerrainLayer
 * fieldMatrix), so a cell is one unit here at any zoom. Made again only when the pad or its blocks change.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, Group, Mesh, type DataTexture, type ShaderMaterial } from 'three'
import { terrainSession, useTerrain } from '../store/useTerrain'
import { useCyberspace } from '../store/useCyberspace'
import { useWorkPad } from '../store/workPadStore'
import { blockKind, kindId } from '../lib/terrain/blocks'
import { crafted } from '../lib/materials/craft/cells'
import { layoutBlocks, padCell, padSide, withPadBlocks } from '../lib/ships/workPad'
import { craftMaterials, craftMeshes, FIELD_LOOK } from '../terrain/craftMaterial'
import { copyLook, copyPiece } from './LooseFx'
import { MAX_SCALE, drawnScale, fieldMatrix } from './TerrainLayer'
import type { ViewAxes } from '../lib/space'

const BOX = new BoxGeometry(1, 1, 1)

/** How many of the pad's blocks are drawn now: for the pictures' checks (scripts/brawler-workpad-shots.mjs). */
export const padBlocksDrawn = { n: 0 }

export function PadBlocks({ axes }: { axes: ViewAxes }): JSX.Element {
  const placed = useWorkPad((s) => s.placed)
  const pad = useWorkPad((s) => s.pad)
  const layout = useTerrain((s) => (placed ? s.inventory.pads?.[placed.kind] ?? null : null))
  const made = useMemo(() => {
    const g = new Group()
    const s = terrainSession
    const looks = new Map<number, { maps: DataTexture[]; materials: ShaderMaterial[] }>()
    const own: Array<{ dispose: () => void }> = []
    if (!pad || !layout || !s) { padBlocksDrawn.n = 0; return { g, dispose: () => {} } }
    const read = withPadBlocks(s)
    const world = { origin: s.world.origin, blockCs: read }
    let wear: ReturnType<typeof craftMaterials> | null = null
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
          g.add(m)
        }
        continue
      }
      const kind = blockKind(k)
      if (!kind) continue
      let look = looks.get(k)
      if (!look) { look = copyLook(kind); looks.set(k, look) }
      const m = new Mesh(BOX, look.materials)
      m.position.set(cell[0] + 0.5, cell[1] + 0.5, cell[2] + 0.5)
      m.frustumCulled = false
      g.add(m)
    }
    const dispose = (): void => {
      for (const o of own) o.dispose()
      wear?.dispose()
      for (const l of looks.values()) { for (const t of l.maps) t.dispose(); for (const m of new Set(l.materials)) m.dispose() }
    }
    padBlocksDrawn.n = g.children.length
    return { g, dispose }
  }, [pad, layout])
  useEffect(() => () => made.dispose(), [made])
  const group = useRef<Group>(null)

  useFrame(() => {
    const g = group.current
    if (!g) return
    const s = terrainSession
    const zoom = drawnScale()
    const on = !!pad && !!s && s.plane === useCyberspace.getState().plane && zoom <= MAX_SCALE && made.g.children.length > 0
    g.visible = on
    if (!on || !s) return
    fieldMatrix(s, axes, zoom, g.matrix)
    g.matrixWorldNeedsUpdate = true
  })

  return (
    <group ref={group} matrixAutoUpdate={false} visible={false} name="pad-blocks">
      <primitive object={made.g} />
    </group>
  )
}
