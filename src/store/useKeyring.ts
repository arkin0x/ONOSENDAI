/**
 * useKeyring.ts: the locks of every key you carry, ready for a chest or a door
 * to be matched against (DECK-0004 §3.8.4; conjunction seals design §5.8,
 * §5.9 item 7, slice 1).
 *
 * Your keyring is the region keys you hold (store/useSecrets keys, the cube
 * ones: a hop's box is never a bag's region), the cubes you stand in now
 * (useSecrets current), the places you stood on (their cube keys, the most
 * recent places first, capped), and the room keys you know: rooms you opened
 * or hid something in, and your own doors' rooms. Matching a chest is one map
 * lookup (lookupLock), and nothing is asked of any relay.
 *
 * A lock costs a point multiplication, several milliseconds on a phone. So:
 * - a lock stored beside its key in the vault is taken as it is (§3.8.4,
 *   "SHOULD store it with the key"), and every lock derived here is stored
 *   back (saveLocks), so a reload derives nothing it derived before;
 * - the rest are derived in slices of about SLICE_MS of measured time, one
 *   per frame, never all at once.
 *
 * The places stood on are read from the vault newest first, at most
 * STOOD_PLACES places and STOOD_MAX keys. Why the most recent, and not the
 * largest regions: a lock most often asks for a small region (a height 4
 * grate key), a cap by size would drop exactly those; recency is what
 * "carry" means (the keys from your recent trips); it is the order the
 * vault's eviction already uses (oldest places go first); and the vault's
 * time index reads only those places, never every place key it holds.
 * They are read again at most once a minute as you stand on new places, at
 * the end of that minute if something changed inside it; at once when places
 * are forgotten or evicted (a forgotten place must stop opening chests), and
 * when the vault moves from memory into IndexedDB at startup.
 *
 * Started the first time something asks (startKeyring): a chest or door card,
 * a scan, the composer.
 *
 * Kept up to date in place, not rebuilt (perf findings 2026-12-06, item 6).
 * Every WALK step replaces the cubes you stand in and holds the hop's box,
 * and rebuilding the whole keyring for that took 13 to 25 ms on a phone with
 * a few thousand keys. So each source (the rooms, the held keys, the cubes
 * you stand in, the places stood on) is kept as a bucket by key, and only the
 * sources that changed are read again: the cubes you stand in (thirteen), the
 * held keys compared row by row with the list before, and the rooms and the
 * places stood on whole, as they were before (they change far less often).
 * Only the keys whose bucket entry changed are looked at again, so an entry
 * nothing touched keeps its object, and the version is bumped only when the
 * set of locks changes. The result is the same index a rebuild would give
 * (store/__tests__/keyringIncremental.test.ts walks random paths and checks
 * it at every step); a keyring over KEYRING_MAX keys is rebuilt whole, since
 * the cap depends on the order of every key.
 */

import { useMemo } from 'react'
import { create } from 'zustand'
import { hexToBytes, bytesToHex } from '../lib/events'
import { deriveSlice, LockCache, openingKeyOf, planKeyring, type CarriedKey, type KeyringLock } from '../lib/keyringLocks'
import type { Lock } from '../lib/locks'
import type { OpeningKey } from '../lib/chests'
import { roomKey, roomLookupId } from '../lib/doors'
import { baseOf } from '../lib/secrets/base'
import { pagePlaces, placeKeysOf } from '../lib/secrets/vault'
import type { PlaceCursor } from '../lib/secrets/places'
import { saveLocks, useSecrets, type CurrentKey, type HeldKey } from './useSecrets'
import { useShards } from './useShards'
import { useCyberspace } from './useCyberspace'
import { doorSecret } from './doorSecrets'
import { melodyKeyFor } from './melodyKept'

/** Measured time per slice of derivation, in milliseconds: well inside a phone's frame. */
export const SLICE_MS = 6
/** At most this many keys are indexed, in priority order. */
export const KEYRING_MAX = 20_000
/** At most this many place keys come in from the places you stood on, newest places first. */
export const STOOD_MAX = 4_000
/** At most this many places are read for them. */
export const STOOD_PLACES = 2_000
/** Places stood on are read again at most this often as new ones come in. */
export const STOOD_EVERY_MS = 60_000
/** Derived locks wait this long to be stored, so they go in batches. */
const SAVE_AFTER_MS = 2_000

interface KeyringState {
  /** Bumped when the index changes, so a card asks again: at most every BUMP_EVERY_MS while slices run, and once at the end. */
  version: number
  /** Bumped only when a room key is noted, so a list of rooms does not redraw for region keys. */
  roomsVersion: number
  /** Keys whose lock is still to be derived. */
  pending: number
  /** How many locks are indexed. */
  size: number
}

export const useKeyring = create<KeyringState>(() => ({ version: 0, roomsVersion: 0, pending: 0, size: 0 }))

/** While slices run, the index is announced at most this often (wall clock), and again when they finish. */
export const BUMP_EVERY_MS = 250
let lastBump = 0
/** When an update changed the locks with more still to derive, the bump waits for the slices (at most BUMP_EVERY_MS): one bump a step, not two. */
let owedAt: number | null = null

/** The clock slices are measured by; replaceable in tests. */
let now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

const cache = new LockCache()
let index = new Map<string, KeyringLock>()
let todo: CarriedKey[] = []
let cursor = 0
let started = false
let unsubs: Array<() => void> = []
let rebuildTimer: ReturnType<typeof setTimeout> | null = null
let sliceTimer: ReturnType<typeof setTimeout> | null = null
let stood: CarriedKey[] = []
let stoodAt = 0
let stoodReading = false
let stoodAgain = false
let stoodTimer: ReturnType<typeof setTimeout> | null = null
/** Rooms opened this session, per identity, by room lookup id. */
const noted = new Map<string, Map<string, CarriedKey>>()
/** Locks to store beside their keys, by lookup id, and those already stored or asked to be. */
const toSave = { held: new Map<string, string>(), places: new Map<string, string>() }
const saved = new Set<string>()
let saveTimer: ReturnType<typeof setTimeout> | null = null

/** The keyring's sources, in the order a lock is given to a key (lib/keyringLocks keyringOrder). */
const ROOMS = 0
const HELD = 1
const HERE = 2
const STOOD = 3
type Source = 'rooms' | 'held' | 'here' | 'stood'
/** Each source by key (lowercase hex): the first key met for it, in that source's order. */
let buckets: Array<Map<string, CarriedKey>> = [new Map(), new Map(), new Map(), new Map()]
/** Where each key stands in its source's order (rooms, here, stood), so the derivation queue keeps the rebuild's order. */
let positions: Array<Map<string, number>> = [new Map(), new Map(), new Map(), new Map()]
/** Sources read again at the next update. */
let dirty: Record<Source, boolean> = { rooms: true, held: true, here: true, stood: true }
/** The held keys as last read, row by row, and the cube ones as keyring keys by lookup id. */
let heldFrom: Record<string, HeldKey> = {}
let heldCount = 0
const heldById = new Map<string, CarriedKey>()
/** Two held keys share a key (never seen, but possible): the held bucket is then read whole, newest first, as the rebuild does. */
let heldShared = false
/** One keyring key per held row, kept while the row is the same object, so an entry nothing changed keeps its key. */
let heldCarried = new WeakMap<HeldKey, CarriedKey>()
/** The entry made for a key, kept with it: a place key that a cube you stood in hid for a step gets the same entry back. */
let entryOfKey = new WeakMap<CarriedKey, KeyringLock>()
/** Every key on the keyring from any source. */
const present = new Set<string>()
/** The index was last built whole (over the cap): the next update in place starts again from every key. */
let whole = true
/** Every place key's lock is offered for storing again at the next update (places forgotten: see placesChanged). */
let stoodOfferAll = false
/** The cap, replaceable in tests. */
let max = KEYRING_MAX

const hexKey = (k: CarriedKey): string => k.keyHex.toLowerCase()

/** A held key that is a cube, which is what a bag's region is (§7.6). */
function isCube(k: HeldKey): boolean {
  return !k.heights || (k.heights.x === k.heights.y && k.heights.y === k.heights.z)
}

/** Every room key known here for this identity: rooms you hid in or found things in, rooms opened this session, your own doors' rooms. */
export function roomKeysNow(): CarriedKey[] {
  const me = useCyberspace.getState().identity.pubkey
  const s = useShards.getState()
  const out = new Map<string, CarriedKey>()
  const nameOf = (doorId: string): string => s.discovered[doorId]?.chest?.name ?? s.mine.find((d) => d.eventId === doorId)?.chest?.name ?? ''
  const add = (lookupId: string, keyHex: string, doorId: string, name = ''): void => {
    if (!out.has(lookupId) && /^[0-9a-f]{64}$/.test(keyHex)) out.set(lookupId, { kind: 'room', lookupId, keyHex, doorId, name: nameOf(doorId) || name })
  }
  for (const k of noted.get(me)?.values() ?? []) if (k.kind === 'room') add(k.lookupId, k.keyHex, k.doorId, k.name)
  for (const d of s.mine) if (d.room && d.keyHex) add(d.lookupId, d.keyHex, d.room.doorId)
  for (const h of Object.values(s.discovered)) if (h.room && h.keyHex) add(h.lookupId, h.keyHex, h.room.doorId)
  // Your own doors, standing in a bag of their own height: the room key from the kept secret.
  for (const d of s.mine) {
    const h = d.chest?.door
    if (h === undefined || d.room || d.height !== h || !d.keyHex || d.inner.pubkey !== me) continue
    const secret = doorSecret(me, d.eventId)
    if (!secret) continue
    try {
      const key = roomKey(hexToBytes(d.keyHex), hexToBytes(secret))
      add(roomLookupId(key), bytesToHex(key), d.eventId)
    } catch { /* a malformed row: no room key from it */ }
  }
  return [...out.values()]
}

/** Note a room just opened (store/rooms fillRoom), so its key is on the keyring even when the room is empty. */
export function noteRoomKey(me: string, room: { lookupId: string; keyHex: string; doorId: string; name: string }): void {
  if (!me) return
  const mine = noted.get(me) ?? new Map<string, CarriedKey>()
  if (mine.has(room.lookupId)) return
  mine.set(room.lookupId, { kind: 'room', ...room })
  noted.set(me, mine)
  useKeyring.setState((s) => ({ roomsVersion: s.roomsVersion + 1 }))
  schedule('rooms')
}

/** A held row as a keyring key, or null when it is no bag's region (not a cube, or height 0). The same object while the row is. */
function heldKeyOf(k: HeldKey): CarriedKey | null {
  if (!isCube(k) || k.height < 1) return null
  let c = heldCarried.get(k)
  if (!c) {
    c = { kind: 'region', lookupId: k.lookupId, keyHex: k.keyHex, height: k.height, from: 'held', source: k.source, at: k.at, base: baseOf(k.base, k.height) ?? undefined, ...(k.lock ? { lock: k.lock } : {}) }
    heldCarried.set(k, c)
  }
  return c
}

/** The cubes you stand in, as keyring keys: height 1 and up. */
function hereKeysOf(current: Record<string, CurrentKey>): CarriedKey[] {
  const out: CarriedKey[] = []
  for (const [lookupId, k] of Object.entries(current)) if (k.height >= 1) out.push({ kind: 'region', lookupId, keyHex: k.keyHex, height: k.height, from: 'here' })
  return out
}

/** The region keys you carry now, without the places stood on. */
function regionKeysNow(): CarriedKey[] {
  const s = useSecrets.getState()
  const out: CarriedKey[] = []
  for (const k of Object.values(s.keys)) {
    const c = heldKeyOf(k)
    if (c) out.push(c)
  }
  return [...out, ...hereKeysOf(s.current)]
}

/** Everything on the keyring, as the index takes it. */
export function carriedKeys(): CarriedKey[] {
  return [...roomKeysNow(), ...regionKeysNow(), ...stood]
}

/** Your keyring's key for a lock, or undefined. One map lookup. */
export function lookupLock(lockPubkey: string): OpeningKey | undefined {
  const e = index.get(lockPubkey)
  // A lock that opens to a melody: the key this identity made or played it open with (store/melodyKept.ts).
  return e ? openingKeyOf(e) : melodyKeyFor(lockPubkey)
}

/** The keyring entry for a lock, or undefined. */
export function keyringEntry(lockPubkey: string): KeyringLock | undefined {
  return index.get(lockPubkey)
}

/** The lookup, as a card reads it: a new function whenever the index changes, so a memo that depends on it asks again. Starts the keyring. */
export function useKeyringLookup(): (lockPubkey: string) => OpeningKey | undefined {
  useKeyring((s) => s.version)
  startKeyring()
  return lookup
}

/** The room keys you carry, as a panel lists them: read again as the keyring, the finds and your own rows change. */
export function useRoomKeys(): CarriedKey[] {
  // Not the keyring's version: region keys come and go far more often than rooms, and the KEYRING button reads this.
  const roomsVersion = useKeyring((s) => s.roomsVersion)
  const me = useCyberspace((s) => s.identity.pubkey)
  const discovered = useShards((s) => s.discovered)
  const mine = useShards((s) => s.mine)
  startKeyring()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => roomKeysNow(), [roomsVersion, me, discovered, mine])
}

/** The lookup as of the current index; replaced whenever the index is. */
let lookup: (lockPubkey: string) => OpeningKey | undefined = (lockPubkey) => lookupLock(lockPubkey)

/** The index changed: a new lookup and a new version when `bump`, the counts when they moved, and nothing at all when neither did. */
function changed(bump: boolean): void {
  if (bump) { lookup = (lockPubkey) => lookupLock(lockPubkey); lastBump = Date.now(); owedAt = null }
  const pending = todo.length - cursor
  const s = useKeyring.getState()
  if (!bump && s.pending === pending && s.size === index.size) return
  useKeyring.setState({ version: bump ? s.version + 1 : s.version, pending, size: index.size })
}

/** Queue locks to be stored beside their vault rows: held keys and places stood on, once each. */
function queueSave(entries: Array<{ key: CarriedKey; lock: Lock | null }>): void {
  let any = false
  for (const { key, lock } of entries) {
    if (!lock || key.kind !== 'region' || key.lock === lock.pubkey) continue
    if (key.from !== 'held' && key.from !== 'stood') continue
    const id = `${key.from}:${key.lookupId}`
    if (saved.has(id)) continue
    saved.add(id)
    ;(key.from === 'held' ? toSave.held : toSave.places).set(key.lookupId, lock.pubkey)
    any = true
  }
  if (any && saveTimer === null) {
    saveTimer = setTimeout(() => {
      saveTimer = null
      const held = [...toSave.held].map(([lookupId, lock]) => ({ lookupId, lock }))
      const places = [...toSave.places].map(([lookupId, lock]) => ({ lookupId, lock }))
      toSave.held.clear(); toSave.places.clear()
      void saveLocks(held, places).catch(() => { /* stored next session, or derived again: nothing lost */ })
    }, SAVE_AFTER_MS)
  }
}

/** A source's keys as a bucket: the first key met for each, and where each stands in the source's order. */
function bucketOf(keys: readonly CarriedKey[]): { bucket: Map<string, CarriedKey>; at: Map<string, number> } {
  const bucket = new Map<string, CarriedKey>()
  const at = new Map<string, number>()
  for (const k of keys) {
    const h = hexKey(k)
    if (bucket.has(h)) continue
    bucket.set(h, k)
    at.set(h, at.size)
  }
  return { bucket, at }
}

/** Two keyring keys that say the same thing, field by field. */
function sameKey(a: CarriedKey, b: CarriedKey): boolean {
  if (a === b) return true
  if (a.kind !== b.kind || a.lookupId !== b.lookupId || a.keyHex !== b.keyHex || a.lock !== b.lock) return false
  if (a.kind === 'room' || b.kind === 'room') return a.kind === 'room' && b.kind === 'room' && a.name === b.name && a.doorId === b.doorId
  if (a.height !== b.height || a.from !== b.from || a.source !== b.source || a.at !== b.at) return false
  if (!a.base || !b.base) return a.base === b.base
  return a.base.x === b.base.x && a.base.y === b.base.y && a.base.z === b.base.z
}

/** Put a source's new bucket in place: a key that says what it said before keeps its object; every key whose entry changed is touched. */
function setBucket(source: number, next: { bucket: Map<string, CarriedKey>; at: Map<string, number> }, touched: Set<string>): void {
  const old = buckets[source]
  for (const [h, k] of next.bucket) {
    const was = old.get(h)
    if (was && sameKey(was, k)) next.bucket.set(h, was)
    else touched.add(h)
  }
  for (const h of old.keys()) if (!next.bucket.has(h)) touched.add(h)
  buckets[source] = next.bucket
  positions[source] = next.at
}

/** The held keys, newest first, the first met for each key: the held bucket read whole, as keyringOrder orders it. */
function heldBucketWhole(keys: Record<string, HeldKey>): { bucket: Map<string, CarriedKey>; at: Map<string, number> } {
  const list: CarriedKey[] = []
  for (const k of Object.values(keys)) {
    const c = heldKeyOf(k)
    if (c) list.push(c)
  }
  list.sort((a, b) => (b.kind === 'region' ? b.at ?? 0 : 0) - (a.kind === 'region' ? a.at ?? 0 : 0))
  return bucketOf(list)
}

/** Read the held keys again: only the rows that are not the same objects as before (a hop adds one, a stored lock replaces one). */
function readHeld(touched: Set<string>): void {
  const next = useSecrets.getState().keys
  const prev = heldFrom
  heldFrom = next
  const ids: string[] = []
  let count = 0
  let added = 0
  for (const id in next) {
    count++
    const was = prev[id]
    if (next[id] !== was) { ids.push(id); if (was === undefined) added++ }
  }
  // Rows gone, looked for only when there are some (a hop only adds one).
  if (count - added !== heldCount) for (const id in prev) if (next[id] === undefined) { ids.push(id); saved.delete(`held:${id}`) }
  heldCount = count
  if (ids.length === 0) return
  const bucket = buckets[HELD]
  for (const id of ids) {
    const was = heldById.get(id)
    const row = next[id]
    const now = row ? heldKeyOf(row) : null
    if (was === now) continue
    if (was) heldById.delete(id)
    if (now) heldById.set(id, now)
    if (heldShared) continue
    if (was) {
      const h = hexKey(was)
      if (bucket.get(h) === was) bucket.delete(h)
      touched.add(h)
    }
    if (now) {
      const h = hexKey(now)
      if (bucket.has(h)) heldShared = true
      else bucket.set(h, now)
      touched.add(h)
    }
  }
  if (heldShared) {
    const all = heldBucketWhole(next)
    setBucket(HELD, all, touched)
    heldShared = all.bucket.size !== heldById.size
  }
}

/** Read again the sources that changed; the keys whose entry in any of them changed. */
function readSources(): Set<string> {
  const touched = new Set<string>()
  if (dirty.rooms) setBucket(ROOMS, bucketOf(roomKeysNow()), touched)
  if (dirty.held) readHeld(touched)
  if (dirty.here) setBucket(HERE, bucketOf(hereKeysOf(useSecrets.getState().current)), touched)
  if (dirty.stood) setBucket(STOOD, bucketOf(stood), touched)
  dirty = { rooms: false, held: false, here: false, stood: false }
  for (const h of touched) {
    if (buckets[ROOMS].has(h) || buckets[HELD].has(h) || buckets[HERE].has(h) || buckets[STOOD].has(h)) present.add(h)
    else present.delete(h)
  }
  return touched
}

/** The key that has a lock: the first source that carries it. */
function winner(h: string): CarriedKey | undefined {
  return buckets[ROOMS].get(h) ?? buckets[HELD].get(h) ?? buckets[HERE].get(h) ?? buckets[STOOD].get(h)
}

/** Where a key stands in the order the index takes keys: its source, then its place in that source. */
function rankOf(k: CarriedKey): [number, number] {
  const h = hexKey(k)
  if (k.kind === 'room') return [ROOMS, positions[ROOMS].get(h) ?? 0]
  if (k.from === 'held') return [HELD, -(k.at ?? 0)]
  const source = k.from === 'here' ? HERE : STOOD
  return [source, positions[source].get(h) ?? 0]
}

/** Offer a key's lock for storing beside it, when it is known: held keys and places stood on (queueSave filters the rest). */
function offer(k: CarriedKey | undefined, out: Array<{ key: CarriedKey; lock: Lock | null }>): void {
  if (!k || k.kind !== 'region' || k.lock) return
  const lock = cache.peek(k.keyHex)
  if (lock) out.push({ key: k, lock })
}

/**
 * Bring the index up to date for the touched keys: each one's entry goes to
 * the key that now has its lock, or away; a key whose lock is not known yet
 * joins the derivation queue in the order a rebuild would give it. Returns
 * whether the set of locks changed.
 */
function patch(touched: Iterable<string>, touchedSet: Set<string>): boolean {
  let differs = false
  const queued: CarriedKey[] = []
  const toOffer: Array<{ key: CarriedKey; lock: Lock | null }> = []
  for (const h of touched) {
    const known = cache.peek(h)
    const found = known ? index.get(known.pubkey) : undefined
    const entry = found && hexKey(found.key) === h ? found : undefined
    const w = winner(h)
    let lock = w ? known : undefined
    if (w && lock === undefined && w.lock) lock = cache.seed(w.keyHex, w.lock)
    offer(buckets[HELD].get(h), toOffer)
    offer(buckets[STOOD].get(h), toOffer)
    if (!w || !lock) {
      if (entry) { index.delete(entry.lock.pubkey); differs = true }
      if (w && lock === undefined) queued.push(w)
      continue
    }
    if (entry?.key === w) continue
    // A lock already given to another key, earlier in the order (lib/keyringLocks place): never two keys with one lock in practice.
    if (!entry && index.has(lock.pubkey)) continue
    if (!entry) differs = true
    let next = entryOfKey.get(w)
    if (!next || next.lock !== lock) { next = { lock, key: w }; entryOfKey.set(w, next) }
    index.set(lock.pubkey, next)
  }
  const rest = todo.slice(cursor).filter((k) => !touchedSet.has(hexKey(k)))
  todo = rest.length === 0 && queued.length <= 1 ? queued : [...rest, ...queued].sort((a, b) => {
    const [ra, pa] = rankOf(a)
    const [rb, pb] = rankOf(b)
    return ra - rb || pa - pb
  })
  cursor = 0
  queueSave(toOffer)
  return differs
}

/** The whole index from every key, as it was always built: for a keyring over the cap, whose order of every key decides what is kept. */
function rebuildWhole(): boolean {
  const keys = carriedKeys()
  const plan = planKeyring(keys, cache, max)
  const differs = plan.byLock.size !== index.size || [...plan.byLock.keys()].some((k) => !index.has(k))
  index = plan.byLock
  todo = plan.todo
  cursor = 0
  // Locks known from the cache but not yet stored beside a held key or a place.
  queueSave(keys.flatMap((key) => {
    const lock = key.kind === 'region' && !key.lock ? cache.peek(key.keyHex) : undefined
    return lock ? [{ key, lock }] : []
  }))
  return differs
}

/** Bring the index up to date with the sources: everything already known at once, the rest queued for slices. */
function rebuild(): void {
  rebuildTimer = null
  if (sliceTimer !== null) { clearTimeout(sliceTimer); sliceTimer = null }
  const touched = readSources()
  let differs: boolean
  let inPlace = false
  if (present.size > max) {
    differs = rebuildWhole()
    whole = true
  } else if (whole) {
    // From nothing: every key, in the order a rebuild takes them.
    const before = index
    index = new Map()
    todo = []
    cursor = 0
    patch([...present], present)
    differs = index.size !== before.size || [...index.keys()].some((k) => !before.has(k))
    whole = false
  } else {
    differs = patch(touched, touched)
    inPlace = true
  }
  if (stoodOfferAll) {
    // Places forgotten took their marks of locks offered (placesChanged): every place key's known lock is offered again.
    stoodOfferAll = false
    const out: Array<{ key: CarriedKey; lock: Lock | null }> = []
    for (const k of buckets[STOOD].values()) offer(k, out)
    queueSave(out)
  }
  // A step that dropped some cubes and has new ones to derive bumps once, when they are (lookupLock itself reads the index live).
  // A bump still owed from an update before is paid now if nothing is left to derive.
  const bump = differs || owedAt !== null
  const owe = inPlace && bump && todo.length > 0
  if (owe && owedAt === null) owedAt = Date.now()
  changed(bump && !owe)
  if (todo.length > 0) sliceTimer = setTimeout(slice, 0)
}

/** Derive from the queue until `outOfTime`; each lock is stored beside its key, and beside a held key or place that shares it. */
function derive(outOfTime: () => boolean): void {
  const { next, derived } = deriveSlice(todo, cursor, cache, index, outOfTime)
  cursor = next
  const twins: Array<{ key: CarriedKey; lock: Lock | null }> = []
  for (const { key, lock } of derived) {
    if (!lock) continue
    const h = hexKey(key)
    for (const source of [HELD, STOOD]) {
      const twin = buckets[source].get(h)
      if (twin && twin !== key) offer(twin, twins)
    }
  }
  queueSave([...derived, ...twins])
}

/** One slice: derive until SLICE_MS of measured time has gone, then yield the frame. */
function slice(): void {
  sliceTimer = null
  const end = now() + SLICE_MS
  derive(() => now() >= end)
  const done = cursor >= todo.length
  // Every card that shows a chest asks again on a bump: not on every frame of a long derivation.
  changed(done || Date.now() - (owedAt ?? lastBump) >= BUMP_EVERY_MS)
  if (!done) sliceTimer = setTimeout(slice, 16)
}

/** An update soon, reading `source` again: changes come in bursts (a scan, a load). */
function schedule(source: Source): void {
  dirty[source] = true
  if (!started || rebuildTimer !== null) return
  rebuildTimer = setTimeout(rebuild, 120)
}

/** Read the places stood on: the newest places first, their cube keys of height 1 and up, at most STOOD_MAX. */
async function readStood(): Promise<void> {
  if (stoodReading) { stoodAgain = true; return }
  stoodReading = true
  stoodAt = Date.now()
  try {
    const ids: string[] = []
    const seen = new Set<string>()
    let after: PlaceCursor | null = null
    for (let read = 0; ids.length < STOOD_MAX && read < STOOD_PLACES;) {
      const page = await pagePlaces(after, 200)
      if (page.length === 0) break
      // A place's keys are listed lowest height first: the first is its 2^0 cube, never a bag's region.
      for (const p of page) for (const id of p.keys.slice(1)) if (!seen.has(id)) { seen.add(id); ids.push(id) }
      read += page.length
      const last = page[page.length - 1]
      after = { at: last.at, id: last.id }
      if (page.length < 200) break
    }
    const wanted = ids.slice(0, STOOD_MAX)
    const rows = new Map((wanted.length > 0 ? await placeKeysOf(wanted) : []).map((r) => [r.lookupId, r]))
    const next: CarriedKey[] = []
    for (const id of wanted) {
      const r = rows.get(id)
      if (!r || r.height < 1) continue
      next.push({ kind: 'region', lookupId: r.lookupId, keyHex: r.keyHex, height: r.height, from: 'stood', base: baseOf(r.base, r.height) ?? undefined, ...(r.lock ? { lock: r.lock } : {}) })
    }
    stood = next
    schedule('stood')
  } catch { /* storage not open, or refused: the next change reads again */ } finally {
    stoodReading = false
    if (stoodAgain) { stoodAgain = false; void readStood() }
  }
}

/**
 * The places changed. Forgotten or evicted (`urgent`): read at once, and with
 * none left, drop their keys before the read even starts. Added: at most once
 * a minute, and at the end of the minute when a change came inside it.
 */
function placesChanged(urgent: boolean): void {
  if (urgent) {
    if (stoodTimer !== null) { clearTimeout(stoodTimer); stoodTimer = null }
    // Places gone may be stood on again: their locks are stored again then (a lock already there is not rewritten).
    for (const id of saved) if (id.startsWith('stood:')) saved.delete(id)
    stoodOfferAll = true
    if (useSecrets.getState().storage.places === 0 && stood.length > 0) { stood = []; schedule('stood') }
    void readStood()
    return
  }
  const wait = stoodAt + STOOD_EVERY_MS - Date.now()
  if (wait <= 0) { void readStood(); return }
  if (stoodTimer === null) stoodTimer = setTimeout(() => { stoodTimer = null; void readStood() }, wait)
}

/** Start keeping the index, once. Safe to call from render. */
export function startKeyring(): void {
  if (started) return
  started = true
  const s0 = useSecrets.getState()
  let keys = s0.keys
  let current = s0.current
  let places = s0.placesVersion
  let forgotten = s0.placesForgotten
  let mode = s0.storage.mode
  let discovered = useShards.getState().discovered
  let mine = useShards.getState().mine
  let me = useCyberspace.getState().identity.pubkey
  unsubs = [
    useSecrets.subscribe((s) => {
      // A key forgotten may be held again later in this session: its lock is stored again then (readHeld).
      if (s.keys !== keys) { keys = s.keys; schedule('held') }
      if (s.current !== current) { current = s.current; schedule('here') }
      if (s.placesForgotten !== forgotten) { forgotten = s.placesForgotten; places = s.placesVersion; placesChanged(true) }
      else if (s.placesVersion !== places) { places = s.placesVersion; placesChanged(false) }
      // The vault came up (memory to IndexedDB, or to its fallback): what it holds is read now.
      if (s.storage.mode !== mode) { mode = s.storage.mode; placesChanged(true) }
    }),
    useShards.subscribe((s) => { if (s.discovered !== discovered || s.mine !== mine) { discovered = s.discovered; mine = s.mine; schedule('rooms') } }),
    useCyberspace.subscribe((s) => { if (s.identity.pubkey !== me) { me = s.identity.pubkey; schedule('rooms') } }),
  ]
  void readStood()
  schedule('rooms')
}

/** Read every source again and derive every pending lock now, for tests and for a caller that must know at once (with or without startKeyring). */
export function rebuildKeyringNow(): void {
  if (rebuildTimer !== null) { clearTimeout(rebuildTimer); rebuildTimer = null }
  dirty = { rooms: true, held: true, here: true, stood: true }
  rebuild()
  if (sliceTimer !== null) { clearTimeout(sliceTimer); sliceTimer = null }
  derive(() => false)
  changed(true)
}

/** For tests: the index as it stands, the keys still waiting for their lock, and whether an update is due (a source changed since). */
export function keyringSnapshot(): { byLock: Map<string, KeyringLock>; pending: CarriedKey[]; due: boolean } {
  return { byLock: new Map(index), pending: todo.slice(cursor), due: rebuildTimer !== null }
}

/** For tests: what a whole rebuild from every key would give now, against the same lock cache. */
export function keyringWholePlan(): { byLock: Map<string, KeyringLock>; todo: CarriedKey[] } {
  return planKeyring(carriedKeys(), cache, max)
}

/** For tests: the cap on the keys indexed (KEYRING_MAX). */
export function setKeyringMax(n: number): void { max = n }

/** For tests: whether the last update was a whole rebuild (the keyring over its cap). */
export function keyringWasWhole(): boolean { return whole }

/** For tests: the clock slices are measured by. */
export function setKeyringClock(clock: () => number): void { now = clock }

/** For tests: forget everything, stop listening. */
export function resetKeyring(): void {
  for (const u of unsubs) u()
  unsubs = []
  for (const t of [rebuildTimer, sliceTimer, stoodTimer, saveTimer]) if (t !== null) clearTimeout(t)
  rebuildTimer = sliceTimer = stoodTimer = saveTimer = null
  started = false
  cache.clear()
  index = new Map()
  todo = []
  cursor = 0
  stood = []
  stoodAt = 0
  stoodReading = false
  stoodAgain = false
  noted.clear()
  toSave.held.clear(); toSave.places.clear()
  saved.clear()
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
  lookup = (lockPubkey) => lookupLock(lockPubkey)
  lastBump = 0
  owedAt = null
  buckets = [new Map(), new Map(), new Map(), new Map()]
  positions = [new Map(), new Map(), new Map(), new Map()]
  dirty = { rooms: true, held: true, here: true, stood: true }
  heldFrom = {}
  heldCount = 0
  heldById.clear()
  heldShared = false
  heldCarried = new WeakMap()
  entryOfKey = new WeakMap()
  present.clear()
  whole = true
  stoodOfferAll = false
  max = KEYRING_MAX
  useKeyring.setState({ version: 0, roomsVersion: 0, pending: 0, size: 0 })
}
