/**
 * ops.ts - everything the database can be asked, by name, so a call is the
 * same whether the event worker or the main thread runs it (client.ts).
 */

import { withEventDb } from './connection'
import type { NostrEvent } from '../events'
import { postNote } from './channel'
import { probeStore } from './probe'
import { markChainVerdicts } from './chainVerdicts'
import { budget, byAddress, byAuthorKind, byKind, byTag, getRows, ingest, seenSince, type IngestItem } from './store'
import { chainBuilderTags, noteFirstSpawn, chainHead, checkChainRows, commitChain, flagRows, migrateChain, partedBranches, readChain, readChainPage, setAsideBranch, slimChainRows, markSeen, rehydrateRows, retiredRows, unpinRetired, type ChainCommit, type ChainMigration, type ChainRecord, type ChainSource, type RetiredRows } from './chainRows'

/** Whether this runs in a worker (workers/events.worker.ts), and not on the page's main thread. */
function inWorker(): boolean {
  const scope = (globalThis as { WorkerGlobalScope?: abstract new () => unknown }).WorkerGlobalScope
  return typeof scope === 'function' && globalThis instanceof scope
}

/** A chain's head as a look reads it: which action is the head, and how many actions the chain holds. */
export interface ChainHeadAnswer { headId: string; length: number }

function headOf(record: ChainRecord | null): ChainHeadAnswer | null {
  return record ? { headId: record.headId, length: record.length } : null
}

export const eventDbOps = {
  probeStore: () => probeStore(),
  markChainVerdicts: (pubkey: string, epoch: number) => withEventDb((db) => markChainVerdicts(db, pubkey, epoch)),
  async ingest(by: string, items: IngestItem[]) {
    const result = await withEventDb((db) => ingest(db, items))
    if (result.added.length > 0 || result.struck.length > 0) postNote({ kind: 'events', by, ids: result.added, struck: result.struck })
    return result
  },
  getRows: (ids: string[]) => withEventDb((db) => getRows(db, ids)),
  byAuthorKind: (pubkey: string, kind: number, limit?: number) => withEventDb((db) => byAuthorKind(db, pubkey, kind, limit)),
  byKind: (kind: number, limit?: number) => withEventDb((db) => byKind(db, kind, limit)),
  seenSince: (pubkey: string, kind: number, since: number, limit?: number) => withEventDb((db) => seenSince(db, pubkey, kind, since, limit)),
  byTag: (tag: string, limit?: number) => withEventDb((db) => byTag(db, tag, limit)),
  byAddress: (addr: string) => withEventDb((db) => byAddress(db, addr)),
  budget: () => withEventDb((db) => budget(db)),
  async commitChain(by: string, c: ChainCommit) {
    const result = await withEventDb((db) => commitChain(db, c))
    // After the commit, so a note never runs ahead of the rows it names.
    // A repeat too: the first run may have died with its worker before it could say.
    if (result.status === 'ok' && (result.changed || result.repeated)) postNote({ kind: 'chain', by, pubkey: c.pubkey, headId: c.headId, generation: result.generation, length: c.length })
    return result
  },
  // Only what a look before a move compares (lib/chainStore.ts rowsHead): the head and the length, not the whole record
  // with its stats and verdict, copied to the page twice a WALK step.
  chainHead: (pubkey: string) => withEventDb((db) => chainHead(db, pubkey)).then(headOf),
  // Signatures are checked only in the event worker: on the main thread they go to the signature worker (lib/chainStore.ts checkRows).
  checkChainRows: (pubkey: string, canonical?: string) => withEventDb((db) => checkChainRows(db, pubkey, { verify: inWorker(), canonical })),
  flagRows: (checked: NostrEvent[]) => withEventDb((db) => flagRows(db, checked)),
  slimChainRows: (pubkey: string, ids: string[], canonical: string) => withEventDb((db) => slimChainRows(db, pubkey, ids, canonical)),
  markSeen: (pubkey: string, ids: string[], relay: string) => withEventDb((db) => markSeen(db, pubkey, ids, relay)),
  rehydrateRows: (pubkey: string, whole: NostrEvent[]) => withEventDb((db) => rehydrateRows(db, pubkey, whole)),
  retiredRows: (pubkey: string) => withEventDb((db) => retiredRows(db, pubkey)),
  unpinRetired: (pubkey: string, now: Pick<RetiredRows, 'spawnId' | 'length'>, ids: string[], last: boolean) => withEventDb((db) => unpinRetired(db, pubkey, now, ids, last)),
  readChain: (pubkey: string, canonical?: string) => withEventDb((db) => readChain(db, pubkey, canonical)),
  readChainPage: (pubkey: string, from: number, count: number, canonical?: string) => withEventDb((db) => readChainPage(db, pubkey, from, count, canonical)),
  // Scanned here, so only the few actions that name or retire a builder key cross to the page (lib/terrain/builderStatus.ts
  // OwnChain). Only in the worker: on the main thread (the worker given up, or a call it had not answered run here) it
  // answers null at once, and the caller reads the relay as ever, rather than reading every row of the chain on the page.
  chainBuilderTags: (pubkey: string, canonical: string) => (inWorker() ? withEventDb((db) => chainBuilderTags(db, pubkey, canonical)) : Promise.resolve(null)),
  noteFirstSpawn: (pubkey: string, spawnId: string) => withEventDb((db) => noteFirstSpawn(db, pubkey, spawnId)),
  async migrateChain(by: string, m: ChainMigration) {
    const result = await withEventDb((db) => migrateChain(db, m))
    if (result.status === 'switched') postNote({ kind: 'chain', by, pubkey: m.pubkey, headId: result.headId, generation: 1, length: result.rows })
    return result
  },
  setAsideBranch: (pubkey: string, branch: ChainSource) => withEventDb((db) => setAsideBranch(db, pubkey, branch)),
  partedBranches: (pubkey: string) => withEventDb((db) => partedBranches(db, pubkey)),
}

export type EventDbOps = typeof eventDbOps

export type EventDbOp = keyof EventDbOps

export interface EventDbRequest { call: number; op: EventDbOp; args: unknown[] }
export type EventDbResponse =
  | { call: number; ok: true; value: unknown }
  | { call: number; ok: false; name: string; message: string }

/** Run one request; never rejects. */
export async function answer(request: EventDbRequest): Promise<EventDbResponse> {
  try {
    const run = eventDbOps[request.op] as (...args: unknown[]) => Promise<unknown>
    return { call: request.call, ok: true, value: await run(...request.args) }
  } catch (err) {
    const e = err as { name?: unknown; message?: unknown } | null
    return { call: request.call, ok: false, name: typeof e?.name === 'string' ? e.name : 'Error', message: typeof e?.message === 'string' ? e.message : String(err) }
  }
}
