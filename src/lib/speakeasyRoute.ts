/**
 * speakeasyRoute.ts - SPEAKEASY MODE, step 2: where an event goes and where a
 * read is asked while a speakeasy is active (owner, 2026-12-12, rules 3.1 and
 * 3.3; decisions 2 and 3, ruled 12-12).
 *
 * With no speakeasy active (store/speakeasyMode.ts activeSpeakeasy() null)
 * nothing here changes anything: every route below answers with exactly the
 * relays and the filter it was given, and normal cyberspace is as before.
 *
 * While one is active, every kind ONOSENDAI publishes or reads is in one of
 * five classes (KIND_ROUTES, the one table):
 *
 * | Class | Published to | Read from |
 * |---|---|---|
 * | chain (3333) | the main relays, as before (rule 3.1) | the main relays (rule 3.3) |
 * | account | the main relays, so it never goes stale (decision 2) | the main relays |
 * | global | the main relays: no place in cyberspace, not anyone's account (TV, releases, Bitcoin anchors) | the main relays |
 * | flare (13334) | the speakeasy only: its flares stay inside (decision 3) | the speakeasy AND the main relays: outside flares are seen too (decision 3) |
 * | spatial | the speakeasy only (decision 2: "anything with spatial meaning ... bags and their references, etc") | the speakeasy only (rule 3.3) |
 *
 * A kind not in the table is spatial: a private room is the safe side
 * (kindRoute). A deletion (kind 5) goes where what it deletes went: by its
 * `k` tags, and spatial when it names none or any spatial kind.
 *
 * The main relays are whatever the caller asked (relaySet, the canonical
 * relay, a hint): the account, chain and global part of a publish or a read is
 * left exactly as asked. The speakeasy stands in for them for the spatial part.
 *
 * NEVER TO MAIN. A spatial event composed while a speakeasy is active (the
 * store's signEvent, bindComposed) is bound to that speakeasy, by id, for
 * good: the binding is written to the device (IndexedDB, under the identity
 * that signed it) before the event can be sent, and a write that fails sends
 * it nowhere at all. It is only ever sent there, and refused (SPEAKEASY_KEPT)
 * anywhere else, after an EXIT, a switch, a refusal or a reload. Nothing made
 * inside ever reaches the main relays by a retry. A spatial event made
 * outside and put out again while inside (a copy, a queue's retry) is not
 * sent into the speakeasy: it waits (SPEAKEASY_HELD) for normal cyberspace.
 *
 * NOT BUILT INSIDE. Terrain (store/useTerrain.ts buildsInside) and your bags
 * (store/useShards.ts bagsInside) are one world and one list per identity, so
 * they do not change inside a speakeasy: a change there would ride out with
 * the next one made outside.
 *
 * REFUSED. The speakeasy relay refuses a pubkey whose chain it does not place
 * inside its region (cyberspace-relay regiongate: "restricted: your
 * cyberspace position is outside this relay's region", or no chain, or a chain
 * it cannot verify), on AUTH'd reads (CLOSED) and writes (OK false); its
 * placement is the last point of the chain it accepts, which can differ from
 * the head (lib/relayPlacement.ts). Such a refusal returns you to normal
 * cyberspace quietly (decision 1, no modal); a refused publish also says, with
 * the standard toast, that nothing was published there (noteSpeakeasyRefusal).
 * "restricted: ... try again" (busy, a lookup that timed out) is no verdict:
 * the event is not sent, and stays bound. Nor is a signer still answering
 * ("auth-required:"). The relay turning the AUTH itself down, or a speakeasy
 * gone (its address no longer answers and discovery no longer lists it),
 * returns you as a refusal does.
 */

import type { Filter } from 'nostr-tools/filter'
import { normalizeURL } from 'nostr-tools/utils'
import { activeSpeakeasy, exitSpeakeasy, stillInside, useSpeakeasyMode, type ActiveSpeakeasy } from '../store/speakeasyMode'
import { DEFAULT_RELAY } from '../store/useRelays'
import { BRIEF_TOAST_MS, useToast } from '../store/useToast'

/** How a kind travels while a speakeasy is active. */
export type KindClass = 'chain' | 'account' | 'global' | 'flare' | 'spatial'

export interface KindRoute {
  kind: number
  cls: KindClass
  /** What it is, for the table in the PR and for whoever reads this. */
  what: string
  /** Where the owner should look again: a kind whose class is a judgement call. */
  unsure?: string
}

/**
 * Every kind ONOSENDAI publishes or reads, and its class. The test
 * (speakeasyRoute.test.ts) holds every publish path to it: a kind sent
 * anywhere in src that is not here fails it.
 */
export const KIND_ROUTES: readonly KindRoute[] = [
  // The movement chain: always the main relays (rule 3.1, rule 3.3).
  { kind: 3333, cls: 'chain', what: 'movement chain (ACTION_KIND)' },

  // Your account: the main relays, so it never goes stale (decision 2).
  { kind: 0, cls: 'account', what: 'profile' },
  { kind: 3, cls: 'account', what: 'follows (contacts)' },
  { kind: 10000, cls: 'account', what: 'mute list' },
  { kind: 10002, cls: 'account', what: 'relay list (NIP-65)' },
  { kind: 10019, cls: 'account', what: 'payment targets (NIP-A3)' },
  { kind: 10050, cls: 'account', what: 'DM inbox relays' },
  { kind: 10063, cls: 'account', what: 'Blossom server list' },
  { kind: 1059, cls: 'account', what: 'DM gift wrap (NIP-17, agent talk)' },
  { kind: 13, cls: 'account', what: 'DM seal (inside a gift wrap, never sent alone)' },
  { kind: 14, cls: 'account', what: 'DM (inside a gift wrap, never sent alone)' },
  { kind: 24133, cls: 'account', what: 'remote signer (NIP-46), on the signer pool, never routed' },
  { kind: 22242, cls: 'account', what: 'relay sign-in (NIP-42 AUTH), never published' },
  { kind: 24242, cls: 'account', what: 'Blossom upload auth (an HTTP header, never sent to a relay)' },
  { kind: 27235, cls: 'account', what: 'HTTP auth (NIP-98, HOSAKA: lib/hosaka.ts nip98.getToken; an HTTP header, never sent to a relay)' },
  { kind: 30078, cls: 'account', what: 'app data: inventory, hides, mining stats, starred places (sealed to yourself)' },
  { kind: 11333, cls: 'account', what: 'avatar look', unsure: 'your one look, replaceable: kept on main so it never goes stale, so the room sees the same avatar as outside' },
  { kind: 3367, cls: 'account', what: 'palette (workshop colours, DECK-0003)', unsure: 'a palette has no place in space; kept on main with your account' },

  // Not a place, not an account: the main relays.
  { kind: 23334, cls: 'global', what: 'Cyberspace TV watching ping (anonymous)', unsure: 'TV is one channel for everyone; the count would read 1 inside otherwise' },
  { kind: 33338, cls: 'global', what: 'TV upgrade announcement (read only)' },
  { kind: 30063, cls: 'global', what: 'app release (read only)' },
  { kind: 32267, cls: 'global', what: 'app listing (read only)' },
  { kind: 31990, cls: 'global', what: 'app handler (NIP-89, read only)' },
  { kind: 321, cls: 'global', what: 'Bitcoin block anchor (read only, hyperspace)' },

  // Flares: lit inside stay inside, seen from inside both ways (decision 3).
  { kind: 13334, cls: 'flare', what: 'flare' },

  // Anything with spatial meaning: the speakeasy only (decision 2, rule 3.3).
  { kind: 5, cls: 'spatial', what: 'deletion (NIP-09): published where what it deletes went, by its k tags (eventClass); read with the spatial content', unsure: 'a deletion of something published outside, made inside, reaches only the speakeasy' },
  { kind: 33331, cls: 'spatial', what: 'object, shard model, part (SNO)' },
  { kind: 33330, cls: 'spatial', what: 'hidden bag (and its references)' },
  { kind: 33335, cls: 'spatial', what: 'sealed entry' },
  { kind: 33339, cls: 'spatial', what: 'terrain layer (blocks)' },
  { kind: 3330, cls: 'spatial', what: 'shard (inside a bag)' },
  { kind: 3340, cls: 'spatial', what: 'key item (inside a bag)' },
  { kind: 3341, cls: 'spatial', what: 'chest (inside a bag)' },
  { kind: 3343, cls: 'spatial', what: 'blueprint card (only inside a bag)' },
  { kind: 33343, cls: 'spatial', what: 'blueprint record', unsure: 'not published yet (BLUEPRINT_RELAY_READY false); a smash prize found at a place' },
  { kind: 1, cls: 'spatial', what: 'note (inside a bag)' },
  { kind: 1063, cls: 'spatial', what: 'audio item (inside a bag)' },
  { kind: 23330, cls: 'spatial', what: 'chat (bag)' },
  { kind: 23333, cls: 'spatial', what: 'chat message' },
  { kind: 1111, cls: 'spatial', what: 'comment' },
  { kind: 7, cls: 'spatial', what: 'reaction' },
  { kind: 3350, cls: 'spatial', what: 'seed DNA' },
  { kind: 3351, cls: 'spatial', what: 'seed planted' },
  { kind: 3352, cls: 'spatial', what: 'seed tended' },
  { kind: 33340, cls: 'spatial', what: 'item listing (ITEM FEED)', unsure: 'a catalog of key items with no place; spatial, so a listing made inside stays inside, and the feed inside lists only those' },
]

const BY_KIND = new Map(KIND_ROUTES.map((r) => [r.kind, r]))

/** Deletions (NIP-09) go where what they delete went. */
export const DELETION_KIND = 5

/** The class of a kind; one not in the table is spatial (the private room is the safe side). */
export function kindClass(kind: number): KindClass {
  return BY_KIND.get(kind)?.cls ?? 'spatial'
}

/** The class an event travels as: its kind's, or for a deletion, what it deletes (its `k` tags). */
export function eventClass(event: { kind: number; tags?: string[][] }): KindClass {
  if (event.kind !== DELETION_KIND) return kindClass(event.kind)
  // A deletion: what it deletes, by its `k` tags.
  const ks = (event.tags ?? []).filter((t) => t[0] === 'k').map((t) => Number(t[1]))
  if (ks.length === 0) return 'spatial'
  const classes = ks.map((k) => (Number.isInteger(k) ? kindClass(k) : 'spatial'))
  if (classes.some((c) => c === 'spatial' || c === 'flare')) return 'spatial'
  return classes[0]
}

/** Whether a class stays on the main relays while a speakeasy is active. */
const MAIN = (cls: KindClass): boolean => cls === 'chain' || cls === 'account' || cls === 'global'

/**
 * The reason a spatial event made inside a speakeasy is not sent elsewhere,
 * in the app's words, a plain fact that stands alone in the HUD (failWords).
 * A refusal all the same: publishMany says `refused`, so nothing retries it.
 */
export const SPEAKEASY_KEPT = 'Kept in the speakeasy it was made in.'

const norm = (url: string): string => {
  try { return normalizeURL(url) } catch { return url }
}

// ---- Bindings: a spatial event composed inside, by id, to its speakeasy, for good.
//
// Kept in IndexedDB, one record per event, under the identity that signed it,
// and written BEFORE the event can be sent (bindComposed starts the write,
// routeWrite waits for it): a reload, or a queue sending the event again
// tomorrow, still finds it bound. A write that fails (or does not finish in
// BIND_WRITE_MS) fails closed: the event is sent nowhere at all.
//
// Read one event at a time (bindingOf), never every record into memory, and
// only for an identity that ever bound anything (ANY_KEY). A read that fails
// or times out fails closed too: the spatial event waits (SPEAKEASY_HELD),
// never to main, and the failure is remembered for READ_RETRY_MS so no send
// waits on the database again meanwhile. A record whose event the speakeasy
// took (boundSent) is dropped BOUND_KEEP_MS after the speakeasy took it
// (from when it was sent, not written: one written long before and sent late
// is kept its full time), pruned once a page in the background, one record
// at a time.

/** A binding: the speakeasy, and whether it reached the device's storage (false: failed; a promise: still being written). */
interface Binding { relay: string; kept: boolean | Promise<boolean>; sent?: true }

/** Where bindings are kept. IndexedDB in the app; tests hand in their own (setBindingStore). */
export interface BindingStore {
  /** The speakeasy `id` (signed by `owner`) is bound to, or null. */
  get: (owner: string, id: string) => Promise<string | null>
  put: (owner: string, id: string, relay: string) => Promise<void>
  /** The speakeasy took `id`: its record may be pruned once old. */
  sent?: (owner: string, id: string) => Promise<void>
  /** Drop `owner`'s records of events the speakeasy took before `before` (ms). */
  prune?: (owner: string, before: number) => Promise<void>
}

const DB_NAME = 'onosendai-speakeasy'
const STORE = 'bound'
/** How long a binding's write may take before the event it binds is held back for good (fail closed). */
const BIND_WRITE_MS = 4_000
/** How long reading a binding may take before the event waits (fail closed: held, never main). */
const BIND_LOAD_MS = 4_000
/** How long a failed read is remembered: sends meanwhile wait at once, and none waits on the database again. */
const READ_RETRY_MS = 30_000
/** How long the record of a binding is kept after the speakeasy took its event. */
export const BOUND_KEEP_MS = 30 * 24 * 3600_000
/** Set per identity once any binding was written, so an identity that never entered a speakeasy never opens the database. */
const ANY_KEY = (owner: string): string => `onosendai:speakeasy:any:${owner}`
/** Where the first version of this (one preview build) kept its bindings: read, never written. */
const LEGACY_KEY = 'onosendai:speakeasy:bound'

const bound = new Map<string, Binding>()
/** Identities whose bindings could not be read, until when (ms): their spatial sends wait. */
const unreadable = new Map<string, number>()
/** Identities whose old records were pruned this page. */
const pruned = new Set<string>()
/** Identities whose "bound something" flag this page raised, and those with a binding written this page. */
const flagRaised = new Set<string>()
const wroteFor = new Set<string>()
let legacyRead = false

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

/** The IndexedDB store (exported for its own test), or null where there is none. */
export function idbStore(): BindingStore | null {
  if (typeof indexedDB === 'undefined') return null
  let opening: Promise<IDBDatabase> | null = null
  const open = (): Promise<IDBDatabase> => {
    opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE) }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
      req.onblocked = () => reject(new Error('blocked'))
    }).catch((err: unknown) => { opening = null; throw err })
    return opening
  }
  const key = (owner: string, id: string): string => `${owner}|${id}`
  /** `at`: when written; `sentAt`: when the speakeasy took its event (pruned BOUND_KEEP_MS after that, never before). */
  type Row = { id: string; relay: string; at: number; sent?: boolean; sentAt?: number }
  const done = (tx: IDBTransaction): Promise<void> => new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('aborted'))
  })
  return {
    get: async (owner, id) => {
      const db = await open()
      return new Promise((resolve, reject) => {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key(owner, id))
        req.onsuccess = () => {
          const r = req.result as Row | undefined
          resolve(r && typeof r.relay === 'string' ? r.relay : null)
        }
        req.onerror = () => reject(req.error)
      })
    },
    put: async (owner, id, relay) => {
      const db = await open()
      const tx = db.transaction(STORE, 'readwrite')
      const row: Row = { id, relay, at: Date.now() }
      tx.objectStore(STORE).put(row, key(owner, id))
      await done(tx)
    },
    sent: async (owner, id) => {
      const db = await open()
      const tx = db.transaction(STORE, 'readwrite')
      const os = tx.objectStore(STORE)
      const req = os.get(key(owner, id))
      req.onsuccess = () => {
        const r = req.result as Row | undefined
        if (r && typeof r.sentAt !== 'number') os.put({ ...r, sent: true, sentAt: Date.now() }, key(owner, id))
      }
      await done(tx)
    },
    prune: async (owner, before) => {
      const db = await open()
      const tx = db.transaction(STORE, 'readwrite')
      // A cursor, one record at a time: never every record in memory at once.
      const req = tx.objectStore(STORE).openCursor(IDBKeyRange.bound(`${owner}|`, `${owner}|￿`))
      req.onsuccess = () => {
        const c = req.result
        if (!c) return
        const r = c.value as Row | undefined
        if (typeof r?.sentAt === 'number' && r.sentAt < before) c.delete()
        c.continue()
      }
      await done(tx)
    },
  }
}

let backend: BindingStore | null | undefined

function bindingStore(): BindingStore | null {
  if (backend === undefined) backend = idbStore()
  return backend
}

/** Tests: where bindings are kept (null: nowhere, so every binding fails closed), and everything in memory forgotten. */
export function setBindingStore(store: BindingStore | null): void {
  backend = store
  forgetBindings()
}

const within = <T>(p: Promise<T>, ms: number): Promise<T> => new Promise<T>((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('timed out')), ms)
  p.then((v) => { clearTimeout(t); resolve(v) }, (e: unknown) => { clearTimeout(t); reject(e) })
})

function readLegacy(): void {
  if (legacyRead) return
  legacyRead = true
  try {
    const raw = storage()?.getItem(LEGACY_KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : null
    if (Array.isArray(list)) for (const e of list) if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string' && !bound.has(e[0])) bound.set(e[0], { relay: e[1], kept: true })
  } catch { /* none kept */ }
}

/**
 * The speakeasy event `id`, signed by `owner`, is bound to: its address, null
 * when it is bound to none, or undefined when the device cannot say (the
 * read failed or timed out: fail closed, never treated as unbound). Only an
 * identity that ever bound anything (ANY_KEY) touches the database, so normal
 * cyberspace for everyone else never does.
 */
export async function bindingOf(owner: string | undefined, id: string | undefined): Promise<string | null | undefined> {
  readLegacy()
  if (!id) return null
  const b = bound.get(id)
  if (b) return b.relay
  if (!owner || storage()?.getItem(ANY_KEY(owner)) !== '1') return null
  const store = bindingStore()
  // Bound on this device before, and nowhere to read it now: fail closed.
  if (!store) return undefined
  const until = unreadable.get(owner)
  if (until !== undefined && Date.now() < until) return undefined
  try {
    const relay = await within(store.get(owner, id), BIND_LOAD_MS)
    unreadable.delete(owner)
    if (relay && !bound.has(id)) bound.set(id, { relay: norm(relay), kept: true })
    pruneOnce(owner, store)
    return bound.get(id)?.relay ?? null
  } catch {
    unreadable.set(owner, Date.now() + READ_RETRY_MS)
    return undefined
  }
}

function pruneOnce(owner: string, store: BindingStore): void {
  if (pruned.has(owner) || !store.prune) return
  pruned.add(owner)
  void store.prune(owner, Date.now() - BOUND_KEEP_MS).catch(() => { /* the next page prunes */ })
}

/** Bind `id`, signed by `owner`, to `relay`: in memory at once, on the device before it can be sent (routeWrite waits). */
function bind(owner: string, id: string, relay: string): void {
  if (bound.has(id)) return
  const store = bindingStore()
  const kept: Promise<boolean> = (async () => {
    if (!store) return false
    // The flag goes up before the record is written (a record never stands without it), and comes down again when
    // this page raised it and no write of this identity's ever reached the database: the event is sent nowhere either
    // way (fail closed), and an identity whose IndexedDB will not open is not held in normal cyberspace for good
    // (bindingOf reads nothing for it, so its spatial events are not waiting on a read that cannot work).
    let raised = false
    try {
      if (storage()?.getItem(ANY_KEY(owner)) !== '1') { storage()?.setItem(ANY_KEY(owner), '1'); raised = true; flagRaised.add(owner) }
      if (storage()?.getItem(ANY_KEY(owner)) !== '1') return false
      await within(store.put(owner, id, relay), BIND_WRITE_MS)
      wroteFor.add(owner)
      // Another write's failure may have taken the flag down meanwhile: up again, for the record now written.
      if (storage()?.getItem(ANY_KEY(owner)) !== '1') storage()?.setItem(ANY_KEY(owner), '1')
      return true
    } catch {
      if ((raised || flagRaised.has(owner)) && !wroteFor.has(owner)) {
        try { storage()?.removeItem(ANY_KEY(owner)) } catch { /* left up: reads fail closed */ }
      }
      return false
    }
  })()
  const b: Binding = { relay, kept }
  bound.set(id, b)
  void kept.then((ok) => { b.kept = ok })
}

/** The speakeasy took `event`, bound to it: its record may go once old (BOUND_KEEP_MS). */
export function boundSent(event: { id?: string; pubkey?: string }): void {
  const b = event.id ? bound.get(event.id) : undefined
  if (!b || b.sent || !event.pubkey) return
  b.sent = true
  void bindingStore()?.sent?.(event.pubkey, event.id!).catch(() => { /* kept as not sent: never pruned, still bound */ })
}

/**
 * Whether `id` was bound and its binding could not be kept on the device: it
 * is sent nowhere (routeWrite), so nothing that follows a send (a flare's ten
 * minutes) should start for it.
 */
export function bindingLost(id: string | undefined): boolean {
  return !!id && bound.get(id)?.kept === false
}

/** The speakeasy an event was composed inside, or null (as far as this page has read; routeWrite reads first). */
export function boundTo(id: string | undefined): string | null {
  readLegacy()
  return id ? bound.get(id)?.relay ?? null : null
}

/** Forget every binding in memory (tests). */
export function forgetBindings(): void {
  bound.clear()
  unreadable.clear()
  pruned.clear()
  flagRaised.clear()
  wroteFor.clear()
  legacyRead = false
}

// ---- Old speakeasy addresses in a relay list.

/**
 * Whether `url` is a speakeasy: the canonical relay's host with a path
 * (/C/<region> or /<name>, lib/speakeasy.ts). Players who pressed the old
 * ADD RELAY (#646, gone since decision 4) may have one in their relay list.
 */
export function isSpeakeasyRelay(url: string): boolean {
  try {
    const u = new URL(url)
    return u.host === new URL(DEFAULT_RELAY).host && u.pathname.replace(/\/+$/, '') !== ''
  } catch {
    return false
  }
}

/**
 * `relays` without any speakeasy: the main pool's reads and writes never go
 * to one, so its content never mixes in and nothing spatial lands there by
 * accident. The saved and published relay lists are left as they are; this
 * filters at the moment of use. The same array when there is none to take
 * out, so normal cyberspace is untouched for everyone else.
 */
export function withoutSpeakeasies(relays: string[]): string[] {
  return relays.some(isSpeakeasyRelay) ? relays.filter((url) => !isSpeakeasyRelay(url)) : relays
}

// ---- Writes.

/**
 * Whether the relay places you inside `active` now: the store's `place`, the
 * last point of your published chain the relay accepts (store/
 * speakeasyMode.ts, hooks/useRelayPlacement.ts). Asked at the moment of
 * publishing, so an exit that has not landed yet (it runs a render late)
 * cannot let a spatial event out to the main relays: fail closed.
 */
function placedInside(active: ActiveSpeakeasy): boolean {
  if (!stillInside(active, useSpeakeasyMode.getState().place)) return false
  // The ack window: a hop out of the region this device made, not yet
  // acknowledged by the relays, leaves the published place inside while the
  // relay would refuse you once it lands. The head with its unsent moves
  // must be inside too.
  const head = headSource()
  return head === null || stillInside(active, head)
}

let headSource: () => string | null = () => null

/**
 * Where this device has your chain's head, unsent moves included (the
 * store, store/useCyberspace.ts), or null when there is none or it is not
 * LIVE. Set once by the store, so this module need not import it.
 */
export function setSpeakeasyHeadSource(fn: () => string | null): void {
  headSource = fn
}

/** Ids already told as not published, so a queue sending one again does not say it again. */
const toldDropped = new Set<string>()

/** The standard toast: nothing was published there. Once per event, and once for a burst (a bag and its references). */
function tellNotPublished(label: string, id: string | undefined, outside = true): void {
  if (id) {
    if (toldDropped.has(id)) return
    toldDropped.add(id)
    if (toldDropped.size > 1000) toldDropped.delete(toldDropped.values().next().value as string)
  }
  // A burst (a bag and its references) says it once: the same words still up from a moment ago are not said again.
  const words = outside ? refusedToast(label) : { label: NOTHING_PUBLISHED, meta: label }
  const up = useToast.getState().toast
  if (up && up.label === words.label && up.meta === words.meta && Date.now() - up.at < 2000) return
  useToast.getState().show({ ...words, mark: 'block', ms: BRIEF_TOAST_MS })
}

/**
 * Where a publish goes: these relays, or refused with this reason, sending
 * nothing. `speakeasy`: the speakeasy it goes to, when it does. `held`: not
 * sent now, and nothing wrong with it: made outside, it waits for normal
 * cyberspace (a queue sends it again then).
 */
export type WriteRoute = { relays: string[]; speakeasy: ActiveSpeakeasy | null } | { refused: string; held?: true }

/**
 * Why a spatial event made outside is not sent while a speakeasy is active,
 * in the app's words, a plain fact (failWords): not a refusal (no "prefix:"
 * a relay uses), so a queue sends it again after EXIT. Nothing typed (a chat
 * line, a comment, a reaction) is sent again, so it says only what happened.
 */
export const SPEAKEASY_HELD = 'Made outside the speakeasy, so not sent in it.'

/** Why a spatial event waits when the device cannot say where it was made (bindingOf): held as SPEAKEASY_HELD is. */
export const SPEAKEASY_UNCHECKED = 'This device could not check where it was made, so it was not sent.'

/**
 * Where `event` goes when asked of `relays`. With no speakeasy active and the
 * event not composed inside one, `relays` itself, untouched (less any
 * speakeasy in it, withoutSpeakeasies).
 *
 * Fails closed: a spatial event composed inside (bound, bindComposed) goes
 * only to that speakeasy, and only while it is active and you are placed
 * inside it; otherwise it is dropped, never sent to the main relays, and the
 * standard toast says nothing was published there. Placed outside at the
 * moment of publishing also returns you to normal cyberspace (decision 1). A
 * binding that could not be kept on the device sends it nowhere at all, and
 * one the device cannot read holds it (SPEAKEASY_UNCHECKED), never to main.
 * Chain, account and global events return at once: no binding is read for
 * them, so a move never waits on the database.
 *
 * A spatial event NOT composed inside (signed before entering: a copy put out
 * again, a queue's retry) is not sent into the speakeasy, and not to the main
 * relays while you are inside either: it waits (SPEAKEASY_HELD), and goes to
 * the main relays once you are back in normal cyberspace.
 */
export async function routeWrite(event: { id?: string; pubkey?: string; kind: number; tags?: string[][] }, relays: string[]): Promise<WriteRoute> {
  // Chain, account and global: main, always, and never bound (bindComposed), so nothing is read or waited on for them.
  if (MAIN(eventClass(event))) return { relays: withoutSpeakeasies(relays), speakeasy: null }
  const where = await bindingOf(event.pubkey, event.id)
  // The device cannot say where it was made: it waits, never to main (fail closed).
  if (where === undefined) return { refused: SPEAKEASY_UNCHECKED, held: true }
  const b = where !== null && event.id ? bound.get(event.id) : undefined
  if (b) {
    // Composed inside a speakeasy: there, or nowhere. Kept on the device first (write-ahead), or nowhere at all.
    const kept = await b.kept
    const active = activeSpeakeasy()
    if (!kept) {
      tellNotPublished(active && norm(active.relay) === b.relay ? active.label : labelOf(b.relay), event.id, false)
      return { refused: SPEAKEASY_KEPT }
    }
    if (active && norm(active.relay) === b.relay) {
      if (placedInside(active)) return { relays: [active.relay], speakeasy: active }
      exitSpeakeasy()
      tellNotPublished(active.label, event.id)
      return { refused: SPEAKEASY_KEPT }
    }
    tellNotPublished(labelOf(b.relay), event.id)
    return { refused: SPEAKEASY_KEPT }
  }
  if (!activeSpeakeasy()) return { relays: withoutSpeakeasies(relays), speakeasy: null }
  return { refused: SPEAKEASY_HELD, held: true }
}

/** What a speakeasy is called in the toast, from its address: its name, or C/ and the region shortened. */
function labelOf(relay: string): string {
  try {
    const path = new URL(relay).pathname.replace(/\/+$/, '')
    const m = /^\/C\/([0-9a-f]+)$/i.exec(path)
    if (m) return `C/${m[1].length > 12 ? `${m[1].slice(0, 6)}…${m[1].slice(-4)}` : m[1]}`
    return path.replace(/^\//, '') || relay
  } catch {
    return relay
  }
}

/**
 * The speakeasy an event is composed in: taken when signing starts (the
 * store's signEvent), so the target is fixed before anything can change it.
 */
export function composedIn(): ActiveSpeakeasy | null {
  return activeSpeakeasy()
}

/**
 * Bind `event`, just signed, to the speakeasy it was composed in (composedIn,
 * taken when the work began), when it is spatial: it then goes there or
 * nowhere (routeWrite), even when EXIT lands between signing and sending. In
 * memory at once; on the device before it can be sent. The event itself,
 * unchanged.
 */
export function bindComposed<E extends { id: string; pubkey: string; kind: number; tags?: string[][] }>(event: E, room: ActiveSpeakeasy | null): E {
  if (room && !MAIN(eventClass(event))) bind(event.pubkey, event.id, norm(room.relay))
  return event
}

/** The active speakeasy's address, normalized, or null: for the reads that look at its answer as they do the canonical relay's. */
export function activeRelay(): string | null {
  const a = activeSpeakeasy()
  return a ? norm(a.relay) : null
}

// ---- Text in a box (a chat line, a comment): it goes only where it was written.

/**
 * Where text in a box was written: the speakeasy, null for normal cyberspace,
 * undefined while the box is empty, LetIn (written in normal cyberspace and
 * let into one speakeasy after it was held once there, never edited inside),
 * or Mixed (edited in more than one speakeasy).
 */
export type WrittenIn = ActiveSpeakeasy | null | undefined | LetIn | Mixed

/** Written in normal cyberspace, held once inside `into` (a speakeasy's address) and let in there: still written outside. */
export interface LetIn { outside: true; into: string }

/** Edited in more than one speakeasy: it goes nowhere until the box is emptied. */
export interface Mixed { mixed: true }

const isLetIn = (w: WrittenIn): w is LetIn => !!w && 'outside' in w
const isMixed = (w: WrittenIn): w is Mixed => !!w && 'mixed' in w

/** The label of the toast that says a box's text was held. */
export const NOT_SENT = 'NOT SENT'

/**
 * Where a box's text counts as written after an edit (typing, a paste, a
 * deletion: anything that changed it) to `text`. Taken when the box goes from
 * empty to not, and ANY edit made inside a speakeasy ties the box to it: text
 * written outside and touched inside is written inside from then on (the one
 * way rule, mayGoHere). Edited in a second speakeasy, it is Mixed. Edits made
 * outside change nothing. Emptied, it is free again.
 */
export function noteWritten(was: WrittenIn, text: string): WrittenIn {
  if (text.trim() === '') return undefined
  const here = composedIn()
  if (was === undefined) return here
  if (here === null || isMixed(was)) return was
  if (was === null || isLetIn(was)) return here
  return norm(was.relay) === norm(here.relay) ? was : { mixed: true }
}

/**
 * Whether text written in `written` may go out now (where you are), and when
 * not, the words said (the toast, NOT_SENT: a fact, nothing to do) and what
 * the box counts as from now on.
 *
 * ONE WAY: text written inside a speakeasy goes only there, however often it
 * is sent again ("Kept in <name>"); only emptying the box lets it go anywhere
 * else. Text written outside is held once inside a speakeasy (it was meant
 * for normal cyberspace) and may go in there on a later press, which leaks
 * nothing; it is still written outside (LetIn), so back in normal cyberspace
 * it goes as ever, and it is never "Kept in" a speakeasy. Edited inside
 * (noteWritten), it is written inside. Text edited in two speakeasies goes
 * nowhere until the box is emptied. `toast: false`: the caller says it in its
 * own line instead (a comment section, under a modal).
 */
export function mayGoHere(written: WrittenIn, { toast = true }: { toast?: boolean } = {}): { go: true } | { go: false; written: WrittenIn; words: string } {
  if (written === undefined) return { go: true }
  const held = (words: string, next: WrittenIn): { go: false; written: WrittenIn; words: string } => {
    if (toast) useToast.getState().show({ label: NOT_SENT, meta: words, mark: 'block', ms: BRIEF_TOAST_MS })
    return { go: false, written: next, words }
  }
  const here = activeRelay()
  if (isMixed(written)) return held('Written in more than one speakeasy', written)
  if (isLetIn(written)) {
    if (here === null || here === written.into) return { go: true }
    return held('Written outside the speakeasy', { outside: true, into: here })
  }
  if (sameRoom(written)) return { go: true }
  if (written) return held(`Kept in ${written.label}`, written)
  return held('Written outside the speakeasy', { outside: true, into: here! })
}

/** Whether a box's text was just held (its NOT_SENT toast still up): sending waits, so a double tap or a held key sends nothing. */
export function heldShowing(): boolean {
  const t = useToast.getState().toast
  return !!t && t.label === NOT_SENT && Date.now() - t.at < (t.ms ?? BRIEF_TOAST_MS)
}

/**
 * A failed publish's reason in plain words when a speakeasy has a part in it,
 * or null: the speakeasy's own reasons are whole sentences and stand alone;
 * a relay's answer while a speakeasy was where it went is said plainly and
 * accurately (a refusal, no answer, a signer still asking), never in the
 * relay's words. `room`: the speakeasy it was sent in, or null.
 */
export function speakeasyWords(reason: string, room: ActiveSpeakeasy | null): string | null {
  if (reason === SPEAKEASY_KEPT || reason === SPEAKEASY_HELD || reason === SPEAKEASY_UNCHECKED) return reason
  if (!room) return null
  if (/^auth-required:/i.test(reason)) {
    // The signer said no (relayOutcome.ts AUTH_SIGNER_REFUSED, or its own words), still asking or out of time
    // (AUTH_STALLED), or nothing signed in at all (the speakeasy's own "authenticate first").
    if (/refused|declined|rejected|denied/i.test(reason)) return 'Your signer refused it, so it was not sent.'
    if (/answer|timed out|waiting/i.test(reason)) return 'Your signer did not answer, so it was not sent.'
    return 'Not signed in to the speakeasy, so it was not sent.'
  }
  // "restricted: ... try again": busy, or a lookup that timed out; no verdict, and it did not take it.
  if (/try again/i.test(reason)) return 'The speakeasy was busy, so it was not sent.'
  // A verdict: it does not take this, or does not place you.
  if (/^(restricted|blocked|invalid|pow):/i.test(reason)) return 'The speakeasy refused it.'
  // Never reached: no socket, so nothing went.
  if (/connection failure/i.test(reason)) return 'The speakeasy did not answer, so it was not sent.'
  // Sent, or left alone as hung, and no answer: whether it took it is not known.
  if (/timed out|hung/i.test(reason)) return 'The speakeasy did not answer.'
  // "error:" (its storage, for the moment), a rate limit, anything else.
  return 'Not sent.'
}

/** The words for a failed publish in the HUD: speakeasyWords, or as ever `${prefix}: ${reason}`. */
export function failWords(prefix: string, reason: string, room: ActiveSpeakeasy | null): string {
  return speakeasyWords(reason, room) ?? `${prefix}: ${reason}`
}

/** Whether the speakeasy active now is `room` (both null: normal cyberspace both times): work begun in one is finished only there. */
export function sameRoom(room: ActiveSpeakeasy | null): boolean {
  const now = activeSpeakeasy()
  return (now ? norm(now.relay) : null) === (room ? norm(room.relay) : null)
}

// ---- Reads.

/** One relay of a read and what it is asked. */
export interface ReadAsk { url: string; filter: Filter | Filter[] }

/** A filter's part for the main relays and its part for the speakeasy (either null: nothing to ask there). */
function splitFilter(f: Filter): { main: Filter | null; speak: Filter | null } {
  // A filter naming no kind (by id, by tag) is asked where it was, and of the speakeasy too: what it names may be either side.
  if (!f.kinds || f.kinds.length === 0) return { main: f, speak: f }
  const mainKinds: number[] = []
  const speakKinds: number[] = []
  for (const k of f.kinds) {
    const cls = kindClass(k)
    if (MAIN(cls)) mainKinds.push(k)
    else if (cls === 'flare') { mainKinds.push(k); speakKinds.push(k) } else speakKinds.push(k)
  }
  const part = (kinds: number[]): Filter | null => (kinds.length === 0 ? null : kinds.length === f.kinds!.length ? f : { ...f, kinds })
  return { main: part(mainKinds), speak: part(speakKinds) }
}

const asList = (filter: Filter | Filter[]): Filter[] => (Array.isArray(filter) ? filter : [filter])
const asGiven = (parts: Filter[], wasList: boolean): Filter | Filter[] => (wasList || parts.length > 1 ? parts : parts[0])

/**
 * Who a read asks, and what: with no speakeasy active, each of `relays` the
 * filter as given (the same objects). While one is, each of `relays` only the
 * main part of the filter (chain, account, global, flares), and the
 * speakeasy, once, the spatial part and the flares. A relay with nothing left
 * to ask is not asked. The speakeasy keeps its place in `relays` when it is
 * there already, and otherwise comes after them.
 */
export function routeRead(relays: readonly string[], filter: Filter | Filter[]): ReadAsk[] {
  const active = activeSpeakeasy()
  if (!active) return relays.map((url) => ({ url, filter }))
  const wasList = Array.isArray(filter)
  const mains: Filter[] = []
  const speaks: Filter[] = []
  let changed = false
  for (const f of asList(filter)) {
    const { main, speak } = splitFilter(f)
    if (main) mains.push(main)
    if (speak) speaks.push(speak)
    if (main !== f) changed = true
  }
  const speakUrl = norm(active.relay)
  const out: ReadAsk[] = []
  let speakPlaced = false
  for (const url of relays) {
    if (norm(url) === speakUrl) {
      if (!speakPlaced && speaks.length) out.push({ url, filter: asGiven(speaks, wasList) })
      speakPlaced = true
      continue
    }
    if (mains.length) out.push({ url, filter: changed ? asGiven(mains, wasList) : filter })
  }
  if (!speakPlaced && speaks.length) out.push({ url: active.relay, filter: asGiven(speaks, wasList) })
  return out
}

/**
 * The same for a read of ONE relay (a feed's, a catch-up's, a count's): the
 * relay itself for the main part, and the speakeasy for the spatial part
 * only when `url` is the canonical relay, where everyone meets, which the
 * speakeasy stands in for. Another relay asked alone for spatial content is
 * not asked it at all. A filter naming no kind is asked of `url` alone, as
 * before: a probe of that one socket (lib/ownWatch.ts) stays its own.
 */
export function routeReadOne(url: string, filter: Filter | Filter[], canonical: string): ReadAsk[] {
  const active = activeSpeakeasy()
  if (!active) return [{ url, filter }]
  if (norm(url) === norm(active.relay)) return routeRead([url], filter)
  const wasList = Array.isArray(filter)
  const mains: Filter[] = []
  const speaks: Filter[] = []
  let changed = false
  for (const f of asList(filter)) {
    if (!f.kinds || f.kinds.length === 0) { mains.push(f); continue }
    const { main, speak } = splitFilter(f)
    if (main) mains.push(main)
    if (speak) speaks.push(speak)
    if (main !== f) changed = true
  }
  const out: ReadAsk[] = []
  if (mains.length) out.push({ url, filter: changed ? asGiven(mains, wasList) : filter })
  if (speaks.length && norm(url) === norm(canonical)) out.push({ url: active.relay, filter: asGiven(speaks, wasList) })
  return out
}

// ---- Refusal.

/**
 * The speakeasy's verdict that it does not place you inside (regiongate
 * judge): outside the region, no chain, a chain it cannot verify, or a
 * region it cannot serve. Not "restricted: ... try again" (busy, timed out,
 * could not fetch): no verdict, asked again later.
 */
export function refusesYou(reason: string | null | undefined): boolean {
  if (!reason || reason === SPEAKEASY_KEPT) return false
  // Only the relay's "restricted:" verdict. Not "auth-required:" (a signer still
  // asking, a NIP-46 bunker or an extension prompt: relayOutcome.ts AUTH_STALLED;
  // you stay inside, and what waits stays unsent and bound), and not "blocked:"
  // (a kind a speakeasy does not take, no verdict on you). A relay turning the
  // AUTH itself down is noteSpeakeasyAuthRefused.
  return /^restricted:/i.test(reason) && !/try again/i.test(reason)
}

const NOTHING_PUBLISHED = 'NOTHING PUBLISHED'

/** The toast's words for a publish the speakeasy turned away: short, nothing to do. */
export function refusedToast(label: string): { label: string; meta: string } {
  return { label: NOTHING_PUBLISHED, meta: `Outside ${label}` }
}

/**
 * The speakeasy at `url` turned you away (refusesYou). When it is the active
 * one: back to normal cyberspace, quietly (decision 1); when what it refused
 * was a publish, the standard toast says nothing was published there. Nothing
 * refused is ever sent anywhere else (routeWrite).
 */
export function noteSpeakeasyRefusal(url: string, reason: string, what: 'publish' | 'read'): void {
  if (!refusesYou(reason)) return
  const active = activeSpeakeasy()
  if (!active || norm(active.relay) !== norm(url)) return
  exitSpeakeasy()
  if (what === 'publish') useToast.getState().show({ ...refusedToast(active.label), mark: 'block', ms: BRIEF_TOAST_MS })
}

/**
 * The active speakeasy's relay turned your AUTH down (the relay's own
 * answer, not the signer's): it will not place you, whatever it says why.
 * Back to normal cyberspace, quietly (decision 1). A speakeasy deleted or
 * expired since it was entered ends here too, or at its first refused write.
 */
export function noteSpeakeasyAuthRefused(url: string): void {
  const active = activeSpeakeasy()
  if (active && norm(active.relay) === norm(url)) exitSpeakeasy()
}

/**
 * The active speakeasy's relay could not be reached (its socket would not
 * open: a speakeasy deleted or expired answers its address with 404). While
 * discovery still lists it where you are, a network blip: it stays active,
 * and nothing spatial is sent anywhere meanwhile. Once discovery no longer
 * lists it, it is gone: back to normal cyberspace, quietly.
 */
export function noteSpeakeasyUnreachable(url: string): void {
  const active = activeSpeakeasy()
  if (!active || norm(active.relay) !== norm(url)) return
  if (useSpeakeasyMode.getState().here.some((s) => norm(s.url) === norm(url))) return
  exitSpeakeasy()
}

// ---- Switching.

let epoch = 0
let epochWas: string | null = activeSpeakeasy()?.relay ?? null
useSpeakeasyMode.subscribe((st) => {
  const now = st.active?.relay ?? null
  if (now !== epochWas) { epochWas = now; epoch++ }
})

/**
 * How many times where content comes from has changed this page (entering,
 * switching, EXIT). Work that reads, waits and reads again compares it before
 * and after: answers from both sides of a switch are never put together.
 */
export function sourceEpoch(): number {
  return epoch
}

/**
 * Hear each change of where content comes from: entering a speakeasy,
 * switching to another, or EXIT (and the quiet return of decision 1). Given
 * the speakeasy now active, or null. The return stops it.
 */
export function onSpeakeasySwitch(fn: (active: ActiveSpeakeasy | null) => void): () => void {
  let was = activeSpeakeasy()?.relay ?? null
  return useSpeakeasyMode.subscribe((s) => {
    const now = s.active?.relay ?? null
    if (now === was) return
    was = now
    try { fn(s.active) } catch { /* one listener's failure is not the others' */ }
  })
}
