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
import { computeLight, lightTables, type LightTables } from './light'

export type BlocksRequest =
  | { type: 'generate'; id: number; base: ChunkBase; revision: GroundRevision }
  | { type: 'mesh'; id: number; blocks: Uint8Array; borders: Borders; /** mesh.ts meshChunk `edges`. */ edges?: boolean }
  | { type: 'fine'; id: number; blocks: Uint8Array }
  | { type: 'light'; id: number; around: Array<Uint8Array | null>; skyTop: Uint8Array | null }

export type BlocksAnswer =
  | { type: 'generate'; id: number; blocks: Uint8Array; top: number; rind: number; family: string; maxK: number; meanK: number; maxHardness: number; meanHardness: number; ms: number }
  | { type: 'mesh'; id: number; mesh: ChunkMesh; ms: number }
  | { type: 'light'; id: number; light: Uint8Array<ArrayBuffer>; ms: number }
  | { type: 'fine'; id: number; quads: Uint8Array; ms: number }
  | { type: 'error'; id: number; message: string }

let tiles: Uint8Array | null = null
let clears: Uint8Array | null = null
let seen: Uint8Array | null = null
let lights: LightTables | null = null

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
      const light = computeLight(req.around, req.skyTop, lights)
      return { answer: { type: 'light', id: req.id, light, ms: performance.now() - t0 }, transfer: [light.buffer] }
    }
    if (req.type === 'fine') {
      const quads = fineQuads(req.blocks)
      return { answer: { type: 'fine', id: req.id, quads, ms: performance.now() - t0 }, transfer: [quads.buffer] }
    }
    tiles ??= tileTable()
    clears ??= clearTable()
    seen ??= seeThroughTable()
    const mesh = meshChunk(req.blocks, req.borders, tiles, clears, seen, undefined, undefined, req.edges)
    // What the page would do as it takes the mesh in, done here (the field's alone).
    if (req.edges) {
      const l = layFaces(mesh.indices, mesh.faces)
      mesh.indices = l.indices; mesh.laid = { starts: l.starts, all: l.all }
      mesh.ball = ballOf(mesh.vertices); mesh.clearBall = ballOf(mesh.clearVertices)
    }
    return { answer: { type: 'mesh', id: req.id, mesh, ms: performance.now() - t0 }, transfer: [mesh.vertices.buffer, mesh.indices.buffer, mesh.clearVertices.buffer, mesh.clearIndices.buffer] }
  } catch (err) {
    return { answer: { type: 'error', id: req.id, message: err instanceof Error ? err.message : String(err) }, transfer: [] }
  }
}
