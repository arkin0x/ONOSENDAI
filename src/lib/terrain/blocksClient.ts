/**
 * blocksClient.ts - TERRAIN's field asks the blocks worker for a chunk's
 * ground, mesh or light.
 *
 * One worker, up to three while a ship flies (fieldWorkers.ts), made the first time TERRAIN needs it and let go when TERRAIN
 * closes (releaseBlocksWorker), so nothing runs while you are not building.
 * Where no worker can start, or the one there fails, the same code runs here
 * on the page (lib/terrain/blocksJob.ts): slower for a frame, never wrong.
 * The client itself is lib/terrain/makeBlocksClient.ts; Cyberspace TV has a
 * client of its own (store/useTvTerrain.ts), so neither lets the other's
 * worker go.
 */

import { chunkKey, type ChunkBase } from './coords'
import type { GroundRevision } from './generate'
import type { Borders } from './mesh'
import { onWorkers, workersNow } from './fieldWorkers'
import { makeBlocksClient, type ChunkDrawing, type GroundAnswer } from './makeBlocksClient'
import type { CraftField } from '../materials/craft/cells'

const field = makeBlocksClient()
field.atMost(workersNow())
onWorkers((n) => field.atMost(n))

/** How many grounds are kept, about 32 KB each (5 MB): the field's 5 by 5 by 5 at one revision, and room for a second revision of some. */
export const GROUNDS_KEPT = 160

/**
 * Grounds asked for, by chunk key and revision, the most recently asked last.
 * A ground is the same every time it is made (public facts only), and both
 * the field (store/useTerrain.ts) and the shared layers' reader
 * (store/terrainShare.ts, through store/terrainShareLive.ts) ask for the same
 * chunk's: made once, it is the worker's most costly job (about 30 to 70 ms).
 */
const grounds = new Map<string, Promise<GroundAnswer>>()

/**
 * A chunk's generated ground at a revision (DECK-0009 §3.10; lib/terrain/groundRevision.ts), its family's top and rind
 * ids (DECK ids), and its family and terrain K for the survey card (lib/terrain/assay.ts). Made once and kept
 * (GROUNDS_KEPT); every caller gets its own copy of the blocks, so a change to one never reaches another.
 */
export function generateChunk(base: ChunkBase, revision: GroundRevision): Promise<GroundAnswer> {
  const k = `${chunkKey(base)}|${revision}`
  let p = grounds.get(k)
  if (p) grounds.delete(k)
  else {
    const made = field.generateChunk(base, revision)
    // A ground that failed (the worker let go mid-job) is asked again next time.
    made.catch(() => { if (grounds.get(k) === made) grounds.delete(k) })
    p = made
  }
  grounds.set(k, p)
  while (grounds.size > GROUNDS_KEPT) grounds.delete(grounds.keys().next().value as string)
  return p.then((g) => ({ ...g, blocks: g.blocks.slice() }))
}

/**
 * A chunk's ground for a far copy (store/farBuild.ts): the one kept if it is, else made and NOT kept, so making far
 * chunks' copies never pushes the grounds round you out of GROUNDS_KEPT. The blocks are the caller's own.
 */
export function generateChunkLoose(base: ChunkBase, revision: GroundRevision): Promise<GroundAnswer> {
  const p = grounds.get(`${chunkKey(base)}|${revision}`)
  return p ? p.then((g) => ({ ...g, blocks: g.blocks.slice() })) : field.generateChunk(base, revision)
}

/** A chunk's mesh, from a copy of its blocks (the caller keeps its own); with `craft`, its crafted materials' shapes too; `edges`, mesh.ts meshChunk's. */
export function meshChunkAsync(blocks: Uint8Array, borders: Borders, craft?: CraftField, edges = false): Promise<ChunkDrawing> {
  return field.meshChunkAsync(blocks, borders, craft, edges)
}

/** A chunk's fine copy (lib/terrain/fineLod.ts), from a copy of its blocks. */
export function fineAsync(blocks: Uint8Array): Promise<Uint8Array> {
  return field.fineAsync(blocks)
}

/** A chunk's far copy (lib/terrain/farLod.ts) and its blocks' sum, from a copy of its blocks. */
export function lodAsync(blocks: Uint8Array): Promise<{ lod: Uint8Array; sum: number }> {
  return field.lodAsync(blocks)
}

/**
 * A chunk's light (light.ts computeLight): from copies of the chunk and its
 * 26 neighbours' blocks (null where open space), and which columns are open
 * above them; `crafted`, whether any of them holds a crafted block.
 */
export function lightChunkAsync(around: ReadonlyArray<Uint8Array | null>, skyTop: Uint8Array | null, crafted: boolean): Promise<Uint8Array<ArrayBuffer>> {
  return field.lightChunkAsync(around, skyTop, crafted)
}

/** Let the worker go: TERRAIN closed. Jobs still out are answered with an error: nobody wants them now, and redoing them here would stall the page. */
export function releaseBlocksWorker(): void {
  field.release('TERRAIN closed')
}
