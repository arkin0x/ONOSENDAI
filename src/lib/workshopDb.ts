/**
 * workshopDb.ts: where the workshop's shards are kept, in IndexedDB.
 *
 * Why not localStorage any more: the workshop kept every shard as one JSON
 * array under one key, and localStorage holds about 5 MB per origin. A maze
 * kit is 191 pieces, some of them 93 KB, so a library of kit size no longer
 * fits, and once the list is over the cap EVERY later save fails, not only
 * the one that crossed it (arkinox, 2026-10-23: "Workshop storage is full").
 * IndexedDB's quota is a share of the disk.
 *
 * One record per shard, keyed by its id: a save writes only the shards that
 * changed. Each record holds the shard as a JSON string, so what is read back
 * is byte for byte what was written (migration verifies exactly that) and a
 * record that does not parse is one shard skipped, never the library. Since
 * workshop schema 3 the JSON holds colours as whole numbers 0..255 and the
 * record says so (`colours: 'bytes'`, lib/workshopColours.ts); a record
 * without it holds floats 0..1, as localStorage did and every build before.
 *
 *   shards         { id, seq, updatedAt, json, colours? }   seq keeps the list's order
 *   tombstones     { id, at }                     when a shard was deleted here
 *   meta           { key, value }                 'migrated': when, how many, and
 *                                                 a fingerprint of the localStorage
 *                                                 copy it came from; 'colours':
 *                                                 when the colours became bytes
 *   shardsSchema2  { id, seq, updatedAt, json }   every record exactly as it was
 *                                                 before its colours became bytes
 *                                                 (convertColours); written once,
 *                                                 never read by the app, kept until
 *                                                 a later schema removes it
 *
 * A tombstone is what lets a later merge from localStorage (lib comments at
 * mergeLocal) tell a shard deleted here from one this database never had.
 *
 * Nothing here knows about zustand; store/workshopStorage.ts owns when to
 * read and write. Nothing here ever deletes a record except commit(), which
 * deletes exactly the ids it is handed, and convertColours(), which empties
 * the backup store before filling it, only while no conversion has ever
 * landed (so it holds nothing the shards do not).
 */

import { getMeta, openDatabase, request, META_STORE } from './idb'
import { BYTES, bytesJson, coloursToBytes, parseStored, snapped, type StoredColours } from './workshopColours'

export const WORKSHOP_DB = 'onosendai:workshop'
/**
 * 2 (workshop schema 3) added the backup store. A tab of an older build holds
 * version 1, lets go when this one upgrades (store/workshopStorage.ts watch),
 * and can never open the database again: a bundle that would read colours as
 * floats cannot write them.
 */
export const DB_VERSION = 2
export const SHARDS_STORE = 'shards'
export const TOMBSTONES_STORE = 'tombstones'
/** Every shard as it was before its colours became bytes (convertColours). */
export const BACKUP_STORE = 'shardsSchema2'
export const MIGRATED_KEY = 'migrated'
/** Set in the transaction that turned the colours into bytes, and only when every shard read back the same. */
export const COLOURS_KEY = 'colours'

/** How long opening may take before the workshop decides without it. */
export const OPEN_TIMEOUT_MS = 8000

/** One shard as stored. */
export interface ShardRecord {
  id: string
  /** Position in the list: the order shards were made in, which is the order localStorage kept. */
  seq: number
  /** The shard's own updatedAt (0 when it has none), beside the JSON so a merge can compare without parsing. */
  updatedAt: number
  /** The shard as JSON: JSON.stringify of the model, its colours as `colours` says. */
  json: string
  /** 'bytes': the JSON's colours are whole numbers 0..255 (lib/workshopColours.ts). Absent: floats 0..1, as before schema 3. */
  colours?: StoredColours
}

export interface MigratedMeta {
  /**
   * Which database this is: random, written with the mark. A tab remembers
   * the one it loaded from, so a database cleared and marked again by
   * another tab is never taken for the one it read.
   */
  gen: string
  at: number
  count: number
  /** Length and FNV-1a of the localStorage list this database was last reconciled with. */
  lsLength: number
  lsHash: number
}

/** Readwrite transactions for shards ask for strict durability: committed means on disk, not in a cache. */
const STRICT = { durability: 'strict' } as IDBTransactionOptions
/**
 * Bulk import's writes (store/workshopStorage.ts bulkWrites): committed to
 * the database, which a closed tab keeps, without waiting for the disk to
 * sync on every transaction. On a busy Android tablet each strict commit
 * waited on its own disk sync, one shard at a time (arkinox, 2026-11-22).
 */
const RELAXED = { durability: 'relaxed' } as IDBTransactionOptions

export function openWorkshopDb(timeoutMs: number = OPEN_TIMEOUT_MS): Promise<IDBDatabase> {
  const opening = openDatabase(WORKSHOP_DB, DB_VERSION, [[SHARDS_STORE, 'id'], [TOMBSTONES_STORE, 'id'], [META_STORE, 'key'], [BACKUP_STORE, 'id']])
  // As the folders and the held items do: a blocked upgrade or a browser that
  // never answers must not hold the app, and a connection that arrives late
  // is closed so it does not block the next open.
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { timedOut = true; reject(new Error('IndexedDB did not open in time')) }, timeoutMs)
  })
  opening.then((db) => { if (timedOut) db.close() }, () => { /* the race reports it */ })
  return Promise.race([opening, timeout]).finally(() => clearTimeout(timer))
}

/** FNV-1a over UTF-16 code units: a fingerprint of the localStorage list, to notice it changed. Not a security hash. */
export function fingerprint(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export async function readMigrated(db: IDBDatabase): Promise<MigratedMeta | null> {
  const v = await getMeta(db, MIGRATED_KEY) as MigratedMeta | undefined
  return v && typeof v === 'object' && typeof v.at === 'number' ? v : null
}

/**
 * How many records one request of readAll brings back. Each page is a task on
 * the page's thread (its copy and its parse): at 40 the worst was 510 ms on
 * the owner's phone, with a library of a thousand shards (2026-12-05).
 */
export const READ_PAGE = 12

export interface ReadOptions {
  /** Records per request, and so per `onPage` call. */
  pageSize?: number
  /** How many records there are, known before the first page: the load shows it (workshopStorage loadingLine). */
  onTotal?: (count: number) => void
  /** False: the records are handed to `onPage` only and none are returned, so a big library is not held as text and as shards at once. */
  keep?: boolean
}

/**
 * Every record, in seq order (ties by id). A record without an id string or a
 * json string is left out here and counted.
 *
 * Read a page at a time, all in one transaction, so it is one snapshot as a
 * single getAll was, but each page is its own task: a library of a thousand
 * shards (tens of megabytes of JSON) no longer arrives as one long block on
 * the page's thread, and the page draws between pages. `onPage` sees each
 * page's well-formed records as it lands (workshopStorage parses them there),
 * in key order, before the sort. The count comes first, in the same
 * transaction, for the load's progress line.
 */
export async function readAll(db: IDBDatabase, onPage?: (records: ShardRecord[]) => void, opts: ReadOptions | number = {}): Promise<{ records: ShardRecord[]; malformed: number }> {
  const { pageSize = READ_PAGE, onTotal, keep = true } = typeof opts === 'number' ? { pageSize: opts } : opts
  const os = db.transaction(SHARDS_STORE, 'readonly').objectStore(SHARDS_STORE)
  const records: ShardRecord[] = []
  let malformed = 0
  let after: IDBValidKey | null = null
  if (onTotal) onTotal(await request(os.count()))
  for (;;) {
    // Asked inside the last answer, so the transaction is still active.
    const rows = await request(os.getAll(after === null ? null : IDBKeyRange.lowerBound(after, true), pageSize)) as unknown[]
    const page: ShardRecord[] = []
    for (const r of rows) {
      if (isRecord(r)) page.push(r)
      else malformed++
    }
    if (keep) records.push(...page)
    if (page.length) onPage?.(page)
    if (rows.length < pageSize) break
    // Every row has its key at `id` (the store's key path), well formed or not.
    after = (rows[rows.length - 1] as { id: IDBValidKey }).id
  }
  records.sort((a, b) => a.seq - b.seq || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return { records, malformed }
}

/** The records for these ids that exist and are well formed. */
export async function readSome(db: IDBDatabase, ids: readonly string[]): Promise<Map<string, ShardRecord>> {
  const os = db.transaction(SHARDS_STORE, 'readonly').objectStore(SHARDS_STORE)
  const out = new Map<string, ShardRecord>()
  await Promise.all(ids.map(async (id) => {
    const r = await request(os.get(id)) as unknown
    if (isRecord(r)) out.set(id, r)
  }))
  return out
}

function isRecord(r: unknown): r is ShardRecord {
  const x = r as ShardRecord | null
  return !!x && typeof x === 'object' && typeof x.id === 'string' && typeof x.json === 'string'
    && typeof x.seq === 'number' && Number.isFinite(x.seq) && typeof x.updatedAt === 'number'
}

/**
 * Write these records and delete these ids, in ONE transaction: all of it
 * lands or none of it does. Strict durability unless a bulk import asks for
 * relaxed (RELAXED). A delete leaves a tombstone; a put clears one.
 * Rejects with the transaction's error (QuotaExceededError when the disk
 * share is used up), never swallows it.
 */
export function commit(db: IDBDatabase, puts: readonly ShardRecord[], deletes: readonly string[], now: number = Date.now(), durability: 'strict' | 'relaxed' = 'strict'): Promise<void> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction
    try { tx = db.transaction([SHARDS_STORE, TOMBSTONES_STORE], 'readwrite', durability === 'strict' ? STRICT : RELAXED) } catch (e) { reject(e); return }
    const shards = tx.objectStore(SHARDS_STORE)
    const tombs = tx.objectStore(TOMBSTONES_STORE)
    try {
      for (const r of puts) { shards.put(r); tombs.delete(r.id) }
      for (const id of deletes) { shards.delete(id); tombs.put({ id, at: now }) }
    } catch (e) { try { tx.abort() } catch { /* already over */ } reject(e); return }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
  })
}

/** One shard as localStorage held it, ready to merge. */
export interface LocalEntry { id: string; updatedAt: number; json: string; index: number }

/**
 * The entries of the localStorage list worth carrying: everything with an id
 * string, each as the JSON it is. Where an id appears twice (no build should
 * write that, but the list is not ours to judge) the newer by updatedAt is
 * carried, the later on a tie; the other stays in the localStorage copy,
 * which is never touched. Null when the text is not a JSON array.
 */
export function localEntries(raw: string): LocalEntry[] | null {
  let list: unknown
  try { list = JSON.parse(raw) } catch { return null }
  if (!Array.isArray(list)) return null
  const byId = new Map<string, LocalEntry>()
  list.forEach((s: unknown, index) => {
    const x = s as { id?: unknown; updatedAt?: unknown } | null
    if (!x || typeof x !== 'object' || typeof x.id !== 'string') return
    const updatedAt = typeof x.updatedAt === 'number' && Number.isFinite(x.updatedAt) ? x.updatedAt : 0
    const had = byId.get(x.id)
    if (had && had.updatedAt > updatedAt) return
    byId.set(x.id, { id: x.id, updatedAt, json: JSON.stringify(s), index })
  })
  return [...byId.values()]
}

/**
 * Every row of a store, a page at a time, inside a transaction the caller
 * holds open: each next page is asked inside the last one's answer. `onStep`
 * hears each page land (the load's stall clock: a big library read in one
 * request said nothing for as long as it took).
 */
function pagedRows(os: IDBObjectStore, onStep: (() => void) | undefined, done: (rows: unknown[]) => void, pageSize = READ_PAGE): void {
  const rows: unknown[] = []
  const next = (after: IDBValidKey | null): void => {
    const req = os.getAll(after === null ? null : IDBKeyRange.lowerBound(after, true), pageSize)
    req.onsuccess = () => {
      const page = req.result as unknown[]
      for (const r of page) rows.push(r)
      onStep?.()
      if (page.length < pageSize) done(rows)
      else next((page[page.length - 1] as { id: IDBValidKey }).id)
    }
  }
  next(null)
}

/**
 * Carry localStorage's shards into the database, in ONE readwrite
 * transaction, and say what each id should now read back as.
 *
 * The rule, per id, is the newer by updatedAt. Before the move is marked
 * (`moved` false) a tie goes to localStorage, which is the library of record
 * until then; anything already here is a copy an earlier attempt left. Once
 * moved, the database is the library and a tie stays as it is: this is then
 * the rescue of a shard an older build, still open in another tab, wrote to
 * localStorage after the move. An entry no newer than this database's
 * tombstone for it was deleted here since, and is not brought back. Nothing
 * is ever deleted.
 *
 * Returns the JSON each carried id is expected to hold afterwards (the
 * winner, whichever side it was), and which ids were written.
 *
 * localStorage holds colours as floats; what is written here holds them as
 * bytes (lib/workshopColours.ts bytesJson), as every write since schema 3
 * does, and that is the JSON compared and expected.
 */
export function mergeLocal(db: IDBDatabase, entries: readonly LocalEntry[], moved: boolean, onStep?: () => void): Promise<{ expected: Map<string, string>; written: string[] }> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction
    try { tx = db.transaction([SHARDS_STORE, TOMBSTONES_STORE, META_STORE], 'readwrite', STRICT) } catch (e) { reject(e); return }
    const shards = tx.objectStore(SHARDS_STORE)
    const tombs = tx.objectStore(TOMBSTONES_STORE)
    const expected = new Map<string, string>()
    const written: string[] = []
    // Each write landing is a step too.
    const step = (): void => { onStep?.() }
    pagedRows(shards, onStep, (allShards) => {
      const allTombs = tombs.getAll()
      // Read inside this transaction: a tab that marked the move since this one
      // looked makes this a rescue, with the database as the library, so a
      // shard it deleted or edited meanwhile is not undone by this copy.
      const mark = tx.objectStore(META_STORE).get(MIGRATED_KEY)
      // Requests in one transaction answer in the order they were made: every read is in when the last answers.
      mark.onsuccess = () => {
        onStep?.()
        const marked = (mark.result as { value?: { at?: unknown } } | undefined)?.value
        const asMoved = moved || (!!marked && typeof marked.at === 'number')
        const have = new Map<string, ShardRecord>()
        // seq for a shard new to the database: after everything already here, in the localStorage order.
        let base = 0
        for (const r of allShards) if (isRecord(r)) { have.set(r.id, r); base = Math.max(base, r.seq + 1) }
        const deletedAt = new Map<string, number>()
        for (const t of allTombs.result as Array<{ id?: unknown; at?: unknown }>) {
          if (t && typeof t.id === 'string' && typeof t.at === 'number') deletedAt.set(t.id, t.at)
        }
        for (const e of entries) {
          const h = have.get(e.id)
          // Only an entry that is written is converted: a rescue checks a whole list most of which stays as it is.
          const stored = (): { json: string; colours?: StoredColours } => bytesJson(e.json)
          let s: { json: string; colours?: StoredColours }
          if (h) {
            if (e.updatedAt < h.updatedAt || (e.updatedAt === h.updatedAt && asMoved)) { expected.set(e.id, h.json); continue }
            s = stored()
            const takeLocal = e.updatedAt > h.updatedAt || s.json !== h.json
            if (!takeLocal) { expected.set(e.id, h.json); continue }
            shards.put({ id: e.id, seq: h.seq, updatedAt: e.updatedAt, ...s } satisfies ShardRecord).onsuccess = step
          } else {
            const at = deletedAt.get(e.id)
            // Deleted here after this version was written: the delete stands.
            if (asMoved && at !== undefined && e.updatedAt <= at) continue
            s = stored()
            shards.put({ id: e.id, seq: base + e.index, updatedAt: e.updatedAt, ...s } satisfies ShardRecord).onsuccess = step
            if (at !== undefined) tombs.delete(e.id)
          }
          written.push(e.id)
          expected.set(e.id, s.json)
        }
      }
    })
    tx.oncomplete = () => resolve({ expected, written })
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
  })
}

/**
 * Read every expected id back, in a readwrite transaction so nothing else can
 * write in between, and mark the move done only when every one is there and
 * holds exactly the expected JSON. 'already' when another tab marked it
 * first (the library is then this database, whatever this tab carried);
 * 'mismatch' with what differed when any id is missing or different, and
 * then nothing is marked.
 */
export function verifyAndMark(db: IDBDatabase, expected: ReadonlyMap<string, string>, meta: MigratedMeta, onStep?: () => void): Promise<{ result: 'marked' | 'already' } | { result: 'mismatch'; bad: string[] }> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction
    try { tx = db.transaction([SHARDS_STORE, META_STORE], 'readwrite', STRICT) } catch (e) { reject(e); return }
    const shards = tx.objectStore(SHARDS_STORE)
    const metas = tx.objectStore(META_STORE)
    let out: { result: 'marked' | 'already' } | { result: 'mismatch'; bad: string[] } = { result: 'mismatch', bad: [] }
    const mark = metas.get(MIGRATED_KEY)
    mark.onsuccess = () => {
      const had = mark.result as { value?: MigratedMeta } | undefined
      if (had?.value && typeof had.value.at === 'number') { out = { result: 'already' }; return }
      pagedRows(shards, onStep, (all) => {
        const got = new Map<string, string>()
        for (const r of all) if (isRecord(r)) got.set(r.id, r.json)
        const bad = [...expected].filter(([id, json]) => got.get(id) !== json).map(([id]) => id)
        if (bad.length) { out = { result: 'mismatch', bad }; return }
        metas.put({ key: MIGRATED_KEY, value: meta })
        out = { result: 'marked' }
      })
    }
    tx.oncomplete = () => resolve(out)
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB verify failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB verify aborted'))
  })
}

/** What COLOURS_KEY holds once the colours are bytes. */
export interface ColoursMeta {
  at: number
  /** Records in the library when it was converted. */
  count: number
  /** Of those, the ones turned into bytes here (the rest were bytes already, or did not parse and were left as they are). */
  converted: number
  /** Records left exactly as they were because their JSON does not parse, or they are not records at all. */
  asIs: number
}

export async function readColoursMark(db: IDBDatabase): Promise<ColoursMeta | null> {
  const v = await getMeta(db, COLOURS_KEY) as ColoursMeta | undefined
  return v && typeof v === 'object' && typeof v.at === 'number' ? v : null
}

export type ColoursResult =
  | { result: 'done'; meta: ColoursMeta }
  | { result: 'already' }
  | { result: 'mismatch'; bad: string[] }

/** Field by field, a record's own fields other than its JSON and its form: these must come through the conversion untouched. */
function sameOutside(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  keys.delete('json')
  keys.delete('colours')
  for (const k of keys) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return false
  return true
}

/**
 * Workshop schema 3: the library's colours as whole numbers (owner ruling
 * 2026-12-02, lib/workshopColours.ts), in ONE readwrite transaction over the
 * shards, the backup store and meta, so nothing else writes in between and
 * either all of it lands or none of it does:
 *
 *   1. COLOURS_KEY already there (another tab, an earlier load): nothing.
 *   2. Every record, exactly as it is, into BACKUP_STORE. Then each record in
 *      floats is written in bytes; one in bytes already, or whose JSON does not
 *      parse, is left as it is.
 *   3. Every record read back, each against its copy in the backup: the same
 *      ids, the same seq and updatedAt and every other field; the colours equal
 *      to the original's after round(x * 255) / 255 (snapped, worked out apart
 *      from the conversion); everything else in the shard identical. A record
 *      left as it is must be identical whole.
 *   4. All of them pass: COLOURS_KEY is put, and the transaction commits. Any
 *      one fails: the transaction is aborted, so the shards, the backup and
 *      meta are exactly as they were, and the ids that failed are returned.
 *
 * A tab closed or a page reloaded at any point before the commit leaves the
 * database as it was (an uncommitted transaction never lands), and the next
 * load runs this again from the start. Rejects with the transaction's error
 * (QuotaExceededError when the backup does not fit), the database untouched.
 *
 * Read a page at a time inside the transaction, each next page asked inside
 * the last one's answer, so a library of tens of megabytes is never held at
 * once. `onStep(done, total)` hears each page: the first pass counts 0..total,
 * the check total..2 * total.
 */
export function convertColours(db: IDBDatabase, onStep?: (done: number, total: number) => void, pageSize = READ_PAGE, now: number = Date.now()): Promise<ColoursResult> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction
    try { tx = db.transaction([SHARDS_STORE, BACKUP_STORE, META_STORE], 'readwrite', STRICT) } catch (e) { reject(e); return }
    const shards = tx.objectStore(SHARDS_STORE)
    const backup = tx.objectStore(BACKUP_STORE)
    const metas = tx.objectStore(META_STORE)
    let out: ColoursResult | null = null
    let total = 0
    let done = 0
    let converted = 0
    let asIs = 0
    const bad: string[] = []
    const keyOf = (r: unknown): IDBValidKey => (r as { id: IDBValidKey }).id
    const after = (k: IDBValidKey | null): IDBKeyRange | null => (k === null ? null : IDBKeyRange.lowerBound(k, true))
    const fail = (e: unknown): void => { if (!out) reject(e); try { tx.abort() } catch { /* already over */ } }

    // 2: back up and convert, a page at a time.
    const convertFrom = (k: IDBValidKey | null): void => {
      const req = shards.getAll(after(k), pageSize)
      req.onsuccess = () => {
        try {
          const rows = req.result as unknown[]
          for (const r of rows) {
            backup.put(r)
            // Bytes already: nothing to do. Not a record, or a form this build does not know: left exactly as it is.
            if (isRecord(r) && r.colours === BYTES) continue
            if (!isRecord(r) || r.colours !== undefined) { asIs++; continue }
            let raw: unknown
            try { raw = JSON.parse(r.json) } catch { asIs++; continue }
            shards.put({ ...r, json: JSON.stringify(coloursToBytes(raw)), colours: BYTES } satisfies ShardRecord)
            converted++
          }
          done += rows.length
          onStep?.(done, total * 2)
          if (rows.length === pageSize) convertFrom(keyOf(rows[rows.length - 1]))
          else checkFrom(null)
        } catch (e) { fail(e) }
      }
    }

    // 3: read every record back beside its backup, a page of each at a time (the same keys, so the same pages).
    const checkFrom = (k: IDBValidKey | null): void => {
      const nowReq = shards.getAll(after(k), pageSize)
      const wasReq = backup.getAll(after(k), pageSize)
      wasReq.onsuccess = () => {
        try {
          const nowRows = nowReq.result as unknown[]
          const wasRows = wasReq.result as unknown[]
          const n = Math.max(nowRows.length, wasRows.length)
          for (let i = 0; i < n; i++) {
            const a = nowRows[i] as Record<string, unknown> | undefined
            const b = wasRows[i] as Record<string, unknown> | undefined
            const id = String((a ?? b)?.id)
            if (!a || !b || a.id !== b.id) { bad.push(id); continue }
            if (!sameRecordAfter(a, b)) bad.push(id)
          }
          done += nowRows.length
          onStep?.(Math.min(done, total * 2), total * 2)
          if (nowRows.length === pageSize || wasRows.length === pageSize) { checkFrom(keyOf((nowRows.length ? nowRows : wasRows)[(nowRows.length ? nowRows : wasRows).length - 1])); return }
          // 4: the switch, or nothing at all.
          if (bad.length) { out = { result: 'mismatch', bad }; tx.abort(); return }
          const meta: ColoursMeta = { at: now, count: total, converted, asIs }
          metas.put({ key: COLOURS_KEY, value: meta })
          out = { result: 'done', meta }
        } catch (e) { fail(e) }
      }
    }

    // 1: already done?
    const mark = metas.get(COLOURS_KEY)
    mark.onsuccess = () => {
      const had = (mark.result as { value?: ColoursMeta } | undefined)?.value
      if (had && typeof had.at === 'number') { out = { result: 'already' }; return }
      // Nothing in the backup can be worth keeping without the mark: no conversion ever landed, so the shards are the originals.
      backup.clear()
      const count = shards.count()
      count.onsuccess = () => {
        try {
          total = count.result
          onStep?.(0, total * 2)
          convertFrom(null)
        } catch (e) { fail(e) }
      }
    }
    tx.oncomplete = () => (out ? resolve(out) : reject(new Error('the colour conversion ended without an answer')))
    // A failed request aborts the transaction (QuotaExceededError among them): onabort answers.
    tx.onabort = () => (out?.result === 'mismatch' ? resolve(out) : reject(tx.error ?? new Error('the colour conversion was aborted')))
  })
}

/**
 * Whether record `a` (read back) is record `b` (its backup) after the
 * conversion. Never through the converter itself: the colours are compared
 * with `snapped`, worked out on its own.
 */
function sameRecordAfter(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  if (!isRecord(b) || b.colours !== undefined) return JSON.stringify(a) === JSON.stringify(b)
  let was: unknown
  try { was = JSON.parse(b.json) } catch { return JSON.stringify(a) === JSON.stringify(b) }
  if (!isRecord(a) || a.colours !== BYTES || !sameOutside(a as unknown as Record<string, unknown>, b as unknown as Record<string, unknown>)) return false
  let got: unknown
  try { got = parseStored(a.json, a.colours) } catch { return false }
  return JSON.stringify(got) === JSON.stringify(snapped(was))
}

/** A fresh generation id for a mark. */
export function newGen(): string {
  try { return crypto.randomUUID() } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}` }
}

/**
 * A tab putting its whole library back into a database that is not the one
 * it loaded from (cleared under it, and maybe marked again by another tab
 * from the backup since): in ONE transaction, every shard it holds, each one
 * kept only where it is at least as new as what the database has, its own
 * deletes, and the mark when the database has none. The mark never lands
 * without the shards. `mark` must carry a FRESH generation: another tab that
 * read the cleared database must not take this one for it. Resolves with the
 * generation the database carries now, and the ids it kept because its copy
 * was newer than this tab's.
 */
export function restoreInto(db: IDBDatabase, records: readonly ShardRecord[], deletes: readonly string[], mark: MigratedMeta): Promise<{ gen: string; newer: string[] }> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction
    try { tx = db.transaction([SHARDS_STORE, TOMBSTONES_STORE, META_STORE], 'readwrite', STRICT) } catch (e) { reject(e); return }
    const shards = tx.objectStore(SHARDS_STORE)
    const tombs = tx.objectStore(TOMBSTONES_STORE)
    const metas = tx.objectStore(META_STORE)
    let gen = mark.gen
    const newer: string[] = []
    const all = shards.getAll()
    const had = metas.get(MIGRATED_KEY)
    had.onsuccess = () => {
      const have = new Map<string, ShardRecord>()
      for (const r of all.result as unknown[]) if (isRecord(r)) have.set(r.id, r)
      for (const r of records) {
        const h = have.get(r.id)
        if (h && h.updatedAt > r.updatedAt) { newer.push(r.id); continue }
        // Its place stays where the database has it.
        shards.put(h ? { ...r, seq: h.seq } : r)
        tombs.delete(r.id)
      }
      const now = Date.now()
      for (const id of deletes) { shards.delete(id); tombs.put({ id, at: now }) }
      const v = (had.result as { value?: MigratedMeta } | undefined)?.value
      if (v && typeof v.at === 'number' && typeof v.gen === 'string') gen = v.gen
      else metas.put({ key: MIGRATED_KEY, value: mark })
    }
    tx.oncomplete = () => resolve({ gen, newer })
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
  })
}

/** Record that the database now agrees with this localStorage text (after a rescue). */
export function noteReconciled(db: IDBDatabase, meta: MigratedMeta): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readwrite')
    tx.objectStore(META_STORE).put({ key: MIGRATED_KEY, value: meta })
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
  })
}

/**
 * Whether this browser has a workshop database at all, without opening it:
 * for when opening fails, to tell a library that moved (so localStorage is
 * only the backup now) from one that never did. Null when the browser cannot
 * say (no indexedDB.databases(), or it does not answer in time).
 */
export async function databaseExists(timeoutMs = 2000): Promise<boolean | null> {
  try {
    if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') return null
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs) })
    const list = await Promise.race([indexedDB.databases(), late]).finally(() => clearTimeout(timer))
    return list === null ? null : list.some((d) => d.name === WORKSHOP_DB)
  } catch { return null }
}
