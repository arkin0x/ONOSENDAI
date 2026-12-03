/**
 * layerCache.ts - other builders' TERRAIN layers kept on this device, so a
 * chunk you have been to draws at once when you come back (arkinox,
 * 2026-12-03: "I really hate waiting for them to load, it kills gameplay
 * momentum").
 *
 * What is kept, per identity (all local data per npub, and a switch never
 * deletes: arkinox, 2026-11-19), in its own IndexedDB database:
 *
 * - layers: the layer events (kind 33339) as they came from the relay,
 *   signed and still sealed, one row per chunk and builder key (the event
 *   is replaceable by its builder key and `d`, so a newer version takes the
 *   row). Only events whose signature held go in (the caller checks), and
 *   they are checked again when they come back out: a row is trusted only
 *   as far as it was verified. The decoded cells are not kept: a decoded
 *   plane is 32,768 cells as an Int32Array (128 KB), 30 to 100 times the
 *   event that says it, and decoding one from the event is a decrypt
 *   (WebCrypto, off the page) and one pass over the cells.
 * - chunks: per chunk, when the relay last answered for it (`readAt`, Unix
 *   seconds: the next read asks only for what is newer), when it last
 *   answered in full (`fullAt`), when it was last visited (ms, for the
 *   LRU), and how many bytes its rows take.
 * - verdicts: what an author's movement actions said of a builder key
 *   (valid or void) and when it was decided (ms). Used only to draw at once;
 *   every key is asked again of the relay as before, and one found void
 *   takes its layers off the screen and out of this store.
 *
 * Bounded per identity by bytes and by chunks (CACHE_MAX_BYTES,
 * CACHE_MAX_CHUNKS): past either, the chunks visited longest ago go, never
 * one of the chunks being written (the ring round you). Never per frame: a
 * read when chunks come into the ring, a write after each relay read.
 *
 * Its own database, not terrainDb (an upgrade there would wait on every tab
 * holding the old version, and TERRAIN would fall back to memory for your
 * own builds) nor the event store (one store for every identity, its
 * eviction tuned for chains). Anything failing here (no IndexedDB, a quota,
 * an open that hangs) leaves the reader as it was before this existed: it
 * reads the relay.
 */

import { openDatabase, request } from '../idb'
import { layerShape } from './blockLayer'
import { chunkCacheRecord } from './chunkCacheStats'
import type { NostrEvent } from '../events'

export const LAYER_CACHE_DB = 'onosendai:terrain-layers'
export const LAYER_CACHE_VERSION = 1
const CHUNKS = 'chunks'
const LAYERS = 'layers'
const VERDICTS = 'verdicts'
const BY_OWNER = 'byOwner'
const BY_OWNER_CHUNK = 'byOwnerChunk'
const BY_OWNER_BUILDER = 'byOwnerBuilder'

/** The most one identity's kept layers may take: thousands of chunks of ordinary builds. */
export const CACHE_MAX_BYTES = 50 * 1024 * 1024
/** The most chunks one identity keeps. */
export const CACHE_MAX_CHUNKS = 4000
/**
 * The most builder-key verdicts one identity keeps, the oldest decided going first: a verdict otherwise outlives its
 * layers (a void key's, all pulled; a key whose layer a newer one replaced), and a flood of throwaway keys found void
 * would grow the store without end.
 */
export const CACHE_MAX_VERDICTS = 8000
/** Eviction brings a total this far under its bound, so the next write does not evict again. */
const EVICT_TO = 0.9
/** How long opening may take before the session reads the relay alone. */
export const CACHE_OPEN_MS = 4000
/** Write failures (other than a full disk) after which the session stops trying. */
const FAILS_MAX = 3

export type Verdict = 'valid' | 'void'

/** A builder key's status as kept: what was decided, and when (ms). */
export interface CachedVerdict { status: Verdict; at: number }

/** A chunk as kept: its layer events, when the relay last answered for it (s), in full (s), and when it was last visited (ms). */
export interface CachedChunk { events: NostrEvent[]; readAt: number; fullAt: number; visited: number }

export interface CacheLoad {
  /** By lookup id: only the chunks this device holds. */
  chunks: Map<string, CachedChunk>
  /** By `${author}|${builder}`, for the builder keys of the events loaded. */
  verdicts: Map<string, CachedVerdict>
}

/** One chunk to write: its whole set of events (left out when unchanged), and its times. */
export interface ChunkWrite { lookupId: string; events?: NostrEvent[]; readAt: number; fullAt: number; visited: number }

export interface CacheWrite {
  chunks: ChunkWrite[]
  verdicts: Array<{ author: string; builder: string; status: Verdict; at: number }>
  /** Builder keys found void: every layer they signed leaves the store, in every chunk. */
  voids: Array<{ author: string; builder: string }>
}

/** What terrainShare needs of a cache (a fake in tests). */
export interface LayerCacheLike {
  load: (owner: string, lookupIds: readonly string[]) => Promise<CacheLoad>
  /**
   * Write; rejects when the write did not go in (a full disk, a failure), so the caller writes it whole again later.
   * `missing`: chunks written with their times alone that the store no longer held (let go meanwhile): not written.
   */
  save: (owner: string, w: CacheWrite) => Promise<{ missing: string[] } | void>
  /** Let go of the database and what is counted from it (store/terrainShare.ts resetShare, for tests): the next use opens it again. */
  forget?: () => void
}

interface ChunkRow { rowKey: string; owner: string; lookupId: string; readAt: number; fullAt: number; visited: number; bytes: number; n: number }
interface LayerRow { rowKey: string; owner: string; lookupId: string; builder: string; author: string; ev: NostrEvent; bytes: number }
interface VerdictRow { rowKey: string; owner: string; author: string; builder: string; status: Verdict; at: number }

const chunkRowKey = (owner: string, lookupId: string): string => `${owner}|${lookupId}`
const layerRowKey = (owner: string, lookupId: string, builder: string): string => `${owner}|${lookupId}|${builder}`
const verdictRowKey = (owner: string, author: string, builder: string): string => `${owner}|${author}|${builder}`

/** About what an event takes in storage: its JSON (base64 and hex, so a character a byte). */
export const eventBytes = (ev: NostrEvent): number => JSON.stringify(ev).length

/** Open the database, or fail within `ms` (another tab holding an older version, a browser that never answers). */
export function openLayerCacheDb(ms = CACHE_OPEN_MS): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('no IndexedDB'))
  const opening = openDatabase(LAYER_CACHE_DB, LAYER_CACHE_VERSION, [
    [CHUNKS, 'rowKey', [{ name: BY_OWNER, keyPath: 'owner' }]],
    [LAYERS, 'rowKey', [{ name: BY_OWNER_CHUNK, keyPath: ['owner', 'lookupId'] }, { name: BY_OWNER_BUILDER, keyPath: ['owner', 'builder'] }]],
    [VERDICTS, 'rowKey'],
  ], undefined, { failWhenBlocked: true })
  let late = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { late = true; reject(new Error('IndexedDB did not open in time')) }, ms) })
  opening.then((db) => { if (late) db.close() }, () => { /* the race reports it */ })
  return Promise.race([opening, timeout]).finally(() => clearTimeout(timer))
}

/** A transaction's end; never an unhandled rejection when a request in it failed first (the caller awaits it last). */
function done(tx: IDBTransaction): Promise<void> {
  const p = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
  })
  p.catch(() => undefined)
  return p
}

const isQuota = (e: unknown): boolean => !!e && typeof e === 'object' && (e as { name?: string }).name === 'QuotaExceededError'

/** A layer row as read back, or null when it is not one this cache wrote for this chunk and owner. */
function eventOf(r: LayerRow | undefined, owner: string, lookupId: string): NostrEvent | null {
  const ev = r?.ev
  if (!r || r.owner !== owner || r.lookupId !== lookupId || !ev || typeof ev !== 'object' || ev.pubkey !== r.builder) return null
  const shape = layerShape(ev)
  return shape && shape.lookupId === lookupId ? ev : null
}

const finite = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export class LayerCache implements LayerCacheLike {
  private db: Promise<IDBDatabase | null> | null = null
  private fails = 0
  /** Per identity, each kept chunk's bytes and last visit: read once from the chunk rows (small), then kept up to date here. */
  private sizes = new Map<string, Promise<Map<string, { bytes: number; visited: number }>>>()
  /** Writes one after another: a save that evicts never races the next save's sizes. */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly open: () => Promise<IDBDatabase> = openLayerCacheDb, private readonly limits: { maxBytes: number; maxChunks: number; maxVerdicts?: number } = { maxBytes: CACHE_MAX_BYTES, maxChunks: CACHE_MAX_CHUNKS }) {}

  /** The database, or null for the rest of the session when it cannot be had. */
  private handle(): Promise<IDBDatabase | null> {
    this.db ??= this.open().then((db) => {
      // Another tab upgrading later: let go, so it is never blocked by this one (this session reads the relay alone from then on).
      db.onversionchange = () => { db.close(); this.db = Promise.resolve(null) }
      return db
    }, () => null)
    return this.db
  }

  forget(): void {
    const db = this.db
    this.db = null
    this.sizes.clear()
    this.fails = 0
    this.queue = Promise.resolve()
    void db?.then((d) => d?.close())
  }

  async load(owner: string, lookupIds: readonly string[]): Promise<CacheLoad> {
    const out: CacheLoad = { chunks: new Map(), verdicts: new Map() }
    const db = await this.handle()
    if (!db || lookupIds.length === 0) return out
    try {
      const tx = db.transaction([CHUNKS, LAYERS], 'readonly')
      const byChunk = tx.objectStore(LAYERS).index(BY_OWNER_CHUNK)
      const [rows, lists] = await Promise.all([
        Promise.all(lookupIds.map((id) => request(tx.objectStore(CHUNKS).get(chunkRowKey(owner, id))) as Promise<ChunkRow | undefined>)),
        Promise.all(lookupIds.map((id) => request(byChunk.getAll([owner, id])) as Promise<LayerRow[]>)),
      ])
      const want = new Set<string>()
      lookupIds.forEach((id, i) => {
        const row = rows[i]
        if (!row || row.owner !== owner) return
        const events: NostrEvent[] = []
        for (const r of lists[i] ?? []) {
          const ev = eventOf(r, owner, id)
          if (!ev) continue
          events.push(ev)
          want.add(verdictRowKey(owner, layerShape(ev)!.author, ev.pubkey))
        }
        out.chunks.set(id, { events, readAt: finite(row.readAt), fullAt: finite(row.fullAt), visited: finite(row.visited) })
      })
      if (want.size) {
        const vtx = db.transaction(VERDICTS, 'readonly')
        const got = await Promise.all([...want].map((k) => request(vtx.objectStore(VERDICTS).get(k)) as Promise<VerdictRow | undefined>))
        for (const v of got) {
          if (!v || v.owner !== owner || (v.status !== 'valid' && v.status !== 'void') || !Number.isFinite(v.at)) continue
          out.verdicts.set(`${v.author}|${v.builder}`, { status: v.status, at: v.at })
        }
      }
    } catch {
      return { chunks: new Map(), verdicts: new Map() }
    }
    return out
  }

  save(owner: string, w: CacheWrite): Promise<{ missing: string[] }> {
    const run = this.queue.then(() => this.write(owner, w))
    this.queue = run.catch(() => undefined)
    return run
  }

  private async write(owner: string, w: CacheWrite): Promise<{ missing: string[] }> {
    const none = { missing: [] }
    // Given up for the session, or no database: nothing is kept, so there is nothing to write again later either.
    if (this.fails >= FAILS_MAX) return none
    if (w.chunks.length === 0 && w.verdicts.length === 0 && w.voids.length === 0) return none
    const db = await this.handle()
    if (!db) return none
    const sizes = await this.sizesOf(db, owner)
    let missing: string[]
    try {
      missing = await this.writeTx(db, owner, w, sizes)
    } catch (e) {
      // A full disk: make room (the oldest quarter) and leave this write; the caller writes it whole on its next read.
      if (isQuota(e)) await this.evict(db, owner, sizes, new Set(w.chunks.map((c) => c.lookupId)), true).catch(() => undefined)
      else this.fails++
      throw e
    }
    await this.evict(db, owner, sizes, new Set(w.chunks.map((c) => c.lookupId))).catch(() => undefined)
    if (w.verdicts.length) await this.trimVerdicts(db, owner).catch(() => undefined)
    return { missing }
  }

  /** Past CACHE_MAX_VERDICTS for an identity, the verdicts decided longest ago out, down to EVICT_TO of the bound. */
  private async trimVerdicts(db: IDBDatabase, owner: string): Promise<void> {
    const max = this.limits.maxVerdicts ?? CACHE_MAX_VERDICTS
    // Its rows by key: every verdict row's key starts with the identity's.
    const mineOnly = IDBKeyRange.bound(`${owner}|`, `${owner}|\uffff`)
    const n = await request(db.transaction(VERDICTS, 'readonly').objectStore(VERDICTS).count(mineOnly)) as number
    if (n <= max) return
    const rows = (await request(db.transaction(VERDICTS, 'readonly').objectStore(VERDICTS).getAll(mineOnly)) as VerdictRow[]).filter((r) => r?.owner === owner)
    rows.sort((a, b) => finite(a.at) - finite(b.at))
    const out = rows.slice(0, Math.max(0, rows.length - Math.floor(max * EVICT_TO)))
    if (out.length === 0) return
    const tx = db.transaction(VERDICTS, 'readwrite')
    const finished = done(tx)
    for (const r of out) tx.objectStore(VERDICTS).delete(r.rowKey)
    await finished
    chunkCacheRecord('evicted:verdicts', out.length)
  }

  private sizesOf(db: IDBDatabase, owner: string): Promise<Map<string, { bytes: number; visited: number }>> {
    let p = this.sizes.get(owner)
    if (!p) {
      p = (async () => {
        const out = new Map<string, { bytes: number; visited: number }>()
        try {
          const rows = await request(db.transaction(CHUNKS, 'readonly').objectStore(CHUNKS).index(BY_OWNER).getAll(owner)) as ChunkRow[]
          for (const r of rows) if (r && r.owner === owner) out.set(r.lookupId, { bytes: finite(r.bytes), visited: finite(r.visited) })
        } catch { /* counted from nothing: eviction catches up as chunks are written */ }
        return out
      })()
      this.sizes.set(owner, p)
    }
    return p
  }

  private async writeTx(db: IDBDatabase, owner: string, w: CacheWrite, sizes: Map<string, { bytes: number; visited: number }>): Promise<string[]> {
    const missing: string[] = []
    const tx = db.transaction([CHUNKS, LAYERS, VERDICTS], 'readwrite')
    const finished = done(tx)
    const chunks = tx.objectStore(CHUNKS)
    const layers = tx.objectStore(LAYERS)
    const verdicts = tx.objectStore(VERDICTS)
    const next = new Map<string, { bytes: number; visited: number }>()
    // Void keys first: their rows go from every chunk, and the chunks they leave are written with their new size.
    const shrunk = new Map<string, number>()
    for (const { author, builder } of w.voids) {
      const rows = await request(layers.index(BY_OWNER_BUILDER).getAll([owner, builder])) as LayerRow[]
      for (const r of rows) {
        if (!r || r.author !== author) continue
        layers.delete(r.rowKey)
        shrunk.set(r.lookupId, (shrunk.get(r.lookupId) ?? 0) + finite(r.bytes))
      }
    }
    for (const c of w.chunks) {
      let bytes = sizes.get(c.lookupId)?.bytes ?? 0
      let n: number | null = null
      if (c.events) {
        const keep = new Set<string>()
        bytes = 0
        for (const ev of c.events) {
          const shape = layerShape(ev)
          if (!shape || shape.lookupId !== c.lookupId) continue
          const rowKey = layerRowKey(owner, c.lookupId, ev.pubkey)
          if (keep.has(rowKey)) continue
          keep.add(rowKey)
          const b = eventBytes(ev)
          bytes += b
          layers.put({ rowKey, owner, lookupId: c.lookupId, builder: ev.pubkey, author: shape.author, ev, bytes: b } satisfies LayerRow)
        }
        const had = await request(layers.index(BY_OWNER_CHUNK).getAllKeys([owner, c.lookupId])) as IDBValidKey[]
        for (const k of had) if (!keep.has(String(k))) layers.delete(k)
        n = keep.size
        shrunk.delete(c.lookupId)
      }
      if (n === null) {
        const old = await request(chunks.get(chunkRowKey(owner, c.lookupId))) as ChunkRow | undefined
        // Its times alone, for a chunk let go meanwhile: a row with a read time and no layers would read as read and empty.
        if (!old) { missing.push(c.lookupId); shrunk.delete(c.lookupId); continue }
        bytes = Math.max(0, finite(old?.bytes) - (shrunk.get(c.lookupId) ?? 0))
        shrunk.delete(c.lookupId)
        n = finite(old?.n)
      }
      chunks.put({ rowKey: chunkRowKey(owner, c.lookupId), owner, lookupId: c.lookupId, readAt: c.readAt, fullAt: c.fullAt, visited: c.visited, bytes, n } satisfies ChunkRow)
      next.set(c.lookupId, { bytes, visited: c.visited })
    }
    // Chunks a void key left that are not among those written: their size follows.
    for (const [lookupId, gone] of shrunk) {
      const old = await request(chunks.get(chunkRowKey(owner, lookupId))) as ChunkRow | undefined
      if (!old) continue
      const bytes = Math.max(0, finite(old.bytes) - gone)
      // Read in full next time (store/terrainShare.ts keepCopy says why): a void key may be one whose naming comes late.
      chunks.put({ ...old, bytes, fullAt: 0 })
      next.set(lookupId, { bytes, visited: finite(old.visited) })
    }
    for (const v of w.verdicts) verdicts.put({ rowKey: verdictRowKey(owner, v.author, v.builder), owner, author: v.author, builder: v.builder, status: v.status, at: v.at } satisfies VerdictRow)
    await finished
    for (const [k, v] of next) sizes.set(k, v)
    return missing
  }

  /**
   * The chunks visited longest ago out, never one in `keep`: past a bound, until the identity is under EVICT_TO of both; on a
   * full disk (`quota`, which may be other data filling the site's share), the oldest quarter of what it keeps.
   */
  private async evict(db: IDBDatabase, owner: string, sizes: Map<string, { bytes: number; visited: number }>, keep: ReadonlySet<string>, quota = false): Promise<void> {
    let bytes = 0
    for (const v of sizes.values()) bytes += v.bytes
    if (!quota && bytes <= this.limits.maxBytes && sizes.size <= this.limits.maxChunks) return
    const oldest = [...sizes].filter(([id]) => !keep.has(id)).sort((a, b) => a[1].visited - b[1].visited)
    const out: string[] = []
    if (quota) out.push(...oldest.slice(0, Math.max(1, Math.ceil(sizes.size / 4))).map(([id]) => id))
    else {
      let n = sizes.size
      for (const [id, v] of oldest) {
        if (bytes <= this.limits.maxBytes * EVICT_TO && n <= this.limits.maxChunks * EVICT_TO) break
        out.push(id)
        bytes -= v.bytes
        n--
      }
    }
    if (out.length === 0) return
    const tx = db.transaction([CHUNKS, LAYERS, VERDICTS], 'readwrite')
    const finished = done(tx)
    const layers = tx.objectStore(LAYERS)
    const builders = new Set<string>()
    for (const id of out) {
      tx.objectStore(CHUNKS).delete(chunkRowKey(owner, id))
      const rows = await request(layers.index(BY_OWNER_CHUNK).getAll([owner, id])) as LayerRow[]
      for (const r of rows) { layers.delete(r.rowKey); builders.add(`${r.author}|${r.builder}`) }
    }
    // A verdict goes with the last layer its key signed here.
    for (const ab of builders) {
      const [author, builder] = ab.split('|')
      const left = await request(layers.index(BY_OWNER_BUILDER).count([owner, builder])) as number
      if (left === 0) tx.objectStore(VERDICTS).delete(verdictRowKey(owner, author, builder))
    }
    await finished
    for (const id of out) sizes.delete(id)
    chunkCacheRecord('evicted', out.length)
  }
}
