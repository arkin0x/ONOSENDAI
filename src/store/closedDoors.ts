/**
 * closedDoors.ts: the doors this identity closed with CLOSE, on this device
 * (arkinox, 2026-11-01).
 *
 * A record per door, per identity, kept beside the door secrets in the hidden
 * store (store/hiddenStorage.ts, IndexedDB `onosendai:hidden`, one record each, so
 * two tabs never overwrite each other and another tab hears of a change), with a
 * copy in localStorage (CLOSED_KEY), merged before each write, which is the store
 * itself in local mode. Never dropped by a cap: a dropped close would open a door
 * nobody tapped.
 *
 * Each record says the door's lock (a new lock is a new door), its room (store/rooms
 * roomKeyOf: one room, one state, §3.7.5, so a door of a closed room that arrives
 * later is closed too), whether it is closed now (`shut`), and whether the doors
 * inside its room are still to be closed as they arrive (`below`, §3.7.6), which
 * outlives OPEN until its room has come back once.
 *
 * Reads are synchronous, from memory. A write is in memory at once and on disk
 * behind it; one that does not reach disk says so in a toast, and holds until reload.
 */

import type { ClosedRecord } from '../lib/hiddenDb'
import type { Hidden } from '../lib/hidden'
import { doorHeightOf } from '../lib/looks'
import { roomKeyOf } from '../lib/doors'
import { doorSecret } from './doorSecrets'
import { openedByHand } from './useOpenedChests'
import { CLOSED_KEY, closedFromLocalStorage, closedOf, dropClosed, hiddenDecided, hiddenVersion, noteDoorShut, putClosed, refreshClosed, storageMode } from './hiddenStorage'
import { useToast } from './useToast'

export type { ClosedRecord } from '../lib/hiddenDb'

/** What this session wrote and the store has not confirmed: read before the store. `null` is taken off. */
const unconfirmed = new Map<string, ClosedRecord | null>()
const keyOf = (owner: string, doorId: string): string => `${owner}\0${doorId}`

/** localStorage's records, read once, and again after a write or another tab's (storage event). */
let local: Record<string, Record<string, ClosedRecord>> | null = null

/**
 * Bumped whenever what recordsOf reads may have changed here: a write, a read of
 * the store again, localStorage read again. The store's own changes (another tab, the
 * store decided) bump hiddenVersion. Together they say when the records must be read
 * again: worldItems asks for the closed doors on every miss, WALK many times a frame.
 */
let rev = 0
const bump = (): void => { rev++ }

/** What the closed records were last read under: when this changes, they are read again (closedVersion). */
export function closedVersion(): string {
  return `${rev}:${hiddenVersion()}:${storageMode()}`
}

const readOf = new Map<string, { at: string; recs: ClosedRecord[]; signature?: string; ids?: Set<string> }>()

function localRecords(): Record<string, Record<string, ClosedRecord>> {
  if (local) return local
  local = {}
  for (const r of closedFromLocalStorage()) (local[r.owner] ??= {})[r.doorId] = r
  return local
}

/** The store's records for an identity: the database's in IndexedDB mode, else localStorage's. */
function stored(owner: string): Readonly<Record<string, ClosedRecord>> {
  return storageMode() === 'indexeddb' ? closedOf(owner) : localRecords()[owner] ?? {}
}

/** Every record of this identity, this session's writes over the store's: read again only when they may have changed. */
function recordsOf(owner: string): ClosedRecord[] {
  return readOnce(owner).recs
}

function readOnce(owner: string): { at: string; recs: ClosedRecord[]; signature?: string; ids?: Set<string> } {
  const at = closedVersion()
  const was = readOf.get(owner)
  if (was && was.at === at) return was
  const now = { at, recs: readRecords(owner) }
  readOf.set(owner, now)
  return now
}

function readRecords(owner: string): ClosedRecord[] {
  const out = new Map(Object.entries(stored(owner)))
  for (const [k, rec] of unconfirmed) {
    const [o, doorId] = k.split('\0')
    if (o !== owner) continue
    if (rec) out.set(doorId, rec)
    else out.delete(doorId)
  }
  return [...out.values()]
}

export function closedRecord(owner: string, doorId: string): ClosedRecord | undefined {
  const k = keyOf(owner, doorId)
  if (unconfirmed.has(k)) return unconfirmed.get(k) ?? undefined
  return stored(owner)[doorId]
}

/** Whether this identity closed this door with CLOSE, under this lock; without a lock, under any. */
export function closedByMe(owner: string, doorId: string, lock?: string): boolean {
  const r = closedRecord(owner, doorId)
  return !!r?.shut && (lock === undefined || r.lock === lock)
}

/**
 * What this identity's closed doors are now, as one string that changes
 * whenever any of them is closed, opened or locked anew: what a list built
 * from the closed doors (store/useShards worldItems) is kept against, so it
 * is built again only when they change. A handful of doors, so cheap to ask
 * on every read.
 */
export function closedSignature(owner: string): string {
  const read = readOnce(owner)
  if (read.signature !== undefined) return read.signature
  let out = ''
  for (const r of read.recs) if (r.shut) out += `${r.doorId}:${r.lock ?? ''};`
  read.signature = out
  return out
}

/** The door ids this identity has closed now, under any lock. Read-only: kept until the records change. */
export function closedDoorIds(owner: string): ReadonlySet<string> {
  const read = readOnce(owner)
  read.ids ??= new Set(read.recs.filter((r) => r.shut).map((r) => r.doorId))
  return read.ids
}

/** Whether any door of this room is closed by this identity (§3.7.5: one room, one state). */
export function roomShut(owner: string, room: string | null): boolean {
  return !!room && recordsOf(owner).some((r) => r.shut && r.room === room)
}

/** Whether the doors inside this room are still to be closed as they arrive (§3.7.6). */
export function belowPending(owner: string, room: string | null): boolean {
  return !!room && recordsOf(owner).some((r) => r.below && r.room === room)
}

/** The records of this room, closed or not. */
export function recordsOfRoom(owner: string, room: string): ClosedRecord[] {
  return recordsOf(owner).filter((r) => r.room === room)
}

/** The copy in localStorage, these records changed, read fresh first so another tab's changes stay. */
function writeLocal(changes: ReadonlyArray<[string, string, ClosedRecord | null]>): boolean {
  local = null
  bump()
  const all = localRecords()
  for (const [owner, doorId, rec] of changes) {
    const mine = (all[owner] ??= {})
    if (rec) mine[doorId] = rec
    else delete mine[doorId]
  }
  const out: Record<string, Record<string, Omit<ClosedRecord, 'owner' | 'doorId'>>> = {}
  for (const [o, doors] of Object.entries(all)) {
    out[o] = {}
    for (const [id, r] of Object.entries(doors)) out[o][id] = { lock: r.lock, room: r.room, ...(r.shut ? { shut: true as const } : {}), ...(r.below ? { below: true as const } : {}) }
  }
  try { localStorage.setItem(CLOSED_KEY, JSON.stringify(out)); return true } catch { local = null; bump(); return false }
}

const NOT_KEPT = 'This device could not save that the door is closed. It stays closed only until you reload.'

/**
 * Write these records (a record with neither `shut` nor `below` is taken off): in
 * memory at once, then on disk. Resolves false, and says so in a toast, when the store
 * did not keep a close; what is in memory holds for the session either way.
 */
export async function writeClosed(recs: ClosedRecord[]): Promise<boolean> {
  if (recs.length === 0) return true
  const keeps = recs.map((r) => [r, r.shut || r.below ? r : null] as const)
  for (const [r, keep] of keeps) unconfirmed.set(keyOf(r.owner, r.doorId), keep)
  bump()
  await hiddenDecided()
  // Something newer for a door written meanwhile is written by its own call.
  const current = keeps.filter(([r, keep]) => unconfirmed.get(keyOf(r.owner, r.doorId)) === keep)
  const copied = writeLocal(current.map(([r, keep]) => [r.owner, r.doorId, keep]))
  const results = await Promise.all(current.map(async ([r, keep]) => {
    const k = keyOf(r.owner, r.doorId)
    const ok = storageMode() === 'indexeddb' ? await (keep ? putClosed(keep) : dropClosed(r.owner, r.doorId)) : copied && noteDoorShut('closed', r.owner, r.doorId)
    if (ok && unconfirmed.get(k) === keep) { unconfirmed.delete(k); bump() }
    // Only a close lost matters: an OPEN not kept closes the door again after a reload, which
    // opens nothing. A close the database missed but the copy kept joins it at the next load.
    return ok || copied || !keep?.shut
  }))
  bump()
  const ok = results.every(Boolean)
  if (!ok) useToast.getState().show({ label: 'CLOSE NOT SAVED', meta: NOT_KEPT, mark: 'build' })
  return ok
}

/**
 * A door signed again under a new id (store/useShards retargetRoom): its close
 * follows it, under the lock it has now, so a door closed with CLOSE stays closed,
 * here and after a reload, and what stands behind it stays out of sight (owner,
 * 2026-12-18: "I did tap CLOSE and it was open on refresh"). The old id's record
 * goes in the same write: one record per door. A copy of the old door a slow relay
 * still serves is held by its room's record all the same (roomShut, by its room).
 */
export function carryClosed(owner: string, from: string, to: string, lock: string): Promise<boolean> {
  const r = closedRecord(owner, from)
  if (!r || from === to) return Promise.resolve(true)
  const { shut: _shut, below: _below, ...gone } = r
  return writeClosed([{ ...r, doorId: to, lock }, { ...gone, doorId: from }])
}

/**
 * Doors arriving, by a scan or with a room, that must not come in open: a door of a
 * room this identity closed (§3.7.5, one room, one state), or, with `below`, any door
 * at all, since the room they came in had been closed (§3.7.6) and every door inside it
 * starts closed until its own OPEN. Only a door that would otherwise be open here
 * (opened by hand, or its secret kept) needs a record. In memory at once, before
 * anything can open it (store/useShards addDiscovered, store/rooms fillRoom).
 */
export function closeArriving(owner: string, items: readonly Hidden[], how?: { below: true }): Promise<boolean> {
  const recs: ClosedRecord[] = []
  for (const h of items) {
    if (h.type !== 'chest' || !h.chest || h.chestId || typeof doorHeightOf(h.inner?.tags) !== 'number') continue
    const lock = h.chest.lockPubkey
    if (closedByMe(owner, h.eventId, lock)) continue
    const room = roomKeyOf(h)
    if (!how?.below && !roomShut(owner, room)) continue
    if (!openedByHand(owner, h.eventId, lock) && !doorSecret(owner, h.eventId)) continue
    recs.push({ owner, doorId: h.eventId, lock, room: room ?? '', shut: true, below: true })
  }
  return writeClosed(recs)
}

/** Read the store again, as another tab may have closed or opened a door since: before any decision to open one. */
export async function refreshClosedDoors(owner: string): Promise<void> {
  await hiddenDecided()
  if (storageMode() === 'indexeddb') await refreshClosed(owner)
  else local = null
  bump()
}

/** Another tab wrote localStorage (local mode): read it again. */
export function reloadLocalClosed(): void { local = null; bump() }

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e: StorageEvent) => { if (e.key === CLOSED_KEY) { local = null; bump() } })
}

/** For tests: this page's memory gone, as a reload leaves it. Nothing on disk is touched. */
export function resetClosedDoors(): void {
  unconfirmed.clear()
  local = null
  readOf.clear()
  bump()
}
