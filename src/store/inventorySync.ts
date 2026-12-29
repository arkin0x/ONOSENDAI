/**
 * inventorySync.ts: your TERRAIN inventory (the blocks by kind, the Compiler,
 * the Quarry Charges) saved to the relay, so every device signed in as you
 * holds the same (owner, 2026-11-28). The record, its format and its merge
 * are lib/inventoryRecord.ts; this is what a change records, how the record
 * meets TERRAIN's inventory, and when it is read and written. It follows
 * MINING's sync (store/miningStats.ts) step for step.
 *
 * ON THIS DEVICE FIRST. The record is kept per identity in IndexedDB
 * (lib/kvStore.ts, `onosendai:inventory:<pubkey>`; owner, 2026-11-19: all
 * local data per npub, and switching never deletes), with this device's
 * random id for that identity. TERRAIN's inventory (lib/terrain/terrainDb.ts)
 * keeps the hotbar and the chosen slot; its counts are the record's totals.
 *   - Every change TERRAIN saves (useTerrain saveInventory, a Quarry drop
 *     collected) is recorded at once as this device's gains and spends
 *     (noteInventory), whether or not sync is on, LIVE or LOCAL, in a
 *     tutorial run or not: they are real blocks, and they sync later.
 *   - Only once the field's saved inventory is read (#960's fieldLoaded): a
 *     change before that is the field before's, and the read overwrites it.
 *   - The first time a device's field loads for an identity, what it already
 *     held becomes its first gains (MIGRATION), once.
 *   - A merge that brings in another device's numbers puts the new totals in
 *     the bag (onInventoryMerged), the hotbar left as it is. Every change made
 *     here is in the record before any merge sees it, and the merge loses
 *     nothing, so a read landing mid-play never overwrites a change.
 *
 * TWO TABS, ONE DEVICE (review of #972). Every tab of a device shares its
 * device id, so two tabs raising "their own" numbers from their own copies
 * would write over each other. So the stored record is only ever changed in
 * one step (kvStore kvUpdate: a Web Lock, and one IndexedDB transaction):
 * each change is a function of the record as stored at that moment, never of
 * this tab's copy. This tab shows the stored record with its own changes not
 * yet stored applied on top (`pending`), so the bag answers at once. The
 * throttle's times live in the same record, and a write runs under a Web
 * Lock per identity that reads them again first, so the device's tabs ask
 * the signer once between them, not once each.
 *
 * NEVER COUNTED TWICE (review of #972). TERRAIN's inventory row keeps this
 * device's own entry beside the counts (`own`). It is the mark that the bag
 * is already counted: if the sync record is lost (cleared, or this load is
 * kvStore's `blind`), the entry comes back under its own id, never migrated
 * again under a new one, and the bag stays as kept until the relay answers.
 * The entry also brings back a change the record missed. While `blind`,
 * nothing is migrated and nothing is written to the relay.
 *
 * THE SIGNER'S COST. A remote signer (Amber on a tablet) asks for every
 * signature, and the inventory changes with every block mined, so:
 *   - a change marks the record dirty, and a dirty record is written at most
 *     once every WRITE_EVERY_MS (10 min), QUIET_MS after the first change;
 *   - the page going hidden or unloading writes when dirty, no sooner than
 *     WRITE_EVERY_MS (10 min) after the last try;
 *   - the Compiler made or Quarry Charges gained (rare, and what a player
 *     would miss most) writes sooner: OWN_QUIET_MS after, no sooner than
 *     OWN_FLOOR_MS (1 min) after the last try; a try that fails falls back to
 *     the 10 minutes until the next such change, so a refusing signer is not
 *     asked every minute;
 *   - reads (never a signature) on load, when the field is ready, when the
 *     page comes back into view or focus, and when the bag opens, no more
 *     than once a READ_FLOOR_MS; and LIVE: the record is watched (a
 *     subscription), so another device's write is read SEEN_READ_MS after it
 *     lands, with no focus or visibility change (owner's two-device test,
 *     2026-11-30). This device's own write handed back is not read again.
 *   - A KEY HELD ON THIS DEVICE (a generated or pasted nsec) needs no prompt
 *     to sign, so it writes LOCAL_QUIET_MS after a change and no sooner than
 *     LOCAL_EVERY_MS after the last try: two devices open side by side agree
 *     within seconds. The ten minutes below are for a bunker or an extension.
 * So, for a bunker or an extension, six signatures an hour, plus one for each Compiler made or compile; a
 * write that loses a race to another device asks the signer again at most twice. One
 * encrypt only the first time ever (to wrap a new record key). A load costs
 * one decrypt, at its first read of a record.
 *
 * WRITING. Every write reads the relays first and merges. Nothing is written:
 *   - in LOCAL (nothing is read then either);
 *   - while a tutorial run is going (nor read: the run's bag stays as it is);
 *   - while kvStore runs `blind` (this load cannot see the stored record);
 *   - when the canonical relay did not answer, or the record on it did not
 *     open with your signer;
 *   - with Settings' "Sync inventory" off, or a signer without NIP-44.
 * After signing, the relays are read again, and if another device wrote
 * meanwhile, nothing is sent and the sync runs again. A read that finds the
 * relay behind on this device's own entry marks it dirty again.
 */

import { create } from 'zustand'
import { verifyEvent } from 'nostr-tools/pure'
import type { Filter } from 'nostr-tools/filter'
import { bytesToHex, hexToBytes, type EventTemplate, type NostrEvent } from '../lib/events'
import { kvMode, kvStorage, kvUpdate } from '../lib/kvStore'
import {
  INVENTORY_D, INVENTORY_KIND, collectedKinds, decodeRecord, deltaFromInventory, deltaOf, emptyDelta, emptyRecord, heldAfter, inventoryFrom, isDeviceId, isRetired,
  mergeRecords, newDeviceId, newRecordKey, newestRecord, openRecord, planRecord, recordContent, recordTemplate, sameRecord, sealRecord, validDevice, validRecord, withDelta, HAMMER, VOIDSIREN,
  type DeviceInventory, type InventoryDelta, type InventoryRecord,
} from '../lib/inventoryRecord'
import { emptyInventory, type Inventory, type OwnEntry } from '../lib/terrain/terrainDb'
import { salvageAdds, salvageOf, type SalvagedAt } from '../lib/salvage/salvage'
import { shipNamesOf } from '../lib/ships/count'
import { isMade } from '../lib/terrain/blocks'
import type { PublishResult } from '../lib/relay'

/** At most one write in this long, however much changes. */
export const WRITE_EVERY_MS = 10 * 60_000
/** A write waits this long after a change, so a burst of mining is one write. */
export const QUIET_MS = 20_000
/** After a sync that did not write (the relay did not answer, a refusal), the next waits at least this long. */
export const RETRY_MS = 2 * 60_000
/** The Compiler made or charges gained: written this long after, */
export const OWN_QUIET_MS = 5_000
/** and no sooner than this after the last try. */
export const OWN_FLOOR_MS = 60_000
/** Reads (never writes) at most this often. */
export const READ_FLOOR_MS = 60_000
/**
 * A key held on this device costs nothing to sign with (no prompt, no other device):
 * a write waits only this long after a change, so another device open beside
 * it sees the blocks within seconds (owner's two-device test of #972,
 * 2026-11-30: mined on A, nothing on B while it was open),
 */
export const LOCAL_QUIET_MS = 5_000
/** and no sooner than this after the last try. */
export const LOCAL_EVERY_MS = 15_000
/** Another device's write seen live: read this long after, so a burst of them is one read. */
export const SEEN_READ_MS = 1_500
/** The furthest past this device's clock an event is dated (as MINING's). */
export const MAX_AHEAD_S = 60
/** How long after a write it is read back, in case another device wrote over it. */
const VERIFY_MS = 9000
/** A write that lost a race to another device's is tried again at most this many times. */
export const RACE_RETRIES = 2

const SETTING_KEY = 'onosendai:inventory-sync'
export const INVENTORY_PREFIX = 'onosendai:inventory:'
const recordKey = (me: string): string => `${INVENTORY_PREFIX}${me}`
/** An identity that can sync: a pubkey (TERRAIN's field with no identity is 'local'). */
const isPubkey = (me: string): boolean => /^[0-9a-f]{64}$/.test(me)

/** Signer's self-to-self NIP-44, as useCyberspace selfCrypto gives it. */
export interface SelfNip44 {
  nip44Encrypt?: (plaintext: string) => Promise<string>
  nip44Decrypt?: (payload: string) => Promise<string>
}

/** What the sync needs from the outside world; replaced in tests (setInventoryDeps). */
export interface InventoryDeps {
  self: () => string
  live: () => boolean
  tutorial: (me: string) => boolean
  crypto: () => SelfNip44
  fetch: (filter: Filter) => Promise<{ events: NostrEvent[]; trouble: boolean }>
  sign: (template: EventTemplate) => Promise<NostrEvent>
  publish: (event: NostrEvent) => Promise<PublishResult>
  /** Milliseconds. */
  now: () => number
  /** This tab's copy of the stored records, read at once (kvStore's memory). */
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
  /** A stored record changed in one step no other tab interleaves with, from the record as stored (kvStore kvUpdate). */
  update: (key: string, fn: (stored: string | null) => string | null) => Promise<string | null>
  /** A Web Lock held across the device's tabs while `fn` runs (navigator.locks), or `fn` run as it is where there are none. */
  lock: <T>(name: string, fn: () => Promise<T>) => Promise<T>
  /** kvStore runs `blind`: this load cannot see what the database holds. */
  blind: () => boolean
  /** The device's own switch (localStorage, like MINING's). */
  prefs: Pick<Storage, 'getItem' | 'setItem'> | null
  verify: (ev: NostrEvent) => boolean
  /** When this identity made the Compiler, if MINING knows (unix seconds): the crafted date a migrated Compiler keeps. */
  crafted: (me: string) => number | undefined
  /** The signer is a key held on this device: a signature costs nothing, so writes follow changes within seconds (LOCAL_QUIET_MS). */
  cheap: () => boolean
  /** A live subscription to the record (relay.ts subscribe): every event it hands over; returns its closer. */
  watch: (filter: Filter, onEvent: (ev: NostrEvent) => void) => () => void
}

/** This identity's side, as kept on this device. */
export interface InventoryLocal {
  v: 1
  /** This device's id for this identity. */
  device: string
  /** Everything known: this device's entry (only it raises it) and every other device's as last read. */
  rec: InventoryRecord
  /** What this device held before it ever synced is in its entry (MIGRATION). */
  migrated: boolean
  /** This device's entry came back from TERRAIN's row after the record was lost: the bag stays as kept until the relay answers. */
  restored: boolean
  /** Bumped on every change here. */
  real: number
  /** The `real` the relay holds: dirty while it is behind `real`. */
  syncedReal: number
  /** Bumped when the Compiler is made or charges are gained. */
  own: number
  /** The `own` the relay holds. */
  syncedOwn: number
  /** The `own` when a write was last tried: one fast try per change of it. */
  ownTried: number
  /** When a write was last tried (ms): the throttle, shared by the device's tabs. */
  triedAt: number
  /** When the relay last answered a read or took a write (ms), or 0. */
  syncedAt: number
  /** created_at of this device's last write: a read older than it is a stale copy. */
  wroteAt: number
  /** This device's entry as its last write carried it: what a fold of it holds at most (RETIRED DEVICES, lib/inventoryRecord.ts). */
  written?: DeviceInventory
  /** The last prizes given into it (their rows' keys), each noted in the same write as what it gave (givingPrize). On this device only. */
  given?: string[]
}

export type InventorySyncStatus = 'idle' | 'syncing' | 'synced' | 'off' | 'local' | 'unsupported' | 'error'

interface InventorySyncState {
  enabled: boolean
  status: InventorySyncStatus
  note: string | null
  /** Ticks on every change, so the bag draws again. */
  flips: number
  setEnabled: (on: boolean) => void
}

function loadEnabled(prefs: InventoryDeps['prefs']): boolean {
  try { return prefs?.getItem(SETTING_KEY) !== '0' } catch { return true }
}

export const useInventorySync = create<InventorySyncState>((set) => ({
  enabled: true,
  status: 'idle',
  note: null,
  flips: 0,
  setEnabled: (on) => {
    try { deps.prefs?.setItem(SETTING_KEY, on ? '1' : '0') } catch { /* private mode */ }
    set({ enabled: on, status: on ? 'idle' : 'off', note: null })
    if (on) { failed.clear(); readAt = 0; nudgeInventory('read'); if (isDirty(deps.self())) schedule() }
    else cancelTimer()
    watchInventory()
  },
}))

function flip(): void { useInventorySync.setState((s) => ({ flips: s.flips + 1 })) }

// -- this device's side --------------------------------------------------------

type Change = (l: InventoryLocal) => InventoryLocal
/** A change of the bag that came with one in the world (a block, a drop, a charge): `waits` until that one is stored. */
export interface Tied {
  waits: () => boolean
  /** It never will be stored: the change goes out again, as if it had not been made (untied). */
  never?: boolean
}
/** What each such change is tied to. Shown at once, it is stored, and sent, only once it waits no more: a page gone before that has neither. */
const tiedTo = new WeakMap<Change, Tied>()
const waits = (f: Change): boolean => tiedTo.get(f)?.waits() ?? false

function fresh(): InventoryLocal {
  return { v: 1, device: newDeviceId(), rec: emptyRecord(), migrated: false, restored: false, real: 0, syncedReal: 0, own: 0, syncedOwn: 0, ownTried: 0, triedAt: 0, syncedAt: 0, wroteAt: 0 }
}

function parse(raw: string | null): InventoryLocal | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<InventoryLocal>
    if (!isDeviceId(v.device)) return null
    const num = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0)
    return {
      v: 1, device: v.device, rec: validRecord(v.rec), migrated: v.migrated === true, restored: v.restored === true, real: num(v.real), syncedReal: num(v.syncedReal),
      own: num(v.own), syncedOwn: num(v.syncedOwn), ownTried: num(v.ownTried), triedAt: num(v.triedAt), syncedAt: num(v.syncedAt), wroteAt: num(v.wroteAt),
      ...(v.written ? { written: validDevice(v.written) ?? undefined } : {}),
      ...(Array.isArray(v.given) ? { given: v.given.filter((k) => typeof k === 'string') } : {}),
    }
  } catch { return null }
}

/** The stored record as this tab last read it, parsed once per text. */
const stored = new Map<string, { raw: string | null; local: InventoryLocal | null }>()
/** An identity with nothing stored yet: one fresh record (one device id) until the first change stores it. */
const unstored = new Map<string, InventoryLocal>()
/** This tab's changes not stored yet, in order, per identity. */
const pending = new Map<string, Change[]>()
/** The stored record with them applied, while it and they are the same. */
const view = new Map<string, { base: InventoryLocal; n: number; last: Change; local: InventoryLocal }>()
/** The text a store has just put down and which of the waiting changes are in it, until they leave `pending`: a read
 *  between the two never counts them twice. */
const landing = new Map<string, { raw: string; in: ReadonlySet<Change> }>()
/** Each identity's stores, one after another. */
const chains = new Map<string, Promise<unknown>>()

/** The text this tab itself last stored, per identity: any other read in its place another tab wrote. */
const wrote = new Map<string, string>()
/** Identities whose bag is shown again once what runs now is done (heard). */
const hearing = new Set<string>()

function storedFor(me: string, D: InventoryDeps): InventoryLocal | null {
  let raw: string | null = null
  try { raw = D.storage?.getItem(recordKey(me)) ?? null } catch { /* unreadable: as new */ }
  const was = stored.get(me)
  if (was && was.raw === raw) return was.local
  const local = parse(raw)
  stored.set(me, { raw, local })
  // Another tab's change, read here before a store of this tab's could see it (change's `other` is false then).
  if (was && raw !== wrote.get(me)) heard(me)
  return local
}
/**
 * Another tab changed the record: the whole bag shown again from it, a moment later (a change being saved may finish
 * before or after; either way each kind ends as the record says). A change made here shows only the kinds it touched as
 * the record says, and the rest would stay as they were until a reload.
 */
function heard(me: string): void {
  if (hearing.has(me)) return
  hearing.add(me)
  queueMicrotask(() => { if (hearing.delete(me)) tellMerged(me) })
}

function baseFor(me: string, D: InventoryDeps): InventoryLocal {
  const s = storedFor(me, D)
  if (s) return s
  let u = unstored.get(me)
  if (!u) { u = fresh(); unstored.set(me, u) }
  return u
}

/** This tab's changes that are not in the stored record. */
function notIn(me: string): Change[] | undefined {
  const landed = landing.get(me), list = pending.get(me)
  return landed && landed.raw === stored.get(me)?.raw ? list?.filter((f) => !landed.in.has(f)) : list
}
/** The same without the changes that still wait (Tied): what may leave this device. */
function readyFor(me: string, D: InventoryDeps): InventoryLocal {
  const base = baseFor(me, D)
  return (notIn(me) ?? []).filter((f) => !waits(f)).reduce((l, f) => f(l), base)
}
/** What some changes were tied to is stored, or never will be: they are stored now, and sent. */
export function untied(me: string): void {
  const list = pending.get(me)
  if (list?.some((f) => tiedTo.get(f)?.never)) {
    list.splice(0, list.length, ...list.filter((f) => !tiedTo.get(f)?.never))
    view.delete(me)
    flip()
  }
  if (!pending.get(me)?.some((f) => tiedTo.has(f) && !waits(f))) return
  void change(me, (l) => l)
  if (useInventorySync.getState().enabled && me === deps.self() && isDirty(me)) schedule()
}

/** This identity's side: the stored record with this tab's changes not stored yet applied. The third argument is kept for callers; nothing is stored by reading. */
export function localFor(me: string, D: InventoryDeps = deps, _create = true): InventoryLocal {
  const base = baseFor(me, D)
  const list = notIn(me)
  if (!list?.length) return base
  const v = view.get(me)
  // As many, and the same last one: as many alone may be others, where a store that changed nothing took one of them.
  const last = list[list.length - 1]
  if (v && v.base === base && v.n === list.length && v.last === last) return v.local
  const local = list.reduce((l, f) => f(l), base)
  view.set(me, { base, n: list.length, last, local })
  return local
}

/**
 * Change this identity's record: shown at once, and stored in one step from
 * the record as stored then (TWO TABS above). Resolves once stored. A store
 * that fails keeps the change in this tab and tries it again with the next.
 */
function change(me: string, f: Change, D: InventoryDeps = deps): Promise<void> {
  const list = pending.get(me) ?? []
  list.push(f)
  pending.set(me, list)
  flip()
  // This store takes every change waiting before it, a batch held back (changeSoon) included.
  const held = soon.get(me)
  if (held) { clearTimeout(held.timer); soon.delete(me) }
  const run = async (): Promise<void> => {
    // Its block is not stored yet: it goes in when that is (untied).
    if (waits(f) || tiedTo.get(f)?.never) return
    const seen = stored.get(me)?.raw ?? null
    let other = false
    let unread: string | null = null
    const fallback = baseFor(me, D)
    // Every change still waiting (a store that failed before, and this one), applied to the record as stored now, but
    // for those whose block is not stored yet (Tied).
    const todo = list.slice(0, list.indexOf(f) + 1).filter((g) => !waits(g))
    await D.update(recordKey(me), (raw) => {
      other = raw !== seen
      const read = parse(raw)
      // A record that does not read is kept aside, never written over.
      if (raw && !read) unread = raw
      const start = read ?? (raw === null ? { ...fallback } : fresh())
      const next = JSON.stringify(todo.reduce((l, g) => g(l), start))
      landing.set(me, { raw: next, in: new Set(todo) })
      wrote.set(me, next)
      return next
    })
    if (unread) try { D.storage?.setItem(`${recordKey(me)}:unread:${D.now()}`, unread) } catch { /* full */ }
    const done = new Set(todo)
    list.splice(0, list.length, ...list.filter((g) => !done.has(g)))
    landing.delete(me)
    unstored.delete(me)
    view.delete(me)
    flip()
    // Another tab changed it meanwhile: its numbers in this tab's bag too.
    if (other) tellMerged(me)
  }
  const p = (chains.get(me) ?? Promise.resolve()).then(run, run)
  chains.set(me, p.catch(() => undefined))
  return p.catch(() => undefined)
}

/** How long a run of missile spends waits to be stored together, ms (owner, 2026-12-16: 20 a second). */
export const SPEND_BATCH_MS = 250
/** Per identity: a batch of changes shown at once but stored together after SPEND_BATCH_MS (changeSoon). */
const soon = new Map<string, { timer: ReturnType<typeof setTimeout>; D: InventoryDeps }>()

/**
 * Change this identity's record as `change` does, shown at once, but stored together with the others of a run: one
 * store (one kvUpdate) every SPEND_BATCH_MS at most, never one each. A barrage's missiles spend 20 a second.
 */
function changeSoon(me: string, f: Change, D: InventoryDeps = deps): void {
  const list = pending.get(me) ?? []
  list.push(f)
  pending.set(me, list)
  flip()
  if (soon.has(me)) return
  soon.set(me, { D, timer: setTimeout(() => { soon.delete(me); lastBatch.set(me, D.now()); void change(me, (l) => l, D) }, SPEND_BATCH_MS) })
}
/** When each identity's last batch was stored (D.now): an ordinary change soon after still waits (batching). */
const lastBatch = new Map<string, number>()
/** Whether a change for `me` joins a batch: one waits, or one was stored under SPEND_BATCH_MS ago. */
const batching = (me: string, D: InventoryDeps): boolean => soon.has(me) || D.now() - (lastBatch.get(me) ?? -Infinity) < SPEND_BATCH_MS

/** Every batch held back stored now (TERRAIN closing, the page hidden or going away): none is ever lost. */
export function flushInventorySoon(): void {
  for (const [me, { timer, D }] of [...soon]) { clearTimeout(timer); soon.delete(me); void change(me, (l) => l, D) }
}

/** Only missiles spent (a barrage's): a change that may wait for its batch. */
const onlyMissileSpend = (d: InventoryDelta): boolean =>
  !d.compiler && !d.pod && !d.tools?.length && !d.salvage && !d.shipNames && Object.keys(d.add).length === 0 && Object.keys(d.spend).length === 1 && (d.spend.missile ?? 0) > 0

/** Every store asked for so far has landed (tests, and before a write). */
export async function inventorySettled(me?: string): Promise<void> {
  // A batch held back counts as asked for: stored now.
  flushInventorySoon()
  const list = me ? [chains.get(me)] : [...chains.values()]
  await Promise.all(list)
}

/** The record as stored now, read in one step (another tab may have written since this one read it). */
function refresh(me: string, D: InventoryDeps): Promise<void> {
  return change(me, (l) => l, D)
}

/** Whether this identity has changes the relay does not hold yet. */
export function isDirty(me: string, D: InventoryDeps = deps): boolean {
  if (!me || !isPubkey(me)) return false
  const l = readyFor(me, D)
  return l.real > l.syncedReal
}

/** Whether the Compiler made or charges gained wait for a write, and have not had their fast try yet. */
function ownDue(l: InventoryLocal): boolean { return l.own > l.syncedOwn && l.own > l.ownTried }

/** Too soon after the last try (by any tab of this device) for a throttled write. */
function tooSoon(l: InventoryLocal, now: number, D: InventoryDeps = deps): boolean {
  return now - l.triedAt < floorFor(l, D)
}

/** How long after the last try the next throttled write waits: seconds for a key held here, else a minute for the Compiler or charges, else ten. */
function floorFor(l: InventoryLocal, D: InventoryDeps): number {
  return D.cheap() ? LOCAL_EVERY_MS : ownDue(l) ? OWN_FLOOR_MS : WRITE_EVERY_MS
}

/** Whether the record says what the bag holds (migrated, and not waiting on the relay after a restore). */
const drives = (l: InventoryLocal): boolean => l.migrated && !l.restored

/** Everything known for this identity: every device's numbers. */
export function inventoryRecordFor(me: string): InventoryRecord {
  return me && isPubkey(me) ? localFor(me, deps, false).rec : emptyRecord()
}

/** Every block kind this identity ever collected, on any device (the game's own blueprints are granted by it: gameBlueprint.ts). */
export function collectedFor(me: string): Record<number, number> {
  return collectedKinds(inventoryRecordFor(me))
}

/** Listeners told when a merge changed an identity's record: TERRAIN puts the new totals in the bag (useTerrain). */
const merged = new Set<(owner: string) => void>()
export function onInventoryMerged(f: (owner: string) => void): () => void {
  merged.add(f)
  return () => { merged.delete(f) }
}
function tellMerged(me: string): void {
  for (const f of merged) { try { f(me) } catch { /* one listener failing never stops the sync */ } }
}

/** Whether a change gained something crafted: kept at once and sent sooner than a block mined. */
const gainedCrafted = (delta: InventoryDelta): boolean => delta.compiler || !!delta.pod || !!delta.tools?.length || !!delta.salvage || !!delta.shipNames || (delta.add.charge ?? 0) > 0 || (delta.add.charge_plus ?? 0) > 0 || (delta.add.missile ?? 0) > 0 || (delta.add.ammo_can ?? 0) > 0 || (delta.add.aurora ?? 0) > 0 || Object.keys(delta.add).some((k) => k.startsWith('flare_') || isMade(Number(k)))

/** `delta` on this device's entry: only ever raising its numbers. */
function recordInto(l: InventoryLocal, delta: InventoryDelta, nowS: number, madeAt?: number, prize?: string | null): InventoryLocal {
  // Given already, by another tab that could not mark its row: once is enough.
  if (prize && l.given?.includes(prize)) return l
  const important = gainedCrafted(delta)
  return { ...l, rec: withDelta(l.rec, l.device, delta, nowS, madeAt ?? nowS), real: l.real + 1, own: l.own + (important ? 1 : 0), ...(prize ? { given: withGiven(l.given, [prize]) } : {}) }
}

/** How many of the last prizes given are remembered: more than can be on their way at once. */
const GIVEN_KEPT = 50
const withGiven = (had: string[] | undefined, more: string[]): string[] => [...new Set([...(had ?? []), ...more])].slice(-GIVEN_KEPT)
let giving: string | null = null

/** Give a waiting prize: what `give` gains is stored with the prize's key in one write, so whatever happens after it is known whether it was given (prizeNoted). */
export function givingPrize(key: string, give: () => void): void {
  giving = key
  try { give() } finally { giving = null }
}

/** Prizes given while what they were made of is not stored yet: recorded with it, and until then as good as never given on this device (store/useTerrain.ts noteBag). */
const heldPrizes = new Map<string, { saved: Promise<void>; free: () => void }>()
export function holdPrize(key: string): void {
  if (heldPrizes.has(key)) return
  let free = (): void => {}
  const saved = new Promise<void>((r) => { free = r })
  heldPrizes.set(key, { saved, free })
}
/** One held until now, recorded with its note. */
export function recordHeldPrize(owner: string, key: string, delta: InventoryDelta): void {
  givingPrize(key, () => noteDelta(owner, delta))
  heldPrizes.get(key)?.free()
  heldPrizes.delete(key)
}

/** Whether a prize was given into this identity's inventory: `stored` on this device, only `here` in this tab so far, `no`, or `unread` when what is stored cannot be read just now. */
export function prizeNoted(me: string, key: string): 'stored' | 'here' | 'no' | 'unread' {
  if (!isPubkey(me)) return 'no'
  if (storedFor(me, deps)?.given?.includes(key)) return 'stored'
  if (heldPrizes.has(key) || localFor(me).given?.includes(key)) return 'here'
  return deps.blind() ? 'unread' : 'no'
}

/** The stored record read again, whatever another tab wrote meanwhile (prizeNoted after it is up to date). */
export async function inventoryReread(me: string): Promise<void> {
  if (isPubkey(me)) await refresh(me, deps)
}

/** How long between tries to store what a prize gave, ms, and how many there are. */
const KEEP_AGAIN_MS = 5000
const KEEP_TRIES = 12
/** Whether what a prize gave is stored, tried again for a minute; true at once when it gave nothing to store. */
export async function prizeKept(me: string, key: string): Promise<boolean> {
  await heldPrizes.get(key)?.saved
  if (prizeNoted(me, key) !== 'here' || !deps.storage) return true
  await inventorySettled(me)
  for (let n = 0; prizeNoted(me, key) !== 'stored'; n++) {
    if (n >= KEEP_TRIES) return false
    await new Promise((r) => setTimeout(r, KEEP_AGAIN_MS))
    await refresh(me, deps)
  }
  return true
}

/** Prizes taken in this tab whose waiting row is stored on this device: a reload offers one again unless its note is stored too. */
const rowsKept = new Set<string>()
export function prizeRowKept(key: string): void { rowsKept.add(key) }

/**
 * Whether the record holds a prize this device could not store, and whose row it did. It is not sent then: the relay
 * would bring back what the prize gave after a reload, with nothing here to say it was given, and it would be offered
 * again. A prize whose row was never stored is offered by nothing, so it holds nothing back.
 */
function prizeUnstored(me: string, l: InventoryLocal, D: InventoryDeps): boolean {
  if (!l.given?.length) return false
  const kept = storedFor(me, D)?.given
  return l.given.some((k) => rowsKept.has(k) && !kept?.includes(k))
}

const sameCounts = (a: Record<string, number>, b: Record<string, number>): boolean => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, n]) => b[k] === n)

/** The inventory carrying this device's entry (NEVER COUNTED TWICE above), once it has one; the same inventory when it already does. */
function withOwn(l: InventoryLocal, inv: Inventory): Inventory {
  if (!l.migrated) return inv
  const e: DeviceInventory = l.rec.devices[l.device] ?? { a: {}, s: {}, u: 0 }
  const was = inv.own
  if (was && was.d === l.device && was.u === e.u && sameCounts(was.a, e.a) && sameCounts(was.s, e.s) && (was.given ?? []).join() === (l.given ?? []).join()) return inv
  const own: OwnEntry = { d: l.device, a: { ...e.a }, s: { ...e.s }, u: e.u, ...(l.given ? { given: l.given } : {}) }
  return { ...inv, own }
}

/**
 * A change TERRAIN saved, from `prev` to `next`, for the field's `owner`:
 * recorded as this device's gains and spends, and the inventory to keep back,
 * what it touched shown as the record's totals (a debt shows 0), carrying
 * this device's entry. Before this device migrated (a field kept in memory
 * only), it records and keeps `next` as it is. `tied`: what it waits for before it is stored. `salvaged` are the picked up
 * blocks that count toward the next Salvage recipe (lib/salvage/salvage.ts).
 */
export function noteInventory(owner: string, prev: Inventory, next: Inventory, salvaged: readonly SalvagedAt[] = [], tied?: Tied): Inventory {
  const delta = deltaOf(prev, next)
  if (!isPubkey(owner) || emptyDelta(delta)) return next
  noteDelta(owner, delta, salvaged, tied)
  const local = localFor(owner)
  return withOwn(local, drives(local) ? heldAfter(next, local.rec, delta) : next)
}

/** The prize being given now (givingPrize). */
export const prizeGiven = (): string | null => giving

/** Whether the record says what the bag of `owner` holds. */
export const recordDrives = (owner: string): boolean => isPubkey(owner) && drives(localFor(owner))

/** Gains and spends recorded as this device's (noteInventory). */
export function noteDelta(owner: string, delta: InventoryDelta, salvaged: readonly SalvagedAt[] = [], tied?: Tied): void {
  const D = deps
  if (!isPubkey(owner) || emptyDelta(delta)) return
  const nowS = Math.floor(D.now() / 1000)
  const important = gainedCrafted(delta), prize = giving
  // Worked out from the record as stored then, so two tabs never count into the same place.
  const f: Change = (l) => {
    const add = salvaged.length ? salvageAdds(l.rec, l.device, owner, salvaged) : {}
    return recordInto(l, Object.keys(add).length ? { ...delta, add: { ...delta.add, ...add } } : delta, nowS, undefined, prize)
  }
  if (tied) tiedTo.set(f, tied)
  // A barrage's spends wait for their batch, and so does an ordinary change while one waits (a strike's drops picked
  // up): one store a SPEND_BATCH_MS at most. The Compiler, a pod, charges or missiles gained are stored at once.
  if (onlyMissileSpend(delta) || (!important && !prize && batching(owner, D))) changeSoon(owner, f, D)
  else void change(owner, f, D)
  if (useInventorySync.getState().enabled && owner === D.self()) schedule(important ? OWN_QUIET_MS : QUIET_MS)
}

/**
 * The field's saved inventory is read (`kept`), or could not be (null: no
 * storage on this device). The first time for this device and identity, what
 * it holds becomes its first gains (MIGRATION, once). A row carrying this
 * device's entry is never migrated again (NEVER COUNTED TWICE above): the
 * entry comes back instead. Returns the inventory to show, its counts the
 * record's totals; null to leave the inventory as it is (no storage, not
 * migrated).
 */
export function loadedInventory(owner: string, kept: Inventory | null): Inventory | null {
  const D = deps
  if (!isPubkey(owner)) return kept
  const l0 = localFor(owner, D)
  if (!kept) return drives(l0) ? withOwn(l0, inventoryFrom(emptyInventory(), l0.rec)) : null
  const own = kept.own && isDeviceId(kept.own.d) ? kept.own : null
  const nowS = Math.floor(D.now() / 1000)
  const crafted = D.crafted(owner)
  if (own && (!l0.migrated || own.d === l0.device)) {
    // An entry with nothing in it is none: kept as one, it differed from the relay's record and was written for nothing.
    const counted = Object.keys(own.a).length + Object.keys(own.s).length > 0
    const entry: InventoryRecord = { devices: counted ? { [own.d]: { a: own.a, s: own.s, u: own.u } } : {}, tools: { ...salvageOf(kept.salvage), ...shipNamesOf(kept.shipNames), ...(kept.compiler === 'made' ? { compiler: Math.min(crafted ?? nowS, nowS) } : {}), ...(kept.voidsiren === 'made' ? { [VOIDSIREN]: nowS } : {}), ...(kept.hammer === 'found' ? { [HAMMER]: nowS } : {}) } }
    // The prizes it was given come back with what they gave.
    const noted = (l: InventoryLocal): { given?: string[] } => (own.given?.length ? { given: withGiven(own.given, l.given ?? []) } : {})
    void change(owner, (l) => {
      // The record already knows this device: the row's entry only brings back what a lost store missed.
      if (l.migrated) return l.device === own.d ? { ...l, rec: mergeRecords(l.rec, entry), ...noted(l) } : l
      // The record was lost (or this load cannot see it): the entry back under its own id, and the bag as kept until the relay answers.
      return { ...l, device: own.d, rec: mergeRecords(l.rec, entry), ...noted(l), migrated: true, restored: true }
    }, D)
  } else if (!l0.migrated) {
    // Nothing migrated while this load cannot see the stored record: it may hold this device's entry already.
    if (D.blind()) return kept
    const delta = deltaFromInventory(kept)
    void change(owner, (l) => {
      // Another tab migrated first: counted once.
      if (l.migrated) return l
      return { ...(emptyDelta(delta) ? l : recordInto(l, delta, nowS, crafted)), migrated: true }
    }, D)
    if (!emptyDelta(delta) && useInventorySync.getState().enabled && owner === D.self()) schedule()
  }
  const l = localFor(owner, D)
  if (!l.migrated) return kept
  return withOwn(l, drives(l) ? inventoryFrom(kept, l.rec) : kept)
}

/** Whether this device's record speaks for the bag: what decideInventory needs. */
export function inventoryDrives(me: string): boolean {
  return isPubkey(me) && drives(localFor(me))
}

const nothing = (d: InventoryDelta | null): d is null => d === null || emptyDelta(d)

/**
 * A change to this device's entry that is not a change of the bag (a ship's fuel, store/shipFuel.ts): `make` says what,
 * from the record it lands on. Shown at once and stored in one step, as any change is. `quiet`: kept here, and written
 * to the relay only with a later change (a long flight's burn). Not quiet, the relay is due a write even if `make` has
 * nothing more to add (what was quiet goes with it), and TERRAIN's row keeps this device's entry as it stands.
 */
export function applyInventory(me: string, make: (r: InventoryRecord) => InventoryDelta | null, quiet = false): Promise<void> {
  const D = deps
  if (!isPubkey(me)) return Promise.resolve()
  const nowS = Math.floor(D.now() / 1000)
  const done = change(me, (l) => {
    const d = make(l.rec)
    const next = nothing(d) ? l : recordInto(l, d, nowS)
    return quiet ? { ...next, real: l.real } : next === l ? { ...l, real: l.real + 1 } : next
  }, D)
  if (quiet) return done
  if (useInventorySync.getState().enabled && me === D.self()) schedule()
  return done.then(() => tellMerged(me))
}

/**
 * A change that must happen once and only if it still can (one Glowcore for one tank of fuel): `make` is asked once, inside
 * the store's own step, with the record as stored at that moment and never this tab's copy, so another tab that did it
 * first is seen. Null from `make` changes nothing. Answers what was done, null when nothing was: also when the store
 * failed, or this device's record does not speak for the bag yet (`drives`). Nothing shows before it is stored.
 */
export async function decideInventory(me: string, make: (r: InventoryRecord) => InventoryDelta | null): Promise<InventoryDelta | null> {
  const D = deps
  if (!isPubkey(me)) return null
  // What this tab still has to store goes first.
  await change(me, (l) => l, D)
  let did: InventoryDelta | null = null
  const run = async (): Promise<void> => {
    await D.update(recordKey(me), (raw) => {
      did = null
      const l = parse(raw)
      if (!l || !drives(l)) return raw
      const d = make(l.rec)
      if (nothing(d)) return raw
      did = d
      const next = JSON.stringify(recordInto(l, d, Math.floor(D.now() / 1000)))
      wrote.set(me, next)
      return next
    })
    view.delete(me)
    flip()
  }
  const p = (chains.get(me) ?? Promise.resolve()).then(run, run)
  chains.set(me, p.catch(() => undefined))
  try { await p } catch { return null }
  if (did === null) return null
  if (useInventorySync.getState().enabled && me === D.self()) schedule()
  tellMerged(me)
  return did
}

/** The inventory with the record's totals, for a field already loaded; unchanged before this device migrated (or while a restore waits on the relay). */
export function syncedInventory(owner: string, inv: Inventory): Inventory {
  if (!isPubkey(owner)) return inv
  const l = localFor(owner, deps, false)
  if (!l.migrated) return inv
  return withOwn(l, drives(l) ? inventoryFrom(inv, l.rec) : inv)
}

// -- the relay's side ------------------------------------------------------------

/** Record keys opened this load, by their wrapped form, for one identity. */
let opened: { me: string; keys: Map<string, Uint8Array> } = { me: '', keys: new Map() }
/** Wrapped keys the signer refused this load: not asked again until the switch is turned on again. */
const failed = new Set<string>()
/** The record key wrapped for a first save this load: used again while that save keeps failing. */
let made: { me: string; wrapped: string; key: Uint8Array } | null = null
/** Relay copies dated past this device's clock already written under once this load. */
const aheadOf = new Set<string>()

function keysFor(me: string): Map<string, Uint8Array> {
  if (opened.me !== me) { opened = { me, keys: new Map() }; failed.clear(); aheadOf.clear(); made = null }
  return opened.keys
}

const FILTER = (me: string): Filter => ({ kinds: [INVENTORY_KIND], authors: [me], '#d': [INVENTORY_D] })

const NOT_ANSWERED = 'The relay did not answer, so your inventory was not synced this time.'
const NOT_OPENED = 'Your saved inventory did not open with your signer, so it was left as it is.'
const STALE = 'The relay answered with an older copy of your inventory, so it was left as it is for now.'
const NO_NIP44 = 'Your signer has no NIP-44 encryption, so your inventory stays on this device.'
const AHEAD = 'Your inventory on the relay is dated ahead of this device\'s clock, so this device\'s changes wait for your next change to try again.'
const PRIZE_UNSTORED = 'This device could not save a prize you took, so your inventory waits here until it can.'
const STALE_PATIENCE_S = 86_400

interface RemoteRead {
  rec: InventoryRecord
  id: string | null
  createdAt: number
  key: { wrapped: string; key: Uint8Array } | null
  why: string | null
  unsupported: boolean
  trouble: boolean
}

async function readRemote(me: string, crypto: SelfNip44, D: InventoryDeps): Promise<RemoteRead> {
  const { events, trouble } = await D.fetch(FILTER(me))
  const ev = newestRecord(events.filter((e) => D.verify(e)), me)
  const out: RemoteRead = { rec: emptyRecord(), id: ev?.id ?? null, createdAt: ev?.created_at ?? 0, key: null, why: null, unsupported: false, trouble }
  if (!ev) return out
  seenEvents.add(ev.id)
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

/** `readOnly`: only read, by asking or because the throttle turned a timer's write into a read; never a failure to retry. */
type Outcome = { wrote: boolean; raced?: boolean; readOnly?: boolean }

function mayWrite(D: InventoryDeps, me: string): boolean {
  return D.self() === me && D.live() && !D.tutorial(me) && !D.blind() && useInventorySync.getState().enabled
}

const sameDevice = (a: DeviceInventory | undefined, b: DeviceInventory | undefined): boolean =>
  (!a && !b) || (!!a && !!b && sameCounts(a.a, b.a) && sameCounts(a.s, b.s))

/** The relay's record folded into this device's (a function of the record as stored: TWO TABS above). */
function mergeIn(remote: InventoryRecord, now: number): Change {
  return (l) => {
    let rec = mergeRecords(l.rec, remote)
    let device = l.device
    let written = l.written
    // Folded into `retired` by another device (it was idle long enough): a new id, started with what this device had not
    // yet written, its entry less its last write (RETIRED DEVICES, lib/inventoryRecord.ts). The fold holds at most that
    // write, so this may count a little less, never twice.
    if (isRetired(rec, l.device)) {
      const mine = l.rec.devices[l.device] ?? { a: {}, s: {}, u: 0 }
      const last = l.written ?? mine
      const less = (x: Record<string, number>, y: Record<string, number>): Record<string, number> => {
        const out: Record<string, number> = {}
        for (const [k, n] of Object.entries(x)) if (n - (y[k] ?? 0) > 0) out[k] = n - (y[k] ?? 0)
        return out
      }
      device = newDeviceId()
      written = undefined
      rec = { ...rec, devices: { ...rec.devices, [device]: { a: less(mine.a, last.a), s: less(mine.s, last.s), u: Math.floor(now / 1000) } } }
    }
    const out: InventoryLocal = { ...l, device, rec, written, syncedAt: now, restored: false, migrated: l.migrated || l.restored }
    if (device !== l.device && Object.keys(rec.devices[device].a).length + Object.keys(rec.devices[device].s).length > 0) return { ...out, real: Math.max(l.real, l.syncedReal) + 1 }
    if (sameRecord(rec, remote)) return { ...out, syncedReal: l.real, syncedOwn: l.own }
    // The relay behind on this device's own entry (another device wrote over its write, or a restore): dirty again.
    if (!sameDevice(rec.devices[device], remote.devices[device]) && l.real <= l.syncedReal) return { ...out, real: l.syncedReal + 1 }
    return out
  }
}

/** `throttled`: a write the timer or the page going asked for, held to the throttle by the record as stored (another tab may have just written). */
async function syncOnce(D: InventoryDeps, write: boolean, throttled: boolean): Promise<Outcome> {
  const me = D.self()
  const none: Outcome = { wrote: false }
  if (!me || !isPubkey(me)) return none
  const done = (status: InventorySyncStatus, note: string | null = null): Outcome => {
    useInventorySync.setState({ status, note })
    // `write` read when called: false once the throttle turned this into a read.
    return !write && status !== 'error' ? { wrote: false, readOnly: true } : none
  }
  if (!useInventorySync.getState().enabled) return done('off')
  if (!D.live()) return done('local')
  if (D.tutorial(me)) return done('idle')
  const crypto = D.crypto()
  if (!crypto.nip44Decrypt) return done('unsupported', NO_NIP44)
  if (write) {
    await refresh(me, D)
    if (throttled && tooSoon(localFor(me, D), D.now(), D)) write = false
  }
  useInventorySync.setState({ status: 'syncing' })
  const remote = await readRemote(me, crypto, D)
  if (D.self() !== me) return none
  if (remote.unsupported) return done('unsupported', NO_NIP44)
  if (remote.trouble) return done('error', NOT_ANSWERED)
  if (remote.why) return done('error', remote.why)
  // Every other device's numbers, folded in, into the record as stored: a change made meanwhile, here or in another tab, is in it.
  const before = localFor(me, D)
  await change(me, mergeIn(remote.rec, D.now()), D)
  if (!sameRecord(localFor(me, D).rec, before.rec) || before.restored) tellMerged(me)
  let local = readyFor(me, D)
  if (sameRecord(local.rec, remote.rec)) return done('synced')
  if (local.real <= local.syncedReal) return done('synced')
  if (prizeUnstored(me, local, D)) return done('error', PRIZE_UNSTORED)
  if (!write || !mayWrite(D, me)) return done('idle')
  if (prizeUnstored(me, local, D)) return done('error', PRIZE_UNSTORED)
  const nowS = Math.floor(D.now() / 1000)
  const ahead = remote.createdAt + 1 > nowS + MAX_AHEAD_S
  if (ahead && remote.id && aheadOf.has(remote.id)) return done('error', AHEAD)
  if (remote.createdAt < local.wroteAt && D.now() / 1000 - local.wroteAt < STALE_PATIENCE_S) return done('error', STALE)
  let plan: { text: string; rec: InventoryRecord }
  try { plan = planRecord(local.rec, local.device, nowS) } catch (err) { return done('error', err instanceof Error ? err.message : String(err)) }
  // The idlest devices folded to fit (RETIRED DEVICES) go only into the event: this device takes the fold from the relay,
  // once it is there, like any other change, so a fold that never lands is never kept here.
  const real = local.real
  const own = local.own
  const writing = plan.rec.devices[local.device]
  // The throttle counts tries, so a refusal is not asked again until the next window (and the fast one is spent).
  const triedAt = D.now()
  await change(me, (l) => ({ ...l, triedAt, ownTried: Math.max(l.ownTried, own) }), D)
  local = readyFor(me, D)
  let key = remote.key
  if (!key && made && made.me === me) key = { wrapped: made.wrapped, key: made.key }
  if (!key) {
    if (!crypto.nip44Encrypt) return done('unsupported', NO_NIP44)
    const freshKey = newRecordKey()
    let wrapped: string
    try { wrapped = await crypto.nip44Encrypt(bytesToHex(freshKey)) } catch (err) {
      return /no NIP-44/i.test(err instanceof Error ? err.message : String(err)) ? done('unsupported', NO_NIP44) : done('error', `Your signer did not encrypt your inventory: ${err instanceof Error ? err.message : String(err)}`)
    }
    key = { wrapped, key: freshKey }
    keysFor(me).set(wrapped, freshKey)
    made = { me, wrapped, key: freshKey }
  }
  if (!mayWrite(D, me)) return none
  const createdAt = ahead ? nowS : Math.max(nowS, remote.createdAt + 1)
  if (ahead && remote.id) aheadOf.add(remote.id)
  let ev: NostrEvent
  try { ev = await D.sign(recordTemplate(sealRecord(plan.text, key.key, key.wrapped), createdAt)) } catch (err) {
    return done('error', `Your inventory was not signed: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (ev.pubkey !== me || !mayWrite(D, me)) return none
  // A signer may take minutes: another device's write meanwhile means read, merge and sign again.
  const again = await D.fetch(FILTER(me))
  if (again.trouble) return done('error', NOT_ANSWERED)
  if ((newestRecord(again.events.filter((e) => D.verify(e)), me)?.id ?? null) !== remote.id) return { wrote: false, raced: true }
  if (!mayWrite(D, me)) return none
  // This device's own write, handed back by the live subscription, is not read again.
  seenEvents.add(ev.id)
  const res = await D.publish(ev)
  if (!res.ok) return done('error', `Your inventory was not saved to the relay (${res.reason}).`)
  const syncedAt = D.now()
  await change(me, (l) => ({ ...l, syncedReal: Math.max(l.syncedReal, real), syncedOwn: Math.max(l.syncedOwn, own), syncedAt, wroteAt: ev.created_at, ...(writing && l.device === local.device ? { written: writing } : {}) }), D)
  useInventorySync.setState({ status: 'synced', note: null })
  return { wrote: true }
}

// -- when -----------------------------------------------------------------------

let queue: Promise<unknown> = Promise.resolve()
let timer: ReturnType<typeof setTimeout> | null = null
let timerAt = 0
let verifyTimer: ReturnType<typeof setTimeout> | null = null
/** When a read was last asked for (ms), whatever came of it: the read floor. */
let readAt = 0

/**
 * One sync after any already running in this tab. `write` false only reads
 * (and folds in the other devices). A write runs under a Web Lock for the
 * identity, so the device's tabs write one at a time; `throttled` (the timer,
 * the page going) holds it to the throttle by the record as stored then.
 */
export function syncInventory(write = true, throttled = false): Promise<Outcome> {
  const D = deps
  const once = (): Promise<Outcome> => syncOnce(D, write, throttled).catch((err) => {
    useInventorySync.setState({ status: 'error', note: err instanceof Error ? err.message : String(err) })
    return { wrote: false }
  })
  const tries = async (): Promise<Outcome> => {
    let out = await once()
    for (let n = 0; out.raced && n < RACE_RETRIES; n++) out = await once()
    return out
  }
  const run = (): Promise<Outcome> => (write && D.self() ? D.lock(`onosendai:inventory-write:${D.self()}`, tries) : tries())
  const p = queue.then(run, run)
  queue = p.catch(() => undefined)
  return p.then((out) => {
    if (out.wrote) {
      if (verifyTimer) clearTimeout(verifyTimer)
      verifyTimer = setTimeout(() => { verifyTimer = null; void syncInventory(false) }, VERIFY_MS)
    }
    // A read alone (the bag opened, another device's write seen), or a write that kept losing races to another device's,
    // tries again on the usual wait; only a failure (the relay, the signer) waits RETRY_MS.
    if (isDirty(deps.self())) schedule(out.wrote ? 0 : write && !out.raced && !out.readOnly ? RETRY_MS : QUIET_MS)
    return out
  })
}

function cancelTimer(): void {
  if (timer) clearTimeout(timer)
  timer = null
  timerAt = 0
}

/**
 * The next write, when there is something to write: `wait` after now (at
 * least QUIET_MS) and no sooner than WRITE_EVERY_MS after the last try; for
 * the Compiler made or charges gained, at least OWN_QUIET_MS and no sooner
 * than OWN_FLOOR_MS after it. Not in LOCAL: going LIVE schedules it.
 */
export function schedule(wait = QUIET_MS): void {
  const D = deps
  const me = D.self()
  if (!me || !useInventorySync.getState().enabled || !D.live() || !isDirty(me, D)) return
  const now = D.now()
  const l = localFor(me, D)
  // A key held here: a change's wait is the few seconds (a retry after a failure keeps its own longer one).
  const after = D.cheap() ? (wait <= QUIET_MS ? LOCAL_QUIET_MS : wait) : Math.max(wait, ownDue(l) ? OWN_QUIET_MS : QUIET_MS)
  const due = Math.max(now + after, l.triedAt + floorFor(l, D))
  if (timer && timerAt <= due) return
  cancelTimer()
  timerAt = due
  timer = setTimeout(() => { timer = null; timerAt = 0; void syncInventory(true, true) }, due - now)
}

/**
 * The page is going (hidden or unloading): write now when dirty, no sooner
 * than the throttle's floor after the last try (floorFor: seconds for a key
 * held here, OWN_FLOOR_MS for the Compiler or charges, else WRITE_EVERY_MS). A read (on load, back in view or focus, the bag opened): fold in
 * the other devices, no more than once a READ_FLOOR_MS; never a write.
 */
export function nudgeInventory(why: 'hide' | 'read'): void {
  const D = deps
  const me = D.self()
  if (!me || !isPubkey(me) || !useInventorySync.getState().enabled || !D.live()) return
  const now = D.now()
  if (why === 'hide') {
    const l = localFor(me, D, false)
    if (l.real > l.syncedReal && now - l.triedAt >= floorFor(l, D)) { cancelTimer(); void syncInventory(true, true) }
    return
  }
  if (D.tutorial(me) || now - readAt < READ_FLOOR_MS) return
  readAt = now
  void syncInventory(false)
}

/** Another identity on screen: its own timer, if it has something to write, and a read of its record. */
export function identityChanged(): void {
  cancelTimer()
  readAt = 0
  useInventorySync.setState({ status: 'idle', note: null })
  flip()
  watchInventory()
  schedule()
  nudgeInventory('read')
}

// -- live ---------------------------------------------------------------------------

/** Record events already read or written this load: the subscription handing one back reads nothing. */
const seenEvents = new Set<string>()
/** The live subscription to the identity on screen's record, while syncing. */
let watching: { me: string; close: () => void } | null = null
let seenTimer: ReturnType<typeof setTimeout> | null = null

function stopWatching(): void {
  watching?.close()
  watching = null
  if (seenTimer) clearTimeout(seenTimer)
  seenTimer = null
}

/**
 * The record watched live while this device syncs (LIVE, the switch on, an
 * identity): another device's write is read and merged within seconds, with
 * no focus or visibility change needed (owner's test of #972, 2026-11-30:
 * B, open the whole time, showed A's blocks only on waking from sleep).
 * Reads cost no signature. Called on start, on a switch of identity, of LIVE
 * and of the setting.
 */
export function watchInventory(): void {
  const D = deps
  const me = D.self()
  const want = !!me && isPubkey(me) && D.live() && useInventorySync.getState().enabled
  if (watching && (!want || watching.me !== me)) stopWatching()
  if (!want || watching) return
  const close = D.watch(FILTER(me), (ev) => {
    if (!watching || watching.me !== me || D.self() !== me) return
    if (seenEvents.has(ev.id) || ev.pubkey !== me || ev.kind !== INVENTORY_KIND) return
    if (ev.tags.find((t) => t[0] === 'd')?.[1] !== INVENTORY_D || !D.verify(ev)) return
    seenEvents.add(ev.id)
    if (seenTimer) return
    seenTimer = setTimeout(() => {
      seenTimer = null
      if (D.tutorial(me)) return
      readAt = D.now()
      void syncInventory(false)
    }, SEEN_READ_MS)
  })
  watching = { me, close }
}

// -- deps -----------------------------------------------------------------------

const ls = (): Storage | null => { try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null } }

/** A Web Lock across the device's tabs, where the browser has them. */
function webLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined
  return locks?.request ? locks.request(name, fn) as unknown as Promise<T> : fn()
}

/** `update` over a plain storage (tests, and storage handed in without one): read, change and write at once. */
function updateOver(storage: InventoryDeps['storage']): InventoryDeps['update'] {
  return async (key, fn) => {
    let raw: string | null = null
    try { raw = storage?.getItem(key) ?? null } catch { /* unreadable */ }
    const next = fn(raw)
    try { if (next === null) storage?.removeItem(key); else storage?.setItem(key, next) } catch { /* full: kept in this tab */ }
    return next
  }
}

const offline: InventoryDeps = {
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
  blind: () => kvMode() === 'blind',
  prefs: ls(),
  verify: (ev) => verifyEvent({ ...ev } as Parameters<typeof verifyEvent>[0]),
  crafted: () => undefined,
  cheap: () => false,
  watch: () => () => {},
}

let deps: InventoryDeps = offline

/** Set the outside world (startInventorySync, and tests). Returns the previous deps. Storage handed in without `update` is changed through it directly. */
export function setInventoryDeps(next: Partial<InventoryDeps> | null): InventoryDeps {
  const prev = deps
  deps = next ? { ...offline, ...(next.storage !== undefined && !next.update ? { update: updateOver(next.storage) } : {}), ...next } : offline
  useInventorySync.setState({ enabled: loadEnabled(deps.prefs) })
  return prev
}

/** Tests only: forget keys opened, timers, the queue and the parse caches (a new load of the page). */
export function resetInventorySync(): void {
  opened = { me: '', keys: new Map() }
  failed.clear()
  aheadOf.clear()
  made = null
  heldPrizes.clear()
  stored.clear()
  wrote.clear()
  hearing.clear()
  unstored.clear()
  landing.clear()
  pending.clear()
  view.clear()
  chains.clear()
  for (const { timer } of soon.values()) clearTimeout(timer)
  soon.clear()
  lastBatch.clear()
  cancelTimer()
  if (verifyTimer) clearTimeout(verifyTimer)
  verifyTimer = null
  readAt = 0
  queue = Promise.resolve()
  stopWatching()
  seenEvents.clear()
  useInventorySync.setState({ status: 'idle', note: null, flips: 0 })
}

/** The bag's quiet line: synced, kept here, or failed, and a few words on why. */
export function inventorySyncLine(o: { me: string; enabled: boolean; live: boolean; status: InventorySyncStatus; syncedAt: number; note: string | null; cheap?: boolean }): { synced: boolean; words: string; why: string } {
  const here = 'Saved on this device only'
  if (!o.me || !isPubkey(o.me)) return { synced: false, words: here, why: 'Sign in to sync it.' }
  if (!o.enabled) return { synced: false, words: here, why: 'Sync is off in Settings.' }
  if (!o.live) return { synced: false, words: here, why: 'Switch to LIVE to sync.' }
  if (o.status === 'unsupported') return { synced: false, words: here, why: o.note ?? 'Your signer cannot encrypt it.' }
  if (o.status === 'error') return { synced: false, words: 'Sync failed', why: o.note ?? 'The relay did not take it this time.' }
  // A key held on this device writes within seconds; a bunker or an extension, within the ten minutes (THE SIGNER'S COST).
  if (o.syncedAt > 0) return { synced: true, words: 'Synced across your devices', why: o.cheap ? 'New changes save within seconds.' : `New changes save within ${WRITE_EVERY_MS / 60_000} min.` }
  return { synced: false, words: here, why: 'Not synced yet.' }
}
