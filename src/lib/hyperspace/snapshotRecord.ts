/**
 * snapshotRecord.ts: how the stop index's snapshot is stored, shared by
 * snapshotStore and its worker. Apart from snapshotStore, because a worker that
 * imported the module that makes it would be a circular worker import.
 *
 * One record per column, in one transaction. Chromium refuses a put past
 * MAX_PUT_BYTES, and at 137 bytes a row the whole snapshot stopped fitting in one
 * record at about 972,000 rows, which the line has now passed: the write failed,
 * quietly, and every boot rebuilt the index from the header blobs. A column is a
 * quarter of that at most, so this holds to about 4 million rows.
 *
 * A record from before this, whole under SNAPSHOT_KEY, is still read.
 */

import { countingTasks, idbLabel, timeRestOfTask } from '../taskStats'
import { META_STORE } from '../idb'
import type { IndexSnapshot } from './compactIndex'

/** The meta record holding the snapshot, or now its header. */
export const SNAPSHOT_KEY = 'indexSnapshot'

/** What Chromium allows in one put (its own error: "max=133169152 bytes"). */
export const MAX_PUT_BYTES = 133_169_152

/** The columns that are stored apart, each under SNAPSHOT_KEY:name. */
export const SNAPSHOT_COLUMNS = ['keys', 'coords', 'merkles', 'hashes', 'kinds', 'heights', 'perm'] as const

/** What is stored: the snapshot, and the heights it had covered. */
export interface SnapshotRecord {
  snapshot: IndexSnapshot
  coveredAtSnapshot: Array<[number, number]>
}

/**
 * To the worker: `open` first. Nothing with buffers goes until it says it is
 * ready, because a transferred buffer is gone from here: a worker that failed
 * to load, or could not open the database, must leave them for this thread.
 */
export type SnapshotRequest = { op: 'open' } | { op: 'put'; record: SnapshotRecord } | { op: 'get' }
/** `error` says why, so a write that fails is not silent. */
export type SnapshotReply = { ok: boolean; ready?: boolean; record?: unknown; error?: string }

/** An error as one line: what a console needs to say why a write failed. */
export function errorLine(e: unknown): string {
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e)
}

/** Every buffer in a stored record, to hand over rather than copy. Anything else is left for the validator to refuse. */
export function buffersOfRecord(record: unknown): ArrayBuffer[] {
  const s = (record as { snapshot?: Record<string, unknown> } | null | undefined)?.snapshot
  if (!s || typeof s !== 'object') return []
  return Object.values(s).filter((v): v is ArrayBuffer => v instanceof ArrayBuffer)
}

const columnKey = (name: string): string => `${SNAPSHOT_KEY}:${name}`

/** Store the record, whole or not at all: one transaction, so a crash cannot leave columns of two snapshots. */
export function writeSnapshotRecord(database: IDBDatabase, record: SnapshotRecord): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(META_STORE, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('snapshot write aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('snapshot write failed'))
    const os = tx.objectStore(META_STORE)
    const { snapshot, coveredAtSnapshot } = record
    // A put that throws (a column that cannot be cloned) would leave the
    // transaction to commit those before it, over another snapshot's rows and
    // under its header: a wrong stop that passes every check. So abort.
    try {
      for (const name of SNAPSHOT_COLUMNS) os.put({ key: columnKey(name), value: snapshot[name] })
      os.put({ key: SNAPSHOT_KEY, value: { split: 1, version: snapshot.version, count: snapshot.count, maxHeight: snapshot.maxHeight, coveredAtSnapshot } })
    } catch (e) {
      try { tx.abort() } catch { /* already over */ }
      reject(e)
    }
  })
}

function got(os: IDBObjectStore, key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const q = os.get(key)
    q.onsuccess = () => {
      // The biggest read in the app (the stop columns), told apart in a
      // diagnostics capture (lib/taskStats.ts). Usually read in a worker,
      // where nothing is counted: this counts the main-thread fallback.
      if (countingTasks()) timeRestOfTask(`${idbLabel(q)}.snapshot`)
      resolve((q.result as { value?: unknown } | undefined)?.value)
    }
    q.onerror = () => reject(q.error)
  })
}

/** The record as stored, whichever way: the old whole one comes back as it was, and adoptSnapshot judges either. */
export async function readSnapshotRecord(database: IDBDatabase): Promise<unknown> {
  const os = database.transaction(META_STORE, 'readonly').objectStore(META_STORE)
  // Asked together, in one transaction, so all of them are one snapshot's.
  const [head, ...columns] = await Promise.all([got(os, SNAPSHOT_KEY), ...SNAPSHOT_COLUMNS.map((name) => got(os, columnKey(name)))])
  const h = head as { split?: number; version?: unknown; count?: unknown; maxHeight?: unknown; coveredAtSnapshot?: unknown } | undefined
  if (h?.split !== 1) return head
  const snapshot: Record<string, unknown> = { version: h.version, count: h.count, maxHeight: h.maxHeight }
  SNAPSHOT_COLUMNS.forEach((name, i) => { snapshot[name] = columns[i] })
  return { snapshot, coveredAtSnapshot: h.coveredAtSnapshot }
}

function counted(os: IDBObjectStore, key: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const q = os.count(key)
    q.onsuccess = () => resolve(q.result)
    q.onerror = () => reject(q.error)
  })
}

/**
 * Whether the stored snapshot is the one just written: its header names the same
 * version, rows and top height, and every column is there. Cheap: the header is a
 * few bytes and the columns are counted, not read. The columns went in the header's
 * transaction, so a header that matches cannot sit over another snapshot's rows.
 * This is what lets the raw header files go (lineStore).
 */
export async function verifySnapshotRecord(database: IDBDatabase, expect: { version: number; count: number; maxHeight: number }): Promise<boolean> {
  const os = database.transaction(META_STORE, 'readonly').objectStore(META_STORE)
  const [head, ...present] = await Promise.all([got(os, SNAPSHOT_KEY), ...SNAPSHOT_COLUMNS.map((name) => counted(os, columnKey(name)))])
  const h = head as { split?: unknown; version?: unknown; count?: unknown; maxHeight?: unknown } | undefined
  if (h?.split !== 1 || h.version !== expect.version || h.count !== expect.count || h.maxHeight !== expect.maxHeight) return false
  return present.every((n) => n === 1)
}

/** Remove the snapshot, header and columns, in one transaction: a preview host keeps none, and one a boot refused is only weight. */
export function deleteSnapshotRecord(database: IDBDatabase): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(META_STORE, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('snapshot delete aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('snapshot delete failed'))
    const os = tx.objectStore(META_STORE)
    os.delete(SNAPSHOT_KEY)
    for (const name of SNAPSHOT_COLUMNS) os.delete(columnKey(name))
  })
}
