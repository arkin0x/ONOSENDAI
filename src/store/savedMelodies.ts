/**
 * savedMelodies.ts: the melodies you saved from playing the Voidsiren for fun, kept here first and saved to the relay so
 * every device signed in as you lists them under BAG > ITEMS > OTHER LOOT > MELODY (owner, 2026-12-25). The record, its
 * format and its merge are lib/melody/savedMelodies.ts; this is the list as the app uses it, and when the record is read
 * and written. It works as the starred chunks' list does (store/starredChunks.ts), which it follows step for step.
 *
 * LOCAL FIRST. The list is kept per identity in IndexedDB (lib/kvStore.ts, `onosendai:saved-melodies:<pubkey>`).
 * Saving and deleting work in LOCAL, in the tutorial and with no signer; they wait on this device until a write is
 * allowed.
 *
 * THE SIGNER'S COST: nothing is written per action. A change marks the record dirty; a dirty record is written at most
 * once every WRITE_EVERY_MS, QUIET_MS after the last change (so a few saved in a row are one write), and when the page
 * is hidden, no sooner than that after the last try. A player who never saves a melody is never asked.
 *
 * WRITING. Every write reads the relays first and merges (a tombstone keeps a deleted melody deleted). Nothing is
 * written in LOCAL (nothing is read then either), while a tutorial run is going, when the canonical relay did not
 * answer or the record on it did not open with your signer, or with a signer without NIP-44. After signing the relays
 * are read again, and if another device wrote meanwhile nothing is sent and the sync runs again.
 *
 * READING. When MELODY is opened (no more than once a READ_FLOOR_MS), and before each write, so a melody saved on another
 * device is listed, and known when it is played, here. Never at start and never for playing, so a signer is asked
 * nothing until you open your melodies or save one.
 */

import { create } from 'zustand'
import { verifyEvent } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { bytesToHex, hexToBytes, type EventTemplate, type NostrEvent } from '../lib/events'
import { kvStorage, kvUpdate } from '../lib/kvStore'
import {
  MAX_SAVED_MELODIES, SAVED_MELODIES_D, cleanTitle, SAVED_MELODIES_KIND, decodeRecord, emptyRecord, fitRecord, melodiesOf, melodyFromPlay, mergeRecords, newRecordKey,
  newestRecord, openRecord, readRecord, recordContent, recordTemplate, sameRecord, sealRecord, type SavedMelodiesRecord, type SavedMelody,
} from '../lib/melody/savedMelodies'
import type { PublishResult } from '../lib/relay'

/** At most one write in this long, however much changes. */
export const WRITE_EVERY_MS = 10 * 60_000
/** A write waits this long after a change, so a few melodies saved in a row are one write. */
export const QUIET_MS = 20_000
/** After a sync that did not write (the relay did not answer, a refusal), the next waits at least this long. */
export const RETRY_MS = 2 * 60_000
/** The list on screen reads (never writes) at most this often. */
export const READ_FLOOR_MS = 60_000
/** How long after a write it is read back, in case another device wrote over it. */
const VERIFY_MS = 9000

export const SAVED_MELODIES_PREFIX = 'onosendai:saved-melodies:'
const recordKey = (me: string): string => `${SAVED_MELODIES_PREFIX}${me}`

/** Signer's self-to-self NIP-44, as useCyberspace selfCrypto gives it. */
export interface SelfNip44 {
  nip44Encrypt?: (plaintext: string) => Promise<string>
  nip44Decrypt?: (payload: string) => Promise<string>
}

/** What the list needs from the outside world; replaced in tests (setSavedMelodiesDeps). */
export interface SavedMelodiesDeps {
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
  /** A stored record changed in one step no other tab interleaves with (kvStore kvUpdate). */
  update: (key: string, fn: (stored: string | null) => string | null) => Promise<string | null>
  /** A lock across the device's tabs (a Web Lock), so one tab syncs at a time and the throttle is shared. */
  lock: <T>(name: string, fn: () => Promise<T>) => Promise<T>
  verify: (ev: NostrEvent) => boolean
}

/** This identity's list, as kept on this device. */
export interface SavedMelodiesLocal {
  v: 1
  rec: SavedMelodiesRecord
  /** Bumped on every save and delete here. */
  real: number
  /** The `real` the relay holds: dirty while it is behind `real`. */
  syncedReal: number
  /** When a write was last tried (ms): the throttle. */
  triedAt: number
  /** When the relay last answered a read or took a write (ms), or 0. */
  syncedAt: number
  /** created_at of this device's last write: a read older than it is a stale copy. */
  wroteAt: number
}

export type SavedMelodiesStatus = 'idle' | 'syncing' | 'synced' | 'local' | 'unsupported' | 'error'

interface SavedMelodiesState {
  status: SavedMelodiesStatus
  note: string | null
  /** The identity on screen's melodies, newest saved first. */
  melodies: SavedMelody[]
}

export const useSavedMelodies = create<SavedMelodiesState>(() => ({ status: 'idle', note: null, melodies: [] }))

/** The list on screen again, from what is kept for the identity on screen. */
function publishList(): void {
  const me = deps.self()
  useSavedMelodies.setState({ melodies: me ? melodiesOf(localFor(me, deps).rec) : [] })
}

// -- this device's side ------------------------------------------------------

/** Parsed once per text. */
const cache = new Map<string, { raw: string | null; local: SavedMelodiesLocal }>()

function fresh(): SavedMelodiesLocal {
  return { v: 1, rec: emptyRecord(), real: 0, syncedReal: 0, triedAt: 0, syncedAt: 0, wroteAt: 0 }
}

/** A stored list as text, read; an empty one when there is none. A list that does not read is kept aside, never written over. */
function parseLocal(raw: string | null, me: string, D: SavedMelodiesDeps): SavedMelodiesLocal {
  if (!raw) return fresh()
  try {
    const v = JSON.parse(raw) as Partial<SavedMelodiesLocal>
    const num = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0)
    return { v: 1, rec: readRecord(v.rec), real: num(v.real), syncedReal: num(v.syncedReal), triedAt: num(v.triedAt), syncedAt: num(v.syncedAt), wroteAt: num(v.wroteAt) }
  } catch {
    try { D.storage?.setItem(`${recordKey(me)}:unread:${D.now()}`, raw) } catch { /* full */ }
    return fresh()
  }
}

/** The stored list as a record object, for the stored text: melodies and tombstones as lists. */
const storedText = (l: SavedMelodiesLocal): string => JSON.stringify({ ...l, rec: { melodies: Object.values(l.rec.melodies), gone: Object.entries(l.rec.gone) } })

/** This identity's list as this tab knows it: the stored copy (refreshed when another tab writes it), with this tab's changes on their way. */
export function localFor(me: string, D: SavedMelodiesDeps = deps): SavedMelodiesLocal {
  let raw: string | null = null
  try { raw = D.storage?.getItem(recordKey(me)) ?? null } catch { /* unreadable: as new */ }
  const was = cache.get(me)
  if (was && was.raw === raw) return was.local
  const local = parseLocal(raw, me, D)
  cache.set(me, { raw: D.storage ? raw : null, local })
  return local
}

/** Another tab wrote the stored list (kvStore raises a `storage` event): the list on screen again, and a write planned if due. */
export function heardElsewhere(key: string | null): void {
  const me = deps.self()
  if (!me || (key !== null && key !== recordKey(me))) return
  publishList()
  if (isDirty(me)) schedule()
}

/** This tab's writes to the stored list, in order. */
let writes: Promise<unknown> = Promise.resolve()

/** For tests: every write this tab has queued, landed. */
export function savedMelodiesWrites(): Promise<unknown> {
  return writes
}

/**
 * Change this identity's list: `fn` on this tab's copy at once, for the screen, and again on the copy as stored, in one
 * step no other tab interleaves with, so another tab's change is never written over. Returns this tab's copy now, or
 * null when `fn` changed nothing.
 */
function commit(me: string, D: SavedMelodiesDeps, fn: (l: SavedMelodiesLocal) => SavedMelodiesLocal | null): SavedMelodiesLocal | null {
  const next = fn(localFor(me, D))
  if (!next) return null
  cache.set(me, { raw: cache.get(me)?.raw ?? null, local: next })
  if (!D.storage) return next
  const p = writes.then(() => D.update(recordKey(me), (stored) => {
    const l = fn(parseLocal(stored, me, D))
    return l ? storedText(l) : stored
  })).then((raw) => {
    cache.set(me, { raw, local: parseLocal(raw, me, D) })
    if (me === D.self()) publishList()
  }, () => { /* storage refused: this tab keeps its copy, and the next change tries again */ })
  writes = p
  return next
}

/** The list as stored now (another tab's last write included), once this tab's own writes have landed. */
async function readStored(me: string, D: SavedMelodiesDeps): Promise<SavedMelodiesLocal> {
  await writes
  if (!D.storage) return localFor(me, D)
  const raw = await D.update(recordKey(me), (stored) => stored).catch(() => undefined)
  if (raw === undefined) return localFor(me, D)
  const local = parseLocal(raw, me, D)
  cache.set(me, { raw, local })
  return local
}

/** Whether this identity has saves or deletes the relay does not hold yet. */
export function isDirty(me: string, D: SavedMelodiesDeps = deps): boolean {
  if (!me) return false
  const l = localFor(me, D)
  return l.real > l.syncedReal
}

/** One change to the identity on screen's record. */
function edit(fn: (rec: SavedMelodiesRecord, nowS: number) => SavedMelodiesRecord | null): boolean {
  const D = deps
  const me = D.self()
  if (!me) return false
  const nowS = Math.floor(D.now() / 1000)
  const next = commit(me, D, (l) => {
    const rec = fn(l.rec, nowS)
    return rec ? { ...l, rec, real: l.real + 1 } : null
  })
  if (!next) return false
  publishList()
  schedule()
  return true
}

/** Why a save did or did not take: taken, MAX_SAVED_MELODIES kept already, no note played, or nobody signed in. */
export type SaveResult = 'ok' | 'full' | 'empty' | 'no-identity'

/** A melody's time is whole seconds, and the list is newest first: one saved in the same second as the newest is a second
 * after it, so it is still listed first. Only a melody kept within NEAR_S of now moves it: one from a device whose clock
 * runs far ahead leaves a new melody at now (it never reads as saved later, nor goes past what a record keeps). */
const NEAR_S = 60
function savedAt(rec: { melodies: Record<string, SavedMelody> }, nowS: number): number {
  const near = Object.values(rec.melodies).map((m) => m.at).filter((at) => at >= nowS && at < nowS + NEAR_S)
  return near.length ? Math.max(...near) + 1 : nowS
}

/** Save what was played (each note and when it sounded, ms), as one melody of the identity on screen: its id when it was saved. */
export function saveMelody(played: ReadonlyArray<{ midi: number; ms: number }>): { result: SaveResult; id: string | null } {
  if (!deps.self()) return { result: 'no-identity', id: null }
  const m = melodyFromPlay(played, deps.now() / 1000)
  if (!m) return { result: 'empty', id: null }
  const ok = edit((rec, now) => (Object.keys(rec.melodies).length >= MAX_SAVED_MELODIES ? null : { ...rec, melodies: { ...rec.melodies, [m.id]: { ...m, at: savedAt(rec, now) } } }))
  return ok ? { result: 'ok', id: m.id } : { result: 'full', id: null }
}

/** Give the melody `id` a title, or take its title off with ''; on every device at the next write. False when it is gone or already so. */
export function setMelodyTitle(id: string, text: string): boolean {
  const title = cleanTitle(text)
  return edit((rec, now) => {
    const m = rec.melodies[id]
    if (!m || (m.title ?? '') === title) return null
    const next: SavedMelody = { ...m, titledAt: Math.max(now, (m.titledAt ?? 0) + 1) }
    if (title) next.title = title
    else delete next.title
    return { ...rec, melodies: { ...rec.melodies, [id]: next } }
  })
}

/** Delete the melody `id` of the identity on screen, here and, at the next write, on every device. */
export function deleteMelody(id: string): boolean {
  return edit((rec, now) => {
    if (!rec.melodies[id]) return null
    const melodies = { ...rec.melodies }
    delete melodies[id]
    return { melodies, gone: { ...rec.gone, [id]: Math.max(now, rec.melodies[id].at) } }
  })
}

// -- the relay's side ----------------------------------------------------------

/** Record keys opened this load, by their wrapped form, for one identity. */
let opened: { me: string; keys: Map<string, Uint8Array> } = { me: '', keys: new Map() }
/** Wrapped keys the signer refused this load: not asked again this load. */
const failed = new Set<string>()
/** The record key wrapped for a first save this load: used again while that save keeps failing. */
let made: { me: string; wrapped: string; key: Uint8Array } | null = null

function keysFor(me: string): Map<string, Uint8Array> {
  if (opened.me !== me) { opened = { me, keys: new Map() }; failed.clear(); made = null }
  return opened.keys
}

const FILTER = (me: string): Filter => ({ kinds: [SAVED_MELODIES_KIND], authors: [me], '#d': [SAVED_MELODIES_D] })

const NOT_ANSWERED = 'The relay did not answer, so your melodies were not saved to it this time.'
const NOT_OPENED = 'Your melodies on the relay did not open with your signer, so they were left as they are.'
const STALE = 'The relay answered with an older copy of your melodies, so they were left as they are for now.'
const NO_NIP44 = 'Your signer has no NIP-44 encryption, so your melodies stay on this device.'
/** A read older than this device's own last write is not written over for this long. */
const STALE_PATIENCE_S = 86_400
/** The furthest past this device's clock an event is dated. */
const MAX_AHEAD_S = 60

interface RemoteRead {
  rec: SavedMelodiesRecord
  id: string | null
  createdAt: number
  key: { wrapped: string; key: Uint8Array } | null
  why: string | null
  unsupported: boolean
  trouble: boolean
}

async function readRemote(me: string, crypto: SelfNip44, D: SavedMelodiesDeps): Promise<RemoteRead> {
  const { events, trouble } = await D.fetch(FILTER(me))
  const ev = newestRecord(events.filter((e) => D.verify(e)), me)
  const out: RemoteRead = { rec: emptyRecord(), id: ev?.id ?? null, createdAt: ev?.created_at ?? 0, key: null, why: null, unsupported: false, trouble }
  if (!ev) return out
  const c = recordContent(ev.content)
  if (!c) return { ...out, why: NOT_OPENED }
  const keys = keysFor(me)
  let rk = keys.get(c.wrapped)
  if (!rk) {
    if (failed.has(c.wrapped)) return { ...out, why: NOT_OPENED }
    try {
      if (!crypto.nip44Decrypt) throw new Error('no NIP-44')
      const hex = (await crypto.nip44Decrypt(c.wrapped)).trim().toLowerCase()
      if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('not a record key')
      rk = hexToBytes(hex)
      keys.set(c.wrapped, rk)
    } catch (err) {
      failed.add(c.wrapped)
      return { ...out, why: NOT_OPENED, unsupported: /no NIP-44/i.test(err instanceof Error ? err.message : String(err)) }
    }
  }
  try {
    out.rec = decodeRecord(openRecord(c.body, rk))
    out.key = { wrapped: c.wrapped, key: rk }
  } catch { return { ...out, why: NOT_OPENED } }
  return out
}

type Outcome = { wrote: boolean; raced?: boolean }

function mayWrite(D: SavedMelodiesDeps, me: string): boolean {
  return D.self() === me && D.live() && !D.tutorial(me)
}

/** One sync, under a lock across the device's tabs: `floor` writes only when the stored list's last try is WRITE_EVERY_MS old, else only reads. */
function syncOnce(D: SavedMelodiesDeps, write: boolean, floor = true): Promise<Outcome> {
  const me = D.self()
  if (!me) return Promise.resolve({ wrote: false })
  return D.lock(`onosendai:saved-melodies-sync:${me}`, () => syncLocked(D, me, write, floor))
}

async function syncLocked(D: SavedMelodiesDeps, me: string, write: boolean, floor: boolean): Promise<Outcome> {
  const none: Outcome = { wrote: false }
  if (D.self() !== me) return none
  const done = (status: SavedMelodiesStatus, note: string | null = null): Outcome => { useSavedMelodies.setState({ status, note }); return none }
  if (!D.live()) return done('local')
  if (D.tutorial(me)) return done('idle')
  const crypto = D.crypto()
  if (!crypto.nip44Decrypt) return done('unsupported', NO_NIP44)
  useSavedMelodies.setState({ status: 'syncing' })
  const quit = (): Outcome => { if (D.self() === me) useSavedMelodies.setState({ status: 'idle' }); return none }
  const remote = await readRemote(me, crypto, D)
  if (D.self() !== me) return none
  if (remote.unsupported) return done('unsupported', NO_NIP44)
  if (remote.trouble) return done('error', NOT_ANSWERED)
  if (remote.why) return done('error', remote.why)
  const nowS = Math.floor(D.now() / 1000)
  // The list as stored, with every tab's changes: never this tab's copy alone.
  const stored = await readStored(me, D)
  if (D.self() !== me) return none
  const merged = mergeRecords(stored.rec, remote.rec, nowS)
  const behind = !sameRecord(merged, remote.rec)
  const readReal = stored.real
  const syncedAt = D.now()
  // The relay's list folded in (a merge, so applying it to the stored copy again loses nothing another tab added).
  const local = commit(me, D, (l) => ({ ...l, rec: mergeRecords(l.rec, remote.rec, nowS), syncedAt, ...(behind ? {} : { syncedReal: Math.max(l.syncedReal, readReal) }) })) ?? stored
  publishList()
  if (!behind) return done('synced')
  if (local.real <= local.syncedReal) return done('synced')
  if (!write || !mayWrite(D, me)) return done('idle')
  // Another tab tried within the window: its write counts for both, and this one waits.
  if (floor && stored.triedAt > 0 && D.now() - stored.triedAt < WRITE_EVERY_MS) return done('idle')
  if (remote.createdAt < local.wroteAt && nowS - local.wroteAt < STALE_PATIENCE_S) return done('error', STALE)
  // Always one event: whatever does not fit is left out of this write and kept on the device (fitRecord).
  const fit = fitRecord(merged)
  const real = readReal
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
      return /no NIP-44/i.test(err instanceof Error ? err.message : String(err)) ? done('unsupported', NO_NIP44) : done('error', `Your signer did not encrypt your melodies: ${err instanceof Error ? err.message : String(err)}`)
    }
    key = { wrapped, key: k }
    keysFor(me).set(wrapped, k)
    made = { me, wrapped, key: k }
  }
  if (!mayWrite(D, me)) return quit()
  const ahead = remote.createdAt + 1 > nowS + MAX_AHEAD_S
  const createdAt = ahead ? nowS : Math.max(nowS, remote.createdAt + 1)
  let ev: NostrEvent
  try { ev = await D.sign(recordTemplate(sealRecord(fit.text, key.key, key.wrapped), createdAt)) } catch (err) {
    return done('error', `Your melodies were not signed: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (ev.pubkey !== me || !mayWrite(D, me)) return quit()
  // A signer may take minutes: another device's write meanwhile means read, merge and sign again.
  const again = await D.fetch(FILTER(me))
  if (again.trouble) return done('error', NOT_ANSWERED)
  if ((newestRecord(again.events.filter((e) => D.verify(e)), me)?.id ?? null) !== remote.id) return { wrote: false, raced: true }
  if (!mayWrite(D, me)) return quit()
  const res = await D.publish(ev)
  if (!res.ok) return done('error', `Your melodies were not saved to the relay (${res.reason}).`)
  const at = D.now()
  commit(me, D, (l) => ({ ...l, syncedReal: Math.max(l.syncedReal, real), syncedAt: at, wroteAt: Math.max(l.wroteAt, ev.created_at) }))
  await writes
  useSavedMelodies.setState({ status: 'synced', note: fit.dropped ? `${fit.dropped} ${fit.dropped === 1 ? 'melody is' : 'melodies are'} too many for the relay and stay on this device.` : null })
  return { wrote: true }
}

// -- when ---------------------------------------------------------------------

let queue: Promise<unknown> = Promise.resolve()
let timer: ReturnType<typeof setTimeout> | null = null
let timerAt = 0
let verifyTimer: ReturnType<typeof setTimeout> | null = null

/** One sync after any already running. `write` false only reads (and folds in the other devices). */
export function syncSavedMelodies(write = true): Promise<Outcome> {
  const once = (floor = true): Promise<Outcome> => syncOnce(deps, write, floor).catch((err) => {
    useSavedMelodies.setState({ status: 'error', note: err instanceof Error ? err.message : String(err) })
    return { wrote: false }
  })
  const run = async (): Promise<Outcome> => {
    let out = await once()
    // A race's retry is the same try: it does not wait for the window again.
    for (let n = 0; out.raced && n < 2; n++) out = await once(false)
    return out
  }
  const p = queue.then(run, run)
  queue = p.catch(() => undefined)
  return p.then((out) => {
    if (out.wrote) {
      if (verifyTimer) clearTimeout(verifyTimer)
      verifyTimer = setTimeout(() => { verifyTimer = null; void syncSavedMelodies(false) }, VERIFY_MS)
    }
    if (isDirty(deps.self())) schedule(out.wrote ? 0 : RETRY_MS)
    return out
  })
}

function cancelTimer(): void {
  if (timer) clearTimeout(timer)
  timer = null
  timerAt = 0
}

/** The next write, when there is something to write: QUIET_MS after now (or `wait`), and no sooner than WRITE_EVERY_MS after the last try. Not in LOCAL. */
export function schedule(wait = QUIET_MS): void {
  const D = deps
  const me = D.self()
  if (!me || !D.live() || !isDirty(me, D)) return
  const now = D.now()
  const due = Math.max(now + Math.max(wait, QUIET_MS), localFor(me, D).triedAt + WRITE_EVERY_MS)
  if (timer && timerAt <= due) return
  cancelTimer()
  timerAt = due
  timer = setTimeout(() => { timer = null; timerAt = 0; void syncSavedMelodies(true) }, due - now)
}

/** The page is going: write now when dirty, no sooner than WRITE_EVERY_MS after the last try. MELODY opened: read only, no more than once a READ_FLOOR_MS. */
export function nudgeSavedMelodies(why: 'hide' | 'panel'): void {
  const D = deps
  const me = D.self()
  if (!me) return
  const local = localFor(me, D)
  const now = D.now()
  if (why === 'hide') {
    if (local.real > local.syncedReal && now - local.triedAt >= WRITE_EVERY_MS) { cancelTimer(); void syncSavedMelodies(true) }
    return
  }
  if (now - local.syncedAt >= READ_FLOOR_MS) void syncSavedMelodies(false)
}

/** Another identity on screen: its own list and its own timer. */
export function identityChanged(): void {
  cancelTimer()
  useSavedMelodies.setState({ status: 'idle', note: null })
  publishList()
  schedule()
}

// -- deps ---------------------------------------------------------------------

/** A Web Lock across the device's tabs, where the browser has them. */
function webLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined
  return locks?.request ? locks.request(name, fn) as unknown as Promise<T> : fn()
}

/** `update` over a plain storage (tests): read, change and write at once. */
function updateOver(storage: SavedMelodiesDeps['storage']): SavedMelodiesDeps['update'] {
  return async (key, fn) => {
    let raw: string | null = null
    try { raw = storage?.getItem(key) ?? null } catch { /* unreadable */ }
    const next = fn(raw)
    try { if (next === null) storage?.removeItem(key); else storage?.setItem(key, next) } catch { /* full: kept in this tab */ }
    return next
  }
}

const offline: SavedMelodiesDeps = {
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
  verify: (ev) => verifyEvent({ ...ev } as Parameters<typeof verifyEvent>[0]),
}

let deps: SavedMelodiesDeps = offline

/** Set the outside world (startSavedMelodies, and tests). Returns the previous deps. */
export function setSavedMelodiesDeps(next: Partial<SavedMelodiesDeps> | null): SavedMelodiesDeps {
  const prev = deps
  deps = next ? { ...offline, ...next, ...(next.storage !== undefined && !next.update ? { update: updateOver(next.storage) } : {}) } : offline
  publishList()
  return prev
}

/** Tests only: forget keys opened, timers, the queue and the parse cache. */
export function resetSavedMelodies(): void {
  opened = { me: '', keys: new Map() }
  failed.clear()
  made = null
  cache.clear()
  cancelTimer()
  if (verifyTimer) clearTimeout(verifyTimer)
  verifyTimer = null
  queue = Promise.resolve()
  writes = Promise.resolve()
  useSavedMelodies.setState({ status: 'idle', note: null, melodies: [] })
}
