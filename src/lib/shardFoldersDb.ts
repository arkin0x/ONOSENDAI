/**
 * shardFoldersDb.ts: where the shard folder trees are kept, in IndexedDB.
 *
 * One database, one store: { owner, tree }, the whole tree of
 * lib/shardFolders.ts. The tree is the device's (DEVICE_OWNER), the same for
 * every identity, as the workshop library is (owner ruling, 2026-11-19):
 * the folders, the filings, the folds and when each shard was last deployed,
 * which only sorts the lists. Builds before that kept one row per identity,
 * under its pubkey; those rows are merged into the device's row the first
 * time it is read or written (mergeTrees, in the same transaction), and are
 * left as they were, never deleted. A tree is small (names and ids, a few hundred
 * at most), so it is read and written whole. A change is never a tree written
 * over another: commit() reads the row, applies the ops and puts it back in
 * one readwrite transaction, and IndexedDB runs readwrite transactions on a
 * store one at a time, across tabs too, so a change from another tab is the
 * tree this one lands on. The same promise wrapper as the held items
 * (lib/idb.ts); nothing here knows about zustand.
 *
 * The same transaction guards the tree (lib/shardFolders.ts guardOp): an op
 * that would take away any folder, or more than a few filings, is refused
 * unless the user asked for it, and the tree as it was before a drop the user
 * asked for, before the first write of a merged row and before a rebuild is
 * kept in a second store, `backups`, the last BACKUPS_KEPT of them (owner,
 * 2026-12-05: every folder gone on his laptop, 1000+ shards at the top). The
 * backups are never trees of their own: the merge and peekTree read only the
 * trees store, so a backup can never come back as an identity's old row.
 */

import { openDatabase, request } from './idb'
import { guardOp, mergeTrees, normalizeTree, type BackupReason, type FolderOp, type FolderTree } from './shardFolders'

/**
 * Named for the format, not the app: snocrash keeps its folders in a database
 * of this same name, schema and row shape (its src/lib/shardFoldersDb.ts).
 * IndexedDB is per origin, so the two apps never share one; the shape is the
 * same so a later sync, or a module both import, moves a tree between them
 * with nothing to translate. Settle the name before folders ship: renaming it
 * after would leave every tree behind.
 *
 * One difference: here the tree also carries `used` (when each shard was last
 * deployed, lib/shardFolders.ts), which snocrash does not have, since it never
 * places a shard in cyberspace. Its reader drops the field and its IndexedDB
 * writer keeps what it does not read, so a stored tree it writes keeps it.
 *
 * Version 2 (2026-12-05) adds the backups store, this app's own; the upgrade
 * only adds it, and the trees store and its rows are left exactly as they were.
 */
export const SHARD_FOLDERS_DB = 'sno:shard-folders'
export const DB_VERSION = 2
export const TREES_STORE = 'trees'
/** Earlier trees, kept before a drop: { id, at, reason, tree, sources? }. Never read as a tree of its own. */
export const BACKUPS_STORE = 'backups'
/** How many backups are kept; the oldest goes first. */
export const BACKUPS_KEPT = 5

/** How long opening may take before the store says the folders could not be read (and tries again later). */
export const OPEN_TIMEOUT_MS = 8000

export function openShardFoldersDb(timeoutMs: number = OPEN_TIMEOUT_MS): Promise<IDBDatabase> {
  const opening = openDatabase(SHARD_FOLDERS_DB, DB_VERSION, [[TREES_STORE, 'owner'], [BACKUPS_STORE, 'id']])
  // As the held items do: a blocked upgrade or a browser that never answers
  // must not hold the app, and a connection that arrives late is closed so it
  // does not block the next open.
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { timedOut = true; reject(new Error('IndexedDB did not open in time')) }, timeoutMs)
  })
  opening.then((db) => { if (timedOut) db.close() }, () => { /* the race reports it */ })
  return Promise.race([opening, timeout]).finally(() => clearTimeout(timer))
}

/**
 * The row of the device's one tree. Not a pubkey (those are 64 hex), so it
 * can never be an identity's old row.
 */
export const DEVICE_OWNER = 'device'

interface Row { owner?: unknown; tree?: unknown; mergedFrom?: unknown }

/** One kept backup: the tree as it was, when, and why; for the first merge, the old rows it was made from too. */
export interface Backup { id: string; at: number; reason: BackupReason; tree: FolderTree; sources?: Record<string, unknown> }

/** Ids that sort by time, so the oldest is the first key. */
let backupSeq = 0
function backupId(at: number): string {
  backupSeq = (backupSeq + 1) % 1e6
  return `${String(at).padStart(15, '0')}-${String(backupSeq).padStart(6, '0')}`
}

/** Keep `tree` as a backup in this transaction, and let the oldest go past BACKUPS_KEPT. */
function keepBackup(store: IDBObjectStore, reason: BackupReason, tree: FolderTree, sources?: Record<string, unknown>): void {
  const at = Date.now()
  store.put({ id: backupId(at), at, reason, tree, ...(sources ? { sources } : {}) })
  const keys = store.getAllKeys()
  keys.onsuccess = () => {
    const all = (keys.result as IDBValidKey[]).map(String).sort()
    for (const k of all.slice(0, Math.max(0, all.length - BACKUPS_KEPT))) store.delete(k)
  }
}

/**
 * The device's tree after `ops`, in one readwrite transaction. When the
 * device's row does not exist yet it is made first from every identity's
 * old row (mergeTrees) and written even with no ops, so the merge runs once;
 * the old rows are only read, and the merged tree is kept as a backup before
 * that first write. Otherwise it is written only when an op changed it.
 * Each op goes through guardOp: one refused is left out (the others still
 * land), and a confirmed drop keeps the tree before it as a backup.
 */
function inTransaction(db: IDBDatabase, ops: readonly FolderOp[]): Promise<FolderTree> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([TREES_STORE, BACKUPS_STORE], 'readwrite')
    const os = tx.objectStore(TREES_STORE)
    const backups = tx.objectStore(BACKUPS_STORE)
    let next: FolderTree | null = null
    const write = (row: Row, tree: FolderTree, made: boolean): void => {
      let t = tree
      let backedUp = false
      for (const op of ops) {
        const step = guardOp(t, op)
        if (step.refused) { console.warn(`[folders] refused a change that would drop folders or filings unasked (${op.op})`); continue }
        // One backup for the ops of a transaction: the tree before the first drop in it.
        if (step.backup && !backedUp) { keepBackup(backups, step.backup, t); backedUp = true }
        t = step.tree
      }
      next = t
      if (!made && next === tree) return
      // Whatever a later build keeps beside the tree is kept as it was.
      const keptTree = row.tree && typeof row.tree === 'object' ? row.tree : {}
      os.put({ ...row, owner: DEVICE_OWNER, tree: { ...keptTree, ...next } })
    }
    const got = os.get(DEVICE_OWNER)
    got.onsuccess = () => {
      const row = got.result as Row | undefined
      if (row) { write(row, normalizeTree(row.tree), false); return }
      const all = os.getAll()
      all.onsuccess = () => {
        const old = (all.result as Row[]).filter((r) => r && typeof r.owner === 'string' && r.owner !== DEVICE_OWNER)
        const merged = mergeTrees(old.map((r) => normalizeTree(r.tree)))
        // The tree every reader saw before this write (peekTree's merge), and what it came from.
        if (old.length > 0) keepBackup(backups, 'merge', merged, Object.fromEntries(old.map((r) => [r.owner as string, r.tree])))
        write({ owner: DEVICE_OWNER, mergedFrom: old.map((r) => r.owner) }, merged, true)
      }
    }
    tx.oncomplete = () => resolve(next ?? normalizeTree(null))
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
  })
}

/**
 * The device's tree; on the first read, made from the trees each identity
 * kept before (and written). When the device's row is there, as on every read
 * after the first, it is read in a readonly transaction on the trees store
 * alone, so a read never waits for, nor holds up, a write (review of #1151).
 */
export async function readTree(db: IDBDatabase): Promise<FolderTree> {
  const row = await request(db.transaction(TREES_STORE, 'readonly').objectStore(TREES_STORE).get(DEVICE_OWNER)) as Row | undefined
  if (row) return normalizeTree(row.tree)
  return inTransaction(db, [])
}

/** Apply ops to the device's stored tree in one transaction; resolves with the tree as committed. */
export function commitOps(db: IDBDatabase, ops: readonly FolderOp[]): Promise<FolderTree> {
  return inTransaction(db, ops)
}

/**
 * The device's tree, read only: its row, or the merge of the identities'
 * rows when it has none yet, with nothing written. For when readTree failed
 * (a full disk refuses the first write that keeps the merge): the folders are
 * still shown, for the session, rather than none (review of #822).
 */
export async function peekTree(db: IDBDatabase): Promise<FolderTree> {
  const rows = await request(db.transaction(TREES_STORE, 'readonly').objectStore(TREES_STORE).getAll()) as Row[]
  const device = rows.find((r) => r?.owner === DEVICE_OWNER)
  if (device) return normalizeTree(device.tree)
  return mergeTrees(rows.filter((r) => r && typeof r.owner === 'string').map((r) => normalizeTree(r.tree)))
}

/** The backups kept, oldest first; for diagnosis, recovery and tests. */
export async function readBackups(db: IDBDatabase): Promise<Backup[]> {
  const rows = await request(db.transaction(BACKUPS_STORE, 'readonly').objectStore(BACKUPS_STORE).getAll()) as Backup[]
  return rows.map((b) => ({ ...b, tree: normalizeTree(b.tree) }))
}

/**
 * peekTree through a connection of its own, opened for it and closed after:
 * for when a read on the open connection did not answer, so the peek never
 * queues behind that read. The whole of it, open and read, answers within
 * `timeoutMs` or fails; its connection is closed then too, or as soon as it
 * arrives when it arrives late, and it steps aside for a newer build's
 * upgrade, so a peek never leaves a connection open to block one.
 */
export function peekStored(timeoutMs: number = OPEN_TIMEOUT_MS): Promise<FolderTree> {
  let late = false
  let conn: IDBDatabase | null = null
  const work = (async (): Promise<FolderTree> => {
    const db = await openShardFoldersDb(timeoutMs)
    if (late) { db.close(); throw new Error('The peek did not answer in time') }
    conn = db
    db.onversionchange = () => db.close()
    try { return await peekTree(db) } finally { db.close(); conn = null }
  })()
  return new Promise<FolderTree>((resolve, reject) => {
    const timer = setTimeout(() => {
      late = true
      conn?.close()
      reject(new Error(`Peeking at the folders did not answer in ${timeoutMs} ms`))
    }, timeoutMs)
    work.then((tree) => { clearTimeout(timer); resolve(tree) }, (err: unknown) => { clearTimeout(timer); reject(err) })
  })
}

/** One identity's tree as a build before 2026-11-19 kept it; for tests and diagnosis. */
export async function readIdentityTree(db: IDBDatabase, owner: string): Promise<FolderTree> {
  const row = await request(db.transaction(TREES_STORE, 'readonly').objectStore(TREES_STORE).get(owner)) as Row | undefined
  return normalizeTree(row?.tree)
}
