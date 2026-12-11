/**
 * workshopStorage.ts: where the workshop's shard list is kept, and the one
 * place that decides it.
 *
 * The list in the store (useWorkshop's `shards`) stays the source the app
 * reads, synchronously, as it always has. This module keeps it durable:
 *
 *   pending      at load, until hydrateWorkshop() has looked at IndexedDB.
 *                Changes are remembered and written once it has decided.
 *   indexeddb    the library lives in lib/workshopDb.ts, one record per shard.
 *                A change writes only the shards that changed, through one
 *                queue, one transaction at a time.
 *   local        IndexedDB is missing, or the move from localStorage did not
 *                verify: the whole list in localStorage, exactly as before.
 *   unavailable  the library was moved, but IndexedDB will not open this
 *                session: the copy localStorage kept from before the move is
 *                shown, and nothing is saved (a reload tries again).
 *
 * THE MOVE (once per browser). The localStorage list is copied into the
 * database in one transaction, read back in another and compared shard by
 * shard, JSON for JSON, and only when every one matches is the move marked
 * done (in the database, and with a small flag in localStorage). Anything
 * short of that, and the workshop runs on localStorage as it did, with
 * nothing said. The localStorage list is NEVER deleted or written again once
 * the move is marked: it is the backup, frozen. A later release may remove
 * it, when the owner says so.
 *
 * After the move the database is the library. If the localStorage list ever
 * changes after that (only an older build, still open in another tab, would
 * write it), the shards it holds that are newer than the database's are
 * carried in, at the next load (lib/workshopDb.ts mergeLocal).
 *
 * TRUTH about saving. saveNow() resolves true only once everything in the
 * list at the time of the call has committed where the library lives; false
 * when a write failed (QuotaExceededError when the disk share is used up),
 * and the change is still in hand, retried with the next one. Bulk import
 * publishes nothing that has not been saved (store/useShardImport.ts).
 *
 * A NEWER DEPLOY. When the deploy requires a newer workshop schema than this
 * build's (lib/workshopSchema.ts, lib/versionGate.ts savesBlocked), this tab
 * writes nothing: an older bundle may have read a newer shard wrongly, and
 * would save it damaged. Its changes stay in hand, as always when a save
 * fails, and are also held in this tab's sessionStorage (HELD_KEY), which a
 * reload keeps. The build that loads after the reload puts them back
 * (restoreHeld): a shard the library does not have comes back as it was, and
 * a change to a shard the library has comes back as a copy beside it, so a
 * change made by the older bundle is never written over the stored one.
 *
 * TABS. Writes are per shard, so two tabs only ever overwrite each other on
 * the same shard. After each commit a BroadcastChannel names what changed and
 * every other tab reads those records back into its list.
 *
 * COLOURS AS BYTES (workshop schema 3, owner ruling 2026-12-02). The
 * database keeps each shard's colours as whole numbers 0..255, the model in
 * memory as floats 0..1: recordOf writes bytes, parseRecord reads by what the
 * record says (lib/workshopColours.ts). The library a build before schema 3
 * left is converted once, at load, before it is read (smallerColours, lib/
 * workshopDb.ts convertColours): backed up whole, converted, read back and
 * compared, and switched only when every shard matches, all in one
 * transaction. Anything short of that leaves the database exactly as it was,
 * the workshop works on it as before (a record in floats reads as floats),
 * and the next load tries again (not sooner than COLOURS_RETRY_MS after a
 * failure). localStorage and what a save gate holds (HELD_KEY) keep floats:
 * builds before this one read them.
 */

import { GRID_HALF, neededExtent, normalizeStored, uuid, type ShardModel } from 'sno-core/shards'
import { forOlderReaders } from './olderReaders'
import {
  commit, convertColours, databaseExists, fingerprint, localEntries, mergeLocal, newGen, noteReconciled, restoreInto, openWorkshopDb, readAll, readColoursMark, readMigrated, readSome, verifyAndMark,
  type MigratedMeta, type ShardRecord,
} from '../lib/workshopDb'
import { kvCopiesOf, kvGet, kvSet } from '../lib/kvStore'
import { BYTES, coloursToBytes, parseStored } from '../lib/workshopColours'
import { saneGroups } from '../lib/shardGroups'
import { PRE_MOVE_MAX_AGE_MS, PRE_MOVE_TIMEOUT_MS, SAVE_BLOCKED_MESSAGE, checkVersion, lookBeforeSave, savingBlocked, useVersionGate } from '../lib/versionGate'

/** The list as every build before this one kept it, and the backup from now on. */
export const LOCAL_KEY = 'onosendai:shards'
/**
 * Set once the move has verified, in two places that do not share a quota:
 * this localStorage key, which may not fit beside a full backup, and a
 * cookie. Either one says the backup is no longer the library, so a session
 * whose database will not open saves nothing rather than writing localStorage.
 */
export const MOVED_KEY = 'onosendai:shards:moved'
export const MOVED_COOKIE = 'onosendai_shards_moved'
export const CHANNEL = 'onosendai:shards'
/**
 * sessionStorage, this tab only: the changes a newer deploy's save gate
 * refused, as they would be stored, kept across a reload and put back by the
 * build that loads after it (restoreHeld).
 */
export const HELD_KEY = 'onosendai:workshop:held'

export type ShardStorage = 'pending' | 'indexeddb' | 'local' | 'unavailable'

/** What the store gives this module: its list, a way to replace it, and where to say a save failed. */
export interface StorageHost {
  shards: () => ShardModel[]
  replace: (list: ShardModel[]) => void
  /** A save failed (a line to show), or saving works again (null). */
  report: (message: string | null) => void
  /** The shard on the bench, which another tab's delete does not take from under you. */
  protect: () => string | null
  /** A line to show once. */
  notice: (message: string) => void
  /**
   * These shards were replaced by the library's own copies (a late load taken
   * in place, adoptLate): what the bench holds of them from before (undo,
   * redo, what is picked) is let go, so an undo never puts an old copy back
   * over the library's.
   */
  forget?: (ids: ReadonlySet<string>) => void
  /** File a copy put back beside a shard (HELD_COPY_SUFFIX) in that shard's folder. Called before the copy joins the list. */
  fileCopy?: (copy: string, source: string) => void
}

const FULL = 'Workshop storage is full. Your latest changes are only in this tab until there is room.'
const UNAVAILABLE = 'Your shards\' storage could not be opened, so saving is off for now and this is the copy kept in the older storage. Reload to try again.'
const MOVED_ELSEWHERE = 'Your shards moved to new storage in another tab. Reload this tab to keep saving.'
const LOST = 'This browser cleared the storage your shards were in. The copy kept before they moved is back; a tab still open with newer work puts it back when it next saves.'
/** The line while the library reads: LOADING SHARDS, then how far it has got once the count is known. */
export const LOADING = 'LOADING SHARDS'
/** The line while the library's colours become bytes, once (smallerColours). */
export const SHRINKING = 'MAKING YOUR SHARDS SMALLER TO LOAD FASTER'
const LOADING_REASON = 'Your shards are still loading'
/** "LOADING SHARDS · 640 / 1,180". */
export function loadingLine(done: number, total: number | null, label: string = LOADING): string {
  if (total === null) return label
  const n = (x: number): string => x.toLocaleString('en-US')
  return `${label} · ${n(Math.min(done, total))} / ${n(total)}`
}
/** "MAKING YOUR SHARDS SMALLER TO LOAD FASTER · 40%". */
export function shrinkingLine(done: number, total: number | null): string {
  if (!total) return SHRINKING
  return `${SHRINKING} · ${Math.min(100, Math.floor((done * 100) / total))}%`
}
/**
 * When converting the colours last failed here, and how many times in a row
 * (smallerColours): "<ms>:<count>". In localStorage and in a cookie, as the
 * move's flag is (MOVED_KEY): a localStorage full with the frozen backup list
 * has no room even for this, and then only the cookie remembers.
 */
export const COLOURS_FAILED_KEY = 'onosendai:workshop:coloursFailed'
export const COLOURS_FAILED_COOKIE = 'onosendai_colours_failed'
/**
 * After a conversion that failed for a reason that will likely come again (no
 * room, or a check that did not match), loads go on without trying for this
 * long, longer each time it fails again: each try costs a phone a long load.
 */
export const COLOURS_RETRY_MS = [6 * 60 * 60_000, 24 * 60 * 60_000, 7 * 24 * 60 * 60_000]
const COLOURS_FAILED = 'Your shards are all here. Making them smaller to load faster did not finish on this device; it tries again later.'

function readColoursFailed(): { at: number; count: number } {
  const parse = (v: string | null | undefined): { at: number; count: number } => {
    const [at, count] = String(v ?? '').split(':').map(Number)
    return { at: Number.isFinite(at) ? at : 0, count: Number.isInteger(count) && count > 0 ? count : at ? 1 : 0 }
  }
  let a = { at: 0, count: 0 }
  let b = { at: 0, count: 0 }
  try { a = parse(localStorage.getItem(COLOURS_FAILED_KEY)) } catch { /* the cookie may say */ }
  try {
    if (typeof document !== 'undefined') b = parse(document.cookie.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COLOURS_FAILED_COOKIE}=`))?.slice(COLOURS_FAILED_COOKIE.length + 1))
  } catch { /* no cookie */ }
  return a.at >= b.at ? a : b
}

function writeColoursFailed(v: { at: number; count: number } | null): void {
  const text = v ? `${v.at}:${v.count}` : null
  try { if (text) localStorage.setItem(COLOURS_FAILED_KEY, text); else localStorage.removeItem(COLOURS_FAILED_KEY) } catch { /* the cookie says it */ }
  try {
    if (typeof document !== 'undefined') document.cookie = text ? `${COLOURS_FAILED_COOKIE}=${text}; max-age=${60 * 60 * 24 * 30}; path=/; SameSite=Lax` : `${COLOURS_FAILED_COOKIE}=; max-age=0; path=/; SameSite=Lax`
  } catch { /* localStorage says it */ }
}

/**
 * A failure that a later try would likely meet again: everything but the
 * connection closed under it (another tab's upgrade, the browser). Some
 * browsers say a full disk at commit as UnknownError rather than
 * QuotaExceededError, so the rule names what passes, not what lasts.
 */
const lasting = (e: unknown): boolean => {
  const name = (e as { name?: unknown } | null)?.name
  return name !== 'InvalidStateError' && name !== 'TransactionInactiveError'
}
const TORN = 'Your saved shard list could not be read, so saving is off to keep it exactly as it is.'
const NOT_LOADED = 'Your shards did not load yet: their storage stopped answering. They are not gone. Nothing is saved until they load. If they do not appear, close every other ONOSENDAI tab and window, then reload.'
const HELD_FAILED = 'A new version of ONOSENDAI changed how shards are saved, and your latest changes are too big to hold across a reload. Keep this tab open and copy the shard out before you reload.'
const HELD_REASON = 'A new version changed how shards are saved'
/** A copy put back beside the stored shard is named after it, with this. */
export const HELD_COPY_SUFFIX = ' (unsaved edit)'
/** A load that was given up on landed after all, and some changes made meanwhile were to shards it holds. */
const LATE_COPIES = `Edits made before they did are kept as copies marked${HELD_COPY_SUFFIX}.`
const LATE_KEPT = 'Shards deleted before they did are still here.'

/**
 * The load's own clock (arkinox, 2026-11-22: "no shards show anymore" after
 * a stuck import). The app draws at HYDRATE_WAIT_MS whatever this read is
 * doing; past `slowMs` the workshop shows how far the read has got
 * (loadingLine). A read that goes `stallMs` without a step forward (the
 * database opening, a record arriving) is given up for this session: the
 * workshop says so, saves nothing, and never shows an unfinished read as an
 * empty library. A read still moving is never given up, however long it takes
 * (arkinox, 2026-11-30: a phone gave up a library of about 1,200 kit shards
 * at the old fixed 25 s, though it was still reading). If one given up lands
 * after all, it is taken in place (adoptLate): no reload. In one object so a
 * test can shorten it.
 */
export const loadTiming = { slowMs: 4_000, stallMs: 25_000 }

let host: StorageHost | null = null
let mode: ShardStorage = 'pending'
let db: IDBDatabase | null = null
/** What the list held when it was last handed over, by id: the reference tells a changed shard from one left alone. */
let handed = new Map<string, ShardModel>()
/** Changes not yet committed: the model to write, or null to delete. */
const pending = new Map<string, ShardModel | null>()
/** Each shard's place in the list, as stored. */
const seqs = new Map<string, number>()
let nextSeq = 0
/** The short reason the last save failed, for bulk import's row; null when the last one worked. */
let failure: string | null = null
let skipped = 0
let persistAsked = false
let channel: BroadcastChannel | null = null
let hydrating: Promise<ShardStorage> | null = null
/** A commit is being written now. */
let inFlight = false
/** The database was opened again after the first time: check it still holds the library before writing. */
let reopened = false
let opens = 0
/** The generation of the database this tab loaded its list from (lib/workshopDb.ts MigratedMeta.gen). */
let gen = ''
/** Ids other tabs committed while this one was still loading, read in once it has. */
const heard = { put: new Set<string>(), del: new Set<string>() }
/** Why nothing is saved while unavailable. */
let offline = { message: UNAVAILABLE, reason: 'Workshop storage could not be opened' }
/** The load was given up (loadTiming) and its read may still land: what other tabs commit meanwhile is kept for it. */
let gaveUp = false
/**
 * Each shard added while the library was not in, as it was when added: a
 * shard added under an id the library holds (OPEN IN WORKSHOP, a tutorial
 * piece, a TAKE) and left as it came is a copy of one you keep, and dropped;
 * one worked on since is kept beside it as a copy. Never dropped when it
 * differs.
 */
const firstAdded = new Map<string, ShardModel>()
/** A shard as stored, whatever its time. */
const sameShard = (a: ShardModel, b: ShardModel): boolean => storedJson({ ...a, updatedAt: 0 }) === storedJson({ ...b, updatedAt: 0 })
/** Said when work on a shard the library holds, done before it loaded, is kept beside it. */
const EARLY_COPIES = `Edits made while your shards were loading are kept as copies marked${HELD_COPY_SUFFIX}.`
/** What the list held when the load was given up (the backup copy), to tell a real edit made on it from a shard only touched. */
let shownAtGiveUp = new Map<string, ShardModel>()
/** The read's progress, for the line and the stall clock. */
const progress = { done: 0, total: null as number | null, at: 0, label: LOADING }
let decided: () => void = () => {}
const ready = new Promise<void>((resolve) => { decided = resolve })

/** Bulk imports running now: while any is, nothing is broadcast until the last ends. */
let bulk = 0
/** Of those, the ones whose saves gate nothing (PUBLISH off): while any is, commits ask for relaxed durability (lib/workshopDb.ts RELAXED). */
let relaxedBulk = 0

/**
 * A bulk import starts: until the returned function is called, each commit
 * is written without a disk sync of its own. Every change still goes through
 * the one queue, one transaction at a time, and saveNow() still resolves
 * only once its commit has completed. Calling the end twice ends it once.
 */
export function bulkWrites(opts: { relaxed?: boolean } = {}): () => void {
  bulk++
  if (opts.relaxed) relaxedBulk++
  let ended = false
  return () => {
    if (ended) return
    ended = true
    bulk--
    if (opts.relaxed) relaxedBulk--
    // What was held while it ran goes to the other tabs once, now.
    if (bulk === 0 && (held.put.size || held.del.size)) {
      const put = [...held.put]
      const del = [...held.del]
      held.put.clear()
      held.del.clear()
      announce(put, del)
    }
  }
}
/** What committed during a bulk import, told to the other tabs when it ends: the latest word per id. */
const held = { put: new Set<string>(), del: new Set<string>() }

/** Which storage the library is in now. */
export function storageMode(): ShardStorage { return mode }
/** Records in the database that could not be read at load, and were left as they are. */
export function skippedRecords(): number { return skipped }
/** Why the last save failed, short, for a list row; null when it worked. */
export function saveFailure(): string | null { return failure }

/** One stored shard, as the workshop has always read one; null when it is not one. */
export function normalizeOne(s: unknown): ShardModel | null {
  try {
    const x = s as ShardModel | null
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !Array.isArray(x.vertices)) return null
    const n = normalizeStored(x)
    // The workshop's own groups (lib/shardGroups.ts), read back only as far as they fit this shard.
    return saneGroups({ ...n, extent: Number.isInteger(n.extent) ? n.extent : Math.max(GRID_HALF, neededExtent(n)) })
  } catch { return null }
}

function readLocalRaw(): string | null {
  return kvGet(LOCAL_KEY)
}

/** The localStorage list, each shard on its own: one that cannot be read is one shard left out, not all of them. */
export function loadLocal(): ShardModel[] {
  const raw = readLocalRaw()
  if (!raw) return []
  let list: unknown
  try { list = JSON.parse(raw) } catch { return [] }
  if (!Array.isArray(list)) return []
  return list.map(normalizeOne).filter((s): s is ShardModel => s !== null)
}

function movedFlag(): boolean {
  try { if (localStorage.getItem(MOVED_KEY)) return true } catch { /* the cookie may say */ }
  try { return typeof document !== 'undefined' && document.cookie.split(';').some((c) => c.trim().startsWith(`${MOVED_COOKIE}=`)) } catch { return false }
}

/**
 * The list the store starts with, and the storage it starts in. Without
 * IndexedDB at all, localStorage, decided now. Otherwise pending, with
 * nothing in it: the database is read before the app draws (main.tsx), and
 * the localStorage list, which may be the backup by now, is never shown as
 * the library before that read has said it is.
 */
export function initialShards(): ShardModel[] {
  if (typeof indexedDB === 'undefined') {
    mode = 'local'
    decided()
    return loadLocal()
  }
  mode = 'pending'
  return []
}

/** Hand the store over; called once, right after it is made. */
export function attach(h: StorageHost): void {
  host = h
  handed = new Map(h.shards().map((s) => [s.id, s]))
}

/** Note what changed since the list was last handed over. */
function diff(list: readonly ShardModel[]): void {
  // localStorage writes the whole list, but keeps the changes in hand too:
  // when a write's look learns that saving is refused, they are what is held
  // (holdBack). writeLocal lets them go once written.
  const next = new Map<string, ShardModel>()
  const adding = mode === 'pending' || lateRead()
  for (const s of list) {
    next.set(s.id, s)
    if (handed.get(s.id) !== s) {
      pending.set(s.id, s)
      // Added while the library is not in (or the read was given up): kept as first added, to tell later work on it (withPending, adoptLate).
      if (adding && !handed.has(s.id) && !firstAdded.has(s.id)) firstAdded.set(s.id, s)
    }
  }
  for (const id of handed.keys()) if (!next.has(id)) pending.set(id, null)
  handed = next
}

function session(): Storage | null {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage } catch { return null }
}

/** What HELD_KEY holds: each shard as it would be stored, by id. Nothing readable is an empty map. */
function readHeld(): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>()
  try {
    const raw = session()?.getItem(HELD_KEY)
    if (!raw) return out
    const data = JSON.parse(raw) as { shards?: unknown }
    if (!Array.isArray(data?.shards)) return out
    for (const m of data.shards) {
      if (m && typeof m === 'object' && typeof (m as { id?: unknown }).id === 'string') out.set((m as { id: string }).id, m as Record<string, unknown>)
    }
  } catch { /* unreadable: nothing held */ }
  return out
}

function clearHeld(): void {
  try { session()?.removeItem(HELD_KEY) } catch { /* nothing to clear */ }
}

/** Take these ids out of what HELD_KEY holds: their held change has been dealt with (put back as a copy, or dropped). */
function dropHeld(ids: Iterable<string>): void {
  const stash = readHeld()
  let changed = false
  for (const id of ids) if (stash.delete(id)) changed = true
  if (!changed) return
  try {
    const store = session()
    if (!store) return
    if (stash.size) store.setItem(HELD_KEY, JSON.stringify({ v: 1, shards: [...stash.values()] }))
    else store.removeItem(HELD_KEY)
  } catch (e) {
    console.warn(`[workshop] could not update the changes held across a reload: ${describe(e)}`)
  }
}

/** A change to a shard the library holds, put back beside it as a copy under a new id, filed in the shard's folder. */
function copyBeside(m: ShardModel): ShardModel {
  const copy = { ...m, id: uuid(), name: `${m.name.slice(0, 64 - HELD_COPY_SUFFIX.length)}${HELD_COPY_SUFFIX}` }
  try { host?.fileCopy?.(copy.id, m.id) } catch (e) { console.warn(`[workshop] could not file the copy in its folder: ${describe(e)}`) }
  return copy
}

/**
 * Saving is refused (a newer deploy's save gate): the changes in hand stay in
 * hand, and go into this tab's sessionStorage too, so a reload brings them
 * back. A shard deleted here is taken out of what is held, never deleted
 * from the library. Said once per change: the bar asks for the reload, the
 * line says whether the changes are held.
 */
function holdBack(): void {
  const stash = readHeld()
  let changed = false
  for (const [id, m] of pending) {
    if (m) { stash.set(id, forOlderReaders(m) as unknown as Record<string, unknown>); changed = true }
    else if (stash.delete(id)) changed = true
  }
  if (changed) {
    try {
      const store = session()
      if (!store) throw new Error('no sessionStorage')
      if (stash.size) store.setItem(HELD_KEY, JSON.stringify({ v: 1, shards: [...stash.values()] }))
      else store.removeItem(HELD_KEY)
      holdFailed = false
    } catch (e) {
      console.warn(`[workshop] could not hold the refused changes across a reload: ${describe(e)}`)
      holdFailed = true
    }
  }
  if (stash.size || holdFailed) report(holdFailed ? HELD_FAILED : SAVE_BLOCKED_MESSAGE, HELD_REASON)
}

/** The last hold did not fit in sessionStorage: a reload would lose the changes, so the browser asks before one. */
let holdFailed = false

/**
 * The look before a write (lib/versionGate.ts lookBeforeSave): editing never
 * waits, only the write does, at most PRE_MOVE_TIMEOUT_MS about once a minute.
 * Refused: what is in hand is held, and nothing is written.
 */
async function mayWrite(): Promise<boolean> {
  const look = lookBeforeSave()
  if (look instanceof Promise ? await look : look) return true
  holdBack()
  return false
}

/** A shard as it is stored, for comparing one held with one in the list. */
const storedJson = (m: unknown): string => JSON.stringify(forOlderReaders(m as ShardModel))
/** A shard's content as stored, whatever its id, name and time. */
const contentOf = (m: ShardModel): string => storedJson({ ...m, id: '', name: '', updatedAt: 0 })
/** Whether `s` is a copy of the held `m` already put back (its stash not cleared since): another id, the same content, its name with HELD_COPY_SUFFIX. */
const putBackBefore = (s: ShardModel, content: string, m: ShardModel, mContent: string): boolean =>
  s.id !== m.id && content === mContent && s.name.endsWith(HELD_COPY_SUFFIX) && m.name.startsWith(s.name.slice(0, -HELD_COPY_SUFFIX.length))

let restoring: Promise<void> | null = null

/**
 * After a reload: put back what a save gate held in this tab (holdBack). Only
 * once the deploy has been asked and does not refuse this build too (no
 * answer lets it go, as everywhere in the gate). A held shard the list does
 * not have comes back under its own id; one the list has, unchanged, is
 * dropped; one the list has, changed, comes back as a copy beside it, named
 * with HELD_COPY_SUFFIX. What was held is cleared only once all of it has
 * saved.
 */
export function restoreHeld(): Promise<void> {
  // Cleared after it settles, never inside it: a run with nothing held ends at once.
  if (!restoring) restoring = putBack().finally(() => { restoring = null })
  return restoring
}

async function putBack(): Promise<void> {
  try {
    if (!readHeld().size) return
    await checkVersion({ maxAgeMs: PRE_MOVE_MAX_AGE_MS, timeoutMs: PRE_MOVE_TIMEOUT_MS })
    if (!host || (mode !== 'indexeddb' && mode !== 'local')) return
    const stash = readHeld()
    const list = host.shards()
    const byId = new Map(list.map((s) => [s.id, s]))
    const contents = list.map((s) => [s, contentOf(s)] as const)
    const back: ShardModel[] = []
    // Held changes to shards the list holds: dealt with here, as a copy or as nothing to keep.
    const settled: string[] = []
    for (const raw of stash.values()) {
      const m = normalizeOne(raw)
      if (!m) continue
      const have = byId.get(m.id)
      if (have) settled.push(m.id)
      if (have && (storedJson(have) === storedJson(m) || storedJson(have) === storedJson(raw))) continue
      const mContent = contentOf(m)
      if (have && contents.some(([s, c]) => putBackBefore(s, c, m, mContent))) continue
      // Never over the stored shard, refused or not: a change to a shard the library holds comes back beside it.
      const restored = have ? copyBeside(m) : m
      back.push(restored)
      contents.push([restored, mContent])
    }
    const next = back.length ? [...list, ...back] : list
    if (back.length) {
      host.replace(next)
      const names = back.slice(0, 3).map((s) => s.name).join(', ')
      host.notice(`Your unsaved changes from before the reload are back: ${names}${back.length > 3 ? ` and ${back.length - 3} more` : ''}.`)
    }
    if (savingBlocked()) {
      // Still refused (the reload came back to an older build): nothing is
      // written. What came back is held again under its own id (a copy, or a
      // shard the library does not have), so the next edit is made on it and
      // the next reload brings it back once; the held change it replaced goes.
      dropHeld(settled)
      if (back.length) persist(next)
      else holdBack()
      return
    }
    if (back.length) persist(next)
    if (await saveNow()) clearHeld()
  } catch (e) {
    console.warn(`[workshop] could not put back the changes held across the reload: ${describe(e)}`)
  }
}

function report(message: string | null, reason: string | null): void {
  failure = reason
  host?.report(message)
}

function writeLocal(list: readonly ShardModel[]): boolean {
  // Only ever while localStorage is the library: once the move is marked, the
  // list there is the backup, and nothing writes it again.
  if (mode !== 'local') return false
  if (savingBlocked()) return false
  try {
    kvSet(LOCAL_KEY, JSON.stringify(list.map(forOlderReaders)))
    pending.clear()
    if (failure) report(null, null)
    return true
  } catch {
    report(FULL, 'Workshop storage is full')
    return false
  }
}

/**
 * The store's list changed: keep it. Returns at once; in IndexedDB the write
 * follows through the queue, and a failure is reported to the store.
 */
export function persist(list: readonly ShardModel[]): void {
  diff(list)
  if (savingBlocked()) { holdBack(); return }
  if (mode === 'local') {
    // The look before the write: in hand (a recent answer), at once, so a
    // change is in localStorage when this returns, as it always was; else
    // the write waits for it.
    const look = lookBeforeSave()
    if (look instanceof Promise) void look.then((ok) => { if (!ok) holdBack(); else if (host) writeLocal(host.shards()) })
    else if (look) writeLocal(list)
    else holdBack()
    return
  }
  if (mode === 'indexeddb') { void flush(); return }
  if (mode === 'unavailable') report(offline.message, offline.reason)
  // A change made before the read (a TAKE, the tutorial's pieces) is written only once the read has landed: start it.
  if (mode === 'pending') needWorkshop()
}

/** Resolves true once the list as it is now has committed; false when it could not be. */
export async function saveNow(): Promise<boolean> {
  if (mode === 'pending') await ready
  if (!host) return false
  if (savingBlocked()) { diff(host.shards()); holdBack(); return false }
  if (mode === 'local') {
    diff(host.shards())
    return (await mayWrite()) && writeLocal(host.shards())
  }
  diff(host.shards())
  if (mode === 'unavailable') { report(offline.message, offline.reason); return false }
  return flush()
}

/** The write queue: one commit at a time; a flush asked for while one waits to start rides with it. */
let chain: Promise<unknown> = Promise.resolve()
let queued: Promise<boolean> | null = null

function flush(): Promise<boolean> {
  if (queued) return queued
  const step = chain.then(() => { queued = null; return commitPending() })
  queued = step
  chain = step.catch(() => false)
  return step
}

function seqFor(id: string): number {
  let s = seqs.get(id)
  if (s === undefined) { s = nextSeq++; seqs.set(id, s) }
  return s
}

function describe(e: unknown): string {
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e)
}

function isQuota(e: unknown): boolean {
  const name = (e as { name?: unknown } | null)?.name
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED'
}

async function database(): Promise<IDBDatabase> {
  if (db) return db
  const d = await openWorkshopDb()
  watch(d)
  if (opens++ > 0) reopened = true
  db = d
  return d
}

function watch(d: IDBDatabase): void {
  // A newer build upgrading the database in another tab: step aside, and
  // open again on the next write. A connection the browser closed: the same.
  // Deleted (newVersion null) or closed by the browser: the database may be
  // gone, so it is opened and checked at once, and this tab's shards put back
  // if it was. Once per event, never on a timer. An upgrade by a newer build
  // is left for the next write.
  d.onversionchange = (ev) => {
    d.close()
    if (db === d) db = null
    if (ev.newVersion === null) void recheck()
  }
  d.onclose = () => { if (db === d) { db = null; void recheck() } }
}

function recheck(): Promise<boolean> {
  return mode === 'indexeddb' ? flush() : Promise.resolve(false)
}

/**
 * A database opened again mid-session (the browser closed the connection, or
 * a newer build upgraded it) may not be the one the library was read from:
 * storage pressure or a cleared site can take it away whole. Without its mark
 * it holds nothing of ours, so every shard in this tab goes into the next
 * write, and the mark is put back, before anything else is written.
 */
async function checkStillThere(d: IDBDatabase): Promise<boolean> {
  if (!reopened) return false
  const mark = await readMigrated(d)
  if (mark && mark.gen === gen) { reopened = false; return false }
  console.warn('[workshop] the database is not the one this tab loaded from: putting every shard in this tab back')
  const list = host?.shards() ?? []
  const batch = new Map<string, ShardModel | null>(list.map((s) => [s.id, s]))
  for (const [id, m] of pending) if (m === null) batch.set(id, null)
  const records = [...batch].filter(([, m]) => m).map(([id, m]) => recordOf(id, m!))
  const deletes = [...batch].filter(([, m]) => m === null).map(([id]) => id)
  // The shards and, when there is none, the mark: one transaction. The mark
  // is a fresh generation, so every other tab that read the cleared database
  // puts its own shards back too. Its localStorage fingerprint matches
  // nothing, so the next load checks localStorage for later shards again.
  const res = await restoreInto(d, records, deletes, { ...metaFor(null, records.length), lsLength: -1 })
  gen = res.gen
  for (const [id, m] of batch) if (pending.get(id) === m) pending.delete(id)
  reopened = false
  announce(records.map((r) => r.id), deletes)
  // Where the database had a newer copy (another tab put it back first), this tab takes that one.
  if (res.newer.length) await refresh(res.newer, [])
  return true
}

/** A shard as the database keeps it: its colours as bytes (lib/workshopColours.ts), and the record saying so. */
function recordOf(id: string, m: ShardModel): ShardRecord {
  return { id, seq: seqFor(id), updatedAt: typeof m.updatedAt === 'number' && Number.isFinite(m.updatedAt) ? m.updatedAt : 0, json: JSON.stringify(coloursToBytes(forOlderReaders(m))), colours: BYTES }
}

async function commitPending(): Promise<boolean> {
  if (mode !== 'indexeddb') return false
  // The deploy is asked before anything is written (a recent answer is
  // reused): a build it refuses writes nothing, and holdBack keeps the changes.
  if (!(await mayWrite())) return false
  // Nothing in hand and the database still the one read: saved. A
  // connection that was closed is opened and checked first, so "saved"
  // never stands on a database that was cleared.
  if (pending.size === 0 && db !== null && !reopened) return true
  inFlight = true
  try {
    // One more try, at once, when the connection was closed under the write:
    // the database is opened again. Never more, and never on a timer.
    for (let attempt = 0; ; attempt++) {
      const batch = new Map<string, ShardModel | null>()
      const puts: ShardRecord[] = []
      const deletes: string[] = []
      try {
        const d = await database()
        // Learned while the database opened: checkStillThere writes too.
        if (savingBlocked()) { holdBack(); return false }
        await checkStillThere(d)
        if (savingBlocked()) { holdBack(); return false }
        for (const [id, m] of pending) batch.set(id, m)
        for (const [id, m] of batch) {
          if (m) puts.push(recordOf(id, m))
          else deletes.push(id)
        }
        if (batch.size) await commit(d, puts, deletes, Date.now(), relaxedBulk > 0 ? 'relaxed' : 'strict')
      } catch (e) {
        if (attempt === 0 && !isQuota(e)) {
          console.warn(`[workshop] write failed, opening the database again for one more try: ${describe(e)}`)
          const was = db
          db = null
          try { was?.close() } catch { /* already closed */ }
          continue
        }
        console.warn(`[workshop] could not save ${batch.size} shard change(s), kept for the next save: ${describe(e)}`)
        if (isQuota(e)) report(FULL, 'Workshop storage is full')
        else report(`Your latest changes could not be saved (${describe(e)}). They are only in this tab for now.`, 'Workshop storage refused it')
        return false
      }
      // What changed again while this was writing stays for the next one.
      for (const [id, m] of batch) if (pending.get(id) === m) pending.delete(id)
      if (failure) report(null, null)
      askToPersist()
      announce(puts.map((r) => r.id), deletes)
      return true
    }
  } finally {
    inFlight = false
  }
}

/**
 * Ask the browser to keep this storage, once: a library of kit size is worth
 * not being evicted under disk pressure. A refusal changes nothing here, and
 * is not said: the workshop works the same either way.
 */
function askToPersist(): void {
  if (persistAsked) return
  persistAsked = true
  try {
    const sm = typeof navigator !== 'undefined' ? navigator.storage : undefined
    if (!sm || typeof sm.persist !== 'function') return
    void (async () => {
      try { if (!(await sm.persisted?.())) await sm.persist() } catch { /* refused: best effort only */ }
    })()
  } catch { /* no storage manager */ }
}

function announce(put: string[], del: string[]): void {
  if (!put.length && !del.length) return
  // During a bulk import, held and told once at its end: every word wakes
  // each other tab to read, and a tab frozen mid-read holds the store from
  // the import's next commit (arkinox, 2026-11-22: "copied 4 instantly, then
  // got stuck", his tablet).
  if (bulk > 0) {
    for (const id of del) { held.del.add(id); held.put.delete(id) }
    for (const id of put) { held.put.add(id); held.del.delete(id) }
    return
  }
  try { channel?.postMessage({ put, del }) } catch { /* closed */ }
}

/** Another tab marked the move: a tab still on localStorage stops writing it, at once. */
function movedElsewhere(): void {
  if (mode !== 'local') return
  console.warn('[workshop] another tab moved the shards to IndexedDB: this tab stops saving to localStorage')
  mode = 'unavailable'
  offline = { message: MOVED_ELSEWHERE, reason: 'Your shards moved in another tab: reload' }
  report(offline.message, offline.reason)
}

/**
 * Hear the other tabs: opened before this tab reads the database, so a
 * commit made while it reads is not missed (it is read in once this tab has
 * its list), and the moment another tab marks the move.
 */
let listening = false
function listen(): void {
  if (listening) return
  listening = true
  if (typeof window !== 'undefined') {
    try {
      window.addEventListener('storage', (ev) => { if (ev.key === MOVED_KEY && ev.newValue) movedElsewhere() })
      // A write still in hand when the tab closes would be lost: the browser
      // asks first (where it lets a page ask: iOS Safari does not).
      window.addEventListener('beforeunload', (ev) => {
        // Refused by a newer deploy and held across the reload (holdBack): the reload is what the bar asks for, so no warning.
        const held = savingBlocked() && !holdFailed
        if (!held && (mode === 'indexeddb' || mode === 'pending') && (pending.size > 0 || inFlight)) { ev.preventDefault(); ev.returnValue = '' }
      })
    } catch { /* no window events */ }
  }
  if (typeof BroadcastChannel === 'undefined') return
  try {
    channel = new BroadcastChannel(CHANNEL)
    channel.onmessage = (ev: MessageEvent) => {
      const data = ev.data as { put?: unknown; del?: unknown; moved?: unknown } | null
      if (data?.moved === true) { movedElsewhere(); return }
      const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
      // Still loading, or hidden: read in later. A hidden tab may be frozen
      // by the browser in the middle of a read, and a read left open holds
      // the shards' store: the tab that wrote could not commit again until
      // this one woke (arkinox, 2026-11-22, an import that stopped after four
      // shards on his tablet). It reads them once it is shown.
      if (mode === 'pending' || lateRead() || hiddenNow()) {
        // The latest word on an id wins: a delete and then a put of one id (the same kit imported again) is a put.
        for (const id of ids(data?.del)) { heard.del.add(id); heard.put.delete(id) }
        for (const id of ids(data?.put)) { heard.put.add(id); heard.del.delete(id) }
        return
      }
      void refresh(ids(data?.put), ids(data?.del))
    }
  } catch { channel = null }
  try {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (hiddenNow()) return
        // Back from the background: time spent hidden or frozen is not a stall.
        if (mode === 'pending') progress.at = Date.now()
        else if (!lateRead()) replayHeard()
      })
    }
  } catch { /* no document */ }
}

/** Given up on, and the read may still land and be taken in place (adoptLate). */
function lateRead(): boolean { return gaveUp && mode === 'unavailable' }

function hiddenNow(): boolean {
  try { return typeof document !== 'undefined' && document.visibilityState === 'hidden' } catch { return false }
}

/** What other tabs committed while this one loaded. */
function replayHeard(): void {
  if (!heard.put.size && !heard.del.size) return
  // Shown again later: read then (listen).
  if (hiddenNow()) return
  const put = [...heard.put]
  const del = [...heard.del]
  heard.put.clear()
  heard.del.clear()
  void refresh(put, del)
}

/** Another tab committed these: read them back into this tab's list, unless this tab has its own change to them in hand. */
async function refresh(put: string[], del: string[]): Promise<void> {
  if (mode !== 'indexeddb' || !host) return
  let records: Map<string, ShardRecord>
  try { records = await readSome(await database(), put) } catch (e) {
    console.warn(`[workshop] could not read another tab's change: ${describe(e)}`)
    return
  }
  if (mode !== 'indexeddb' || !host) return
  let list = host.shards().slice()
  let changed = false
  for (const id of put) {
    if (pending.has(id)) continue
    const r = records.get(id)
    if (!r) continue
    const m = parseRecord(r)
    if (!m) continue
    seqs.set(id, r.seq)
    nextSeq = Math.max(nextSeq, r.seq + 1)
    const at = list.findIndex((s) => s.id === id)
    if (at >= 0) list[at] = m
    else list.push(m)
    handed.set(id, m)
    changed = true
  }
  const keep = host.protect()
  for (const id of del) {
    if (pending.has(id) || id === keep || !list.some((s) => s.id === id)) continue
    list = list.filter((s) => s.id !== id)
    handed.delete(id)
    changed = true
  }
  if (changed) host.replace(list)
}

function parseRecord(r: ShardRecord): ShardModel | null {
  let raw: unknown
  // Colours as the record says: bytes since schema 3, floats before (lib/workshopColours.ts).
  try { raw = parseStored(r.json, r.colours) } catch { return null }
  const m = normalizeOne(raw)
  return m && m.id === r.id ? m : null
}

/**
 * The list now: what was stored, with this session's own changes made before
 * the load answered on top.
 *
 * Except a shard the library already holds. The list starts empty while the
 * read is out, so every change made meanwhile is a shard added then (or one
 * added and taken off again), and one under an id the library has is a copy
 * of a shard you already keep: OPEN IN WORKSHOP on your own published object
 * (hud/stash.ts), the tutorial's pieces (tutorial/director.ts), a TAKE's
 * pieces. The library's copy may be newer than that one (edited here since it
 * was published), and it stays: never written over. Left as it came
 * (firstAdded), the added one is dropped; worked on since (a rename, an edit),
 * it is kept beside the stored one as a copy marked HELD_COPY_SUFFIX.
 * The read now starts after the first frame (boot.tsx), so such a tap can
 * come before it lands.
 */
function withPending(stored: ShardModel[]): ShardModel[] {
  let list = stored.slice()
  const kept = new Map(stored.map((s) => [s.id, s]))
  let dropped = 0
  let copies = 0
  for (const [id, m] of [...pending]) {
    const have = kept.get(id)
    if (have) {
      pending.delete(id)
      if (m === null) { dropped++; continue }
      // Left as it came, or the same as the stored one: nothing of yours to keep.
      const first = firstAdded.get(id)
      if ((first && sameShard(first, m)) || sameShard(have, m)) { dropped++; continue }
      // Worked on since it was added: kept beside the stored one, never over it.
      const copy = copyBeside(m)
      list.push(copy)
      pending.set(copy.id, copy)
      copies++
      continue
    }
    if (m === null) { list = list.filter((s) => s.id !== id); continue }
    const at = list.findIndex((s) => s.id === id)
    if (at >= 0) list[at] = m
    else list.push(m)
  }
  if (dropped) console.warn(`[workshop] ${dropped} shard(s) added while the library was reading are already in it; the stored copies stay`)
  if (copies) {
    console.warn(`[workshop] ${copies} shard(s) added while the library was reading under ids it holds, and edited since, are kept as copies`)
    host?.notice(EARLY_COPIES)
  }
  return list
}

function become(next: ShardStorage, list: ShardModel[]): void {
  mode = next
  // The library is in (or localStorage is): what was added before it has been dealt with. Kept while given up, for adoptLate.
  if (next !== 'unavailable') firstAdded.clear()
  // "Still loading" was said; it is decided now (a line that follows says why, if anything is wrong).
  if (failure === LOADING_REASON) report(null, null)
  handed = new Map(list.map((s) => [s.id, s]))
  host?.replace(list)
  decided()
}

/** No database this session. */
function withoutDatabase(why: unknown, moved: boolean): ShardStorage {
  // Decided already (the load was given up on, loadTiming): a late failure changes nothing.
  if (mode !== 'pending') return mode
  if (moved) {
    // The library is in the database and the database is out of reach: show
    // the copy from before the move rather than an empty workshop, and save
    // nothing over anything.
    console.warn(`[workshop] IndexedDB unavailable after the move, saving is off this session: ${describe(why)}`)
    become('unavailable', withPending(loadLocal()))
    report(offline.message, offline.reason)
    return mode
  }
  // A list there that cannot be read is never taken for an empty library:
  // writing the next change would put a list over it. Nothing is saved.
  const raw = readLocalRaw()
  if (raw !== null && localEntries(raw) === null) {
    console.warn(`[workshop] the localStorage list cannot be read, so saving is off this session: ${describe(why)}`)
    offline = { message: TORN, reason: 'Your saved shard list could not be read' }
    become('unavailable', withPending([]))
    report(offline.message, offline.reason)
    return mode
  }
  console.warn(`[workshop] staying on localStorage: ${describe(why)}`)
  // The list starts empty while pending (initialShards): localStorage is the
  // library after all, so it is read now, with any change made meanwhile.
  const list = withPending(loadLocal())
  const changed = pending.size > 0
  // Refused by a newer deploy: the changes made meanwhile are held, not dropped.
  if (changed && savingBlocked()) holdBack()
  pending.clear()
  become('local', list)
  // Whatever changed before this answered is written now, as it would have
  // been; with nothing changed, the list there is left exactly as it is.
  if (host && changed) writeLocal(list)
  return mode
}

function metaFor(raw: string | null, count: number): MigratedMeta {
  return { gen: newGen(), at: Date.now(), count, lsLength: raw?.length ?? 0, lsHash: raw === null ? 0 : fingerprint(raw) }
}

function flagMoved(): void {
  // A flag of a few bytes: it may not fit beside a full backup, so the cookie
  // says it too (cookies are not counted against localStorage's quota).
  try { localStorage.setItem(MOVED_KEY, new Date().toISOString()) } catch { /* the cookie and the database's mark say it */ }
  try {
    if (typeof document !== 'undefined') document.cookie = `${MOVED_COOKIE}=1; max-age=315360000; path=/; SameSite=Lax`
  } catch { /* the database's mark is the record */ }
}

/** Carry the localStorage list in, verify it, mark it. True when the database is the library now. */
async function move(d: IDBDatabase, raw: string | null): Promise<boolean> {
  const entries = raw === null ? [] : localEntries(raw)
  // A list that does not parse is carried as nothing, and left in
  // localStorage exactly as it is: no build writes over it again. Each page
  // read and each shard written is a step for the load's stall clock.
  const { expected } = await mergeLocal(d, entries ?? [], false, step)
  const res = await verifyAndMark(d, expected, metaFor(raw, expected.size), step)
  if (res.result === 'mismatch') {
    console.warn(`[workshop] the move did not verify (${res.bad.length} of ${expected.size} differ: ${res.bad.slice(0, 5).join(', ')}); staying on localStorage`)
    return false
  }
  flagMoved()
  // A tab still on localStorage stops writing it now; and a library worth
  // moving is worth not being evicted.
  try { channel?.postMessage({ moved: true }) } catch { /* closed */ }
  askToPersist()
  return true
}

/** After the move: shards an older build wrote to localStorage since, newer than the database's, carried in. */
async function rescue(d: IDBDatabase, raw: string, meta: MigratedMeta): Promise<void> {
  if (raw.length === meta.lsLength && fingerprint(raw) === meta.lsHash) return
  const entries = localEntries(raw)
  const { written } = entries ? await mergeLocal(d, entries, true, step) : { written: [] as string[] }
  if (written.length) console.warn(`[workshop] carried in ${written.length} shard(s) written to localStorage after the move`)
  await noteReconciled(d, { ...meta, lsLength: raw.length, lsHash: fingerprint(raw) })
  announce(written, [])
}

/**
 * Decide where the library is, and load it. Called once at startup, after the
 * app's first frame (boot.tsx; before it on /workshop); a second call returns
 * the first one's answer.
 */
export function hydrateWorkshop(): Promise<ShardStorage> {
  if (!hydrating) {
    hydrating = mode === 'pending' ? decide() : Promise.resolve(mode)
    readStarted(hydrating)
    // What a save gate held before a reload comes back once the library is in; the load never waits on it.
    void hydrating.then(() => restoreHeld())
  }
  return hydrating
}

/**
 * The save gate changes its mind (lib/versionGate.ts). Refused now: what is
 * in hand is held at once. Allowed again (a later answer with a lower
 * number, a revert): the refusal's line goes, and what was held is put back
 * and saved.
 */
useVersionGate.subscribe((now, prev) => {
  if (now.savesBlocked === prev.savesBlocked) return
  if (now.savesBlocked) { if (pending.size) holdBack(); return }
  if (failure === HELD_REASON) report(null, null)
  void restoreHeld()
  if (mode === 'indexeddb' && pending.size) void flush()
  else if (mode === 'local' && host && pending.size) writeLocal(host.shards())
})

/**
 * The load while it is reading: started and not yet decided. Null before it
 * starts (a test that never loads) and once it has decided. OPEN WORKSHOP
 * waits on it (useWorkshop openWorkshop), so a tap in the moment after the
 * first frame never opens an empty library or makes a new model in it.
 */
export function workshopReading(): Promise<ShardStorage> | null {
  if (mode !== 'pending') return null
  if (hydrating) return hydrating
  // The app has drawn and its read is about to start (expectWorkshopRead): start it now.
  return readExpected ? hydrateWorkshop() : null
}

let readExpected = false
/**
 * boot.tsx, at the first draw: from now on anything that needs the library
 * starts its read (workshopReading, needWorkshop). Nothing starts it at the
 * first frame any more: with the bench closed nothing on screen shows it, and
 * on a phone its pages cost 0.6 to 1 s of every 5 s for the first 20 s of a
 * load (owner's diag, 2026-12-06), beside the chain and the relays' catch-up.
 * boot.tsx reads it in a quiet moment later if nothing asked first.
 */
export function expectWorkshopRead(): void { readExpected = true }

/**
 * Something on screen needs the library (a hotbar slot holding one of your
 * shards, the bag's SHARDS, a look or chest picker, a blueprint): its read
 * starts once the frame in hand is on screen, if the app has drawn and it has
 * not started, so a slot drawn by the first render does not put the read in
 * front of that render. Safe to call on every render.
 */
export function needWorkshop(): void {
  if (mode !== 'pending' || hydrating || !readExpected) return
  if (typeof requestAnimationFrame !== 'function') { void workshopReading(); return }
  requestAnimationFrame(() => requestAnimationFrame(() => void workshopReading()))
}

let settleRead: ((mode: ShardStorage) => void) | null = null
const readSettled = new Promise<ShardStorage>((resolve) => { settleRead = resolve })
function readStarted(read: Promise<ShardStorage>): void {
  void read.then((m) => settleRead?.(m), () => settleRead?.(mode))
}
/** Resolves when the library's read has finished, whoever started it (boot.tsx marks the boot step `workshop` then). */
export function workshopRead(): Promise<ShardStorage> { return readSettled }

async function decide(): Promise<ShardStorage> {
  listen()
  progress.done = 0
  progress.total = null
  progress.label = LOADING
  progress.at = Date.now()
  // Still pending at slowMs: how far it has got is said, and kept up to date
  // (step). Still pending with no step for stallMs: given up for this session
  // (unavailable), with the backup shown as before and nothing saved; a read
  // that lands after that is taken in place (adoptLate).
  let slow = false
  const slowTimer = setTimeout(() => { if (mode === 'pending') { slow = true; sayProgress(true) } }, loadTiming.slowMs)
  let stallTimer: ReturnType<typeof setTimeout> | undefined
  // The answer at give-up, while the read itself may never finish.
  const gaveUpAnswer = new Promise<ShardStorage>((resolve) => {
    let due = 0
    const arm = (ms: number): void => { due = Date.now() + ms; stallTimer = setTimeout(check, ms) }
    const check = (): void => {
      if (mode !== 'pending') return
      // Hidden, or the timer itself ran late (the tab was frozen, as a phone
      // does in the background): that time is not the read's, so the clock
      // starts again rather than giving up a read that was moving.
      if (hiddenNow() || Date.now() - due > 2_000) progress.at = Date.now()
      const idle = Date.now() - progress.at
      if (idle < loadTiming.stallMs) { arm(loadTiming.stallMs - idle); return }
      console.warn(`[workshop] the load made no progress for ${Math.round(idle / 1000)} s (${progress.done} of ${progress.total ?? '?'} read): saving is off until it lands`)
      offline = { message: NOT_LOADED, reason: 'Your shards have not loaded' }
      gaveUp = true
      const answer = withoutDatabase(new Error('the read stopped answering'), true)
      // The backup's shards only: what was added before the give-up is in hand (pending), not shown from the backup.
      shownAtGiveUp = new Map([...handed].filter(([id]) => !pending.has(id)))
      resolve(answer)
    }
    arm(loadTiming.stallMs)
  })
  sayingProgress = () => { if (slow) sayProgress(false) }
  try {
    return await Promise.race([decideNow(), gaveUpAnswer])
  } finally {
    clearTimeout(slowTimer)
    clearTimeout(stallTimer)
    sayingProgress = () => {}
  }
}

/** The read moved: the stall clock starts again, and the line follows (at most a few times a second). */
function step(done?: number, total?: number): void {
  progress.at = Date.now()
  if (total !== undefined) progress.total = total
  if (done !== undefined) progress.done = done
  sayingProgress()
}
let sayingProgress: () => void = () => {}
let saidAt = 0
function sayProgress(now: boolean): void {
  if (mode !== 'pending') return
  const t = Date.now()
  if (!now && t - saidAt < 200 && progress.done !== progress.total) return
  saidAt = t
  // The conversion says how far it has got as a share: it reads the library twice (convertColours), and "2,362 of 2,362" for 1,181 shards would only puzzle.
  report(progress.label === SHRINKING ? shrinkingLine(progress.done, progress.total) : loadingLine(progress.done, progress.total), LOADING_REASON)
}

async function decideNow(): Promise<ShardStorage> {
  let d: IDBDatabase
  try { d = await database() } catch (e) {
    // Moved, as far as anything can tell: then localStorage is only the
    // backup and is not written. A database that exists at all counts.
    return withoutDatabase(e, movedFlag() || (await databaseExists()) === true)
  }
  step()
  let moved = false
  try {
    let meta = await readMigrated(d)
    step()
    moved = !!meta
    const raw = readLocalRaw()
    if (!meta) {
      // Moved before, and the database holds no mark now: the browser cleared
      // it. The backup is the only copy left, so it comes back in, and that
      // is said rather than passed off as the library.
      const lost = movedFlag()
      let ok = false
      try { ok = await move(d, raw) } catch (e) { console.warn(`[workshop] the move failed: ${describe(e)}`) }
      moved = ok
      // Another tab may have marked it while this one was carrying.
      meta = await readMigrated(d)
      if (!meta) return withoutDatabase(new Error(ok ? 'no mark after the move' : 'the move did not complete'), ok || lost)
      moved = true
      if (lost) { console.warn('[workshop] the database was cleared since the move; restored the backup'); host?.notice(LOST) }
    } else if (raw !== null) {
      try { await rescue(d, raw, meta) } catch (e) { console.warn(`[workshop] could not check localStorage for later shards: ${describe(e)}`) }
    }
    // The database this tab's list comes from: a later reopen is checked against it.
    gen = typeof meta.gen === 'string' ? meta.gen : ''
    if (!movedFlag()) flagMoved()
    step()
    // Once per device: the colours become bytes before the library is read, so this read is already the smaller one.
    await smallerColours(d)
    // Each page parsed as it lands (lib/workshopDb.ts readAll) and its JSON
    // let go: a big library is many short tasks, is never held as text and as
    // shards at once, and each page moves the line and the stall clock.
    const parsed: Array<{ id: string; seq: number; m: ShardModel | null }> = []
    const seen = new Set<string>()
    let read = 0
    const { records, malformed } = await readAll(d, (page) => {
      for (const r of page) { parsed.push({ id: r.id, seq: r.seq, m: parseRecord(r) }); seen.add(r.id) }
      read += page.length
      step(read)
    }, { keep: false, onTotal: (n) => step(0, n) })
    // Whatever came back whole rather than page by page (a read that hands pages to no one) is parsed now.
    for (const r of records) if (!seen.has(r.id)) parsed.push({ id: r.id, seq: r.seq, m: parseRecord(r) })
    parsed.sort((a, b) => a.seq - b.seq || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    const stored: ShardModel[] = []
    skipped = malformed
    seqs.clear()
    nextSeq = 0
    for (const r of parsed) {
      nextSeq = Math.max(nextSeq, r.seq + 1)
      // One record that does not read is one shard skipped, and left in the database as it is.
      if (!r.m) { skipped++; continue }
      seqs.set(r.id, r.seq)
      stored.push(r.m)
    }
    if (skipped) console.warn(`[workshop] ${skipped} stored shard(s) could not be read and were left as they are`)
    if (mode !== 'pending') {
      // Given up on while reading (loadTiming), and it landed after all: taken in place.
      if (lateRead()) return adoptLate(stored)
      return mode
    }
    become('indexeddb', withPending(stored))
    replayHeard()
    if (pending.size) void flush()
    return mode
  } catch (e) {
    return withoutDatabase(e, moved || movedFlag())
  }
}

/**
 * Workshop schema 3, once per device: the library's colours become bytes
 * (lib/workshopDb.ts convertColours, which backs up, converts, reads back and
 * switches in one transaction). Never fails the load: on any failure the
 * database is exactly as it was, which this build reads and writes as well,
 * and the failure is said once and tried again on a load COLOURS_RETRY_MS on.
 */
async function smallerColours(d: IDBDatabase): Promise<void> {
  try {
    if (await readColoursMark(d)) return
    const failed = readColoursFailed()
    const wait = COLOURS_RETRY_MS[Math.min(Math.max(failed.count, 1), COLOURS_RETRY_MS.length) - 1]
    if (failed.at && Date.now() >= failed.at && Date.now() - failed.at < wait) return
    progress.label = SHRINKING
    progress.total = null
    sayingProgress()
    const t0 = Date.now()
    const res = await convertColours(d, (done, total) => step(done, total))
    if (res.result === 'mismatch') throw new Error(`${res.bad.length} shard(s) did not read back the same (${res.bad.slice(0, 5).join(', ')})`)
    if (res.result === 'done') console.info(`[workshop] colours stored as bytes: ${res.meta.converted} of ${res.meta.count} shard(s) converted in ${Date.now() - t0} ms; the earlier copy is kept`)
    if (failed.at) writeColoursFailed(null)
  } catch (e) {
    console.warn(`[workshop] the colours could not be made bytes; nothing was changed: ${describe(e)}`)
    // A passing failure (the connection closed under it, a tab that closed) is tried again on the next load, unsaid.
    if (lasting(e)) {
      const before = readColoursFailed()
      writeColoursFailed({ at: Date.now(), count: before.count + 1 })
      host?.notice(COLOURS_FAILED)
    }
  } finally {
    progress.label = LOADING
    progress.total = null
    progress.done = 0
  }
}

/**
 * A read given up on (loadTiming) lands after all: the library it read
 * becomes this tab's list, in place, and saving comes back on. No reload.
 *
 * Nothing was saved while it was out (unavailable saves nothing), so nothing
 * newer was written from this tab; what other tabs committed meanwhile was
 * kept (lateRead) and is read in after. What this tab changed meanwhile, on
 * the copy it showed, is kept and never written over the library, and what a
 * refused save held of it (HELD_KEY) goes, so restoreHeld cannot put it back:
 *
 *   a shard the library does not hold (made meanwhile)  added, and saved
 *   a shard it holds, added here (not on the old copy)   dropped when left as it came (a
 *                                                         copy of a shard you keep, as
 *                                                         withPending does); worked on
 *                                                         since: a copy, as below
 *   a shard it holds, the same but for its time, or      dropped (nothing to keep)
 *     only touched on the old copy
 *   a shard it holds, changed here                       added beside it as a copy,
 *                                                         named with HELD_COPY_SUFFIX,
 *                                                         in the shard's folder
 *   a shard it holds, deleted here                       stays: a delete made on an
 *                                                         old copy deletes nothing
 */
function adoptLate(stored: ShardModel[]): ShardStorage {
  gaveUp = false
  const shown = shownAtGiveUp
  shownAtGiveUp = new Map()
  const byId = new Map(stored.map((s) => [s.id, s]))
  const same = sameShard
  const extra: ShardModel[] = []
  let copies = 0
  let kept = 0
  let dropped = 0
  // Every change to a shard the library holds is dealt with here; what a
  // refused save held of it (holdBack, under the shard's own id) goes, or a
  // later restoreHeld would put the old copy's edit back over the library's.
  const handled = [...pending.keys()].filter((id) => byId.has(id))
  for (const [id, m] of pending) {
    const have = byId.get(id)
    if (m === null) { if (have) kept++; continue }
    if (!have) { extra.push(m); continue }
    const was = shown.get(id)
    if (!was) {
      // Added while the library was not in, under an id it holds (OPEN IN
      // WORKSHOP, the tutorial's pieces, a TAKE). Left as it came: a copy of
      // a shard you keep, and the library's stays, as withPending does.
      // Worked on since: kept beside it, below.
      const first = firstAdded.get(id)
      if ((first && same(first, m)) || same(have, m)) { dropped++; continue }
    } else if (same(have, m) || same(was, m)) {
      // Nothing to keep: the library's own, or the old copy only touched, not edited. A rename is an edit, and is kept.
      continue
    }
    extra.push(copyBeside(m))
    copies++
  }
  pending.clear()
  firstAdded.clear()
  dropHeld(handled)
  offline = { message: UNAVAILABLE, reason: 'Workshop storage could not be opened' }
  report(null, null)
  // One replace, the library and what is kept beside it, so the shard on the
  // bench stays on it; what is kept is a change from the library, and saved.
  const next = [...stored, ...extra]
  mode = 'indexeddb'
  handed = new Map(stored.map((s) => [s.id, s]))
  host?.replace(next)
  host?.forget?.(new Set(byId.keys()))
  decided()
  console.warn(`[workshop] the load landed after it was given up: ${stored.length} shard(s) taken in place${extra.length ? `, ${extra.length} change(s) made meanwhile kept (${copies} as copies)` : ''}${kept ? `, ${kept} delete(s) made on the old copy left undone` : ''}${dropped ? `, ${dropped} shard(s) added under ids the library holds left to the library's copies` : ''}`)
  if (extra.length) persist(next)
  const said = [copies ? LATE_COPIES : '', kept ? LATE_KEPT : ''].filter(Boolean)
  if (said.length) host?.notice(`Your shards loaded. ${said.join(' ')}`)
  replayHeard()
  if (pending.size) void flush()
  // What a save gate held before a reload comes back now that the library is in (hydrateWorkshop's own try found it unloaded).
  void restoreHeld()
  return mode
}

/** What RECOVER SHARDS found: copies looked at, shards put back or brought up to date, and whether a reload is needed to see them. */
export type Recovery = { ok: true; copies: number; restored: number; reload: boolean } | { ok: false; error: string }

/** How long RECOVER SHARDS waits on storage before it says it is not answering. */
export const RECOVER_WAIT_MS = 20_000

function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(what)), ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, (e: unknown) => { clearTimeout(t); reject(e) })
  })
}

/**
 * RECOVER SHARDS (arkinox, 2026-11-22): look in every place a copy of the
 * shard list is kept and put back the work the library lacks. The places:
 * the list a load reads (the kv database's copy of the backup, else
 * localStorage's), and every copy the kv database holds of it (the record,
 * one still pending its check, each one set aside).
 *
 * Only work done since the move comes back: a shard the database does not
 * hold comes back only when its copy was changed after the move was marked
 * (the move carried everything older, so an older one missing here was
 * deleted here, whether or not its delete left a tombstone); a shard it
 * holds is replaced only by a newer copy, through mergeLocal, which also
 * keeps every delete with a tombstone. Nothing is ever deleted or made
 * older, and the copies read from are left as they are.
 *
 * Refused while the load is still reading, and on a database that holds no
 * mark (the move never verified there: the load's own move decides that).
 * A tab whose load did not finish merges into the database and is told to
 * reload: what it shows is not the library.
 */
export async function recoverShards(): Promise<Recovery> {
  if (typeof indexedDB === 'undefined') return { ok: false, error: 'This browser has no storage to recover from.' }
  if (mode === 'pending') return { ok: false, error: 'Your shards are still loading. Try again once they have.' }
  // On localStorage the library never moved: the list there is the library, and the database is left to the move.
  if (mode === 'local') return { ok: true, copies: 0, restored: 0, reload: false }
  const texts: string[] = []
  const raw = readLocalRaw()
  if (raw) texts.push(raw)
  try { texts.push(...await kvCopiesOf(LOCAL_KEY)) } catch (e) { console.warn(`[workshop] recover: the kv copies could not be read: ${describe(e)}`) }
  const live = mode === 'indexeddb'
  // Never make the database here: one that is not there holds nothing to recover into, and the load's move makes it.
  if (!live && (await databaseExists()) === false) return { ok: false, error: 'Your shards never finished moving to this storage. Reload, and the move runs again.' }
  let d: IDBDatabase
  try {
    d = live ? await within(database(), RECOVER_WAIT_MS, 'did not open') : await openWorkshopDb()
  } catch (e) {
    console.warn(`[workshop] recover: the database did not open: ${describe(e)}`)
    return { ok: false, error: SILENT_RECOVER }
  }
  try {
    const mark = await within(readMigrated(d), RECOVER_WAIT_MS, 'did not answer')
    if (!mark) return { ok: false, error: 'Your shards never finished moving to this storage. Reload, and the move runs again.' }
    const held = new Set((await within(readAll(d), RECOVER_WAIT_MS, 'did not answer')).records.map((r) => r.id))
    const restored = new Set<string>()
    let copies = 0
    for (const text of texts) {
      const entries = localEntries(text)
      if (!entries || entries.length === 0) continue
      copies++
      // A shard missing here comes back only as work done since the move.
      const wanted = entries.filter((e) => held.has(e.id) || e.updatedAt > mark.at)
      if (!wanted.length) continue
      const { written } = await within(mergeLocal(d, wanted, true), RECOVER_WAIT_MS, 'did not answer')
      for (const id of written) { restored.add(id); held.add(id) }
    }
    if (!live || !host) {
      // The given-up read landed while this ran, and was taken in place
      // (adoptLate) from a snapshot that may be older than these: read them in now.
      if (mode === 'indexeddb' && host) {
        if (restored.size) await refresh([...restored], [])
        announce([...restored], [])
        return { ok: true, copies, restored: restored.size, reload: false }
      }
      // Still out: when it lands, these are read in after it, as another tab's commit would be.
      if (lateRead()) for (const id of restored) { heard.put.add(id); heard.del.delete(id) }
      return { ok: true, copies, restored: restored.size, reload: true }
    }
    // This tab's list takes what the database has and it lacks, or holds older.
    const have = new Set(host.shards().map((s) => s.id))
    const update = new Set([...[...held].filter((id) => !have.has(id)), ...restored])
    if (update.size) await refresh([...update], [])
    announce([...restored], [])
    return { ok: true, copies, restored: update.size, reload: false }
  } catch (e) {
    console.warn(`[workshop] recover failed: ${describe(e)}`)
    return { ok: false, error: SILENT_RECOVER }
  } finally {
    if (!live) { try { d.close() } catch { /* closed */ } }
  }
}

const SILENT_RECOVER = 'Your shards\' storage is not answering. Close every other ONOSENDAI tab and window, then try again.'

/** Tests only: this module as a tab that has been closed (its connection shut, nothing more written). */
export function closeForTests(): void {
  mode = 'unavailable'
  const d = db
  db = null
  try { d?.close() } catch { /* already closed */ }
  try { channel?.close() } catch { /* already closed */ }
  channel = null
}
