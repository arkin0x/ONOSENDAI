/**
 * hiddenStorage.ts: where the record of what each identity hid is kept, and the
 * one place that decides it. Door secrets go through here too (doorSecrets.ts).
 *
 * Reads are synchronous, from memory, as they always were. hydrateHidden() runs
 * before the first draw (main.tsx), as the workshop's does.
 *
 *   indexeddb  lib/hiddenDb.ts, one record per row. A save writes only what changed.
 *   local      IndexedDB is missing, or failed a small probe (private mode), or the
 *              copy did not read back. The old list stays as it is, and each list
 *              keeps only what differs from it, under its own key.
 *
 * THE MOVE. The old list is onosendai:deployments, one list shared by every
 * identity, and onosendai:door-secrets. They are FROZEN: this build never writes
 * or deletes them. On every load, what they hold that the database does not is
 * added by id, in one transaction, and read back before the database is used: rows
 * and door secrets must be the same, a closed door must be there. Until then they are
 * marked, and a load that finds the mark adds and reads them back again
 * (lib/hiddenDb.ts). That one step is the first
 * move, its resume after a crash, the same move from a second tab, and the merge of
 * what a stale tab of an older build wrote since. A row here that has been compared
 * is never overwritten, and tombstones keep off what was taken off here.
 *
 * TABS. Writes are per row, so nothing overwrites a whole list. After each commit a
 * BroadcastChannel names what changed and other tabs read those records back.
 */

import type { MyDeployment } from './useShards'
import { kvGet, kvKeys, kvRemove, kvSet } from '../lib/kvStore'
import { changedFields, noteEdit, noteGone, SHUT_KEY, WHOLE, type ShutLog } from '../lib/shutLog'
import { addMissing, commit, confirm, HIDDEN_DB, openHiddenDb, playShut, probe, readClosed, readEverything, readSome, rowId, type Change, type ClosedRecord, type RowRecord, type SecretRecord } from '../lib/hiddenDb'

export const BARE_KEY = 'onosendai:deployments'
const DELETED_KEY = 'onosendai:deployments-deleted'
export const SECRETS_KEY = 'onosendai:door-secrets'
export const ONLY_SAID_KEY = 'onosendai:door-secrets-only-said'
/**
 * The doors closed with CLOSE, in localStorage: the store in local mode, and a copy
 * otherwise (store/closedDoors.ts), so a session that falls back to local mode still
 * finds them closed. Added to the database on every load, never over a record there.
 */
export const CLOSED_KEY = 'onosendai:doors-closed'
/** Rows whose record does not prove who placed them, or that cannot be shown: kept, listed for nobody. */
export const UNCLAIMED = 'unclaimed'
const UNCLAIMED_KEY = 'onosendai:deployments-unclaimed'
const CHANNEL = 'onosendai:hidden'

export type HiddenStorage = 'pending' | 'indexeddb' | 'local'

/**
 * Why a save did not reach disk, as the toast tells it (store/useShards.ts saveMine).
 * The toast used to say "no room left" for every failure, and the owner saw it on a
 * phone using 327 MB of a 2 GB quota (2026-11-22). Only a real QuotaExceededError is
 * `full` now:
 *   full      the browser refused for lack of space (QuotaExceededError)
 *   fallback  this session runs on localStorage, because the database did not
 *             open when the page loaded, and localStorage is full while the
 *             storage estimate shows the device has room: a reload fixes it
 *   slow      the database did not answer in time, and the write never landed
 *   refused   any other refusal: a connection the browser closed, an aborted
 *             write, an error inside the browser's store
 */
export type SaveTrouble = 'full' | 'fallback' | 'slow' | 'refused'
/**
 * What a save came to. `late`: a write that ran out of time is still running, and
 * this says how it ended: null once it lands (nothing to tell anyone), or why not.
 */
export interface SaveResult { ok: boolean; trouble?: SaveTrouble; late?: Promise<SaveTrouble | null> }
const SAVED: SaveResult = { ok: true }
export const localKey = (bucket: string): string => (bucket === UNCLAIMED ? UNCLAIMED_KEY : `${BARE_KEY}:${bucket}`)
const goneKey = (bucket: string): string => `onosendai:deployments-gone:${bucket}`
/** The same with a log (lib/shutLog.ts), which says by its own rules what goes from the database: this only keeps them off the list of a session without it. */
const offKey = (bucket: string): string => `onosendai:deployments-off:${bucket}`

/** A sealed object counts as placed by its signer: a ruling, not a proof (hidden.ts fromReference allows another's). A LIVE LINK proves nothing. */
function isSealedRef(d: MyDeployment): boolean {
  return d.inner?.kind === 33331 && !!d.inner.tags?.some((t) => t[0] === 'encrypted') && d.eventId === d.inner.id
}

/** Who placed a row, as far as its record says: a whole inner event, or a sealed object. */
export function provenOwner(d: MyDeployment | null | undefined): string | null {
  const pubkey = d?.eventId && (!d.ref || isSealedRef(d)) ? d.inner?.pubkey : null
  return pubkey && /^[0-9a-f]{64}$/.test(pubkey) ? pubkey : null
}

/** What a list shows. */
export function isListed(d: MyDeployment | null | undefined): d is MyDeployment {
  return !!d && !!d.eventId && !!d.inner && !!(d.shard || d.text || d.key || d.chest || d.audio || d.blueprint)
}

export const rowKey = (d: MyDeployment | null | undefined): string => d?.eventId ?? JSON.stringify(d)

/**
 * A stored row: its place, its row, and a signature of the JSON it is stored
 * as (sigOf), not the JSON. Kept, the JSON was a second copy of every row in
 * memory, shard model, inner event and all, often larger than the row itself:
 * in a seeded copy of arkinox's spot, 25 MB for 120 hides, held for the life
 * of the page (2026-11-18). The JSON is made when a row is written, and let go.
 */
interface Entry { key: string; seq: number; sig: string; row: MyDeployment | null; times?: Record<string, number> }

/**
 * What a row's JSON is, in a few dozen characters: its length and two
 * independent 32-bit hashes of it. Two rows that differ and still match on
 * all three would need a 1 in 2^64 accident, so a save that compares these
 * writes every row that changed and none that did not.
 */
export function sigOf(json: string): string {
  let a = 0x811c9dc5
  let b = 0x9747b28c
  for (let i = 0; i < json.length; i++) {
    const c = json.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b ^ c, 0x5bd1e995)
    b ^= b >>> 15
  }
  return `${json.length}:${(a >>> 0).toString(36)}:${(b >>> 0).toString(36)}`
}

let mode: HiddenStorage = 'local'
let buckets: Map<string, Map<string, Entry>> | null = null
let secrets: Record<string, Record<string, SecretRecord>> = {}
let closed: Record<string, Record<string, ClosedRecord>> = {}
/** Bumped on every change heard or decided, for a component that reads synchronously (useSyncExternalStore). */
let version = 0
let dirty = new Map<string, Change>()
let chain: Promise<SaveResult> = Promise.resolve(SAVED)
let db: IDBDatabase | null = null
let channel: BroadcastChannel | null = null
let ready: Promise<HiddenStorage> | null = null
/** The look at the database took too long, and this session went on without it. */
let expired = false
const DECIDE_TIMEOUT_MS = 15_000
const COMMIT_TIMEOUT_MS = 10_000
/** How long a write that ran out of time is still watched for: one that lands in this time was only slow. */
const LATE_COMMIT_MS = 60_000
/** Waits before a failed write is tried again by itself, without waiting for the next save. */
const RETRY_AFTER_MS = [3_000, 15_000, 60_000]
let timing = { commitMs: COMMIT_TIMEOUT_MS, lateMs: LATE_COMMIT_MS, retryMs: RETRY_AFTER_MS }
let retryTimer: ReturnType<typeof setTimeout> | null = null
let retries = 0
/** Messages from other tabs heard while this one was hidden: read once it is shown (heardWhileHidden). */
let heardWhileHidden: { rows: Array<[string, string]>; secrets: Array<[string, string]>; closed: Array<[string, string]> } | null = null
const listeners = new Set<() => void>()
/** The signature (sigOf) of the JSON each row object was stored as, so a save knows what did not change without serializing it. */
const storedAs = new WeakMap<object, string>()

export function storageMode(): HiddenStorage { return mode }
export function onHiddenChange(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn) }
export function hiddenVersion(): number { return version }
function changed(): void { version++; for (const fn of listeners) fn() }

function parsed(json: string): MyDeployment | null {
  try { return JSON.parse(json) as MyDeployment } catch { return null }
}

function readArray(key: string): MyDeployment[] {
  try {
    const list = JSON.parse(kvGet(key) ?? '[]')
    return Array.isArray(list) ? list : []
  } catch { return [] }
}

function deletedIds(): Set<unknown> {
  try { return new Set(JSON.parse(kvGet(DELETED_KEY) ?? '[]') as unknown[]) } catch { return new Set() }
}

/** Where a row of the old list belongs. */
function bareBucket(d: MyDeployment, deleted: Set<unknown>): string {
  const owner = isListed(d) && !deleted.has(d.eventId) ? provenOwner(d) : null
  return owner ?? UNCLAIMED
}

function localBuckets(): string[] {
  const out = new Set<string>()
  try {
    // In either store (lib/kvStore.ts): the lists moved to IndexedDB, or still in localStorage.
    if (kvGet(UNCLAIMED_KEY) !== null) out.add(UNCLAIMED)
    for (const k of kvKeys(`${BARE_KEY}:`)) out.add(k.slice(BARE_KEY.length + 1))
    for (const k of kvKeys('onosendai:deployments-gone:')) out.add(k.slice('onosendai:deployments-gone:'.length))
  } catch { /* a storage that cannot list holds nothing to overlay */ }
  return [...out]
}

function bucketOf(name: string): Map<string, Entry> {
  const all = (buckets ??= localView())
  let b = all.get(name)
  if (!b) all.set(name, b = new Map())
  return b
}

/** What localStorage says: the frozen list, each row where it belongs, with each list's own changes over it. */
function localView(): Map<string, Map<string, Entry>> {
  const view = new Map<string, Map<string, Entry>>()
  const at = (name: string): Map<string, Entry> => { let b = view.get(name); if (!b) view.set(name, b = new Map()); return b }
  const deleted = deletedIds()
  readArray(BARE_KEY).forEach((d, i) => {
    const key = rowKey(d)
    at(bareBucket(d, deleted)).set(key, { key, seq: i, sig: sigOf(JSON.stringify(d)), row: d })
  })
  for (const name of localBuckets()) {
    const b = at(name)
    for (const k of [...readArray(goneKey(name)), ...readArray(offKey(name))] as unknown as string[]) b.delete(k)
    let last = Math.max(0, ...[...b.values()].map((e) => e.seq))
    for (const d of readArray(localKey(name))) {
      const key = rowKey(d)
      b.set(key, { key, seq: b.get(key)?.seq ?? ++last, sig: sigOf(JSON.stringify(d)), row: d })
    }
  }
  return view
}

const entryOf = (r: RowRecord): Entry => ({ key: r.key, seq: r.seq, sig: sigOf(r.json), row: parsed(r.json), ...(r.times ? { times: r.times } : {}) })

/** A bucket's rows, in order, each with the signature of the JSON it is stored as. A row that did not parse is null: kept, listed by nobody. */
export function entriesIn(name: string): Array<{ row: MyDeployment | null; sig: string }> {
  return [...bucketOf(name).values()].sort((a, b) => a.seq - b.seq || (a.key < b.key ? -1 : 1))
}

/** Say this row object is what the JSON with this signature was read as, so saving it unchanged writes nothing, and its list's own `name` compares with it. */
export function noteStored(row: MyDeployment, sig: string, name?: string): void {
  storedAs.set(row, sig)
  const e = name === undefined ? undefined : bucketOf(name).get(rowKey(row))
  if (e?.sig === sig) e.row = row
}

// -- what a session without the database changed (lib/shutLog.ts) ---------------

/** Set once the database has opened here: before that, the old lists are all there is, and the move brings them. */
const MOVED_KEY = 'onosendai:deployments-moved'
/** The changes in hand that are in the log too: once it is played, they are done. */
const logged = new WeakSet<Change>()
/** Changes not in the log on disk yet, in order. */
let edits: Array<(log: ShutLog) => void> = []

function logs(): boolean {
  if (mode === 'indexeddb') return false
  try { return !!localStorage.getItem(MOVED_KEY) } catch { return false }
}

/** While the load is deciding, all of it: whether the log is wanted is known only once the database has opened, or has not. */
function noted(): boolean { return mode === 'pending' || logs() }

function readShut(): ShutLog {
  let log: Partial<ShutLog> | null = null
  try { log = JSON.parse(localStorage.getItem(SHUT_KEY) ?? 'null') as ShutLog | null } catch { /* none that can be read */ }
  return { rows: log?.rows ?? {}, closed: log?.closed ?? {}, secrets: log?.secrets ?? {} }
}

/** The log on disk, read fresh so another tab's part stays, with this session's changes. They stay in hand until it is written. */
function writeShut(onError?: (err: unknown) => void): boolean {
  // Never moved: the old lists are all there is, and say it.
  if (!logs()) edits = []
  if (edits.length === 0) return true
  const log = readShut()
  for (const f of edits) f(log)
  try { localStorage.setItem(SHUT_KEY, JSON.stringify(log)); edits = []; return true } catch (err) { onError?.(err); return false }
}

/** A door closed or opened again, or its secret kept, without the database: closedDoors.ts and doorSecrets.ts hold what it is now. True once noted on disk. */
export function noteDoorShut(what: 'closed' | 'secrets', owner: string, doorId: string): boolean {
  if (!logs()) return true
  const at = Date.now()
  edits.push((log) => { const id = `${owner}\0${doorId}`; log[what][id] = Math.max(at, log[what][id] ?? 0) })
  return writeShut()
}

const sizeOf = (log: ShutLog): number => Object.keys(log.rows).length + Object.keys(log.closed).length + Object.keys(log.secrets).length

/** Play the log onto the database, read it back, and only then clear what was played. Resolves with what it named, for the other tabs. */
async function playLog(d: IDBDatabase): Promise<ShutLog> {
  const played: ShutLog = { rows: {}, closed: {}, secrets: {} }
  // Again for what was written while this ran, by this tab or another; what is left after that waits for the next load.
  for (let i = 0; i < 3; i++) {
    const disk = readShut()
    const log = readShut()
    const mine = [...edits]
    for (const f of mine) f(log)
    if (sizeOf(log) === 0) break
    for (const part of ['rows', 'closed', 'secrets'] as const) Object.assign(played[part], log[part])
    const expected = await playShut(d, log, deletedIds(), { closed: closedFromLocalStorage(), secrets: fromLocalStorage().secrets }, sigOf)
    const all = await readEverything(d)
    const held = new Map(all.rows.map((r) => [rowId(r), r.json]))
    for (const s of expected.secrets) if (!all.secrets.some((x) => x.owner === s.owner && x.doorId === s.doorId && x.secret === s.secret)) throw new Error('a door secret did not read back')
    for (const [id, json] of expected.rows) if ((held.get(id) ?? null) !== json) throw new Error('a change did not read back')
    await confirm(d, { rows: Object.values(log.rows), secrets: [], closed: [], gone: [] })
    // Another tab open on the database would save its old whole row over what was just played.
    const doors = (part: Record<string, number>): Array<[string, string]> => Object.keys(part).map((id) => id.split('\0') as [string, string])
    tell(Object.values(log.rows).map((r) => [r.bucket, r.key]), doors(log.secrets), doors(log.closed))
    // Put back: an old list of what was taken off, still waiting, must not take it off again once the log no longer says so.
    for (const r of Object.values(log.rows)) if (r.whole && held.has(rowId(r))) notTakenOff(r.bucket, (k) => k === r.key)
    // What was on disk when it was read, without this tab's own changes, or an entry of both would be played again without them.
    const left = readShut()
    for (const part of ['rows', 'closed', 'secrets'] as const) for (const id of Object.keys(log[part])) if (JSON.stringify(left[part][id]) === JSON.stringify(disk[part][id])) delete left[part][id]
    edits = edits.filter((f) => !mine.includes(f))
    if (sizeOf(left) === 0) localStorage.removeItem(SHUT_KEY)
    else localStorage.setItem(SHUT_KEY, JSON.stringify(left))
  }
  return played
}

function seqFor(rows: readonly MyDeployment[], i: number, b: Map<string, Entry>): number {
  const prev = i > 0 ? b.get(rowKey(rows[i - 1]))?.seq : undefined
  let next: number | undefined
  for (let j = i + 1; j < rows.length && next === undefined; j++) next = b.get(rowKey(rows[j]))?.seq
  if (prev !== undefined && next !== undefined && next > prev) return (prev + next) / 2
  if (prev !== undefined) return Math.max(prev, ...[...b.values()].map((e) => e.seq)) + 1
  return next !== undefined ? next - 1 : 1
}

/**
 * Make a list what `rows` says. Only what differs is written. Resolves true once
 * that is committed; false leaves the change in hand, tried again with the next
 * save. `keep` is what stays although the list leaves it out: rows never listed.
 */
export function saveRows(name: string, rows: readonly MyDeployment[], stored: (d: MyDeployment) => string, keep: (d: MyDeployment | null) => boolean): Promise<boolean> {
  return saveRowsResult(name, rows, stored, keep).then((r) => r.ok)
}

/** saveRows, saying why when it did not reach disk (SaveTrouble). */
export function saveRowsResult(name: string, rows: readonly MyDeployment[], stored: (d: MyDeployment) => string, keep: (d: MyDeployment | null) => boolean): Promise<SaveResult> {
  const b = bucketOf(name)
  const present = new Set<string>()
  let any = false
  rows.forEach((row, i) => {
    const key = rowKey(row)
    present.add(key)
    let json: string | undefined
    let sig = storedAs.get(row)
    if (sig === undefined) { json = stored(row); sig = sigOf(json); storedAs.set(row, sig) }
    const e = b.get(key)
    if (e?.sig === sig) { e.row = row; return }
    // Noted from another serialization (a load, another tab): made now, and signed as made.
    if (json === undefined) {
      json = stored(row)
      sig = sigOf(json)
      storedAs.set(row, sig)
      if (e?.sig === sig) { e.row = row; return }
    }
    const seq = e?.seq ?? seqFor(rows, i, b)
    if (!e && mode === 'indexeddb') notTakenOff(name, (k) => k === key)
    const at = Date.now()
    const id = `r\0${name}\0${key}`
    const times = mode !== 'indexeddb' ? e?.times : e ? { ...e.times, ...Object.fromEntries(changedFields(e.row, row).map((f) => [f, at])) } : { [WHOLE]: at }
    b.set(key, { key, seq, sig, row, ...(times ? { times } : {}) })
    const change: Change = { put: { bucket: name, key, seq, json, ...(times ? { times } : {}) } }
    if (noted()) {
      const before = e?.row ? stored(e.row) : null
      const after = json
      edits.push((log) => noteEdit(log, rowId({ bucket: name, key }), { bucket: name, key, seq }, before, after, at, sigOf))
      const last = dirty.get(id)
      if (!last || logged.has(last)) logged.add(change)
    }
    dirty.set(id, change)
    any = true
  })
  for (const e of [...b.values()]) {
    if (present.has(e.key) || keep(e.row)) continue
    b.delete(e.key)
    const change: Change = { del: { bucket: name, key: e.key } }
    if (noted()) {
      const at = Date.now()
      const before = e.row ? stored(e.row) : null
      edits.push((log) => noteGone(log, rowId(change.del), { ...change.del, seq: e.seq }, before, at, sigOf))
      logged.add(change)
    }
    dirty.set(`r\0${name}\0${e.key}`, change)
    any = true
  }
  if (!any && dirty.size === 0 && edits.length === 0) return Promise.resolve(SAVED)
  return afterDecided(() => (mode === 'indexeddb' ? flush() : writeLocalResult()))
}

/** writeLocal, with why it failed: localStorage full is `full` only when the device's storage is short too. */
async function writeLocalResult(): Promise<SaveResult> {
  let err: unknown
  if (writeLocal((e) => { err = e })) return SAVED
  return { ok: false, trouble: await troubleOf(err, 'local') }
}

/** Whether the browser refused for lack of space. */
export function isQuotaError(err: unknown): boolean {
  const e = err as { name?: unknown; code?: unknown } | null
  return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22)
}

/** A database that did not answer in time (withTimeout, openHiddenDb). */
function isTimeout(err: unknown): boolean {
  return err instanceof Error && /in time$/.test(err.message)
}

/** Room under which the device counts as out of space although localStorage alone refused. */
const ROOMY_BYTES = 50 * 1024 * 1024

/** Whether the storage estimate says this origin still has room, or null when it cannot say. */
async function deviceHasRoom(): Promise<boolean | null> {
  try {
    const sm = (navigator as Navigator & { storage?: StorageManager }).storage
    if (!sm?.estimate) return null
    const { usage, quota } = await sm.estimate()
    if (typeof usage !== 'number' || typeof quota !== 'number' || quota <= 0) return null
    return quota - usage > ROOMY_BYTES
  } catch { return null }
}

/**
 * Why a write failed, for the toast. A database's QuotaExceededError is the
 * browser out of space. localStorage's is too, unless the estimate shows room:
 * then only the small fallback is full, and a reload brings the database back.
 */
export async function troubleOf(err: unknown, where: 'indexeddb' | 'local'): Promise<SaveTrouble> {
  if (isQuotaError(err)) return where === 'local' && (await deviceHasRoom()) === true ? 'fallback' : 'full'
  return isTimeout(err) ? 'slow' : 'refused'
}

/** Rows this session took off without the database, by list, with those before it: the database may hold them, whether the frozen list does or not. */
let takenOff = new Map<string, Set<string>>()

/** A row put back: a list of what local mode took off that is still waiting (its marks did not come off) must not take it off again. */
function notTakenOff(name: string, back: (key: string) => boolean): void {
  const list = readArray(goneKey(name)) as unknown as string[]
  if (!list.some(back)) return
  try { kvSet(goneKey(name), JSON.stringify(list.filter((k) => !back(k)))) } catch { /* full, yet shorter than it was */ }
}

/** The rows that differ from the frozen list, and every row taken off (until a load that opens the database keeps it off there): enough to rebuild each list, and small. */
function writeLocal(onError?: (err: unknown) => void): boolean {
  for (const c of dirty.values()) if ('del' in c) takenOff.set(c.del.bucket, (takenOff.get(c.del.bucket) ?? new Set()).add(c.del.key))
  const names = new Set([...dirty.values()].map((c) => ('put' in c ? c.put.bucket : 'del' in c ? c.del.bucket : '')).filter(Boolean))
  dirty = new Map([...dirty].filter(([, c]) => 'secret' in c || 'closed' in c || 'unclosed' in c))
  const deleted = deletedIds()
  const bare = new Map<string, { name: string; sig: string }>()
  for (const d of readArray(BARE_KEY)) bare.set(rowKey(d), { name: bareBucket(d, deleted), sig: sigOf(JSON.stringify(d)) })
  let ok = writeShut(onError)
  for (const name of names) {
    const b = bucketOf(name)
    const own = [...b.values()].sort((x, y) => x.seq - y.seq).filter((e) => bare.get(e.key)?.sig !== e.sig || bare.get(e.key)?.name !== name).map((e) => e.row)
    const off = [...[...bare].filter(([, v]) => v.name === name).map(([k]) => k), ...([...readArray(goneKey(name)), ...readArray(offKey(name))] as unknown as string[]), ...(takenOff.get(name) ?? [])]
    const gone = [...new Set(off)].filter((k) => !b.has(k))
    try {
      kvSet(localKey(name), JSON.stringify(own))
      kvSet(logs() ? offKey(name) : goneKey(name), JSON.stringify(gone))
      if (logs()) notTakenOff(name, (k) => b.has(k))
    } catch (err) { ok = false; onError?.(err) }
  }
  return ok
}

/**
 * The database, opened and cached. A later build asking for a newer version closes it
 * (lib/hiddenDb openHiddenDb), and the cache lets go of it too, so the next write opens
 * afresh rather than writing to a closed connection.
 */
async function openDb(): Promise<IDBDatabase> {
  const d = await openHiddenDb()
  d.addEventListener('versionchange', () => { if (db === d) db = null })
  // Closed by the browser (the store cleared, an error inside it): the next write opens afresh.
  d.addEventListener('close', () => { if (db === d) db = null })
  return d
}

function afterDecided<T>(then: () => Promise<T>): Promise<T> {
  return mode === 'pending' && ready ? ready.then(then, then) : then()
}

function flush(): Promise<SaveResult> {
  const run = (): Promise<SaveResult> => commitDirty()
  chain = chain.then(run, run)
  return chain
}

/** flush, as the callers that only need to know whether it landed see it. */
function flushed(): Promise<boolean> {
  return flush().then((r) => r.ok)
}

/** A failed write tried again by itself, a little later each time, so it does not wait for the next change to be kept. */
function retrySoon(): void {
  if (retryTimer !== null || retries >= timing.retryMs.length) return
  retryTimer = setTimeout(() => {
    retryTimer = null
    retries++
    if (mode === 'indexeddb' && dirty.size > 0) void flush()
  }, timing.retryMs[retries])
}

/** A database that never answers is a failed write: the batch stays in hand, and the save says so. */
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('IndexedDB did not answer in time')), ms) })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/** Changes that reached disk, by object: what a late failure checks before saying anything (watchLate). */
let landed = new WeakSet<Change>()

/** Back in hand, unless something newer is: tried again with the next save, or by itself (retrySoon). */
function putBack(batch: Map<string, Change>): void {
  for (const [k, c] of batch) if (!dirty.has(k)) dirty.set(k, c)
}

/**
 * A write that ran out of time is still running. If it lands, what it wrote
 * leaves the queue (unless something newer stands in its place) and nothing is
 * said: it was only slow. Resolves null then, or why it did not land.
 */
function watchLate(work: Promise<void>, batch: Map<string, Change>): Promise<SaveTrouble | null> {
  return withTimeout(work, timing.lateMs).then(() => {
    for (const [k, c] of batch) { landed.add(c); if (dirty.get(k) === c) dirty.delete(k) }
    announce(batch)
    retries = 0
    return null
  }, async (err: unknown) => {
    // A retry may hold it in flight: wait for the writes queued so far, then say
    // something only if a change of its own neither landed nor was replaced by a
    // newer one (whose own save reports for itself).
    await chain.catch(() => undefined)
    const missing = [...batch].some(([k, c]) => !landed.has(c) && dirty.get(k) === c)
    return missing ? troubleOf(err, 'indexeddb') : null
  })
}

/**
 * Write what is in hand, in one transaction. A write is a put or a delete by
 * key, so trying it again is safe: a failure other than lack of space is tried
 * once more at once on a fresh connection (the browser may have closed the old
 * one under this tab), and then again a little later (retrySoon).
 */
async function commitDirty(): Promise<SaveResult> {
  if (dirty.size === 0) return SAVED
  const batch = dirty
  dirty = new Map()
  let err: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    let work: Promise<void> | null = null
    try {
      const d = db ?? (db = await openDb())
      work = commit(d, [...batch.values()])
      await withTimeout(work, timing.commitMs)
      for (const c of batch.values()) landed.add(c)
      announce(batch)
      retries = 0
      return SAVED
    } catch (e) {
      err = e
      if (work && isTimeout(e)) {
        // Slow, not failed: the transaction is still running on this connection, which is kept.
        putBack(batch)
        retrySoon()
        return { ok: false, trouble: 'slow', late: watchLate(work, batch) }
      }
      // Let go of it, as before: the next try opens afresh. Not closed here, so a
      // read of another tab's change about to run on it is not cut short.
      db = null
      if (isQuotaError(e) || isTimeout(e)) break
    }
  }
  putBack(batch)
  const trouble = await troubleOf(err, 'indexeddb')
  if (trouble !== 'full') retrySoon()
  return { ok: false, trouble }
}

function announce(batch: Map<string, Change>): void {
  const rows: Array<[string, string]> = []
  const said: Array<[string, string]> = []
  const shut: Array<[string, string]> = []
  for (const c of batch.values()) {
    if ('put' in c) rows.push([c.put.bucket, c.put.key])
    else if ('del' in c) rows.push([c.del.bucket, c.del.key])
    else if ('closed' in c) shut.push([c.closed.owner, c.closed.doorId])
    else if ('unclosed' in c) shut.push([c.unclosed.owner, c.unclosed.doorId])
    else said.push([c.secret.owner, c.secret.doorId])
  }
  tell(rows, said, shut)
}

/** Name what changed to the other tabs, also before this one listens itself. */
function tell(rows: Array<[string, string]>, said: Array<[string, string]>, shut: Array<[string, string]>): void {
  try {
    const c = channel ?? new BroadcastChannel(CHANNEL)
    c.postMessage({ rows, secrets: said, closed: shut })
    if (c !== channel) c.close()
  } catch { /* none, or a closed one: the next load reads it */ }
}

function listen(): void {
  if (channel || typeof BroadcastChannel === 'undefined') return
  try {
    channel = new BroadcastChannel(CHANNEL)
    channel.onmessage = (e: MessageEvent<{ rows: Array<[string, string]>; secrets: Array<[string, string]>; closed?: Array<[string, string]> }>) => {
      // Not while hidden: a hidden tab may be frozen mid-read, and its open read
      // holds the stores from the tab writing them, whose write then runs out of
      // time (as lib/kvStore.ts listen). Read once shown.
      if (hiddenTab()) {
        const w = (heardWhileHidden ??= { rows: [], secrets: [], closed: [] })
        w.rows.push(...(e.data.rows ?? []))
        w.secrets.push(...(e.data.secrets ?? []))
        w.closed.push(...(e.data.closed ?? []))
        return
      }
      void heard(e.data)
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onShown)
  } catch { channel = null }
}

/** Shown again: read what other tabs wrote while this one was hidden. */
function onShown(): void {
  if (hiddenTab() || !heardWhileHidden) return
  const m = heardWhileHidden
  heardWhileHidden = null
  void heard(m)
}

function hiddenTab(): boolean {
  try { return typeof document !== 'undefined' && document.visibilityState === 'hidden' } catch { return false }
}

async function heard(m: { rows: Array<[string, string]>; secrets: Array<[string, string]>; closed?: Array<[string, string]> }): Promise<void> {
  try {
    const d = db ?? (db = await openDb())
    const got = await readSome(d, m.rows, m.secrets, m.closed ?? [])
    m.rows.forEach(([name, key], i) => {
      if (dirty.has(`r\0${name}\0${key}`)) return
      const rec = got.rows[i]
      if (rec) bucketOf(name).set(key, entryOf(rec))
      else bucketOf(name).delete(key)
    })
    for (const rec of got.secrets) if (rec) (secrets[rec.owner] ??= {})[rec.doorId] = rec
    ;(m.closed ?? []).forEach(([owner, doorId], i) => {
      if (dirty.has(`c\0${owner}\0${doorId}`)) return
      const rec = got.closed[i]
      if (rec) (closed[owner] ??= {})[doorId] = rec
      else if (closed[owner]) delete closed[owner][doorId]
    })
    changed()
  } catch { /* the next load reads it */ }
}

// -- door secrets ------------------------------------------------------------

/** A secret known in the database, whichever mode this session is in; doorSecrets.ts keeps its own in local mode. */
export function secretRecord(owner: string, doorId: string): SecretRecord | undefined { return secrets[owner]?.[doorId] }

/** Keep a secret in the database. Resolves true once committed on disk. */
export function putSecret(rec: SecretRecord): Promise<boolean> {
  return putSecretResult(rec).then((r) => r.ok)
}

/** putSecret, saying why when it did not reach disk (SaveTrouble). */
export function putSecretResult(rec: SecretRecord): Promise<SaveResult> {
  rec = { ...rec, at: Date.now() };
  (secrets[rec.owner] ??= {})[rec.doorId] = rec
  dirty.set(`s\0${rec.owner}\0${rec.doorId}`, { secret: rec })
  return flush()
}

// -- doors closed with CLOSE (store/closedDoors.ts) -----------------------------

/** This identity's closed doors as the database holds them, by door id. */
export function closedOf(owner: string): Readonly<Record<string, ClosedRecord>> { return closed[owner] ?? {} }

/** Keep a closed door's record, one record, in the database. Resolves true once committed on disk. */
export function putClosed(rec: ClosedRecord): Promise<boolean> {
  (closed[rec.owner] ??= {})[rec.doorId] = rec
  dirty.set(`c\0${rec.owner}\0${rec.doorId}`, { closed: rec })
  return flushed()
}

/** Take a closed door's record off, that one record. Resolves true once committed. */
export function dropClosed(owner: string, doorId: string): Promise<boolean> {
  if (closed[owner]) delete closed[owner][doorId]
  dirty.set(`c\0${owner}\0${doorId}`, { unclosed: { owner, doorId } })
  return flushed()
}

/**
 * Read this identity's closed doors from the database again, as another tab may have
 * written them since: before deciding to open a door again (store/rooms reopenRoom).
 * What this session has not committed yet stays as it is here.
 */
export async function refreshClosed(owner: string): Promise<void> {
  if (mode !== 'indexeddb') return
  try {
    const d = db ?? (db = await openDb())
    const recs = await readClosed(d, owner)
    const mine: Record<string, ClosedRecord> = {}
    for (const r of recs) mine[r.doorId] = r
    for (const [k, c] of dirty) {
      if (!k.startsWith(`c\0${owner}\0`)) continue
      if ('closed' in c) mine[c.closed.doorId] = c.closed
      else if ('unclosed' in c) delete mine[c.unclosed.doorId]
    }
    closed[owner] = mine
  } catch { /* the database did not answer: what is in memory stands */ }
}

/** Until the database has been looked at, whether it will be used is not known. */
export function hiddenDecided(): Promise<HiddenStorage> { return ready ?? Promise.resolve(mode) }

// -- the decision ------------------------------------------------------------

function askToPersist(): void {
  try {
    const sm = (navigator as Navigator & { storage?: StorageManager }).storage
    if (!sm?.persist) return
    void (async () => { try { if (!(await sm.persisted?.())) await sm.persist() } catch { /* refused: best effort only */ } })()
  } catch { /* no navigator */ }
}

/** The frozen values and each list's own changes, as records to add. Read fresh on every load: a stale tab may have written since. */
/**
 * The closed doors kept in localStorage (CLOSED_KEY), as records: `{ owner: { door id:
 * { lock, room, shut, below } } }`, or an older `{ owner: ["<door id>:<lock>"] }`, each
 * entry closed with its doors below still to close. Unreadable is none.
 */
export function closedFromLocalStorage(): ClosedRecord[] {
  const out: ClosedRecord[] = []
  try {
    const raw = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
    for (const [owner, doors] of Object.entries(raw as Record<string, unknown>)) {
      if (Array.isArray(doors)) {
        for (const e of doors) {
          if (typeof e !== 'string') continue
          const [doorId, lock] = e.split(':')
          if (doorId && lock) out.push({ owner, doorId, lock, room: '', shut: true, below: true })
        }
      } else if (doors && typeof doors === 'object') {
        for (const [doorId, v] of Object.entries(doors as Record<string, unknown>)) {
          const r = v as Partial<ClosedRecord> | null
          if (!r || typeof r.lock !== 'string') continue
          out.push({ owner, doorId, lock: r.lock, room: typeof r.room === 'string' ? r.room : '', ...(r.shut ? { shut: true as const } : {}), ...(r.below ? { below: true as const } : {}) })
        }
      }
    }
  } catch { /* unreadable: none */ }
  return out
}

function fromLocalStorage(): { rows: Array<{ record: RowRecord; alsoGoneFrom?: string }>; secrets: SecretRecord[]; gone: Array<{ bucket: string; key: string }> } {
  const rows: Array<{ record: RowRecord; alsoGoneFrom?: string }> = []
  const gone: Array<{ bucket: string; key: string }> = []
  const deleted = deletedIds()
  readArray(BARE_KEY).forEach((d, i) => {
    const bucket = bareBucket(d, deleted)
    const owner = provenOwner(d)
    rows.push({ record: { bucket, key: rowKey(d), seq: i, json: JSON.stringify(d) }, ...(owner && owner !== bucket ? { alsoGoneFrom: owner } : {}) })
  })
  let seq = readArray(BARE_KEY).length
  for (const name of localBuckets()) {
    for (const k of readArray(goneKey(name)) as unknown as string[]) gone.push({ bucket: name, key: k })
    for (const d of readArray(localKey(name))) rows.push({ record: { bucket: name, key: rowKey(d), seq: seq++, json: JSON.stringify(d) } })
  }
  const out: SecretRecord[] = []
  try {
    const all = JSON.parse(localStorage.getItem(SECRETS_KEY) ?? '{}') as Record<string, Record<string, string>>
    const said = JSON.parse(localStorage.getItem(ONLY_SAID_KEY) ?? '{}') as Record<string, Record<string, true>>
    for (const [owner, doors] of Object.entries(all ?? {})) {
      for (const [doorId, secret] of Object.entries(doors ?? {})) {
        if (typeof secret === 'string') out.push({ owner, doorId, secret, ...(said?.[owner]?.[doorId] ? { onlySaid: true as const } : {}) })
      }
    }
  } catch { /* unreadable stays frozen where it is */ }
  return { rows, secrets: out, gone }
}

async function decide(): Promise<HiddenStorage> {
  if (typeof indexedDB === 'undefined') return 'local'
  let d: IDBDatabase
  try {
    d = await openDb()
    await probe(d)
  } catch { return 'local' }
  try {
    askToPersist()
    // Before the old lists are read: what any tab changes in them from here on is in the log too.
    try { localStorage.setItem(MOVED_KEY, '1') } catch { /* no room: the next load */ }
    const from = fromLocalStorage()
    const goneLists = localBuckets().map((name) => [goneKey(name), kvGet(goneKey(name))] as const)
    const added = await addMissing(d, from.rows, from.secrets, from.gone, closedFromLocalStorage())
    let all = await readEverything(d)
    // Read back and compared, byte for byte, before anything is read from here.
    // A row no longer pending is another tab's: compared, and perhaps changed since, there.
    const compare = (played: ShutLog): void => {
      const held = new Map(all.rows.map((r) => [rowId(r), r.json]))
      const heldSecrets = new Map(all.secrets.map((r) => [`${r.owner}\0${r.doorId}`, r.secret]))
      for (const r of added.rows) if (!played.rows[rowId(r)] && held.get(rowId(r)) !== r.json && (all.pending.has(rowId(r)) || !held.has(rowId(r)))) throw new Error('a row did not read back')
      for (const r of added.secrets) if (!played.secrets[`${r.owner}\0${r.doorId}`] && heldSecrets.get(`${r.owner}\0${r.doorId}`) !== r.secret) throw new Error('a door secret did not read back')
      const heldClosed = new Set(all.closed.map((r) => `${r.owner}\0${r.doorId}`))
      for (const r of added.closed) if (!played.closed[`${r.owner}\0${r.doorId}`] && !heldClosed.has(`${r.owner}\0${r.doorId}`)) throw new Error('a closed door did not read back')
    }
    compare({ rows: {}, closed: {}, secrets: {} })
    if (expired) { d.close(); return 'local' }
    // More than once only when something is changed here meanwhile: what any round played is compared there, not with what was added.
    const played: ShutLog = { rows: {}, closed: {}, secrets: {} }
    for (let i = 0; i < 3 && (edits.length > 0 || localStorage.getItem(SHUT_KEY) !== null); i++) {
      const round = await playLog(d)
      for (const part of ['rows', 'closed', 'secrets'] as const) Object.assign(played[part], round[part])
      all = await readEverything(d)
      // This read is the one the session goes on with, so it is compared too; what was played was, there.
      compare(played)
      if (expired) { d.close(); return 'local' }
    }
    if (edits.length > 0) throw new Error('changed while it was read')
    // Rows changed here meanwhile are in what was played: only what they changed goes in, not the old row they were seen as.
    for (const [k, c] of [...dirty]) if (k.startsWith('r\0') && logged.has(c)) dirty.delete(k)
    const view = new Map<string, Map<string, Entry>>()
    for (const r of all.rows) {
      let b = view.get(r.bucket)
      if (!b) view.set(r.bucket, b = new Map())
      b.set(r.key, entryOf(r))
    }
    secrets = {}
    for (const s of all.secrets) (secrets[s.owner] ??= {})[s.doorId] = s
    closed = {}
    for (const c of all.closed) (closed[c.owner] ??= {})[c.doorId] = c
    // What the session changed while this was deciding goes on top, and is written next.
    for (const c of dirty.values()) {
      if ('put' in c) { let b = view.get(c.put.bucket); if (!b) view.set(c.put.bucket, b = new Map()); b.set(c.put.key, entryOf(c.put)) }
      else if ('del' in c) view.get(c.del.bucket)?.delete(c.del.key)
      else if ('closed' in c) (closed[c.closed.owner] ??= {})[c.closed.doorId] = c.closed
      else if ('unclosed' in c) delete closed[c.unclosed.owner]?.[c.unclosed.doorId]
      else (secrets[c.secret.owner] ??= {})[c.secret.doorId] = c.secret
    }
    buckets = view
    db = d
    listen()
    // Only now, and waited for by nobody: a session that ran out of time first is on the old lists, and its
    // edits need the marks. Nothing is waited for between the read and listen(), or another tab's change in
    // between is never heard. Not taken off, they stay: the same again at the next load.
    void confirm(d, added).then(() => {
      // What local mode took off stays off here now, so its lists need not say it again, unless another tab wrote more.
      for (const [key, was] of goneLists) if (was !== null && kvGet(key) === was) kvRemove(key)
    }).catch(() => undefined)
    return 'indexeddb'
  } catch {
    d.close()
    return 'local'
  }
}

/** Before the first draw. Never rejects: anything short of a verified database leaves the session on localStorage. */
export function hydrateHidden(): Promise<HiddenStorage> {
  if (ready) return ready
  mode = 'pending'
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<HiddenStorage>((resolve) => { timer = setTimeout(() => { expired = true; resolve('local') }, DECIDE_TIMEOUT_MS) })
  ready = Promise.race([decide().catch((): HiddenStorage => 'local'), late]).then(async (m) => {
    clearTimeout(timer)
    mode = m
    changed()
    if (dirty.size > 0) { if (m === 'indexeddb') await flush(); else writeLocal() }
    return m
  })
  return ready
}

/** localStorage changed in another tab, in local mode: read it again. */
export function reloadLocalView(): void {
  if (mode !== 'local') return
  buckets = null
  changed()
}

export { HIDDEN_DB }

/** For tests: shorter waits than a phone needs. Reset by resetHiddenForTests. */
export function setSaveTimingForTests(t: Partial<typeof timing>): void { timing = { ...timing, ...t } }

/** For tests: this page gone, as a reload leaves it. Nothing on disk is touched. */
export function resetHiddenForTests(): void {
  timing = { commitMs: COMMIT_TIMEOUT_MS, lateMs: LATE_COMMIT_MS, retryMs: RETRY_AFTER_MS }
  try { channel?.close() } catch { /* already closed */ }
  try { db?.close() } catch { /* already closed */ }
  if (retryTimer !== null) clearTimeout(retryTimer)
  retryTimer = null; retries = 0; heardWhileHidden = null; landed = new WeakSet()
  try { if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onShown) } catch { /* no document */ }
  channel = null; db = null; ready = null; expired = false; edits = []; takenOff = new Map(); buckets = null; secrets = {}; closed = {}; dirty = new Map(); mode = 'local'; chain = Promise.resolve(SAVED)
  listeners.clear()
}
