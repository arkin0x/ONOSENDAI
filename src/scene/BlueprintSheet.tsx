/**
 * BlueprintSheet.tsx: the white lines on a blueprint's sheet as it floats out
 * of a chest (arkinox, 2026-12-04: "I'd like blueprints to have a blueprint
 * appearance"): the grid, the frame with its title block, and the drawing
 * of what the blueprint builds (lib/blueprintSheet.ts). The sheet itself is
 * a loot model like the scroll (lib/lootModels blueprintModel), drawn by
 * ShardMesh; this lays the lines just in front of its face, in the same
 * model frame.
 *
 * Built for many, and for a phone: the grid and the frame are one geometry
 * each, made once and shared by every sheet; a drawing is made once per
 * blueprint record and kept (a few hundred floats). Nothing moves of its
 * own, so nothing here keeps the idle frame gate awake. The materials are
 * the sheet's own, not shared: the chest's dim (BuildOccluders) and the calm
 * fade (ChestLoot) write onto the materials inside the chest, from the share
 * kept on each (`userData.share`), and a shared one would fade every sheet.
 * The lines are kept out of the bloom (shardFaces NO_BLOOM_BLEND), as the
 * sheet's faces are, so the blue survives and the lines read as ink.
 */

import { useEffect, useMemo } from 'react'
import { BufferGeometry, Float32BufferAttribute, LineBasicMaterial } from 'three'
import type { NostrEvent } from '../lib/events'
import { SHEET } from '../lib/lootModels'
import { drawingLines, frameLines, gridLines } from '../lib/blueprintSheet'
import { finderView, readRecord } from '../lib/blueprint/format'
import { NO_BLOOM_BLEND } from './shardFaces'

/** The lines' white: the paper's, a touch of blue in it. */
export const SHEET_LINE = '#d4e8ff'
/** Each layer's share of full opacity: the fine grid faint, the drawing's outline strong. */
export const SHEET_SHARES = { fine: 0.14, strong: 0.3, frame: 0.6, inner: 0.38, outline: 0.92 } as const
/** How far in front of the sheet's face the lines sit, in model units: clear of it at any angle, too little to see. */
const LIFT = 0.004

/** Flat x, y pairs as a line geometry on the sheet's front. */
function onFront(xy: number[]): BufferGeometry {
  const z = SHEET.front + LIFT
  const p = new Float32Array((xy.length / 2) * 3)
  for (let i = 0, j = 0; i < xy.length; i += 2, j += 3) { p[j] = xy[i]; p[j + 1] = xy[i + 1]; p[j + 2] = z }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(p, 3))
  g.computeBoundingSphere()
  return g
}

let shared: { fine: BufferGeometry; strong: BufferGeometry; frame: BufferGeometry } | null = null
/** The grid and the frame, made once for every sheet. */
export function sheetGeometries(): { fine: BufferGeometry; strong: BufferGeometry; frame: BufferGeometry } {
  if (shared) return shared
  const { fine, strong } = gridLines()
  return (shared = { fine: onFront(fine), strong: onFront(strong), frame: onFront(frameLines()) })
}

/** The most drawings kept: far more blueprints than float in view at once. */
const DRAWINGS_KEPT = 64
const drawings = new Map<string, { outline: BufferGeometry; inner: BufferGeometry } | null>()
/** A record's drawing, made once and kept; null when the record cannot be read or draws nothing. */
export function drawingOf(record: NostrEvent): { outline: BufferGeometry; inner: BufferGeometry } | null {
  const kept = drawings.get(record.id)
  if (kept !== undefined) return kept
  const read = readRecord(record)
  const lines = read ? drawingLines(finderView(read)) : null
  const made = lines && lines.outline.length > 0 ? { outline: onFront(lines.outline), inner: onFront(lines.inner) } : null
  if (drawings.size >= DRAWINGS_KEPT) {
    // The oldest goes. Its buffers are given back; a sheet still showing it uploads them again on its next draw.
    const first = drawings.keys().next().value as string
    const old = drawings.get(first)
    drawings.delete(first)
    old?.outline.dispose()
    old?.inner.dispose()
  }
  drawings.set(record.id, made)
  return made
}

type Layer = keyof typeof SHEET_SHARES

/**
 * One sheet's line materials at the chest's `dim`. Each keeps its share of
 * full opacity with the dim in it (`userData.share`), as ShardMesh does, since
 * the chest's fade (BuildOccluders fadeMaterial) and the calm fade
 * (WorldShards breatheMaterial) scale that share: without the dim in it the
 * lines brightened up to five times as the chest dimmed (review of #1126).
 */
export function sheetMaterials(dim: number): Record<Layer, LineBasicMaterial> {
  const out = {} as Record<Layer, LineBasicMaterial>
  for (const k of Object.keys(SHEET_SHARES) as Layer[]) {
    const share = SHEET_SHARES[k] * dim
    // Out of the bloom (NO_BLOOM_BLEND): drawn over the sheet's tagged face they keep its tag, so the lines stay
    // crisp white and the blue stays a deep cyanotype; glowing, they washed the sheet pale (review of #1126).
    const m = new LineBasicMaterial({ color: SHEET_LINE, transparent: true, opacity: share, toneMapped: false, depthWrite: false, ...NO_BLOOM_BLEND })
    m.userData.share = share
    out[k] = m
  }
  return out
}

/** The lines over one sheet: the shared grid and frame, and its record's drawing when it has one. */
export function BlueprintSheet({ record, dim = 1 }: { record?: NostrEvent; dim?: number }): JSX.Element {
  const geo = sheetGeometries()
  const drawing = useMemo(() => (record ? drawingOf(record) : null), [record])
  const mats = useMemo(() => sheetMaterials(dim), [dim])
  useEffect(() => () => { for (const m of Object.values(mats)) m.dispose() }, [mats])
  return (
    <group name="blueprint-sheet">
      <lineSegments geometry={geo.fine} material={mats.fine} />
      <lineSegments geometry={geo.strong} material={mats.strong} />
      <lineSegments geometry={geo.frame} material={mats.frame} />
      {/* The grid and frame on the back too, the same geometry mirrored through the sheet, so it reads as a blueprint from behind. The drawing is printed on the front only. */}
      <group scale={[1, 1, -1]}>
        <lineSegments geometry={geo.fine} material={mats.fine} />
        <lineSegments geometry={geo.strong} material={mats.strong} />
        <lineSegments geometry={geo.frame} material={mats.frame} />
      </group>
      {drawing && <lineSegments geometry={drawing.inner} material={mats.inner} />}
      {drawing && <lineSegments geometry={drawing.outline} material={mats.outline} />}
    </group>
  )
}
