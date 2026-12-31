/**
 * blocksJob.ts - the work the blocks worker does (workers/blocks.worker.ts),
 * as plain functions, so the page can run the same code when no worker can
 * start (tests, a browser that refuses one) and the answer is the same:
 * a chunk's ground at a revision, its mesh, and its light for Block shading (light.ts).
 */

import { clearTable, seeThroughTable, tileTable } from './blocks'
import type { ChunkBase } from './coords'
import { generate, type GroundRevision } from './generate'
import { ballOf, meshChunk, type Borders, type ChunkMesh } from './mesh'
import { layFaces } from './layFaces'
import { fineQuads } from './fineLod'
import { blocksSum, lodOf } from './farLod'
import { computeLight, craftedForLight, lightTables, type LightTables } from './light'
import { materialsOn } from '../materials/released'
import { crafted, type CraftField } from '../materials/craft/cells'
import { buildCraft, type CraftPiece } from '../materials/craft/build'

export type BlocksRequest =
  | { type: 'generate'; id: number; base: ChunkBase; revision: GroundRevision }
  | { type: 'mesh'; id: number; blocks: Uint8Array; borders: Borders; craft?: CraftField; /** mesh.ts meshChunk `edges`. */ edges?: boolean }
  | { type: 'fine'; id: number; blocks: Uint8Array }
  | { type: 'lod'; id: number; blocks: Uint8Array }
  | { type: 'light'; id: number; around: Array<Uint8Array | null>; skyTop: Uint8Array | null; crafted: boolean }

export type BlocksAnswer =
  | { type: 'generate'; id: number; blocks: Uint8Array; top: number; rind: number; family: string; maxK: number; meanK: number; maxHardness: number; meanHardness: number; ms: number }
  | { type: 'mesh'; id: number; mesh: ChunkMesh; craft: CraftPiece | null; ms: number }
  | { type: 'light'; id: number; light: Uint8Array<ArrayBuffer>; ms: number }
  | { type: 'fine'; id: number; quads: Uint8Array; ms: number }
  | { type: 'lod'; id: number; lod: Uint8Array; sum: number; ms: number }
  | { type: 'error'; id: number; message: string }

let tiles: Uint8Array | null = null
let clears: Uint8Array | null = null
let seen: Uint8Array | null = null
let lights: LightTables | null = null

/** The cells with every crafted one open: the same array when there is none. */
function withoutCraft(cells: Uint8Array): Uint8Array {
  if (!materialsOn()) return cells
  let out = cells
  for (let i = 0; i < cells.length; i++) if (crafted(cells[i])) { if (out === cells) out = cells.slice(); out[i] = 0 }
  return out
}

/** Answer one request, with the buffers to transfer back. */
export function handleBlocks(req: BlocksRequest): { answer: BlocksAnswer; transfer: Transferable[] } {
  const t0 = performance.now()
  try {
    if (req.type === 'generate') {
      const g = generate(req.base, null, req.revision)
      return { answer: { type: 'generate', id: req.id, blocks: g.blocks, top: g.top, rind: g.rind, family: g.family, maxK: g.maxK, meanK: g.meanK, maxHardness: g.maxHardness, meanHardness: g.meanHardness, ms: performance.now() - t0 }, transfer: [g.blocks.buffer] }
    }
    if (req.type === 'light') {
      lights ??= lightTables()
      const light = computeLight(req.crafted ? craftedForLight(req.around) : req.around, req.skyTop, lights)
      return { answer: { type: 'light', id: req.id, light, ms: performance.now() - t0 }, transfer: [light.buffer] }
    }
    if (req.type === 'fine') {
      const quads = fineQuads(req.blocks)
      return { answer: { type: 'fine', id: req.id, quads, ms: performance.now() - t0 }, transfer: [quads.buffer] }
    }
    if (req.type === 'lod') {
      const lod = lodOf(req.blocks)
      return { answer: { type: 'lod', id: req.id, lod, sum: blocksSum(req.blocks), ms: performance.now() - t0 }, transfer: [lod.buffer] }
    }
    tiles ??= tileTable()
    clears ??= clearTable()
    seen ??= seeThroughTable()
    // The crafted materials have shapes of their own: to the block mesh their cells are open space, here and across the
    // borders. Asked for without them (a chunk past its limit, or one whose shapes failed), its own are drawn as every block is.
    const built = req.craft ? buildCraft(req.craft, clears) : null, craft = built === 'blocks' ? null : built
    const mesh = meshChunk(craft ? withoutCraft(req.blocks) : req.blocks, req.borders.map((b) => (b ? withoutCraft(b) : b)) as Borders, tiles, clears, seen, undefined, undefined, req.edges)
    // What the page would do as it takes the mesh in, done here (the field's alone).
    if (req.edges) {
      const l = layFaces(mesh.indices, mesh.faces)
      mesh.indices = l.indices; mesh.laid = { starts: l.starts, all: l.all }
      mesh.ball = ballOf(mesh.vertices); mesh.clearBall = ballOf(mesh.clearVertices)
    }
    const transfer: Transferable[] = [mesh.vertices.buffer, mesh.indices.buffer, mesh.clearVertices.buffer, mesh.clearIndices.buffer]
    if (craft) for (const f of [craft.solid, craft.glass]) transfer.push(f.floats.buffer, f.signed.buffer, f.bytes.buffer, f.indices.buffer)
    if (craft?.vines) transfer.push(craft.vines.buffer)
    return { answer: { type: 'mesh', id: req.id, mesh, craft, ms: performance.now() - t0 }, transfer }
  } catch (err) {
    return { answer: { type: 'error', id: req.id, message: err instanceof Error ? err.message : String(err) }, transfer: [] }
  }
}
