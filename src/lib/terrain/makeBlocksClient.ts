/**
 * makeBlocksClient.ts - a client of its own for the blocks worker
 * (workers/blocks.worker.ts): a chunk's ground, mesh or light.
 *
 * Each client starts its own worker the first time it is asked (more, for one
 * told it may: atMost), and lets them go on release(), so one owner's release never cancels another's jobs.
 * TERRAIN's field uses the one in lib/terrain/blocksClient.ts; Cyberspace
 * TV's terrain (store/useTvTerrain.ts) has its own, let go when TV ends.
 * Where no worker can start, the same code runs on the page
 * (lib/terrain/blocksJob.ts): slower for a frame, never wrong, with crafted
 * blocks drawn as every other block is, since their shapes are only ever made
 * in a worker. One that dies at its work is started again; only when DEATHS of
 * them die with nothing answered between does the work go to the page.
 */

import type { ChunkBase } from './coords'
import type { GroundRevision } from './generate'
import { handleBlocks, type BlocksAnswer, type BlocksRequest } from './blocksJob'
import type { Borders, ChunkMesh } from './mesh'
import { materialsOn } from '../materials/released'
import type { CraftField } from '../materials/craft/cells'
import type { CraftPiece } from '../materials/craft/build'

/** A chunk's mesh, and its crafted materials' own shapes where it holds any. */
export type ChunkDrawing = ChunkMesh & { craft: CraftPiece | null }

export interface GroundAnswer { blocks: Uint8Array; top: number; rind: number; family: string; maxK: number; meanK: number; maxHardness: number; meanHardness: number }

/** What the workers have done this visit, by job: how many and how long, ms. For the diagnostics and the probes. */
export const blocksWork: Record<string, { jobs: number; ms: number }> = {}

export interface BlocksClient {
  /** A chunk's generated ground at a revision (DECK-0009 §3.10), its family's top and rind ids, and its family, terrain K and hardness |K - 8|. */
  generateChunk: (base: ChunkBase, revision: GroundRevision) => Promise<GroundAnswer>
  /** A chunk's mesh, from a copy of its blocks (the caller keeps its own); with `craft` (materials/craft/field.ts), its crafted materials' shapes too. */
  meshChunkAsync: (blocks: Uint8Array, borders: Borders, craft?: CraftField, edges?: boolean) => Promise<ChunkDrawing>
  /** A chunk's fine copy (lib/terrain/fineLod.ts), from a copy of its blocks. */
  fineAsync: (blocks: Uint8Array) => Promise<Uint8Array>
  /** A chunk's far copy (lib/terrain/farLod.ts) and its blocks' sum, from a copy of its blocks. */
  lodAsync: (blocks: Uint8Array) => Promise<{ lod: Uint8Array; sum: number }>
  /** A chunk's light (light.ts computeLight), from copies of the chunk and its 26 neighbours' blocks, and its open columns; `crafted`, whether any of them holds a crafted block. */
  lightChunkAsync: (around: ReadonlyArray<Uint8Array | null>, skyTop: Uint8Array | null, crafted: boolean) => Promise<Uint8Array<ArrayBuffer>>
  /** How many workers it may run from now on; those past it finish what they are at and go. One at first. */
  atMost: (n: number) => void
  /** Let the worker go. Jobs still out are answered with an error carrying `why`. */
  release: (why: string) => void
}

interface Hand { w: Worker; jobs: number }

/** How many workers may die with nothing answered between before the page does the rest. */
export const DEATHS = 4

/** A worker of its own. It cannot read the page's address, so its name tells it whether the materials are on (lib/materials/released.ts); each name is written out, as the build needs. */
const startWorker = (): Worker => materialsOn()
  ? new Worker(new URL('../../workers/blocks.worker.ts', import.meta.url), { type: 'module', name: 'materials' })
  : new Worker(new URL('../../workers/blocks.worker.ts', import.meta.url), { type: 'module' })

export function makeBlocksClient(): BlocksClient {
  /** The workers there are, the first the one that stays. */
  let hands: Hand[] = []
  /** How many there may be (atMost). */
  let most = 1
  let broken = false
  /** Whether any worker here ever answered, and how many have died since the last answer. */
  let worked = false, deaths = 0
  let nextId = 1
  const waiting = new Map<number, { resolve: (a: BlocksAnswer) => void; req: BlocksRequest; hand: Hand }>()

  const inline = (req: BlocksRequest): Promise<BlocksAnswer> => Promise.resolve(handleBlocks(req.type === 'mesh' ? { ...req, craft: undefined } : req).answer)

  /** Those past the number allowed go, each as soon as it has nothing to do. */
  const letGo = (): void => {
    if (hands.length <= most) return
    hands = hands.filter((h, i) => { if (i < most || h.jobs > 0) return true; h.w.terminate(); return false })
  }

  const getWorker = (light: boolean): Hand | null => {
    if (broken || typeof Worker === 'undefined') return null
    // Light is worked out in tables of some megabytes (light.ts): the first worker's alone, so the others never hold them.
    if (light && hands.length) return hands[0]
    // The least busy, one of the others before the first; another is started only when none is idle.
    let least: Hand | null = null
    for (const h of hands.slice(0, most)) if (!least || h.jobs <= least.jobs) least = h
    if (least && (least.jobs === 0 || hands.length >= most)) return least
    try {
      const w = startWorker()
      const hand: Hand = { w, jobs: 0 }
      w.onmessage = (event: MessageEvent<BlocksAnswer>) => {
        worked = true
        deaths = 0
        const job = waiting.get(event.data.id)
        if (event.data.type !== 'error') { const w2 = (blocksWork[event.data.type] ??= { jobs: 0, ms: 0 }); w2.jobs++; w2.ms += event.data.ms }
        if (!job) return
        waiting.delete(event.data.id)
        hand.jobs--
        letGo()
        job.resolve(event.data)
      }
      // A worker that fails gives every job back. A ground is asked for again, of the next worker or on the page. A mesh or
      // light job handed the worker its blocks (transferred, so empty here now): it is answered with an error, and its
      // caller asks again when it is ready to (lib/terrain/retries.ts).
      w.onerror = () => {
        deaths++
        if (!worked || deaths >= DEATHS) broken = true
        // The others go on with theirs, unless the page is to do the rest.
        const gone = broken ? hands : hands.filter((h) => h === hand)
        hands = broken ? [] : hands.filter((h) => h !== hand)
        for (const h of new Set([hand, ...gone])) h.w.terminate()
        const jobs = [...waiting.values()].filter((j) => j.hand === hand || gone.includes(j.hand))
        for (const j of jobs) waiting.delete(j.req.id)
        for (const job of jobs) {
          if (job.req.type === 'generate') void ask(job.req).then(job.resolve)
          else job.resolve({ type: 'error', id: job.req.id, message: 'the blocks worker failed' })
        }
      }
      hands.push(hand)
      return hand
    } catch {
      // One more that will not start: the ones there go on.
      if (least) return least
      broken = true
      return null
    }
  }

  const ask = (req: BlocksRequest, transfer: Transferable[] = []): Promise<BlocksAnswer> => {
    const hand = getWorker(req.type === 'light')
    if (!hand) return inline(req)
    return new Promise((resolve) => {
      waiting.set(req.id, { resolve, req, hand })
      hand.jobs++
      hand.w.postMessage(req, transfer)
    })
  }

  return {
    async generateChunk(base, revision) {
      const a = await ask({ type: 'generate', id: nextId++, base, revision })
      if (a.type === 'error') throw new Error(a.message)
      if (a.type !== 'generate') throw new Error('unexpected answer')
      return { blocks: a.blocks, top: a.top, rind: a.rind, family: a.family, maxK: a.maxK, meanK: a.meanK, maxHardness: a.maxHardness, meanHardness: a.meanHardness }
    },
    async meshChunkAsync(blocks, borders, craft, edges) {
      const copy = blocks.slice()
      const a = await ask({ type: 'mesh', id: nextId++, blocks: copy, borders, craft, edges }, craft ? [copy.buffer, craft.blocks.buffer] : [copy.buffer])
      if (a.type === 'error') throw new Error(a.message)
      if (a.type !== 'mesh') throw new Error('unexpected answer')
      return { ...a.mesh, craft: a.craft }
    },
    async fineAsync(blocks) {
      const copy = blocks.slice()
      const a = await ask({ type: 'fine', id: nextId++, blocks: copy }, [copy.buffer])
      if (a.type === 'error') throw new Error(a.message)
      if (a.type !== 'fine') throw new Error('unexpected answer')
      return a.quads
    },
    async lodAsync(blocks) {
      const copy = blocks.slice()
      const a = await ask({ type: 'lod', id: nextId++, blocks: copy }, [copy.buffer])
      if (a.type === 'error') throw new Error(a.message)
      if (a.type !== 'lod') throw new Error('unexpected answer')
      return { lod: a.lod, sum: a.sum }
    },
    async lightChunkAsync(around, skyTop, crafted) {
      const copies = around.map((b) => (b ? b.slice() : null))
      const top = skyTop ? skyTop.slice() : null
      const transfer: Transferable[] = []
      for (const b of copies) if (b) transfer.push(b.buffer)
      if (top) transfer.push(top.buffer)
      const a = await ask({ type: 'light', id: nextId++, around: copies, skyTop: top, crafted }, transfer)
      if (a.type === 'error') throw new Error(a.message)
      if (a.type !== 'light') throw new Error('unexpected answer')
      return a.light
    },
    atMost(n) { most = Math.max(1, n); letGo() },
    release(why) {
      if (!hands.length) return
      for (const h of hands) h.w.terminate()
      hands = []
      const jobs = [...waiting.values()]
      waiting.clear()
      for (const job of jobs) job.resolve({ type: 'error', id: job.req.id, message: why })
    },
  }
}
