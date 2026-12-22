/**
 * makeBlocksClient.ts - a client of its own for the blocks worker
 * (workers/blocks.worker.ts): a chunk's ground, mesh or light.
 *
 * Each client starts its own worker the first time it is asked (more of them
 * for one that may, workersFor), and lets them
 * go on release(), so one owner's release never cancels another's jobs.
 * TERRAIN's field uses the one in lib/terrain/blocksClient.ts; Cyberspace
 * TV's terrain (store/useTvTerrain.ts) has its own, let go when TV ends.
 * Where no worker can start, or the one there fails, the same code runs on
 * the page (lib/terrain/blocksJob.ts): slower for a frame, never wrong.
 */

import type { ChunkBase } from './coords'
import type { GroundRevision } from './generate'
import { handleBlocks, type BlocksAnswer, type BlocksRequest } from './blocksJob'
import type { Borders, ChunkMesh } from './mesh'

export interface GroundAnswer { blocks: Uint8Array; top: number; rind: number; family: string; maxK: number; meanK: number; maxHardness: number; meanHardness: number }

/** What the workers have done this visit, by job: how many and how long, ms. For the diagnostics and the probes. */
export const blocksWork: Record<string, { jobs: number; ms: number }> = {}

export interface BlocksClient {
  /** A chunk's generated ground at a revision (DECK-0009 §3.10), its family's top and rind ids, and its family, terrain K and hardness |K - 8|. */
  generateChunk: (base: ChunkBase, revision: GroundRevision) => Promise<GroundAnswer>
  /** A chunk's mesh, from a copy of its blocks (the caller keeps its own). */
  meshChunkAsync: (blocks: Uint8Array, borders: Borders, edges?: boolean) => Promise<ChunkMesh>
  /** A chunk's fine copy (lib/terrain/fineLod.ts), from a copy of its blocks. */
  fineAsync: (blocks: Uint8Array) => Promise<Uint8Array>
  /** A chunk's light (light.ts computeLight), from copies of the chunk and its 26 neighbours' blocks, and its open columns. */
  lightChunkAsync: (around: ReadonlyArray<Uint8Array | null>, skyTop: Uint8Array | null) => Promise<Uint8Array<ArrayBuffer>>
  /** Let the worker go. Jobs still out are answered with an error carrying `why`. */
  release: (why: string) => void
}

/**
 * How many workers a field's client may run: a flight over land asks for more than one can make (a chunk's ground, mesh
 * and light are about 65 ms of work on a computer, two or three times that on a phone), and a phone has cores to spare.
 * The work is the same, only sooner done.
 */
export function workersFor(cores: number = typeof navigator === 'undefined' ? 1 : navigator.hardwareConcurrency || 2): number {
  return cores >= 8 ? 3 : cores >= 4 ? 2 : 1
}

/** How many workers TERRAIN's field may run (lib/terrain/blocksClient.ts). */
export const FIELD_WORKERS = workersFor()

/** `most`: at most this many workers, each started only when all there are busy. */
export function makeBlocksClient(most = 1): BlocksClient {
  const workers = new Map<Worker, number>()
  let broken = false
  let nextId = 1
  const waiting = new Map<number, { resolve: (a: BlocksAnswer) => void; req: BlocksRequest }>()

  const inline = (req: BlocksRequest): Promise<BlocksAnswer> => Promise.resolve(handleBlocks(req).answer)

  const getWorker = (): Worker | null => {
    if (broken || typeof Worker === 'undefined') return null
    // The least busy; another is started only when none is idle.
    let least: Worker | null = null
    for (const [w, jobs] of workers) if (!least || jobs < workers.get(least)!) least = w
    if (least && (workers.get(least) === 0 || workers.size >= most)) return least
    try {
      const w = new Worker(new URL('../../workers/blocks.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (event: MessageEvent<BlocksAnswer>) => {
        const job = waiting.get(event.data.id)
        if (event.data.type !== 'error') { const w2 = (blocksWork[event.data.type] ??= { jobs: 0, ms: 0 }); w2.jobs++; w2.ms += event.data.ms }
        if (!job) return
        waiting.delete(event.data.id)
        workers.set(w, (workers.get(w) ?? 1) - 1)
        job.resolve(event.data)
      }
      // A worker that fails gives every job back to the page, and the page does the rest itself. A mesh or light job
      // handed the worker its blocks (transferred, so empty here now): it is answered with an error, and its caller
      // asks again, on the page this time.
      w.onerror = () => {
        broken = true
        for (const o of workers.keys()) o.terminate()
        workers.clear()
        const jobs = [...waiting.values()]
        waiting.clear()
        for (const job of jobs) {
          if (job.req.type === 'generate') void inline(job.req).then(job.resolve)
          else job.resolve({ type: 'error', id: job.req.id, message: 'the blocks worker failed' })
        }
      }
      workers.set(w, 0)
      return w
    } catch {
      // One more that will not start: the ones there go on.
      if (least) return least
      broken = true
      return null
    }
  }

  const ask = (req: BlocksRequest, transfer: Transferable[] = []): Promise<BlocksAnswer> => {
    const w = getWorker()
    if (!w) return inline(req)
    return new Promise((resolve) => {
      waiting.set(req.id, { resolve, req })
      workers.set(w, (workers.get(w) ?? 0) + 1)
      w.postMessage(req, transfer)
    })
  }

  return {
    async generateChunk(base, revision) {
      const a = await ask({ type: 'generate', id: nextId++, base, revision })
      if (a.type === 'error') throw new Error(a.message)
      if (a.type !== 'generate') throw new Error('unexpected answer')
      return { blocks: a.blocks, top: a.top, rind: a.rind, family: a.family, maxK: a.maxK, meanK: a.meanK, maxHardness: a.maxHardness, meanHardness: a.meanHardness }
    },
    async meshChunkAsync(blocks, borders, edges) {
      const copy = blocks.slice()
      const a = await ask({ type: 'mesh', id: nextId++, blocks: copy, borders, edges }, [copy.buffer])
      if (a.type === 'error') throw new Error(a.message)
      if (a.type !== 'mesh') throw new Error('unexpected answer')
      return a.mesh
    },
    async fineAsync(blocks) {
      const copy = blocks.slice()
      const a = await ask({ type: 'fine', id: nextId++, blocks: copy }, [copy.buffer])
      if (a.type === 'error') throw new Error(a.message)
      if (a.type !== 'fine') throw new Error('unexpected answer')
      return a.quads
    },
    async lightChunkAsync(around, skyTop) {
      const copies = around.map((b) => (b ? b.slice() : null))
      const top = skyTop ? skyTop.slice() : null
      const transfer: Transferable[] = []
      for (const b of copies) if (b) transfer.push(b.buffer)
      if (top) transfer.push(top.buffer)
      const a = await ask({ type: 'light', id: nextId++, around: copies, skyTop: top }, transfer)
      if (a.type === 'error') throw new Error(a.message)
      if (a.type !== 'light') throw new Error('unexpected answer')
      return a.light
    },
    release(why) {
      if (!workers.size) return
      for (const w of workers.keys()) w.terminate()
      workers.clear()
      const jobs = [...waiting.values()]
      waiting.clear()
      for (const job of jobs) job.resolve({ type: 'error', id: job.req.id, message: why })
    },
  }
}
