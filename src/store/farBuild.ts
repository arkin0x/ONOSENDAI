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
import { generateChunkLoose } from '../lib/terrain/blocksClient'
import { OPEN_GROUND, type BaseGround } from '../lib/terrain/groundRevision'
import { applyLayer, layerRevision, rebaseBlocks, type Layer } from '../lib/terrain/layer'
import { readChunkKept } from '../lib/terrain/terrainDb'
import { lodEmpty, lodOf } from '../lib/terrain/farLod'
import { farLods } from '../terrain/farTerrain'
import type { TerrainSession } from './useTerrain'

/** What the background has done this visit, for the diagnostics and the tests. */
export const farBuildStats = { made: 0, failed: 0, ms: 0, lastMs: 0, waiting: 0 }

type Field = Pick<TerrainSession, 'owner' | 'plane' | 'db' | 'layers' | 'pending' | 'revisions' | 'surveyedKeys' | 'unknown'>

let queue: string[] = []
let field: Field | null = null
let running = false

const groundAt = async (key: string, r: BaseGround): Promise<Uint8Array | null> => {
  if (r === OPEN_GROUND) return new Uint8Array(CELLS)
  const base = parseChunkKey(key)
  return base ? (await generateChunkLoose(base, r)).blocks : null
}

/**
 * Your own blocks in a chunk you surveyed, as the device knows them: the ground at the chunk's revision, your layer
 * over it (read over its own revision's ground where that differs, as the field does), then your log. Null when it is
 * not yours to draw or cannot be made.
 */
export async function farBlocks(s: Field, key: string): Promise<Uint8Array | null> {
  if (!s.surveyedKeys.has(key) || s.unknown.has(key)) return null
  let layer: Layer | null = s.layers.get(key) ?? null
  let ops: ReadonlyArray<{ cell: number; id: number }> = (s.pending.get(key) ?? []).map((p) => p.change)
  if (s.db && !s.layers.has(key) && !s.pending.has(key)) {
    const kept = await readChunkKept(s.db, s.owner, key).catch(() => null)
    if (kept) { layer = kept.layer; ops = kept.ops }
  }
  const lr = layer ? layerRevision(layer) : null
  const revision: BaseGround = s.revisions.get(key)?.revision ?? lr ?? 2
  const ground = await groundAt(key, revision)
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
  if (running) return
  running = true
  try {
    while (queue.length && field) {
      if (hidden()) break
      const s = field
      const key = queue.shift() as string
      farBuildStats.waiting = queue.length
      if (farLods.get(key)) continue
      const t0 = performance.now()
      const blocks = await farBlocks(s, key).catch(() => null)
      if (field !== s) continue
      if (!blocks) { farBuildStats.failed++; farLods.note(key, null, -2); continue }
      const lod = lodOf(blocks)
      // A copy the field made meanwhile is the exact one: kept.
      if (!farLods.get(key)) farLods.note(key, lodEmpty(lod) ? null : lod, -1)
      const ms = performance.now() - t0
      farBuildStats.made++; farBuildStats.ms += ms; farBuildStats.lastMs = ms
      // The page breathes between chunks: a frame, a tap, the field's own work.
      await new Promise((r) => setTimeout(r, 0))
    }
  } finally {
    running = false
  }
}

/**
 * The chunks whose copies are wanted and not kept, the first wanted most (scene/FarCopies.tsx picks them, nearest
 * and ahead first), for the field `s`. Each call replaces the list: what is no longer wanted is never made.
 */
export function wantFar(s: Field | null, keys: readonly string[]): void {
  if (field !== s) { field = s; queue = [] }
  queue = keys.slice()
  farBuildStats.waiting = queue.length
  if (queue.length && field) void pump()
}

/** For tests: everything asked for so far is made. */
export async function farBuildSettled(): Promise<void> {
  for (let i = 0; i < 10_000 && (running || (queue.length && field && !hidden())); i++) await new Promise((r) => setTimeout(r, 0))
}
