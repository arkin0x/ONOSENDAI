/**
 * farBuild.ts - copies of your own surveyed chunks further out than the
 * field holds, made in the background so what is ahead is drawn before you
 * reach it (terrain/farTerrain.ts, lib/terrain/farLod.ts).
 *
 * A chunk the field has held has its copy already, made from its real
 * blocks. This makes the rest: a chunk you surveyed that this visit has not
 * been near. Its ground comes from the generator (the worker's costliest
 * job, one at a time and never kept: lib/terrain/blocksClient.ts
 * generateChunkLoose), your own layer and log from the device, read only
 * (lib/terrain/terrainDb.ts readChunkKept). Others' layers over your ground
 * are not read for it: the copy is your own blocks, and the exact one
 * replaces it the moment the field holds the chunk.
 *
 * Nothing here touches the field: no chunk is put in the world, nothing kept
 * is written, nothing is published or asked of a relay. One chunk at a time,
 * and none while the page is hidden.
 */

import { CELLS, parseChunkKey } from '../lib/terrain/coords'
import { workersNow } from '../lib/terrain/fieldWorkers'
import { fineAsync, generateChunk, generateChunkLoose, lodAsync } from '../lib/terrain/blocksClient'
import { OPEN_GROUND, type BaseGround } from '../lib/terrain/groundRevision'
import { applyLayer, layerRevision, rebaseBlocks, type Layer } from '../lib/terrain/layer'
import { readChunkKept } from '../lib/terrain/terrainDb'
import { blocksSum, lodEmpty, lodOf } from '../lib/terrain/farLod'
import { chunkMode } from '../terrain/ahead'
import { farLods } from '../terrain/farTerrain'
import type { TerrainSession } from './useTerrain'

/** What the background has done this visit, for the diagnostics and the tests. */
export const farBuildStats = { made: 0, failed: 0, ms: 0, lastMs: 0, waiting: 0 }

type Field = Pick<TerrainSession, 'owner' | 'plane' | 'db' | 'layers' | 'pending' | 'revisions' | 'surveyedKeys' | 'unknown'>

/** A chunk whose copy is wanted: its rank (terrain/ahead.ts), and whether its finer copy is what is missing. */
export interface FarWant { key: string; rank?: number; fine?: boolean }

/** Chunks ranked nearer than this keep the ground made for their copy (lib/terrain/blocksClient.ts GROUNDS_KEPT): the field will ask for it within seconds, and it is the dearest thing to make. */
export const KEEP_GROUND_RANK = 10

let queue: FarWant[] = []
let field: Field | null = null
let running = 0
/** Those being made now: a new list naming one never makes it twice. */
const making = new Set<string>()
/** How many are made at once: one, or two while the field has three workers, so one is always left for what is near. */
const atOnce = (): number => Math.max(1, workersNow() - 1)

const groundAt = async (key: string, r: BaseGround, keep = false): Promise<Uint8Array | null> => {
  if (r === OPEN_GROUND) return new Uint8Array(CELLS)
  const base = parseChunkKey(key)
  return base ? (await (keep ? generateChunk : generateChunkLoose)(base, r)).blocks : null
}

/**
 * Your own blocks in a chunk you surveyed, as the device knows them: the ground at the chunk's revision, your layer
 * over it (read over its own revision's ground where that differs, as the field does), then your log. Null when it is
 * not yours to draw or cannot be made.
 */
export async function farBlocks(s: Field, key: string, keep = false): Promise<Uint8Array | null> {
  if (!s.surveyedKeys.has(key) || s.unknown.has(key)) return null
  let layer: Layer | null = s.layers.get(key) ?? null
  let ops: ReadonlyArray<{ cell: number; id: number }> = (s.pending.get(key) ?? []).map((p) => p.change)
  if (s.db && !s.layers.has(key) && !s.pending.has(key)) {
    const kept = await readChunkKept(s.db, s.owner, key).catch(() => null)
    if (kept) { layer = kept.layer; ops = kept.ops }
  }
  const lr = layer ? layerRevision(layer) : null
  const revision: BaseGround = s.revisions.get(key)?.revision ?? lr ?? 2
  const ground = await groundAt(key, revision, keep)
  if (!ground) return null
  let blocks: Uint8Array | null = null
  if (layer && (lr === revision || (lr === null && layer.form === 'whole'))) blocks = applyLayer(ground, layer, revision)
  else if (layer && lr !== null) {
    const under = await groundAt(key, lr)
    const at = under && applyLayer(under, layer, lr)
    blocks = at && under ? rebaseBlocks(at, under, ground) : null
  }
  blocks ??= ground
  for (const op of ops) if (op.cell >= 0 && op.cell < CELLS) blocks[op.cell] = op.id
  return blocks
}

const hidden = (): boolean => typeof document !== 'undefined' && document.hidden

async function pump(): Promise<void> {
  if (running >= atOnce()) return
  running++
  try {
    while (queue.length && field && running <= atOnce()) {
      if (hidden()) break
      const s = field
      const { key, rank, fine } = queue.shift() as FarWant
      farBuildStats.waiting = queue.length
      const had = farLods.get(key)
      if (making.has(key) || (had && !(fine && !had.fine))) continue
      making.add(key)
      try {
        const t0 = performance.now()
        const blocks = await farBlocks(s, key, rank !== undefined && rank <= KEEP_GROUND_RANK).catch(() => null)
        if (field !== s) continue
        if (!blocks) { farBuildStats.failed++; farLods.note(key, null, -2); continue }
        // In the worker, where the page has frames to keep.
        const { lod, sum } = (chunkMode.old ? null : await lodAsync(blocks).catch(() => null)) ?? { lod: lodOf(blocks), sum: blocksSum(blocks) }
        if (field !== s) continue
        // A copy the field made meanwhile is the exact one: kept.
        if (!farLods.get(key)) farLods.note(key, lodEmpty(lod) ? null : lod, -1, sum)
        const at = farLods.get(key)
        if (fine && at && !at.fine) {
          // Only of the very blocks the copy is of. Not those: asked no more, until the chunk has another copy.
          if (at.sum !== sum) { if (at === had) at.noFine = true }
          else {
            const q = await fineAsync(blocks).catch(() => null)
            if (q && field === s) farLods.noteFine(key, at, q)
          }
        }
        if (field !== s) continue
        const ms = performance.now() - t0
        farBuildStats.made++; farBuildStats.ms += ms; farBuildStats.lastMs = ms
        // The page breathes between chunks: a frame, a tap, the field's own work.
        await new Promise((r) => setTimeout(r, 0))
      } finally { making.delete(key) }
    }
  } finally {
    running--
  }
}

/**
 * The chunks whose copies are wanted and not kept, the first wanted most (scene/FarCopies.tsx picks them, nearest
 * and ahead first), for the field `s`. Each call replaces the list: what is no longer wanted is never made.
 */
export function wantFar(s: Field | null, keys: ReadonlyArray<string | FarWant>): void {
  if (field !== s) { field = s; queue = [] }
  queue = keys.map((k) => (typeof k === 'string' ? { key: k } : k))
  farBuildStats.waiting = queue.length
  if (queue.length && field) for (let i = running; i < atOnce(); i++) void pump()
}

/** For tests: everything asked for so far is made. */
export async function farBuildSettled(): Promise<void> {
  for (let i = 0; i < 10_000 && (running || (queue.length && field && !hidden())); i++) await new Promise((r) => setTimeout(r, 0))
}
