/**
 * hiddenDb.ts: the record of what each identity hid, and its door secrets, in
 * IndexedDB. Separate from `onosendai:events` and from the chain.
 *
 * One record per row, so a save never rewrites the whole list. A row keeps the
 * JSON it was stored as, so one that does not parse is one row kept and not
 * listed, never the list.
 *
 *   rows        { bucket, key, seq, json }   bucket: a pubkey, or `unclaimed`
 *   tombstones  { bucket, key, at }          taken off this list here, so a later
 *                                            merge from localStorage leaves it off
 *   secrets     { owner, doorId, secret, onlySaid }
 *   meta        { key, value }               also each door closed with CLOSE
 *                                            (store/closedDoors.ts), one record each:
 *                                            key `closed\0<owner>\0<door id>`, value
 *                                            { owner, doorId, lock, room, shut, below }.
 *                                            In `meta` so the database stays at version
 *                                            1: a bump is blocked by any open tab of an
 *                                            older build, which never lets go.
 *
 * `meta` also keeps `aside\0...`: what a session without this database changed and that did
 * not go in (lib/shutLog.ts), with the row it was for. Never listed, never deleted.
 *
 * What the move from localStorage puts here is `pending` until it has been read back
 * and compared (addMissing, confirm). A pending record has not been changed by any
 * session, so localStorage still has the word: the next load puts it here again
 * from there and compares again. Any other write takes the mark off.
 *
 * Nothing here knows about zustand; store/hiddenStorage.ts decides when to read
 * and write.
 */

import { META_STORE, openDatabase, request } from './idb'
import { play, type ShutLog } from './shutLog'

export const HIDDEN_DB = 'onosendai:hidden'
const DB_VERSION = 1
const ROWS = 'rows'
const TOMBSTONES = 'tombstones'
const SECRETS = 'secrets'
/** Where a closed door's record is kept in `meta`. */
const CLOSED_PREFIX = 'closed\0'
export const closedKey = (owner: string, doorId: string): string => `${CLOSED_PREFIX}${owner}\0${doorId}`
const OPEN_TIMEOUT_MS = 8000
/** Committed means on disk, not in a cache: a door's secret waits on this before the door goes out. */
const STRICT = { durability: 'strict' } as IDBTransactionOptions

/** `times`: when each field was last changed here, and the row put on the list (absent: never, or by a build from before it was kept). */
export interface RowRecord { bucket: string; key: string; seq: number; json: string; times?: Record<string, number> }
export const rowId = (r: { bucket: string; key: string }): string => `${r.bucket}\0${r.key}`
export interface SecretRecord { owner: string; doorId: string; secret: string; onlySaid?: true; at?: number }
/**
 * A door this identity closed with CLOSE, by id, under `lock`, standing in `room`
 * (store/rooms roomKeyOf; '' when not known). `shut`: closed now. `below`: the doors
 * inside its room still to be closed as they arrive, kept until its room comes back.
 */
export interface ClosedRecord { owner: string; doorId: string; lock: string; room: string; shut?: true; below?: true }
export type Change =
  | { put: RowRecord }
  | { del: { bucket: string; key: string } }
  | { secret: SecretRecord }
  | { closed: ClosedRecord }
  | { unclosed: { owner: string; doorId: string } }

export function openHiddenDb(timeoutMs: number = OPEN_TIMEOUT_MS): Promise<IDBDatabase> {
  const opening = openDatabase(HIDDEN_DB, DB_VERSION, [[ROWS, ['bucket', 'key']], [TOMBSTONES, ['bucket', 'key']], [SECRETS, ['owner', 'doorId']], [META_STORE, 'key']]).then((db) => {
    // A later build asking for a newer version: let go at once, so its open is never
    // blocked by this tab. Whoever cached this connection hears it too (versionchange).
    db.onversionchange = () => db.close()
    return db
  })
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { timedOut = true; reject(new Error('IndexedDB did not open in time')) }, timeoutMs)
  })
  opening.then((db) => { if (timedOut) db.close() }, () => { /* the race reports it */ })
  return Promise.race([opening, timeout]).finally(() => clearTimeout(timer))
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write was aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
  })
}

/** A small write, read back and removed: private modes that open a database and then refuse to keep anything fail here. */
export async function probe(db: IDBDatabase): Promise<void> {
  const tx = db.transaction(META_STORE, 'readwrite')
  const finished = done(tx)
  const os = tx.objectStore(META_STORE)
  os.put({ key: 'probe', value: 1 })
  const back = await request(os.get('probe')) as { value?: number } | undefined
  if (back?.value !== 1) throw new Error('IndexedDB did not keep a small write')
  os.delete('probe')
  await finished
}

/** What a played row was before (playShut), until it has been read back: null when it was not here. */
type Played = RowRecord & { pending?: true; before?: Pick<RowRecord, 'json' | 'times'> | null }

/** A record as the app knows it, without the marks of a move or a play. */
function unmarked<T extends object>(rec: T & { pending?: true; before?: unknown }): T {
  const { pending: _mark, before: _before, ...own } = rec
  return own as unknown as T
}

/** The closed doors' records in `meta` whose keys start with `prefix`. */
async function closedIn(meta: IDBObjectStore, prefix: string): Promise<ClosedRecord[]> {
  const got = await request(meta.getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`))) as Array<{ value?: ClosedRecord }>
  return got.map((m) => m.value).filter((v): v is ClosedRecord => !!v && typeof v.doorId === 'string' && typeof v.owner === 'string')
}

/** Everything, for the read before the first draw. `pending`: the rows (rowId) still marked. */
export async function readEverything(db: IDBDatabase): Promise<{ rows: RowRecord[]; secrets: SecretRecord[]; closed: ClosedRecord[]; pending: Set<string> }> {
  const tx = db.transaction([ROWS, SECRETS, META_STORE], 'readonly')
  const [rows, secrets, closed] = await Promise.all([request(tx.objectStore(ROWS).getAll()), request(tx.objectStore(SECRETS).getAll()), closedIn(tx.objectStore(META_STORE), CLOSED_PREFIX)])
  const pending = new Set((rows as Array<RowRecord & { pending?: true }>).filter((x) => x.pending).map(rowId))
  return { pending, rows: (rows as RowRecord[]).map(unmarked), secrets: (secrets as SecretRecord[]).map(unmarked), closed }
}

/** One identity's closed doors as they stand on disk now: read before deciding to open any door again. */
export async function readClosed(db: IDBDatabase, owner: string): Promise<ClosedRecord[]> {
  const tx = db.transaction(META_STORE, 'readonly')
  return closedIn(tx.objectStore(META_STORE), `${CLOSED_PREFIX}${owner}\0`)
}

/** Rows named twice, as the frozen list and as a list's own change to it: one record, the later one's JSON in the first one's place. */
function onePerKey(rows: ReadonlyArray<{ record: RowRecord; alsoGoneFrom?: string }>): Array<{ record: RowRecord; alsoGoneFrom?: string }> {
  const out = new Map<string, { record: RowRecord; alsoGoneFrom?: string }>()
  for (const { record, alsoGoneFrom } of rows) {
    const id = rowId(record)
    const first = out.get(id)
    const gone = alsoGoneFrom ?? first?.alsoGoneFrom
    out.set(id, { record: first ? { ...record, seq: first.record.seq } : record, ...(gone ? { alsoGoneFrom: gone } : {}) })
  }
  return [...out.values()]
}

/**
 * Add what localStorage holds and this database does not, by id, in one
 * transaction: a crash leaves all of it or none, and running it again, from
 * another tab too, changes nothing. A row here is never overwritten, unless it is
 * still pending: added by an earlier load that never got to compare it. A row
 * taken off here does not come back. `alsoGoneFrom` is the list a row deleted since
 * was on, and `gone` what local mode took off. Resolves with what it added and took
 * off, each pending until confirm: a row can be put back in a session that failed the check.
 */
export async function addMissing(db: IDBDatabase, rows: Array<{ record: RowRecord; alsoGoneFrom?: string }>, secrets: SecretRecord[], gone: Array<{ bucket: string; key: string }>, closed: ClosedRecord[] = []): Promise<Added> {
  const added: Added = { rows: [], secrets: [], closed: [], gone }
  const tx = db.transaction([ROWS, TOMBSTONES, SECRETS, META_STORE], 'readwrite', STRICT)
  const finished = done(tx)
  const r = tx.objectStore(ROWS)
  const t = tx.objectStore(TOMBSTONES)
  const s = tx.objectStore(SECRETS)
  const m = tx.objectStore(META_STORE)
  const open = (here: { pending?: true } | undefined): boolean => here === undefined || here.pending === true
  const goneNow = new Set(gone.map(rowId))
  const stays = (off: { pending?: true } | undefined, g: { bucket: string; key: string }): boolean => goneNow.has(rowId(g)) || (off !== undefined && !off.pending)
  for (const { bucket, key } of gone) r.delete([bucket, key])
  await Promise.all([
    // Taken off before the first move, and nobody noted when: anything the log says of it is newer. One already off here keeps its time.
    ...gone.map(async ({ bucket, key }) => { if (open(await request(t.get([bucket, key])))) t.put({ bucket, key, at: 0, pending: true }) }),
    ...onePerKey(rows).map(async ({ record, alsoGoneFrom }) => {
      const key = [record.bucket, record.key]
      const [here, off, offThere] = await Promise.all([
        request(r.get(key)), request(t.get(key)),
        alsoGoneFrom ? request(t.get([alsoGoneFrom, record.key])) : Promise.resolve(undefined),
      ])
      if (!open(here) || stays(off, record) || (alsoGoneFrom && stays(offThere, { bucket: alsoGoneFrom, key: record.key }))) return
      r.put({ ...record, pending: true })
      t.delete(key)
      added.rows.push(record)
    }),
    ...secrets.map(async (rec) => {
      if (open(await request(s.get([rec.owner, rec.doorId])))) { s.put({ ...rec, pending: true }); added.secrets.push(rec) }
    }),
    ...closed.map(async (rec) => {
      const key = closedKey(rec.owner, rec.doorId)
      if (open(await request(m.get(key)))) { m.put({ key, value: rec, pending: true }); added.closed.push(rec) }
    }),
  ])
  await finished
  return added
}

/**
 * What a session without this database changed (lib/shutLog.ts), played onto the rows in
 * one transaction. Each keeps what it was until confirm, so playing it again starts from
 * there, not from a copy that did not read back. `listed` is what the old lists say now of the doors
 * it names: a secret it replaces is set aside. Resolves with what must now read back.
 */
export async function playShut(db: IDBDatabase, log: ShutLog, deleted: ReadonlySet<unknown>, listed: { closed: readonly ClosedRecord[]; secrets: readonly SecretRecord[] }, sigOf: (s: string) => string): Promise<{ rows: Map<string, string | null>; secrets: SecretRecord[] }> {
  const now = Date.now()
  const expected = new Map<string, string | null>()
  const tx = db.transaction([ROWS, TOMBSTONES, SECRETS, META_STORE], 'readwrite', STRICT)
  const finished = done(tx)
  const r = tx.objectStore(ROWS)
  const t = tx.objectStore(TOMBSTONES)
  const s = tx.objectStore(SECRETS)
  const m = tx.objectStore(META_STORE)
  const secrets = listed.secrets.filter((x) => log.secrets[`${x.owner}\0${x.doorId}`] !== undefined)
  const put: SecretRecord[] = []
  await Promise.all(secrets.map(async (x) => {
    const here = await request(s.get([x.owner, x.doorId])) as SecretRecord | undefined
    // What another door of its room said never goes over a door's own.
    const at = log.secrets[`${x.owner}\0${x.doorId}`]
    const loses = !!here && (!!here.onlySaid !== !!x.onlySaid ? !!x.onlySaid : here.at !== undefined && (here.at >= at || at > now))
    if (here && here.secret !== x.secret) m.put({ key: `aside\0${x.owner}\0${x.doorId}\0secret\0${now}`, value: loses ? x : here })
    if (loses) return
    s.put({ ...x, at: Math.min(at, now) })
    put.push(x)
  }))
  await Promise.all(Object.values(log.rows).map(async (e) => {
    const key = [e.bucket, e.key]
    const [here, off] = await Promise.all([request(r.get(key)) as Promise<Played | undefined>, request(t.get(key)) as Promise<{ at: number } | undefined>])
    const rec = !here || here.before === null ? undefined : { ...unmarked<RowRecord>(here), ...here.before }
    const out = play(rec, off?.at, e, now, sigOf, deleted.has(e.key))
    if (out.put) { r.put({ ...out.put, before: rec ? { json: rec.json, times: rec.times } : null }); t.delete(key); expected.set(rowId(e), out.put.json) }
    // Here only from a play that never got to be compared, and not wanted now: off again.
    if (here && !rec && !out.put) { r.delete(key); if (e.gone) t.put({ bucket: e.bucket, key: e.key, at: e.gone.at }); expected.set(rowId(e), null) }
    // As it was: written again if a play that was not compared left another copy, and read back like the rest.
    if (rec && !out.put && !out.del) { if (here!.before !== undefined) r.put({ ...rec, before: here!.before }); expected.set(rowId(e), rec.json) }
    if (out.del) { r.delete(key); t.put({ bucket: e.bucket, key: e.key, at: e.gone!.at }); expected.set(rowId(e), null) }
    if (out.aside) m.put({ key: `aside\0${rowId(e)}\0${e.gone?.at ?? Math.max(0, ...Object.values(e.set ?? {}).map((f) => f.at))}`, value: { edits: e, row: rec } })
  }))
  for (const id of Object.keys(log.closed)) {
    const [owner, doorId] = id.split('\0')
    const rec = listed.closed.find((c) => c.owner === owner && c.doorId === doorId)
    if (rec) m.put({ key: closedKey(owner, doorId), value: rec })
    else m.delete(closedKey(owner, doorId))
  }
  await finished
  return { rows: expected, secrets: put }
}

/** What a move added, and what it took off. */
export interface Added { rows: RowRecord[]; secrets: SecretRecord[]; closed: ClosedRecord[]; gone: Array<{ bucket: string; key: string }> }

/** Read back and compared: these are the record from now on, and never put here from localStorage again. Only what is still pending is touched. */
export async function confirm(db: IDBDatabase, added: Omit<Added, 'rows'> & { rows: Array<Pick<RowRecord, 'bucket' | 'key'>> }): Promise<void> {
  if (added.rows.length + added.secrets.length + added.closed.length + added.gone.length === 0) return
  const tx = db.transaction([ROWS, TOMBSTONES, SECRETS, META_STORE], 'readwrite', STRICT)
  const finished = done(tx)
  const settle = async (name: string, key: IDBValidKey): Promise<void> => {
    const os = tx.objectStore(name)
    const rec = await request(os.get(key)) as { pending?: true; before?: unknown } | undefined
    if (rec?.pending || rec?.before !== undefined) os.put(unmarked(rec!))
  }
  await Promise.all([
    ...added.rows.map((rec) => settle(ROWS, [rec.bucket, rec.key])),
    ...added.gone.map((g) => settle(TOMBSTONES, [g.bucket, g.key])),
    ...added.secrets.map((rec) => settle(SECRETS, [rec.owner, rec.doorId])),
    ...added.closed.map((rec) => settle(META_STORE, closedKey(rec.owner, rec.doorId))),
  ])
  await finished
}

/** One queue's worth of changes, all or none. */
export async function commit(db: IDBDatabase, changes: readonly Change[]): Promise<void> {
  const tx = db.transaction([ROWS, TOMBSTONES, SECRETS, META_STORE], 'readwrite', STRICT)
  const finished = done(tx)
  for (const c of changes) {
    if ('put' in c) { tx.objectStore(ROWS).put(c.put); tx.objectStore(TOMBSTONES).delete([c.put.bucket, c.put.key]) }
    else if ('del' in c) { tx.objectStore(ROWS).delete([c.del.bucket, c.del.key]); tx.objectStore(TOMBSTONES).put({ ...c.del, at: Date.now() }) }
    else if ('closed' in c) tx.objectStore(META_STORE).put({ key: closedKey(c.closed.owner, c.closed.doorId), value: c.closed })
    else if ('unclosed' in c) tx.objectStore(META_STORE).delete(closedKey(c.unclosed.owner, c.unclosed.doorId))
    else tx.objectStore(SECRETS).put(c.secret)
  }
  await finished
}

/** What another tab named, as it now stands. */
export async function readSome(db: IDBDatabase, rows: Array<[string, string]>, secrets: Array<[string, string]>, closed: Array<[string, string]> = []): Promise<{ rows: Array<RowRecord | undefined>; secrets: Array<SecretRecord | undefined>; closed: Array<ClosedRecord | undefined> }> {
  const tx = db.transaction([ROWS, SECRETS, META_STORE], 'readonly')
  const [a, b, c] = await Promise.all([
    Promise.all(rows.map((k) => request(tx.objectStore(ROWS).get(k)) as Promise<RowRecord | undefined>)),
    Promise.all(secrets.map((k) => request(tx.objectStore(SECRETS).get(k)) as Promise<SecretRecord | undefined>)),
    Promise.all(closed.map(async ([owner, doorId]) => ((await request(tx.objectStore(META_STORE).get(closedKey(owner, doorId)))) as { value?: ClosedRecord } | undefined)?.value)),
  ])
  return { rows: a.map((x) => x && unmarked(x)), secrets: b.map((x) => x && unmarked(x)), closed: c }
}
