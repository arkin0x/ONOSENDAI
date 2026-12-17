/**
 * starredChunks.ts: your saved (starred) TERRAIN chunks, kept here first and
 * saved to the relay so every device signed in as you lists them (owner,
 * 2026-11-28: "How can we provide a UI UX to save and star this chunk so that
 * I can find it later. I don't want to lose track of myself while I'm
 * navigating around and forget what chunk had the glowcore"). The record, its
 * format and its merge are lib/starredChunksRecord.ts; this is the list as the
 * app uses it, the guide to one of them, and when the record is read and
 * written.
 *
 * LOCAL FIRST. The list is kept per identity in IndexedDB (lib/kvStore.ts,
 * `onosendai:starred-chunks:<pubkey>`; owner, 2026-11-19: all local data per
 * npub, and switching never deletes). Starring, renaming and removing work in
 * LOCAL, in the tutorial and with sync off; they wait on this device until a
 * write is allowed.
 *
 * THE GUIDE. One saved chunk at a time can be the target: its WAYPOINT (the
 * gold beacon in the world, scene/StarredChunkMarks.tsx) and its HUD TARGET
 * (the marker on screen, hooks/useTargets.ts) each on or off by itself;
 * picking another chunk moves both to it. It ends when you arrive
 * (store/starredChunksLive.ts) or both are switched off. Never published: the
 * beacon and the marker are this device's alone.
 *
 * LIVE BOTH WAYS, like your chain (owner's retest of #1292, 2026-12-16: two
 * machines, an extension on one and a bunker on the other, saw one place come
 * across and nothing after). While the app is open and syncing, the record is
 * watched (a live subscription, watchStarred), and another device's write is
 * opened and merged as it lands: adds and removals both ways, the newest
 * change of each place or chunk winning (the merge's tombstones). A burst of
 * them is one read of the newest; this device's own write handed back is
 * never read again.
 *
 * THE SIGNER'S COST.
 *   - Starring, renaming and removing mark the record dirty. A fresh snapshot
 *     of a saved chunk's card (you mined there) never does: it rides along
 *     with the next real change.
 *   - A dirty record is written QUIET_MS (3 s) after the last change, the same
 *     for every signer: a burst of stars, or a star and its rename, is one
 *     signature. A write that failed waits RETRY_MS before the next try. Hiding
 *     the page writes a dirty record at once (outside that wait). A race with
 *     another device's write signs again, at most twice.
 *   - Another device's write costs no signature, and no decrypt once the
 *     record's key was opened on this load (the body is sealed with that key;
 *     only the key is NIP-44 to yourself).
 * So each change (or burst) asks a remote signer once; a load costs one
 * decrypt, and one encrypt only the first time ever (to wrap a new record key).
 *
 * YOUR STARRED PLACES TOO (owner, 2026-12-12: "wednesday: we should sync
 * saved chunks and coordinates"). The coordinates you starred ride in the same
 * record (lib/starredChunksRecord.ts), so they are kept here the same way:
 * per identity, local first, written on the same schedule and under the same
 * limits, and every rule above holds for them. store/useStarred.ts is still
 * the list the app draws; it now shows what is kept here (`places`) and
 * changes it through starPlace, unstarPlace, renamePlace and restorePlace.
 * The places each identity kept on this device before (store/personalLists.ts
 * `starred-places`) are folded in (migratePlaces), each place once at the time
 * it was starred, and that old list is left as it was (owner, 2026-11-19:
 * never delete local data).
 *
 * WRITING. Every write reads the relays first and merges (tombstones keep a
 * removal removed). Nothing is written:
 *   - in LOCAL (nothing is read then either);
 *   - while a tutorial run is going;
 *   - when the canonical relay did not answer, or the record on it did not
 *     open with your signer (after a timeout, asked again by itself at most
 *     three times, OPEN_RETRY_MS; after a refusal, or past those, when you
 *     next star, remove or rename something, or turn the switch on again);
 *   - with Settings' "Sync saved chunks and places" off, or a signer without NIP-44.
 * After signing, the relays are read again, and if another device wrote
 * meanwhile, nothing is sent and the sync runs again. Two devices that both
 * pass that check and publish in the same moment leave one record on the
 * relay: the other device, reading it (live), finds its own change missing
 * and writes once more; the first then finds nothing to add.
 */

import { create } from 'zustand'
import { verifyEvent } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { bytesToHex, hexToBytes, type EventTemplate, type NostrEvent } from '../lib/events'
import { kvStorage, kvUpdate } from '../lib/kvStore'
import {
  MAX_STARRED_CHUNKS, MAX_STARRED_PLACES, STARRED_D, addsTo, STARRED_KIND, cleanNote, decodeRecord, emptyRecord, entriesOf, fitRecord, isPlaceId, mergeRecords, newRecordKey,
  newestRecord, openRecord, placeEntriesOf, placeEntry, placeId, placeOf, recordContent, recordTemplate, sameRecord, sealRecord, validEntry, validPlace,
  type ChunkSnapshot, type PlaceEntry, type StarEntry, type StarredRecord,
} from '../lib/starredChunksRecord'
import type { StarredPlace } from '../lib/starred'
import { sameSnapshot } from '../lib/terrain/starredChunk'
import type { PublishResult } from '../lib/relay'

/** A write waits this long after the last change, so a burst of stars, or a star and the name you give it, are one write. */
export const QUIET_MS = 3_000
/** After a sync that did not write (the relay did not answer, a refusal), the next waits at least this long. */
export const RETRY_MS = 2 * 60_000
/** Another device's writes heard live within this long are one read (the newest). */
export const SEEN_READ_MS = 800
/** The list on screen reads (never writes) at most this often. */
export const READ_FLOOR_MS = 60_000
/** How long REMOVE's UNDO stays. */
export const UNDO_MS = 10_000
/** How long after a write it is read back, in case another device wrote over it. */
const VERIFY_MS = 9000

const SETTING_KEY = 'onosendai:starred-sync'
export const STARRED_PREFIX = 'onosendai:starred-chunks:'
const recordKey = (me: string): string => `${STARRED_PREFIX}${me}`

/** Signer's self-to-self NIP-44, as useCyberspace selfCrypto gives it. */
export interface SelfNip44 {
  nip44Encrypt?: (plaintext: string) => Promise<string>
  nip44Decrypt?: (payload: string) => Promise<string>
}

/** What the list needs from the outside world; replaced in tests (setStarredDeps). */
export interface StarredDeps {
  self: () => string
  live: () => boolean
  tutorial: (me: string) => boolean
  crypto: () => SelfNip44
  fetch: (filter: Filter) => Promise<{ events: NostrEvent[]; trouble: boolean }>
  sign: (template: EventTemplate) => Promise<NostrEvent>
  publish: (event: NostrEvent) => Promise<PublishResult>
  /** Milliseconds. */
  now: () => number
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
  /** A stored record changed in one step no other tab interleaves with, from the record as stored (kvStore kvUpdate). */
  update: (key: string, fn: (stored: string | null) => string | null) => Promise<string | null>
  /** A lock across the device's tabs (a Web Lock), so one tab syncs at a time and the throttle is shared. */
  lock: <T>(name: string, fn: () => Promise<T>) => Promise<T>
  /** The device's own switch (localStorage, like the hidden list's). */
  prefs: Pick<Storage, 'getItem' | 'setItem'> | null
  verify: (ev: NostrEvent) => boolean
  /** A live subscription (the relays' live registry, reissued after a drop): another device's write as it lands. Returns the close. */
  watch: (filter: Filter, onEvent: (ev: NostrEvent) => void) => () => void
}

/** This identity's list, as kept on this device. */
export interface StarredLocal {
  v: 1
  rec: StarredRecord
  /** Bumped on every change here, a fresh snapshot included. */
  rev: number
  /** Bumped on every star, rename and removal: what makes a write worth a signature. */
  real: number
  /** The `real` the relay holds: dirty while it is behind `real`. */
  syncedReal: number
  /** When a write was last tried (ms): the throttle. */
  triedAt: number
  /** When the relay last answered a read or took a write (ms), or 0. */
  syncedAt: number
  /** created_at of this device's last write: a read older than it is a stale copy. */
  wroteAt: number
  /**
   * The places folded in from the list this identity kept on this device
   * before (personalLists `starred-places`; migratePlaces): per placeId, the
   * newest `at` (ms) folded. A place starred there again later (a tab of a
   * build from before left open, or a rollback) has a newer `at`, and is
   * folded in on the next read; one folded already is never folded again.
   */
  pm?: Record<string, number>
}

export type StarredStatus = 'idle' | 'syncing' | 'synced' | 'off' | 'local' | 'unsupported' | 'error'

/** The guide to one saved chunk: its beacon and its marker, each on or off. */
export interface ChunkGuide {
  key: string
  waypoint: boolean
  hud: boolean
}

interface StarredState {
  enabled: boolean
  status: StarredStatus
  note: string | null
  /** The identity on screen's saved chunks, newest starred first. */
  entries: StarEntry[]
  /** Their keys, for a quick "is this one starred". */
  keys: ReadonlySet<string>
  /** The saved chunk being guided to, or null. */
  guide: ChunkGuide | null
  /** The chunk just removed, for UNDO, until `until` (ms). */
  removed: { entry: StarEntry; until: number } | null
  /** The identity on screen's starred places, newest starred first, as store/useStarred.ts shows them. */
  places: StarredPlace[]
  /** Whose places those are ('' for nobody): useStarred keeps a place's UNDO across a re-read of the same identity's, never a switch. */
  placesOwner: string
  setEnabled: (on: boolean) => void
}

function loadEnabled(prefs: StarredDeps['prefs']): boolean {
  try { return prefs?.getItem(SETTING_KEY) !== '0' } catch { return true }
}

export const useStarredChunks = create<StarredState>((set) => ({
  enabled: true,
  status: 'idle',
  note: null,
  entries: [],
  keys: new Set(),
  guide: null,
  removed: null,
  places: [],
  placesOwner: '',
  setEnabled: (on) => {
    try { deps.prefs?.setItem(SETTING_KEY, on ? '1' : '0') } catch { /* private mode */ }
    set({ enabled: on, status: on ? 'idle' : 'off', note: null })
    if (on) { failed.clear(); backoff = { me: '', until: 0 }; if (isDirty(deps.self())) schedule() }
    else cancelTimer()
    watchStarred()
  },
}))

/** Each place entry's StarredPlace, made once: an entry is never changed in place, so an unchanged place is the same object, and the list on screen is only replaced when a place changed. */
const placeObjects = new WeakMap<PlaceEntry, StarredPlace>()
function placesFrom(rec: StarredRecord): StarredPlace[] {
  return placeEntriesOf(rec).map((e) => {
    let o = placeObjects.get(e)
    if (!o) { o = placeOf(e); placeObjects.set(e, o) }
    return o
  })
}

/** The list on screen again, from what is kept for the identity on screen. */
function publishList(): void {
  const me = deps.self()
  const rec = me ? localFor(me, deps).rec : null
  const entries = rec ? entriesOf(rec) : []
  const keys = new Set(entries.map((e) => e.c))
  // A guide whose chunk left the list (removed here or on another device) ends: nothing would be left to switch it off.
  const { guide, places: was, placesOwner } = useStarredChunks.getState()
  const places = rec ? placesFrom(rec) : []
  const samePlaces = placesOwner === me && places.length === was.length && places.every((p, i) => p === was[i])
  useStarredChunks.setState({ entries, keys, ...(guide && !keys.has(guide.key) ? { guide: null } : {}), ...(samePlaces ? {} : { places, placesOwner: me }) })
}

// -- this device's side ------------------------------------------------------

/** Parsed once per text. */
const cache = new Map<string, { raw: string | null; local: StarredLocal }>()

function fresh(): StarredLocal {
  return { v: 1, rec: emptyRecord(), rev: 0, real: 0, syncedReal: 0, triedAt: 0, syncedAt: 0, wroteAt: 0 }
}

/** Every entry and tombstone of `o` that reads, the places' too; anything malformed dropped alone. */
function readRecord(o: unknown): StarredRecord {
  const out = emptyRecord()
  if (!o || typeof o !== 'object') return out
  const v = o as { e?: unknown; x?: unknown; p?: unknown; px?: unknown }
  for (const raw of Object.values(v.e && typeof v.e === 'object' ? (v.e as Record<string, unknown>) : {})) {
    const e = validEntry(raw)
    if (e) out.e[e.c] = e
  }
  for (const [c, t] of Object.entries(v.x && typeof v.x === 'object' ? (v.x as Record<string, unknown>) : {})) {
    if (typeof t === 'number' && Number.isInteger(t) && t >= 0) out.x[c] = t
  }
  const p: Record<string, PlaceEntry> = {}
  const px: Record<string, number> = {}
  for (const raw of Object.values(v.p && typeof v.p === 'object' ? (v.p as Record<string, unknown>) : {})) {
    const e = validPlace(raw)
    if (e) p[placeId(e.p, e.i)] = e
  }
  for (const [id, t] of Object.entries(v.px && typeof v.px === 'object' ? (v.px as Record<string, unknown>) : {})) {
    if (isPlaceId(id) && typeof t === 'number' && Number.isInteger(t) && t >= 0) px[id] = t
  }
  out.p = p
  out.px = px
  return mergeRecords(out, emptyRecord())
}

/** The folded places' (placeId, `at`) pairs as stored; anything malformed dropped alone. */
function readMigrated(o: object): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, at] of Object.entries(o as Record<string, unknown>)) {
    if (isPlaceId(id) && typeof at === 'number' && Number.isSafeInteger(at) && at >= 0) out[id] = at
  }
  return out
}

/** A stored list as text, read; an empty one when there is none. A record that does not read is kept aside, never written over. */
function parseLocal(raw: string | null, me: string, D: StarredDeps): StarredLocal {
  if (!raw) return fresh()
  try {
    const v = JSON.parse(raw) as Partial<StarredLocal>
    const num = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0)
    return {
      v: 1, rec: readRecord(v.rec), rev: num(v.rev), real: num(v.real), syncedReal: num(v.syncedReal), triedAt: num(v.triedAt), syncedAt: num(v.syncedAt), wroteAt: num(v.wroteAt),
      ...(v.pm && typeof v.pm === 'object' ? { pm: readMigrated(v.pm) } : {}),
    }
  } catch {
    try { D.storage?.setItem(`${recordKey(me)}:unread:${D.now()}`, raw) } catch { /* full */ }
    return fresh()
  }
}

/** This identity's list as this tab knows it: the stored copy (refreshed when another tab writes it), with this tab's changes on their way. */
export function localFor(me: string, D: StarredDeps = deps): StarredLocal {
  let raw: string | null = null
  const was = cache.get(me)
  // Unreadable: this tab's copy when it has one (a storage that throws keeps the list for the visit), else as new.
  try { raw = D.storage?.getItem(recordKey(me)) ?? null } catch { if (was) return was.local }
  if (was && was.raw === raw) return was.local
  const local = parseLocal(raw, me, D)
  cache.set(me, { raw: D.storage ? raw : null, local })
  return local
}

/**
 * Another tab wrote the stored list (kvStore re-reads it and raises a
 * `storage` event, store/starredChunksLive.ts): the list on screen again,
 * and this tab's timer moved to the device's shared window.
 */
export function heardElsewhere(key: string | null): void {
  const me = deps.self()
  if (!me || (key !== null && key !== recordKey(me))) return
  publishList()
  if (isDirty(me)) schedule()
}

/** This tab's writes to the stored list, in order. */
let writes: Promise<unknown> = Promise.resolve()

/** For tests: every write this tab has queued, landed. */
export function starredWrites(): Promise<unknown> {
  return writes
}

/**
 * Change this identity's list (review of #968: two tabs lost each other's
 * stars). `fn` is applied to this tab's copy at once, for the screen, and
 * again to the copy as stored, in one step no other tab interleaves with
 * (kvStore kvUpdate: a Web Lock and one IndexedDB transaction), so a change
 * another tab made is never written over by this tab's older copy. Returns
 * what this tab now shows, or null when `fn` changed nothing.
 */
function commit(me: string, D: StarredDeps, fn: (l: StarredLocal) => StarredLocal | null): StarredLocal | null {
  const cur = localFor(me, D)
  const next = fn(cur)
  if (!next) return null
  cache.set(me, { raw: cache.get(me)?.raw ?? null, local: next })
  // No storage at all: this tab's memory is the only copy.
  if (!D.storage) return next
  const key = recordKey(me)
  const p = writes.then(() => D.update(key, (stored) => {
    const l = fn(parseLocal(stored, me, D))
    return l ? JSON.stringify(l) : stored
  })).then((raw) => {
    // What is stored now is this tab's copy from here on, unless a later change of this tab's is still on its way:
    // then this tab's copy (which holds it) stays, against the stored text, until that change lands too. Taking the
    // stored copy here showed the list without the later change, and lost it from this tab if its write then failed
    // (two places folded in at once, the owner's test of #1292).
    const later = writes !== p
    cache.set(me, { raw, local: later ? cache.get(me)?.local ?? parseLocal(raw, me, D) : parseLocal(raw, me, D) })
    if (me === D.self()) publishList()
  }, () => { /* storage refused: this tab keeps its copy, and the next change tries again */ })
  writes = p
  return next
}

/** The list as stored now (another tab's last write included), once this tab's own writes have landed. */
async function readStored(me: string, D: StarredDeps): Promise<StarredLocal> {
  await writes
  if (!D.storage) return localFor(me, D)
  const before = writes
  const raw = await D.update(recordKey(me), (stored) => stored).catch(() => undefined)
  if (raw === undefined) return localFor(me, D)
  const local = parseLocal(raw, me, D)
  // A change made in this tab while the stored copy was read is not in it, and is still on its way: this tab's copy,
  // which holds it, stays (a read never takes away what this tab has and has not written yet).
  cache.set(me, { raw: D.storage ? raw : null, local: writes !== before ? cache.get(me)?.local ?? local : local })
  return local
}

/** Whether this identity has stars, renames or removals the relay does not hold yet. */
export function isDirty(me: string, D: StarredDeps = deps): boolean {
  if (!me) return false
  const l = localFor(me, D)
  return l.real > l.syncedReal
}

/** The saved chunk `key` of the identity on screen, or null. */
export function starredEntry(key: string): StarEntry | null {
  const me = deps.self()
  return me ? localFor(me).rec.e[key] ?? null : null
}

/** One change to the identity on screen's record, through `edit`; `real` when it is worth a signature. */
function edit(real: boolean, fn: (rec: StarredRecord, nowS: number) => StarredRecord | null): boolean {
  const D = deps
  const me = D.self()
  if (!me) return false
  const nowS = Math.floor(D.now() / 1000)
  const next = commit(me, D, (l) => {
    const rec = fn(l.rec, nowS)
    return rec ? { ...l, rec, rev: l.rev + 1, real: l.real + (real ? 1 : 0) } : null
  })
  if (!next) return false
  publishList()
  if (real) askOpenAgain()
  if (real && useStarredChunks.getState().enabled) schedule()
  return true
}

/** Why a star did or did not take: taken, no room left in the record, or nobody signed in. */
export type StarResult = 'ok' | 'full' | 'no-identity'

/**
 * Star the chunk `key`, with its card as it is now, and say why when it does
 * not take. Starring one already starred keeps its date and note and takes
 * the fresh snapshot. Refused when the list would no longer fit one event
 * whole (lib/starredChunksRecord.ts fitRecord: old tombstones may be left out,
 * never a saved chunk or its card) or reaches MAX_STARRED_CHUNKS.
 */
export function starChunkWhy(key: string, snapshot: ChunkSnapshot | undefined): StarResult {
  if (!deps.self()) return 'no-identity'
  const ok = edit(true, (rec, now) => {
    const was = rec.e[key]
    if (!was && Object.keys(rec.e).length >= MAX_STARRED_CHUNKS) return null
    // Newer than anything it replaces, even against a clock that ran ahead elsewhere.
    const t = Math.max(now, was?.t ?? 0, (rec.x[key] ?? -1) + 1)
    const entry: StarEntry = was ? { ...was, t } : { c: key, a: now, t }
    if (snapshot) { entry.s = snapshot; entry.st = now }
    const x = { ...rec.x }
    delete x[key]
    const next = { ...rec, e: { ...rec.e, [key]: entry }, x }
    // Never past what one event carries whole: refused here, at the star, never later at every write.
    const fit = fitRecord(next, now)
    return fit.folded || fit.dropped || fit.places ? null : next
  })
  if (!ok) return 'full'
  clearUndoFor(key)
  return 'ok'
}

/** starChunkWhy, as yes or no. */
export function starChunk(key: string, snapshot: ChunkSnapshot | undefined): boolean {
  return starChunkWhy(key, snapshot) === 'ok'
}

/** A chunk starred again: the UNDO for its removal is moot. Always true. */
function clearUndoFor(key: string): true {
  if (useStarredChunks.getState().removed?.entry.c === key) useStarredChunks.setState({ removed: null })
  return true
}

/** Take the chunk `key` off the list, a tombstone left; UNDO stays for UNDO_MS. Returns the entry taken, or null. */
export function unstarChunk(key: string): StarEntry | null {
  const was = starredEntry(key)
  if (!was) return null
  edit(true, (rec, now) => {
    const e = { ...rec.e }
    delete e[key]
    // Past the entry as stored (another tab may have renamed it since), so the tombstone wins.
    return { ...rec, e, x: { ...rec.x, [key]: Math.max(now, (rec.e[key]?.t ?? was.t) + 1, rec.x[key] ?? 0) } }
  })
  useStarredChunks.setState({ removed: { entry: was, until: deps.now() + UNDO_MS } })
  if (useStarredChunks.getState().guide?.key === key) useStarredChunks.setState({ guide: null })
  return was
}

/** UNDO: the chunk just removed, back as it was (its date, note and snapshot), newer than its tombstone. */
export function undoRemove(): boolean {
  const r = useStarredChunks.getState().removed
  if (!r) return false
  useStarredChunks.setState({ removed: null })
  return edit(true, (rec, now) => {
    const x = { ...rec.x }
    delete x[r.entry.c]
    const back: StarEntry = { ...r.entry, t: Math.max(now, (rec.x[r.entry.c] ?? 0) + 1) }
    return { ...rec, e: { ...rec.e, [r.entry.c]: back }, x }
  })
}

/** Forget the UNDO once its time is up (the list calls this; nothing is lost, the removal holds). */
export function expireUndo(now = deps.now()): void {
  const r = useStarredChunks.getState().removed
  if (r && now >= r.until) useStarredChunks.setState({ removed: null })
}

/** Your note for the chunk `key`; an empty note clears it, and the chunk goes back to its finds for a name. */
export function renameChunk(key: string, typed: string): boolean {
  const note = cleanNote(typed)
  return edit(true, (rec, now) => {
    const was = rec.e[key]
    if (!was || (was.n ?? '') === note) return null
    const t = Math.max(now, was.t, was.nt ?? 0)
    const entry: StarEntry = { ...was, nt: Math.max(now, was.nt ?? 0), t }
    if (note) entry.n = note
    else delete entry.n
    return { ...rec, e: { ...rec.e, [key]: entry } }
  })
}

/**
 * A saved chunk's card as it is now (you are in it, or its card is open):
 * kept when it says something new, and written only with the next real
 * change. False when the chunk is not saved or nothing changed.
 */
export function refreshSnapshot(key: string, snapshot: ChunkSnapshot): boolean {
  return edit(false, (rec, now) => {
    const was = rec.e[key]
    if (!was || sameSnapshot(was.s, snapshot)) return null
    // Its own time only: the entry's (which a tombstone is weighed against) stays as it was.
    return { ...rec, e: { ...rec.e, [key]: { ...was, s: snapshot, st: Math.max(now, was.st ?? 0) } } }
  })
}

// -- starred places ------------------------------------------------------------

/** A place as the list matches it: its "x, y, z" text and its plane. */
export type PlaceRef = Pick<StarredPlace, 'input' | 'plane'>

/**
 * Whether places are kept here now: someone is signed in. With nobody signed
 * in, store/useStarred.ts keeps its list for the visit alone, as it always has.
 */
export function keepsPlaces(): boolean {
  return !!deps.self()
}

/**
 * `rec` with `entry` on the list under `id`, its tombstone gone, and no more
 * than MAX_STARRED_PLACES: past that the oldest starred are taken off, each
 * with a tombstone so another device's copy does not bring it back (the list
 * always dropped its oldest past its cap, lib/starred.ts addPlace).
 */
function withPlace(rec: StarredRecord, id: string, entry: PlaceEntry, now: number): StarredRecord {
  const p = { ...(rec.p ?? {}), [id]: entry }
  const px = { ...(rec.px ?? {}) }
  delete px[id]
  const live = Object.keys(p)
  if (live.length > MAX_STARRED_PLACES) {
    const oldest = live.filter((k) => k !== id).sort((u, v) => p[u].a - p[v].a || (u < v ? -1 : 1))
    for (const k of oldest.slice(0, live.length - MAX_STARRED_PLACES)) {
      px[k] = Math.max(now, p[k].t + 1, px[k] ?? 0)
      delete p[k]
    }
  }
  return { ...rec, p, px }
}

/**
 * Whether `next` still goes to the relay whole in one event (fitRecord): old
 * tombstones may be left out, never a saved chunk, its card, or a place. A
 * star that would leave something out is refused at the star, as a chunk's is
 * (starChunkWhy), never later and silently at every write.
 */
function fitsWhole(next: StarredRecord, now: number): boolean {
  const fit = fitRecord(next, now)
  return !fit.folded && !fit.dropped && !fit.places
}

/** Why a place's star did or did not take: taken, no room left in the record, nobody signed in, or not a place. */
export type PlaceResult = 'ok' | 'full' | 'no-identity' | 'invalid'

/**
 * Star a place, and say why when it does not take: it goes to the top of the
 * list (its time made newer than every other place's, so two stars in one
 * millisecond still list in the order pressed), replacing an earlier copy of
 * the same place. Refused, with nothing changed, when the record would no
 * longer fit one event whole.
 */
export function starPlaceWhy(place: StarredPlace): PlaceResult {
  if (!deps.self()) return 'no-identity'
  const id = placeId(place.plane, place.input)
  let invalid = false
  const ok = edit(true, (rec, now) => {
    const was = rec.p?.[id]
    // Newer than anything it replaces, even against a clock that ran ahead elsewhere.
    const entry = placeEntry(place, Math.max(now, (was?.t ?? -1) + 1, (rec.px?.[id] ?? -1) + 1))
    if (!entry) { invalid = true; return null }
    const newest = placeEntriesOf(rec)[0]
    if (newest && entry.a <= newest.a) entry.a = newest.a + 1
    const next = withPlace(rec, id, entry, now)
    return fitsWhole(next, now) ? next : null
  })
  return ok ? 'ok' : invalid ? 'invalid' : 'full'
}

/** starPlaceWhy, as yes or no. */
export function starPlace(place: StarredPlace): boolean {
  return starPlaceWhy(place) === 'ok'
}

/** Take a place off the list, a tombstone left so no other device's older copy brings it back. False when it is not on it. */
export function unstarPlace(ref: PlaceRef): boolean {
  const id = placeId(ref.plane, ref.input)
  return edit(true, (rec, now) => {
    const was = rec.p?.[id]
    if (!was) return null
    const p = { ...rec.p }
    delete p[id]
    return { ...rec, p, px: { ...(rec.px ?? {}), [id]: Math.max(now, was.t + 1, rec.px?.[id] ?? 0) } }
  })
}

/** A place's nickname, already cleaned (lib/starred.ts cleanNickname); empty takes it away. False when the place is not on the list or nothing changed. */
export function renamePlace(ref: PlaceRef, nickname: string): boolean {
  const id = placeId(ref.plane, ref.input)
  return edit(true, (rec, now) => {
    const was = rec.p?.[id]
    if (!was || (was.n ?? '') === nickname) return null
    // Newer than the entry it changes, so the rename is what every device keeps.
    const entry: PlaceEntry = { ...was, t: Math.max(now, was.t + 1) }
    if (nickname) entry.n = nickname
    else delete entry.n
    return { ...rec, p: { ...rec.p, [id]: entry } }
  })
}

/**
 * UNDO: a place just removed back as it was (its name, zoom and date), newer
 * than its tombstone. False when it is on the list already, or when the
 * record would no longer fit one event whole (nothing changed then).
 */
export function restorePlace(place: StarredPlace): boolean {
  const id = placeId(place.plane, place.input)
  return edit(true, (rec, now) => {
    if (rec.p?.[id]) return null
    const entry = placeEntry(place, Math.max(now, (rec.px?.[id] ?? -1) + 1))
    if (!entry) return null
    const next = withPlace(rec, id, entry, now)
    return fitsWhole(next, now) ? next : null
  })
}

/**
 * The places `owner` kept on this device before they were synced
 * (store/personalLists.ts `starred-places`, the device-wide list before that
 * included), folded into `owner`'s record: each at the time it was starred,
 * so a removal another device made since (a newer tombstone) still holds, and
 * an edit there is kept. Each (place, `at`) is folded once (StarredLocal
 * `pm`), so a place taken off since never comes back from the old list, while
 * one starred there later (a tab of a build from before, left open through
 * the deploy, or a rollback) is folded in on the next read. A place with a
 * tombstone on this device as new as its star is not folded at all (merging
 * alone would keep it, an entry winning a tie). Written with the next sync
 * like any star. The old list is only read, never changed or deleted. False
 * when there was nothing new to fold.
 */
export function migratePlaces(owner: string, places: readonly StarredPlace[]): boolean {
  const D = deps
  if (!owner || places.length === 0) return false
  const old: Record<string, PlaceEntry> = {}
  for (const place of places) {
    const entry = placeEntry(place, Math.floor(Math.max(0, place.at) / 1000))
    if (!entry) continue
    const id = placeId(entry.p, entry.i)
    if (!old[id] || entry.a > old[id].a) old[id] = entry
  }
  const nowS = Math.floor(D.now() / 1000)
  const next = commit(owner, D, (l) => {
    const pm = { ...(l.pm ?? {}) }
    const add: Record<string, PlaceEntry> = {}
    let fresh = false
    for (const [id, e] of Object.entries(old)) {
      if ((pm[id] ?? -1) >= e.a) continue
      pm[id] = e.a
      fresh = true
      if ((l.rec.px?.[id] ?? -1) >= e.t) continue
      add[id] = e
    }
    if (!fresh) return null
    const rec = mergeRecords(l.rec, { e: {}, x: {}, p: add, px: {} }, nowS)
    const changed = !sameRecord(rec, l.rec)
    return { ...l, rec, pm, rev: l.rev + 1, real: l.real + (changed ? 1 : 0) }
  })
  if (!next) return false
  if (owner === D.self()) {
    publishList()
    if (useStarredChunks.getState().enabled) schedule()
  }
  return true
}

// -- the guide ---------------------------------------------------------------

function setGuide(key: string, part: 'waypoint' | 'hud', on: boolean): void {
  const g = useStarredChunks.getState().guide
  const base: ChunkGuide = g && g.key === key ? g : { key, waypoint: false, hud: false }
  const next = { ...base, [part]: on }
  useStarredChunks.setState({ guide: next.waypoint || next.hud ? next : null })
}

/** SET WAYPOINT: the gold beacon over the chunk `key`, on or off. Picking another chunk moves the guide to it. */
export function setWaypoint(key: string, on: boolean): void { setGuide(key, 'waypoint', on) }
/** HUD TARGET: the marker on screen for the chunk `key`, on or off. Picking another chunk moves the guide to it. */
export function setHudTarget(key: string, on: boolean): void { setGuide(key, 'hud', on) }
/** Both on: NAVIGATE's way to point at it. */
export function guideTo(key: string): void { useStarredChunks.setState({ guide: { key, waypoint: true, hud: true } }) }
export function endGuide(): void { if (useStarredChunks.getState().guide) useStarredChunks.setState({ guide: null }) }

// -- the relay's side ----------------------------------------------------------

/** Record keys opened this load, by their wrapped form, for one identity. */
let opened: { me: string; keys: Map<string, Uint8Array> } = { me: '', keys: new Map() }
/**
 * Wrapped keys the signer did not open this load: when, how many times in a
 * row since you last starred, removed or renamed something, and whether it
 * waits for you. Each ask of a bunker can be a prompt on your phone, so
 * (reviews of 7544dfe4 and 151e558f):
 *   - a timeout or an error is asked again on the next read or write once
 *     OPEN_RETRY_MS[n - 1] has passed (30 s, 2 min, 10 min): three times at
 *     most, then it waits for you;
 *   - a refusal (the signer said no: refusedBySigner) is not asked again until
 *     you act;
 *   - you act: a star, a removal, a rename (edit), or the switch turned on
 *     again, asks at the next read or write, and the count starts again.
 * One refusal used to leave every read and write "not opened" for the whole
 * load; it no longer does, and a player who keeps saying no is asked only
 * when they act.
 */
const failed = new Map<string, { at: number; n: number; waits: boolean }>()
/** How long after the n-th failure in a row to open a record key the signer is asked again by itself; past the last, it waits for you. */
export const OPEN_RETRY_MS = [30_000, 2 * 60_000, 10 * 60_000]

/**
 * Whether a signer's error is the person saying no, not a request lost on its
 * way: a bunker answers a refusal with its own words (nostr-tools' NIP-46
 * rejects with the bare string the bunker sent: "rejected", "denied", "user
 * declined"...), an extension throws its own. Never a refusal, whatever the
 * words (review of 99f841c1): the signer layer's timeouts (SignerTimeout,
 * SignerUnconfirmed, "timed out"), and a bunker's relays failing to carry the
 * request: an AggregateError, said as "No signer relay took the request: <relay>
 * refused it (...)" or "had no open connection" (lib/signers.ts
 * explainUndelivered), or nostr-tools' "All promises were rejected". Those are
 * retried as timeouts (OPEN_RETRY_MS, three times). Anything unsure counts as
 * not a refusal.
 */
export function refusedBySigner(err: unknown): boolean {
  if (typeof AggregateError !== 'undefined' && err instanceof AggregateError) return false
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err)
  if (/SignerTimeout|SignerUnconfirmed|time(d)? ?out|unconfirmed|no signer relay|relay|all promises were rejected|no open connection|not connected|connection|closed|network|publish/i.test(text)) return false
  return /reject|denied|deny|declin|refus|not allowed|unauthori[sz]ed|cancel|permission/i.test(text)
}

/** You starred, removed or renamed something: a record key the signer did not open is asked again at the next read or write. */
function askOpenAgain(): void {
  for (const f of failed.values()) { f.at = 0; f.n = 0; f.waits = false }
}
/** The record key wrapped for a first save this load: used again while that save keeps failing. */
let made: { me: string; wrapped: string; key: Uint8Array } | null = null

function keysFor(me: string): Map<string, Uint8Array> {
  if (opened.me !== me) { opened = { me, keys: new Map() }; failed.clear(); made = null }
  return opened.keys
}

const FILTER = (me: string): Filter => ({ kinds: [STARRED_KIND], authors: [me], '#d': [STARRED_D] })

const NOT_ANSWERED = 'The relay did not answer, so your saved chunks and places were not saved to it this time.'
const NOT_OPENED = 'Your saved chunks and places on the relay did not open with your signer, so they were left as they are.'
const STALE = 'The relay answered with an older copy of your saved chunks and places, so they were left as they are for now.'
const NO_NIP44 = 'Your signer has no NIP-44 encryption, so your saved chunks and places stay on this device.'
/** A read older than this device's own last write is not written over for this long. */
const STALE_PATIENCE_S = 86_400
/** The furthest past this device's clock an event is dated. */
const MAX_AHEAD_S = 60

interface RemoteRead {
  rec: StarredRecord
  id: string | null
  createdAt: number
  key: { wrapped: string; key: Uint8Array } | null
  why: string | null
  unsupported: boolean
  trouble: boolean
  /** The record key was not opened, and the signer will be asked again by itself at this time (ms); absent when it waits for you. */
  openAt?: number
}

/**
 * The record events this load has read or written, for the identity they
 * belong to: the live subscription handing one back (this device's own write,
 * or one a read already merged) reads nothing.
 */
let seen: { me: string; ids: Set<string>; contents: Set<string>; newest: number } = { me: '', ids: new Set(), contents: new Set(), newest: 0 }

function seenFor(me: string): typeof seen {
  if (seen.me !== me) seen = { me, ids: new Set(), contents: new Set(), newest: 0 }
  return seen
}

type Seen = Pick<NostrEvent, 'id' | 'content' | 'created_at'>

function markSeen(me: string, ev: Seen): void {
  const s = seenFor(me)
  // Bounded: a long session's ids and texts are not kept forever (the newest are what echo back).
  if (s.ids.size > 200) s.ids.clear()
  if (s.contents.size > 20) s.contents.clear()
  s.ids.add(ev.id)
  s.contents.add(ev.content)
  s.newest = Math.max(s.newest, ev.created_at)
}

/**
 * Whether `ev` needs no read: read or written here already (the same event,
 * or the same sealed text this device wrote), or older than one read or
 * written here (a replaceable record: the relays keep the newer, and its
 * writer reads, merges and signs again when it loses that race).
 */
function wasSeen(me: string, ev: Seen): boolean {
  const s = seenFor(me)
  return s.ids.has(ev.id) || s.contents.has(ev.content) || ev.created_at < s.newest
}

/** `pushed`: an event the live subscription handed over, read as it is (no fetch). */
async function readRemote(me: string, crypto: SelfNip44, D: StarredDeps, pushed?: NostrEvent): Promise<RemoteRead> {
  const { events, trouble } = pushed ? { events: [pushed], trouble: false } : await D.fetch(FILTER(me))
  const ev = newestRecord(events.filter((e) => D.verify(e)), me)
  const out: RemoteRead = { rec: emptyRecord(), id: ev?.id ?? null, createdAt: ev?.created_at ?? 0, key: null, why: null, unsupported: false, trouble }
  if (!ev) return out
  const c = recordContent(ev.content)
  if (!c) return { ...out, why: NOT_OPENED }
  const keys = keysFor(me)
  let rk = keys.get(c.wrapped)
  if (!rk) {
    const f = failed.get(c.wrapped)
    if (f && f.n > 0 && (f.waits || D.now() - f.at < OPEN_RETRY_MS[f.n - 1])) return { ...out, why: NOT_OPENED, ...(f.waits ? {} : { openAt: f.at + OPEN_RETRY_MS[f.n - 1] }) }
    try {
      if (!crypto.nip44Decrypt) throw new Error('no NIP-44')
      const hex = (await crypto.nip44Decrypt(c.wrapped)).trim().toLowerCase()
      if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('not a record key')
      rk = hexToBytes(hex)
      keys.set(c.wrapped, rk)
      failed.delete(c.wrapped)
    } catch (err) {
      const n = (failed.get(c.wrapped)?.n ?? 0) + 1
      const waits = refusedBySigner(err) || n > OPEN_RETRY_MS.length
      failed.set(c.wrapped, { at: D.now(), n, waits })
      return { ...out, why: NOT_OPENED, unsupported: /no NIP-44/i.test(err instanceof Error ? err.message : String(err)), ...(waits ? {} : { openAt: D.now() + OPEN_RETRY_MS[n - 1] }) }
    }
  }
  try {
    out.rec = decodeRecord(openRecord(c.body, rk))
    out.key = { wrapped: c.wrapped, key: rk }
  } catch { return { ...out, why: NOT_OPENED } }
  markSeen(me, ev)
  return out
}

/** `me`: whose sync it was. `owes`: the relay's record lacks a change this device has, and a write was asked for. */
type Outcome = { wrote: boolean; raced?: boolean; trouble?: boolean; owes?: boolean; me?: string; openAt?: number }

/** Writes made only because the relay's record lacked this device's change: at most OWED_MAX per identity in any OWED_WINDOW_MS. */
export const OWED_MAX = 2
export const OWED_WINDOW_MS = 5 * 60_000
let owed: { me: string; at: number[] } = { me: '', at: [] }

/** Whether another owed write fits the cap for `me` now. */
function owedRoom(me: string, now: number): boolean {
  if (owed.me !== me) owed = { me, at: [] }
  owed.at = owed.at.filter((t) => now - t < OWED_WINDOW_MS)
  return owed.at.length < OWED_MAX
}

function mayWrite(D: StarredDeps, me: string): boolean {
  return D.self() === me && D.live() && !D.tutorial(me) && useStarredChunks.getState().enabled
}

/**
 * One sync, under a lock across the device's tabs, so one tab syncs at a
 * time. `pushed` (a read only): another device's write the live subscription
 * handed over, read as it is; nothing when it is not the identity on screen's,
 * or was read or written here already.
 */
function syncOnce(D: StarredDeps, write: boolean, pushed?: NostrEvent): Promise<Outcome> {
  const me = D.self()
  if (!me) return Promise.resolve({ wrote: false })
  if (pushed && (pushed.pubkey !== me || wasSeen(me, pushed))) return Promise.resolve({ wrote: false, me })
  return D.lock(`onosendai:starred-sync:${me}`, () => syncLocked(D, me, write, pushed)).then((out) => ({ ...out, me }))
}

async function syncLocked(D: StarredDeps, me: string, write: boolean, pushed?: NostrEvent): Promise<Outcome> {
  const none: Outcome = { wrote: false }
  if (D.self() !== me) return none
  // Read already while this waited for the lock (the load's read, or an earlier one from the subscription).
  if (pushed && wasSeen(me, pushed)) return none
  const done = (status: StarredStatus, note: string | null = null): Outcome => { useStarredChunks.setState({ status, note }); return none }
  if (!useStarredChunks.getState().enabled) return done('off')
  if (!D.live()) return done('local')
  if (D.tutorial(me)) return done('idle')
  const crypto = D.crypto()
  if (!crypto.nip44Decrypt) return done('unsupported', NO_NIP44)
  // A failed write's error stays shown (its note too) until a write succeeds or a read finds nothing left to write:
  // a read, or a write the floor holds back, never clears it (review of 908660d8: a read a minute later cleared it from Settings).
  const shown = useStarredChunks.getState()
  const keepError = shown.status === 'error' ? shown.note : undefined
  const waits = (): Outcome => keepError !== undefined ? done('error', keepError) : done('idle')
  if (write || keepError === undefined) useStarredChunks.setState({ status: 'syncing' })
  // Stopped part way (another identity, LOCAL, the tutorial, the switch): never left saying "syncing".
  const quit = (): Outcome => { if (D.self() === me) useStarredChunks.setState({ status: 'idle' }); return none }
  const remote = await readRemote(me, crypto, D, pushed)
  if (D.self() !== me) return none
  if (remote.unsupported) return done('unsupported', NO_NIP44)
  if (remote.trouble) { done('error', NOT_ANSWERED); return { wrote: false, trouble: true } }
  if (remote.why) return { ...done('error', remote.why), ...(remote.openAt !== undefined ? { openAt: remote.openAt } : {}) }
  const nowS = Math.floor(D.now() / 1000)
  // The list as stored, with every tab's changes: never this tab's copy alone.
  const stored = await readStored(me, D)
  if (D.self() !== me) return none
  const merged = mergeRecords(stored.rec, remote.rec, nowS)
  const behind = !sameRecord(merged, remote.rec)
  // The relay's record lacks a star, rename or removal this device has, in what a write would send (a card alone does
  // not count), and is no older than this device's own last write: another device's write won a race with ours (both
  // published in the same round trip; the relay kept one), and ours counted as saved. It is written again, once:
  // the other device, reading that write, finds nothing to add, so the two converge (review of 7544dfe4).
  const owes = behind && remote.createdAt >= stored.wroteAt && addsTo(decodeRecord(fitRecord(merged, nowS).text), remote.rec)
  // With nothing else waiting to be written, that write is a signature of its own: counted, and no more than OWED_MAX in
  // OWED_WINDOW_MS (a relay that silently drops writes must not cost a prompt every few seconds). Past the cap it waits
  // for your next change, or a read after the window.
  const bump = owes && stored.real <= stored.syncedReal && owedRoom(me, D.now())
  if (bump) owed.at.push(D.now())
  const readReal = stored.real
  const syncedAt = D.now()
  // The relay's list folded in (a merge, so applying it to the stored copy again loses nothing another tab added).
  const local = commit(me, D, (l) => ({
    ...l, rec: mergeRecords(l.rec, remote.rec, nowS), syncedAt,
    ...(behind ? {} : { syncedReal: Math.max(l.syncedReal, readReal) }),
    ...(bump && l.real <= l.syncedReal ? { real: l.real + 1 } : {}),
  })) ?? stored
  publishList()
  if (!behind) return done('synced')
  // Behind by fresh snapshots alone: they wait for a real change. Only reading: what is new waits for the write.
  if (local.real <= local.syncedReal) return done('synced')
  if (!write || !mayWrite(D, me)) return { ...waits(), owes: bump }
  if (remote.createdAt < local.wroteAt && nowS - local.wroteAt < STALE_PATIENCE_S) return done('error', STALE)
  // Always one event: whatever does not fit is left out of this write and kept on the device (fitRecord).
  const fit = fitRecord(merged, nowS)
  const text = fit.text
  const real = readReal
  // When a write was last tried, stored, so every tab sees it.
  const triedAt = D.now()
  commit(me, D, (l) => ({ ...l, triedAt: Math.max(l.triedAt, triedAt) }))
  await writes
  let key = remote.key
  if (!key && made && made.me === me) key = { wrapped: made.wrapped, key: made.key }
  if (!key) {
    if (!crypto.nip44Encrypt) return done('unsupported', NO_NIP44)
    const k = newRecordKey()
    let wrapped: string
    try { wrapped = await crypto.nip44Encrypt(bytesToHex(k)) } catch (err) {
      return /no NIP-44/i.test(err instanceof Error ? err.message : String(err)) ? done('unsupported', NO_NIP44) : done('error', `Your signer did not encrypt your saved chunks and places: ${err instanceof Error ? err.message : String(err)}`)
    }
    key = { wrapped, key: k }
    keysFor(me).set(wrapped, k)
    made = { me, wrapped, key: k }
  }
  if (!mayWrite(D, me)) return quit()
  // Dated after the record it replaces. One dated ahead of this clock (another device's runs fast) is still
  // superseded when this write carries what it lacks (owes): dated on this clock, the relay would keep that record and
  // drop ours, the read after would find it owed again, and it would be signed again and again (review of 151e558f).
  const ahead = remote.createdAt + 1 > nowS + MAX_AHEAD_S
  const createdAt = ahead && !owes ? nowS : Math.max(nowS, remote.createdAt + 1, owes ? seenFor(me).newest + 1 : 0)
  let ev: NostrEvent
  try { ev = await D.sign(recordTemplate(sealRecord(text, key.key, key.wrapped), createdAt)) } catch (err) {
    return done('error', `Your saved chunks and places were not signed: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (ev.pubkey !== me || !mayWrite(D, me)) return quit()
  // A signer may take minutes: another device's write meanwhile means read, merge and sign again.
  const again = await D.fetch(FILTER(me))
  if (again.trouble) return done('error', NOT_ANSWERED)
  if ((newestRecord(again.events.filter((e) => D.verify(e)), me)?.id ?? null) !== remote.id) return { wrote: false, raced: true }
  if (!mayWrite(D, me)) return quit()
  const res = await D.publish(ev)
  if (!res.ok) return done('error', `Your saved chunks and places were not saved to the relay (${res.reason}).`)
  // Our own write, handed back by the live subscription, is never read (nor opened) again. A read it raced to the
  // lock waits behind this sync (the queue), so it sees this first.
  markSeen(me, ev)
  const at = D.now()
  commit(me, D, (l) => ({ ...l, syncedReal: Math.max(l.syncedReal, real), syncedAt: at, wroteAt: Math.max(l.wroteAt, ev.created_at) }))
  await writes
  const left = [
    fit.dropped ? `${fit.dropped} saved ${fit.dropped === 1 ? 'chunk' : 'chunks'}` : '',
    fit.places ? `${fit.places} starred ${fit.places === 1 ? 'place' : 'places'}` : '',
  ].filter(Boolean)
  useStarredChunks.setState({ status: 'synced', note: left.length ? `${left.join(' and ')} ${fit.dropped + fit.places === 1 ? 'is' : 'are'} too many for the relay and stay on this device.` : null })
  return { wrote: true }
}

// -- when ---------------------------------------------------------------------

let queue: Promise<unknown> = Promise.resolve()
let timer: ReturnType<typeof setTimeout> | null = null
let timerAt = 0
let verifyTimer: ReturnType<typeof setTimeout> | null = null

/** A write that failed holds that identity's next try back until then (ms), however soon the next change comes. */
let backoff: { me: string; until: number } = { me: '', until: 0 }
/** When the identity `me`'s next write may go, at the soonest (ms); 0 when none of its writes failed. */
const backoffFor = (me: string): number => (backoff.me === me ? backoff.until : 0)

/**
 * One sync after any already running. `write` false only reads (and folds in
 * the other devices). `pushed`: a read of the event the live subscription
 * handed over, rather than a fetch.
 */
export function syncStarred(write = true, pushed?: NostrEvent): Promise<Outcome> {
  const once = (): Promise<Outcome> => {
    const me = deps.self()
    // A sync that threw is still that identity's: its write waits RETRY_MS like any that failed (review of 151e558f).
    return syncOnce(deps, write, write ? undefined : pushed).catch((err) => {
      useStarredChunks.setState({ status: 'error', note: err instanceof Error ? err.message : String(err) })
      return { wrote: false, me }
    })
  }
  const run = async (): Promise<Outcome> => {
    let out = await once()
    // Another device wrote while this one was signing: read, merge and sign again, at most twice.
    for (let n = 0; out.raced && n < 2; n++) out = await once()
    return out
  }
  const p = queue.then(run, run)
  queue = p.catch(() => undefined)
  return p.then((out) => {
    if (out.wrote) {
      if (out.me === backoff.me) backoff = { me: '', until: 0 }
      if (verifyTimer) clearTimeout(verifyTimer)
      verifyTimer = setTimeout(() => { verifyTimer = null; void syncStarred(false) }, VERIFY_MS)
    }
    const me = deps.self()
    const dirty = isDirty(me)
    // A write that did not go (a refusal, the relay silent, a signer that said no): that identity's next waits
    // RETRY_MS. Never another identity's: one switched to meanwhile writes as soon as it has something to write.
    if (write && !out.wrote && dirty && out.me === me) backoff = { me, until: deps.now() + RETRY_MS }
    // The relay's record lacks what this device has (another device's write won a race with this one's): written
    // with the next change's wait.
    if (dirty) schedule(out.wrote ? 0 : out.owes ? QUIET_MS : RETRY_MS)
    return out
  })
}

function cancelTimer(): void {
  if (timer) clearTimeout(timer)
  timer = null
  timerAt = 0
}

/** A read after a load's read the relay did not answer: once, this long after. */
export const READ_RETRY_MS = 30_000
let readRun: Promise<Outcome> | null = null
let readRetry: ReturnType<typeof setTimeout> | null = null

function cancelReadRetry(): void {
  if (readRetry) clearTimeout(readRetry)
  readRetry = null
}

/**
 * One read of the relay (never a write), joined by every read asked for
 * while it runs: coming back to the tab raises both `visibilitychange` and
 * `focus`, and both passed the floor before the first read ended (review of
 * 908660d8). With `retry` (the read on load, on a new identity, on LIVE
 * again): when the relay did not answer and nothing here waits to be
 * written (which schedules its own retry), read once more READ_RETRY_MS
 * later, so another device's saves are not left out until the next focus.
 */
export function readStarred(retry = false): Promise<Outcome> {
  const run = readRun ?? (readRun = syncStarred(false).finally(() => { readRun = null }))
  if (!retry) return run
  return run.then((out) => {
    if (out.trouble && !isDirty(deps.self()) && !readRetry) {
      readRetry = setTimeout(() => { readRetry = null; void readStarred(false) }, READ_RETRY_MS)
    }
    return out
  })
}

/**
 * The next write, when there is something to write: QUIET_MS after the last
 * change (or `wait`), for every signer, and no sooner than a failed write's
 * RETRY_MS. Not in LOCAL: going LIVE schedules it (store/starredChunksLive.ts).
 */
export function schedule(wait = QUIET_MS): void {
  const D = deps
  const me = D.self()
  if (!me || !useStarredChunks.getState().enabled || !D.live() || !isDirty(me, D)) return
  const now = D.now()
  const due = Math.max(now + Math.max(wait, QUIET_MS), backoffFor(me))
  // Each change moves the write on (a burst of stars, a star and its name: one signature). A retry after a failure
  // (a longer wait) keeps the sooner of the two.
  const moveOn = wait <= QUIET_MS
  if (timer && !moveOn && timerAt <= due) return
  cancelTimer()
  timerAt = due
  timer = setTimeout(() => { timer = null; timerAt = 0; void syncStarred(true) }, due - now)
}

/**
 * The page is going (hidden or unloading): write now when dirty, unless a
 * failed write's RETRY_MS is still running. The list on screen: read only, no
 * more than once a READ_FLOOR_MS; never a write.
 */
export function nudgeStarred(why: 'hide' | 'panel'): void {
  const D = deps
  const me = D.self()
  if (!me || !useStarredChunks.getState().enabled) return
  const local = localFor(me, D)
  const now = D.now()
  if (why === 'hide') {
    if (local.real > local.syncedReal && now >= backoffFor(me)) { cancelTimer(); void syncStarred(true) }
    return
  }
  if (readRun || now - local.syncedAt >= READ_FLOOR_MS) void readStarred()
}

/** Another identity on screen: its own list, its own timer, its own live subscription, and no guide carried over. */
export function identityChanged(): void {
  cancelTimer()
  cancelReadRetry()
  backoff = { me: '', until: 0 }
  useStarredChunks.setState({ status: 'idle', note: null, guide: null, removed: null })
  publishList()
  watchStarred()
  schedule()
}

// -- live ------------------------------------------------------------------------

/** The live subscription to the identity on screen's record, while it syncs. */
let watching: { me: string; close: () => void } | null = null
/** The newest event heard and not read yet, and the timer that reads it. */
let heard: NostrEvent | null = null
let heardTimer: ReturnType<typeof setTimeout> | null = null

function stopWatching(): void {
  watching?.close()
  watching = null
  heard = null
  if (heardTimer) clearTimeout(heardTimer)
  heardTimer = null
}

const newer = (a: NostrEvent, b: NostrEvent): boolean => a.created_at > b.created_at || (a.created_at === b.created_at && a.id < b.id)

/**
 * The record watched live while this device syncs (LIVE, the switch on, an
 * identity), as the chain is: another device's star, rename or removal is
 * read and merged SEEN_READ_MS after it lands, with no focus, reload or
 * visibility change (owner's retest of #1292, 2026-12-16). A burst is one
 * read, of the newest. This device's own write, and anything a read already
 * merged, is skipped without opening it. Called on start, on a switch of
 * identity, of LIVE and of the setting; another identity's subscription is
 * closed first, and what it heard is dropped, so A's record is never merged
 * into B's list.
 */
export function watchStarred(): void {
  const D = deps
  const me = D.self()
  const want = !!me && D.live() && useStarredChunks.getState().enabled
  if (watching && (!want || watching.me !== me)) stopWatching()
  if (!want || watching) return
  const mine = (): boolean => !!watching && watching.me === me && D.self() === me
  const arm = (ms: number): void => {
    if (heardTimer) return
    heardTimer = setTimeout(() => {
      heardTimer = null
      const ev = heard
      heard = null
      if (!ev || !mine() || D.tutorial(me)) return
      void syncStarred(false, ev).then((out) => {
        // The record key did not open, and the signer's next try is not due yet (a bunker decrypt that failed on load,
        // its 30 s not up when this record came): this record is read again when it is due, never dropped (review of
        // 99f841c1). A newer one heard meanwhile is read instead.
        if (out.openAt === undefined || !mine()) return
        if (!heard || newer(ev, heard)) heard = ev
        arm(Math.max(SEEN_READ_MS, out.openAt - D.now()))
      })
    }, ms)
  }
  const close = D.watch(FILTER(me), (ev) => {
    if (!mine()) return
    if (ev.pubkey !== me || ev.kind !== STARRED_KIND || ev.tags.find((t) => t[0] === 'd')?.[1] !== STARRED_D) return
    if (wasSeen(me, ev) || (heard && !newer(ev, heard)) || !D.verify(ev)) return
    heard = ev
    arm(SEEN_READ_MS)
  })
  watching = { me, close }
}

// -- deps ---------------------------------------------------------------------

const ls = (): Storage | null => { try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null } }

/** A Web Lock across the device's tabs, where the browser has them. */
function webLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined
  return locks?.request ? locks.request(name, fn) as unknown as Promise<T> : fn()
}

/** `update` over a plain storage (tests, and storage handed in without one): read, change and write at once. */
function updateOver(storage: StarredDeps['storage']): StarredDeps['update'] {
  return async (key, fn) => {
    let raw: string | null = null
    try { raw = storage?.getItem(key) ?? null } catch { /* unreadable */ }
    const next = fn(raw)
    try { if (next === null) storage?.removeItem(key); else storage?.setItem(key, next) } catch { /* full: kept in this tab */ }
    return next
  }
}

const offline: StarredDeps = {
  self: () => '',
  live: () => false,
  tutorial: () => false,
  crypto: () => ({}),
  fetch: async () => ({ events: [], trouble: true }),
  sign: async () => { throw new Error('no signer') },
  publish: async () => ({ ok: false, reason: 'not started' }),
  now: () => Date.now(),
  storage: kvStorage,
  update: kvUpdate,
  lock: webLock,
  prefs: ls(),
  verify: (ev) => verifyEvent({ ...ev } as Parameters<typeof verifyEvent>[0]),
  watch: () => () => {},
}

let deps: StarredDeps = offline

/** Set the outside world (startStarredChunks, and tests). Returns the previous deps. */
export function setStarredDeps(next: Partial<StarredDeps> | null): StarredDeps {
  const prev = deps
  // Storage handed in without its own update (tests): one over it, never kvStore's over the real database.
  deps = next ? { ...offline, ...next, ...(next.storage !== undefined && !next.update ? { update: updateOver(next.storage) } : {}) } : offline
  useStarredChunks.setState({ enabled: loadEnabled(deps.prefs) })
  publishList()
  return prev
}

/** Tests only: forget keys opened, timers, the queue, the guide and the parse cache. */
export function resetStarredChunks(): void {
  opened = { me: '', keys: new Map() }
  failed.clear()
  made = null
  cache.clear()
  cancelTimer()
  if (verifyTimer) clearTimeout(verifyTimer)
  verifyTimer = null
  queue = Promise.resolve()
  writes = Promise.resolve()
  readRun = null
  cancelReadRetry()
  backoff = { me: '', until: 0 }
  owed = { me: '', at: [] }
  stopWatching()
  seen = { me: '', ids: new Set(), contents: new Set(), newest: 0 }
  useStarredChunks.setState({ status: 'idle', note: null, entries: [], keys: new Set(), guide: null, removed: null, places: [], placesOwner: '' })
}
