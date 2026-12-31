/**
 * useGravityWells.ts - gravity wells in play (DECK-0010 §8.12; the owner's rulings of 2026-12-16). The rules are
 * pure (lib/gravityWell/wellRules.ts), the pull and the walker's step too (lib/gravityWell/wellField.ts, wellWalk.ts);
 * this is where they meet the room's bags, the signer, the bag code, the walk and the screen.
 *
 * THE ROOM YOU STAND IN. Read with the Auroras' read (store/useAuroras.ts onRoomBags): the same bags, opened once.
 * The viewer's own bag first, then everyone else's newest bag oldest first, muted owners left out before they count;
 * within a bag the standing wells by placement time, then the lower id; at most 64 others' wells (§8.12.8).
 *
 * WHAT PULLS. Each owner's wells, a change of another's held to one a minute per owner (§8.12.6: the newest waiting
 * applied when its minute is up; your own at once), and not set aside with the chip's switch (this session only).
 * They go into the walk's field (store/wellHold.ts wellField): a well new to the room, picked up or changed eases in
 * or out over 2 s; the wells already there when you enter the room are there at once.
 *
 * YOURS. Placed from a Well in hand (lib/gravityWell/wellItem.ts: a well of its x cores, the Well taken) near where
 * you stand (16 gibsons on each axis); before the Wells, from held Singularity cores, pooled into the largest step they
 * reach, the rest kept. Their strength changed; picked up, the Well back (or a well placed with cores, its cores). Each a new version of an entry (§8.12.9: a
 * picked-up entry re-used when one is there, never removed, never a deletion), signed, kept on this device
 * (store/wellOwn.ts), and written into your bag of the room (store/useShards.ts writeWells). The Well (or the cores)
 * leaves what you hold when the entry is signed and comes back when it is picked up. LOCAL publishes nothing.
 *
 * MUTES. An owner muted (a BLOCK, `p`) or their wells in this room muted (["gravity-well", owner, lookup id], private)
 * are left out before anything is counted (§8.12.8).
 *
 * Nothing here touches the movement chain or what is valid on it (§8.12.10).
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import { MAX_COMPUTE_HEIGHT, useCyberspace } from './useCyberspace'
import { useMutes } from './useMutes'
import { BAG_NOT_READ, CARDS_LOCAL_NOTE, useShards } from './useShards'
import { TOUR_BUILDS_NOTHING } from './tourBuilds'
import { queryEach } from '../lib/relay'
import { HIDDEN_KIND, bagEntries } from '../lib/hidden'
import { onRoomBags, readRoomAgain, roomNow, type RoomBags } from './useAuroras'
import { regionKeyOffThread } from '../lib/regionKeyOffThread'
import { verifyOnce } from '../lib/verifiedSigs'
import { bytesToHex, hexToBytes, positionHex, type EventTemplate, type NostrEvent } from '../lib/events'
import type { Position } from '../lib/space'
import { auroraMuteKey } from '../lib/muteList'
import { inRoom, roomBaseOf } from '../lib/aurora/auroraEntry'
import { ChangeGate } from '../lib/aurora/auroraSky'
import {
  CORE_BLOCK, MAX_WELLS, WELL_HEIGHT, WELL_KIND, fieldsOf, placingFields, pickUpFields, pool, readWellEntry,
  placementKey, readWellRoom, strengthFields, strengthOf, wellKey, wellOrder, wellTemplate, type Strength, type Well, type WellFields, type WellMutes,
  type WellReadContext,
} from '../lib/gravityWell/wellRules'
import { wellItemOfCores } from '../lib/gravityWell/wellItem'
import { wellsGranted } from '../lib/gravityWell/wellGrant'
import type { AppliedWell } from '../lib/gravityWell/wellField'
import { goneWith, ownWellRooms, ownWellsIn, pendingWellRooms, setOwnWells, keepRelayWells, onOwnWells, updateOwnWells, wellLine, type OwnWells } from './wellOwn'
import { wellField, wellHold } from './wellHold'
import { setWellTarget, useStarredChunks } from './starredChunks'
import { isTestWell, onTestWells, setTestWells, testWellRooms, testWellsIn, type TestWells } from './wellTest'

/** One owner's wells in the room, as applied. */
export interface OwnerWells {
  owner: string
  wells: Well[]
}

/**
 * Where the placing card aims: the cell and its plane. `item`: opened by a Well in hand (lib/gravityWell/wellItem.ts),
 * its x: the well is that size, and takes that Well rather than cores.
 */
export interface WellPlacing { at: Position; plane: Plane; item?: number }

interface WellsState {
  room: { lookupId: string; base: Position } | null
  /** Every owner's standing wells in the room and its twin, as applied (one change a minute for others'). Owners set aside included: readers filter. */
  owners: OwnerWells[]
  /** Owners set aside with the chip's switch, this session only. */
  off: ReadonlySet<string>
  /** The placing card's aim, or null when it is shut. */
  placing: WellPlacing | null
  /** Whether the placing card is on screen now (hud/WellPlaceCard.tsx says so): the touch pad steps aside only then. */
  cardShown: boolean
  /** Whether more wells stand in the room than a reader checks (§8.12.8): the rest pull nothing here. */
  capped: boolean
  /** Bumped on every change, your own entries' included. */
  version: number
}

export const useGravityWells = create<WellsState>(() => ({ room: null, owners: [], off: new Set(), placing: null, cardShown: false, capped: false, version: 0 }))

/** Placing is near where you stand: 16 gibsons on each axis (as the Aurora, §8.8.3). */
export const PLACE_NEAR = 16n

export const TOO_FAR = 'Place it near you.'
export const NO_CORES = 'No Singularity cores held.'
export const NO_WELL = 'No Well of that size held.'
export const NOT_YOURS = 'That gravity well is not yours.'
export const BUSY = 'One moment.'

let sayHook: (words: string) => void = () => {}
/** Where a few words go (store/useTerrain.ts sets its own line). */
export function setWellSay(fn: ((words: string) => void) | null): void { sayHook = fn ?? (() => {}) }

// ---- what the store reaches, replaceable in tests ----

export interface WellDeps {
  /** Wall-clock ms: entries' times and the one-change-a-minute gate. */
  now: () => number
  /** The frame clock, ms (performance.now): the field's ramps, as the walk reads them. */
  clock: () => number
  me: () => string
  sign: (t: EventTemplate) => Promise<NostrEvent>
  /** Write your bag of the room: `at`, the created_at of the bag signed, when it went out. */
  write: (key: Uint8Array, lookupId: string, place: { at: Position; plane: Plane }) => Promise<{ published: boolean; reason?: string; at?: number }>
  /** Your well entries in the relays' newest copy of your bag of the room, or null when none was read. */
  relayWells: (key: Uint8Array, lookupId: string) => Promise<NostrEvent[] | null>
  regionKey: (at: Position) => Promise<{ key: Uint8Array; lookupId: string }>
  room: () => { lookupId: string; key: Uint8Array; base: Position } | null
  readAgain: () => void
  verify: (ev: NostrEvent) => boolean
  mutes: () => { pubkeys: ReadonlySet<string>; wells?: ReadonlySet<string> }
  /**
   * The Singularity cores you hold (store/useTerrain.ts). `held`: how many a well may take now: a preview's test cores
   * alone while you hold any (lib/terrain/terrainDb.ts wellCoresOf), else all. `testing`: whether you hold test cores,
   * so a well placed now is a test well (store/wellTest.ts). `spend` and `back`: taking some out or putting some back,
   * as test cores (`test`) or your own.
   */
  cores: WellCores
  /** The Wells you hold (lib/gravityWell/wellItem.ts), one stack a size, by x: how many, one taken out, one put back. */
  items: WellItems
}

/** The inventory's own hands on the Wells (store/useTerrain.ts sets them), by x. */
export interface WellItems { held: (x: number) => number; spend: (x: number) => void; back: (x: number) => void }
const NO_ITEMS_HELD: WellItems = { held: () => 0, spend: () => {}, back: () => {} }
let itemsHook: WellItems = NO_ITEMS_HELD
export function setWellItems(c: WellItems | null): void { itemsHook = c ?? NO_ITEMS_HELD }

/** The inventory's own hands on the cores (store/useTerrain.ts sets them). */
export interface WellCores { held: () => number; testing: () => boolean; spend: (n: number, test: boolean) => void; back: (n: number, test: boolean) => void }
const NO_CORES_HELD: WellCores = { held: () => 0, testing: () => false, spend: () => {}, back: () => {} }
let coresHook: WellCores = NO_CORES_HELD
export function setWellCores(c: WellCores | null): void { coresHook = c ?? NO_CORES_HELD }

const APP_DEPS: WellDeps = {
  now: () => Date.now(),
  clock: () => performance.now(),
  me: () => useCyberspace.getState().identity.pubkey,
  sign: (t) => useCyberspace.getState().signEvent(t),
  write: (key, lookupId, place) => useShards.getState().writeWells(key, lookupId, place),
  relayWells: async (key, lookupId) => {
    const me = useCyberspace.getState().identity.pubkey
    if (!me) return null
    const answers = await queryEach({ kinds: [HIDDEN_KIND], authors: [me], '#d': [lookupId] }, undefined, { written: true })
    const newest = answers.flatMap((a) => a.events).sort((a, b) => b.created_at - a.created_at)[0]
    if (!newest) return answers.some((a) => a.outcome === 'answered') ? [] : null
    return (await bagEntries(newest, key)).filter((e): e is NostrEvent => !!e && typeof e === 'object' && !Array.isArray(e) && (e as NostrEvent).kind === WELL_KIND && (e as NostrEvent).pubkey === me)
  },
  regionKey: (at) => regionKeyOffThread(at, WELL_HEIGHT, MAX_COMPUTE_HEIGHT),
  room: () => roomNow(),
  readAgain: () => readRoomAgain(),
  verify: verifyOnce,
  mutes: () => useMutes.getState().muted,
  cores: { held: () => coresHook.held(), testing: () => coresHook.testing(), spend: (n, test) => coresHook.spend(n, test), back: (n, test) => coresHook.back(n, test) },
  items: { held: (x) => itemsHook.held(x), spend: (x) => itemsHook.spend(x), back: (x) => itemsHook.back(x) },
}
let deps: WellDeps = APP_DEPS
/** For tests: replace what the store reaches (null for the app's own). */
export function setWellDeps(next: Partial<WellDeps> | null): void { deps = next ? { ...APP_DEPS, relayWells: async () => null, ...next } : APP_DEPS }

// ---- the room you stand in ----

/**
 * What the gate compares for one owner: the set of their standing wells, as one string (each well's placement and
 * strength), so a bag rewritten for something else is no change. The Aurora's gate (lib/aurora/auroraSky.ts) is the
 * one used: `color` carries the set's print, `c` and `placed` are unused.
 */
interface Shown { color: string; c: string; placed: number; wells: Well[] }
const printOf = (wells: readonly Well[]): string => wells.map(wellKey).join(',')
const shownOf = (wells: readonly Well[]): Shown | null => (wells.length === 0 ? null : { color: printOf(wells), c: '', placed: 0, wells: [...wells] })

let room: RoomBags | null = null
const gate = new ChangeGate<Shown>()
/** The identity the last read was for. */
let readAs: string | null = null
let gateTimer: ReturnType<typeof setTimeout> | null = null
let readSeq = 0
/**
 * The wells each room had applied this session, by lookup id: entering a room again, those are there at once (§8.12.6:
 * "a room whose wells the reader already holds"); a well read for the first time eases in over 2 s, as every change.
 */
const heldByRoom = new Map<string, Set<string>>()
/** The base corner of the room whose wells are read, the relays' answer included; null until they are. */
let knownBase: Position | null = null
wellHold.known = (at) => {
  if (!knownBase) return false
  const b = roomBaseOf(at)
  return b.x === knownBase.x && b.y === knownBase.y && b.z === knownBase.z
}
/** The room's first apply since it was entered: only it takes the wells already held at once. */
let firstApply = true

function bump(patch: Partial<WellsState>): void {
  useGravityWells.setState((s) => ({ ...patch, version: s.version + 1 }))
}

/** The mutes that bear on room `lookupId`. */
export function wellMutesIn(lookupId: string): WellMutes {
  const m = deps.mutes()
  const wells = new Set<string>()
  for (const k of m.wells ?? []) {
    const [owner, lookup] = k.split(':')
    if (lookup === lookupId) wells.add(owner)
  }
  return { owners: m.pubkeys, wells }
}

/** A room read (or left: null), from store/useAuroras.ts. */
export function takeRoom(r: RoomBags | null): void {
  if (!r) {
    if (room) leave()
    return
  }
  if (!room || room.lookupId !== r.lookupId) {
    leave()
    firstApply = true
    bump({ room: { lookupId: r.lookupId, base: r.base }, owners: [], capped: false })
  }
  room = r
  void readWells(r)
}

function leave(): void {
  room = null
  knownBase = null
  gate.clear()
  if (gateTimer !== null) clearTimeout(gateTimer)
  gateTimer = null
  // Out over 2 s: none of them pulls outside its own room anyway (§8.12.5).
  wellField.set([], deps.clock())
  bump({ room: null, owners: [], capped: false, placing: null })
}

/** Your own standing wells in room `lookupId`, read as any other's (§8.12.8), from this device's set. */
function ownStandingIn(me: string, lookupId: string, base: Position): Well[] {
  // Your wells of the bag, and on a preview your test wells (store/wellTest.ts), drawn and pulling alike.
  const entries = [...ownWellsIn(me, lookupId)?.entries ?? [], ...testWellsIn(me, lookupId)?.entries ?? []]
  if (entries.length === 0) return []
  const nowS = Math.floor(deps.now() / 1000)
  const bagAt = entries.reduce((t, e) => Math.max(t, e.created_at), 0)
  const ctx: WellReadContext = { bagPubkey: me, bagCreatedAt: bagAt, roomBase: base, nowS, verify: deps.verify }
  return entries.map((e) => readWellEntry(e, ctx)).filter((w): w is Well => w !== null && !w.out).sort(wellOrder)
}

/** The room's wells read again, through the gate, into the store and the walk's field. */
async function readWells(r: RoomBags): Promise<void> {
  const seq = ++readSeq
  const me = deps.me()
  const nowS = Math.floor(deps.now() / 1000)
  const mutes = wellMutesIn(r.lookupId)
  const ctx = (bag: Pick<NostrEvent, 'pubkey' | 'created_at'>): WellReadContext => ({ bagPubkey: bag.pubkey, bagCreatedAt: bag.created_at, roomBase: r.base, nowS, verify: deps.verify })
  const read = await readWellRoom(r.bags, { me, mutes, open: r.open, read: (e, bag) => readWellEntry(e, ctx(bag)), cap: MAX_WELLS })
  if (room !== r || seq !== readSeq || !r.alive()) return
  // Yours: a relay's set when it is newer than this device's (another device of yours changed it), else this device's.
  if (me) {
    const relayBag = r.bags.find((b) => b.pubkey === me)
    if (relayBag) {
      const entries = await r.open(relayBag)
      if (room !== r || seq !== readSeq) return
      keepRelayWells(me, r.lookupId, entries.filter((e): e is NostrEvent => !!e && typeof e === 'object' && !Array.isArray(e) && (e as NostrEvent).kind === WELL_KIND), bytesToHex(r.key))
    }
    const own = ownStandingIn(me, r.lookupId, r.base)
    if (own.length > 0 || read.owners.has(me) || ownWellsIn(me, r.lookupId) || testWellsIn(me, r.lookupId)) read.owners.set(me, own)
  }
  const now = deps.now()
  // Another identity signed in since the last read: the one before is let go at once, never held a minute as anyone's
  // (its test wells are its own, on this preview only: store/wellTest.ts). Met anew from the bags, as any owner is.
  if (readAs && readAs !== me) gate.forget(readAs)
  readAs = me
  for (const [owner, wells] of read.owners) {
    if (owner === me) gate.set(owner, shownOf(wells), now)
    else gate.offer(owner, shownOf(wells), now)
  }
  // An owner met before but absent now: a muted one is let go (met anew when unmuted); any other has none standing.
  for (const owner of gate.owners()) {
    if (read.owners.has(owner)) continue
    if (owner !== me && (mutes.owners.has(owner) || mutes.wells.has(owner))) gate.forget(owner)
    else if (owner === me) gate.set(owner, null, now)
    else gate.offer(owner, null, now)
  }
  apply(read.capped)
  if (r.answered) knownBase = r.base
  keepWellTarget()
}

/**
 * A placed well set as the HUD target, against the wells standing in its room once that room is read (the relays'
 * answer included): let go when it stands no more (picked up by hand or on the chip, or by its owner elsewhere), so the
 * ship's pointer never heads for an empty place; its entry kept up when its strength changes, for its code. Out of its
 * room it is kept as it was.
 */
export function keepWellTarget(): void {
  const t = useStarredChunks.getState().well
  if (!t || t.kind !== 'placed' || !wellHold.known?.(t.at)) return
  let now: Well | undefined
  for (const o of useGravityWells.getState().owners) now ??= o.wells.find((w) => placementKey(w) === t.id)
  if (!now) setWellTarget(t, false)
  else if (now.id !== t.event) useStarredChunks.setState({ well: { ...t, event: now.id } })
}

/** What the gate has applied, into the store and the field; the next waiting change timed. */
function apply(capped = useGravityWells.getState().capped): void {
  const r = room
  if (!r) return
  const owners: OwnerWells[] = gate.all().flatMap(([owner, shown]) => (shown ? [{ owner, wells: shown.wells }] : []))
  const off = useGravityWells.getState().off
  let held = heldByRoom.get(r.lookupId)
  if (!held) { held = new Set(); heldByRoom.set(r.lookupId, held) }
  const pulling: AppliedWell[] = []
  for (const o of owners) {
    if (off.has(o.owner)) continue
    for (const w of o.wells) {
      const key = wellKey(w)
      pulling.push({ key, at: w.at, plane: w.plane, cores: w.cores, strength: strengthOf(w.strength), instant: firstApply && held.has(key) })
      held.add(key)
    }
  }
  wellField.set(pulling, deps.clock())
  firstApply = false
  bump({ owners, capped })
  keepWellTarget()
  if (gateTimer !== null) clearTimeout(gateTimer)
  gateTimer = null
  const due = gate.nextDue()
  if (due !== null) {
    gateTimer = setTimeout(() => {
      gateTimer = null
      if (room !== r) return
      gate.tick(deps.now())
      apply()
    }, Math.max(0, due - deps.now()) + 5)
  }
}

// ---- yours ----

/** Your wells standing now, in every room this device knows, with each room's key: test wells (`test`) included. */
export function ownWellsStanding(me: string): Array<{ lookupId: string; keyHex: string; entry: NostrEvent; fields: WellFields; test: boolean }> {
  const rows: Array<[string, { entries: NostrEvent[]; keyHex: string }, boolean]> = [
    ...Object.entries(ownWellRooms(me)).map(([k, r]): [string, OwnWells, boolean] => [k, r, false]),
    ...Object.entries(testWellRooms(me)).map(([k, r]): [string, TestWells, boolean] => [k, r, true]),
  ]
  return rows.flatMap(([lookupId, row, test]) => row.entries.flatMap((entry) => {
    const f = fieldsOf(entry)
    return f && !f.out ? [{ lookupId, keyHex: row.keyHex, entry, fields: f, test }] : []
  }))
}

/** Your well whose centre is the cell `at` (in `plane`), standing: its room and entry id, or null. */
export function ownWellStandingAt(at: Position, plane: Plane): { lookupId: string; id: string } | null {
  const me = deps.me()
  if (!me) return null
  const hit = ownWellsStanding(me).find((o) => o.fields.plane === plane && o.fields.at.x === at.x && o.fields.at.y === at.y && o.fields.at.z === at.z)
  return hit ? { lookupId: hit.lookupId, id: hit.entry.id } : null
}

let writing = false
/** Whether a write of yours is under way. */
export function wellBusy(): boolean { return writing }

/** A writer changes a well no more than once every 60 seconds (§8.12.6): the least time between two bag writes of a room. */
export const WRITE_GAP_MS = 60_000
/** A held write the relays did not take is tried again after this, doubling each time up to RETRY_MAX_MS. */
const RETRY_FIRST_MS = WRITE_GAP_MS
const RETRY_MAX_MS = 10 * 60_000

/** What a change of your wells was: the words when it could not be written say which. */
export type WellAct = 'place' | 'strength' | 'pickup'
/** A write that failed at once: what you did is put back (the reason, when there is one, follows). */
const FAILED_NOW: Record<WellAct, string> = {
  place: 'It could not be placed.',
  strength: 'Its strength could not be changed.',
  pickup: 'It could not be picked up.',
}
/** A held write no relay took: what you did is kept here and tried again. */
const NOT_YET: Record<WellAct | 'some', string> = {
  place: 'Your new well is not on the relays yet. Trying again.',
  strength: 'Your well\'s new strength is not on the relays yet. Trying again.',
  pickup: 'Your well\'s pick-up is not on the relays yet. Trying again.',
  some: 'Your well changes are not on the relays yet. Trying again.',
}
/** A held write refused (the signer, the tour, a bag too big): kept here, and tried again with your next change. */
const KEPT: Record<WellAct | 'some', string> = {
  place: 'Your new well is kept here, not on the relays yet: it goes with your next change.',
  strength: 'Your well\'s new strength is kept here, not on the relays yet: it goes with your next change.',
  pickup: 'Your well\'s pick-up is kept here, not on the relays yet: it goes with your next change.',
  some: 'Your well changes are kept here, not on the relays yet: they go with your next change.',
}
/** A change of a well that another tab changed or picked up while this one waited on the signer. */
const CHANGED_ELSEWHERE = 'It was changed in another tab. Nothing was changed here.'
const reasonOf = (err: unknown): string => (err instanceof Error && err.message ? err.message : '')
/** The words for a write that failed at once: what failed, and why when the bag code said (the tour, a bag not read). */
const failedNow = (act: WellAct, err: unknown): string => [FAILED_NOW[act], reasonOf(err)].filter(Boolean).join(' ')
/** The words for a held write refused: what is kept, and why. */
const keptWords = (act: WellAct | 'some', err: unknown): string => {
  const why = reasonOf(err)
  return why === TOUR_BUILDS_NOTHING ? `${why} ${KEPT[act]}` : [KEPT[act], why].filter(Boolean).join(' ')
}
const oneAct = (acts: ReadonlySet<WellAct>): WellAct | 'some' => (acts.size === 1 ? [...acts][0] : 'some')

/**
 * A room's bag write held back, by owner and room (heldKey): for its minute (§8.12.6), or to be tried again after a
 * failure. What it writes is never kept here but in the owner's stored row (store/wellOwn.ts `pending`), so a reload,
 * a closed tab or another identity signed in meanwhile loses nothing: the row's pending changes are written at the
 * next chance that owner has (flushPendingWells).
 */
interface HeldWrite { owner: string; lookupId: string; acts: Set<WellAct>; due: number; timer: ReturnType<typeof setTimeout>; tries: number }
const heldWrites = new Map<string, HeldWrite>()
const heldKey = (owner: string, lookupId: string): string => `${owner}|${lookupId}`
/** The rooms (heldKey) whose bag write is under way: never a second beside it; a change meanwhile waits its minute. */
const inFlight = new Set<string>()
/**
 * The rooms (heldKey) whose held write was refused (the signer, the tour): no timer tries them again. Your next change
 * there does, or the next load (this set is this tab's only).
 */
const paused = new Set<string>()

/**
 * How a write failed: `retry` when no relay took it or none answered (tried again on a timer), `pause` when it was
 * refused (the signer, the tour, a bag too big), which no timer mends.
 */
function failureOf(err: unknown): 'retry' | 'pause' {
  return reasonOf(err) === BAG_NOT_READ ? 'retry' : 'pause'
}

/**
 * What a change of a well takes out of what you hold, or gives back (negative): one Well of x cores
 * (lib/gravityWell/wellItem.ts), or Singularity cores, as a well placed from cores was paid. A strength change pays nothing.
 */
export type WellPay = { cores: number } | { item: number; n: number }
const PAYS_NOTHING: WellPay = { cores: 0 }
/** Pay `p` (a test well's cores as test cores); `undo` gives back what it took, or takes what it gave. */
function pay(p: WellPay, test: boolean, undo = false): void {
  if ('item' in p) {
    const n = undo ? -p.n : p.n
    if (n > 0) deps.items.spend(p.item)
    else if (n < 0) deps.items.back(p.item)
    return
  }
  const n = undo ? -p.cores : p.cores
  if (n > 0) deps.cores.spend(n, test)
  else if (n < 0) deps.cores.back(-n, test)
}
/**
 * What picking up well `f` gives back: the Well it was placed from, as its entry says (`["from", "well"]`, §8.12.4),
 * else the Singularity cores it was placed with. Read from the entry, so every device gives back the same.
 */
const pickUpPay = (f: Pick<WellFields, 'cores' | 'fromWell'>): WellPay => (f.fromWell ? { item: f.cores, n: -1 } : { cores: -f.cores })

/**
 * A test well's change (store/wellTest.ts): signed like any well so it is read and drawn alike, then kept on this
 * preview only. Never a bag write, a held write or a relay: test cores taken out or put back, nothing else.
 */
async function writeTest(lookupId: string, key: Uint8Array, next: WellFields & { createdAt: number; out?: boolean }, replace: string | null, paid: WellPay, act: WellAct): Promise<boolean> {
  const me = deps.me()
  writing = true
  try {
    let entry: NostrEvent
    try { entry = await deps.sign(wellTemplate(next)) } catch { sayHook('Your signer did not sign it.'); return false }
    if (entry.pubkey !== me || deps.me() !== me) return false
    const cur = testWellsIn(me, lookupId)
    if (replace && !cur?.entries.some((e) => e.id === replace)) { sayHook(CHANGED_ELSEWHERE); if (room?.lookupId === lookupId) deps.readAgain(); return false }
    // Picked up: gone from this preview's store (it was never in a bag, so nothing is kept to re-use).
    const entries = (cur?.entries ?? []).filter((e) => e.id !== replace)
    if (act !== 'pickup') entries.push(entry)
    setTestWells(me, lookupId, { entries, keyHex: cur?.keyHex ?? bytesToHex(key) })
    pay(paid, true)
    if (room?.lookupId === lookupId) deps.readAgain()
    return true
  } finally { writing = false }
}

/**
 * Your wells in room `lookupId` with `next` written: signed, put in place of `replace` (an entry id) or added, kept
 * here (marked pending until a bag carrying it is on the relays) and shown at once. `paid`: what leaves what you hold
 * when it is signed (a placing: cores or a Well), or comes back (a pick-up). `reuse`: `replace` is a picked-up entry
 * re-used for a new placement (§8.12.9), so its whole line is retired here (`gone`): no copy of it, this device's or a
 * relay's, stands again.
 *
 * The bag is written at once when this room's was last written a minute ago or more; else the write waits for the
 * minute, and every change meanwhile goes in that one write, as they stand then (§8.12.6). A write at once that fails
 * puts everything back as it was, saying what failed and why; one that waited keeps what you did here.
 */
async function writeOwn(lookupId: string, key: Uint8Array, next: WellFields & { createdAt: number; out?: boolean }, replace: string | null, paid: WellPay, act: WellAct, reuse = false): Promise<boolean> {
  const me = deps.me()
  writing = true
  try {
    let entry: NostrEvent
    try { entry = await deps.sign(wellTemplate(next)) } catch { sayHook('Your signer did not sign it.'); return false }
    if (entry.pubkey !== me || deps.me() !== me) return false
    // The change goes onto the row as it is stored now, after the signer's wait: another tab may have changed it since.
    let replaced: NostrEvent | null = null
    let replacedPending = false
    let changedElsewhere = false
    const row = updateOwnWells(me, lookupId, (cur) => {
      replaced = replace ? cur?.entries.find((e) => e.id === replace) ?? null : null
      // A strength change or pick-up of a well another tab changed or picked up meanwhile: left as that tab left it.
      if (replace && !replaced && act !== 'place') { changedElsewhere = true; return cur }
      replacedPending = !!replace && !!cur?.pending.includes(replace)
      const line = wellLine(entry)
      const entries = (cur?.entries ?? []).filter((e) => e.id !== replace && (act === 'place' || wellLine(e) !== line))
      entries.push(entry)
      const gone = reuse && replaced ? goneWith(cur?.gone ?? [], wellLine(replaced)) : cur?.gone ?? []
      const pending = [...(cur?.pending ?? []).filter((id) => id !== replace), entry.id]
      return { entries, keyHex: cur?.keyHex ?? bytesToHex(key), published: cur?.published ?? false, writtenAt: cur?.writtenAt ?? 0, gone, pending }
    })
    if (changedElsewhere) { sayHook(CHANGED_ELSEWHERE); if (room?.lookupId === lookupId) deps.readAgain(); return false }
    // A well of the bag: your own cores or Well, always (a test well never comes here: writeTest).
    pay(paid, false)
    if (room?.lookupId === lookupId) deps.readAgain()
    const k = heldKey(me, lookupId)
    // Your change: a write refused before is tried again with it.
    paused.delete(k)
    const due = (row?.writtenAt ?? 0) * 1000 + WRITE_GAP_MS
    if (heldWrites.has(k) || inFlight.has(k) || deps.now() < due) { holdWrite(me, lookupId, act, inFlight.has(k) ? deps.now() + WRITE_GAP_MS : due); return true }
    let ok: boolean
    try {
      ok = await writeBag(me, lookupId)
    } catch (err) {
      // Put back as it was, onto the row as it is stored now (another tab's changes since kept): this entry out, the
      // one it replaced back. A new placement's line is retired too, so another tab's copy of it never stands again.
      const was = replaced as NostrEvent | null
      updateOwnWells(me, lookupId, (cur) => {
        if (!cur) return cur
        const entries = cur.entries.filter((e) => e.id !== entry.id)
        if (was && !entries.some((e) => wellLine(e) === wellLine(was))) entries.push(was)
        entries.sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        let gone = reuse && was ? cur.gone.filter((g) => g !== wellLine(was)) : cur.gone
        if (act === 'place') gone = goneWith(gone, wellLine(entry))
        const pending = [...cur.pending.filter((id) => id !== entry.id), ...(was && replacedPending ? [was.id] : [])]
        return { ...cur, entries, gone, pending }
      })
      pay(paid, false, true)
      if (room?.lookupId === lookupId) deps.readAgain()
      sayHook(failedNow(act, err))
      return false
    }
    // Signed and kept, but no relay took it: kept here, pending, said once, and tried again.
    if (!ok) { sayHook(NOT_YET[act]); holdWrite(me, lookupId, act, deps.now() + RETRY_FIRST_MS, 1) }
    return true
  } finally {
    writing = false
  }
}

/** Where a room's bag is written: its newest well's cell and plane (the bag's place, as writeWells takes it). */
function placeOf(row: OwnWells): { at: Position; plane: Plane } | null {
  const newest = [...row.entries].sort((a, b) => b.created_at - a.created_at)
  for (const e of newest) { const f = fieldsOf(e); if (f) return { at: f.at, plane: f.plane } }
  return null
}

/**
 * Write `owner`'s bag of room `lookupId` with their wells as they stand (useShards writeWells). True when it is done:
 * a relay took it, or nothing is written to relays (LOCAL), and what was pending then is pending no more, the room's
 * minute counted from the bag's own created_at. False when no relay took it: what is pending stays pending, and the
 * minute is not restarted. Throws when it could not be written at all. Never two at once for one room (inFlight).
 */
async function writeBag(owner: string, lookupId: string): Promise<boolean> {
  const row = ownWellsIn(owner, lookupId)
  const place = row ? placeOf(row) : null
  if (!row || !place) return true
  const sent = new Set(row.pending)
  const k = heldKey(owner, lookupId)
  inFlight.add(k)
  let r: { published: boolean; reason?: string; at?: number }
  try { r = await deps.write(hexToBytes(row.keyHex), lookupId, place) } finally { inFlight.delete(k) }
  const done = r.published || !r.reason || r.reason === CARDS_LOCAL_NOTE
  if (!done) return false
  const now = ownWellsIn(owner, lookupId)
  if (now) setOwnWells(owner, lookupId, { ...now, writtenAt: r.at ?? Math.floor(deps.now() / 1000), published: r.published || now.published, pending: now.pending.filter((id) => !sent.has(id)) })
  if (!r.published && r.reason) sayHook(r.reason)
  return true
}

/**
 * Hold `owner`'s write of room `lookupId` until `due`: one write then, whatever changed meanwhile. Joined with one held
 * already: the later time and the higher count of tries kept.
 */
function holdWrite(owner: string, lookupId: string, act: WellAct | null, due: number, tries = 0): void {
  const k = heldKey(owner, lookupId)
  const had = heldWrites.get(k)
  const at = Math.max(due, deps.now(), had?.due ?? 0)
  if (had) {
    if (act) had.acts.add(act)
    had.tries = Math.max(had.tries, tries)
    if (at > had.due) {
      clearTimeout(had.timer)
      had.due = at
      had.timer = setTimeout(() => { void runHeld(k) }, Math.max(0, at - deps.now()))
    }
    return
  }
  const timer = setTimeout(() => { void runHeld(k) }, Math.max(0, at - deps.now()))
  heldWrites.set(k, { owner, lookupId, acts: new Set(act ? [act] : []), due: at, timer, tries })
}

/**
 * A held write, its time up: written with the owner's wells as they stand now. While another identity is signed in it
 * waits (the bag is signed by its owner): its changes stay pending in the owner's row, written when that owner is back
 * (flushPendingWells). While a write of the room is under way it waits a minute more, never a second beside it. One
 * no relay took is said once and tried again, each wait twice the last; one refused is said once and left for your
 * next change or the next load.
 */
async function runHeld(k: string): Promise<void> {
  const h = heldWrites.get(k)
  if (!h) return
  heldWrites.delete(k)
  clearTimeout(h.timer)
  if (deps.me() !== h.owner || !ownWellsIn(h.owner, h.lookupId)?.pending.length) return
  if (inFlight.has(k)) {
    holdWrite(h.owner, h.lookupId, null, deps.now() + WRITE_GAP_MS, h.tries)
    for (const a of h.acts) heldWrites.get(k)?.acts.add(a)
    return
  }
  let ok = false
  let failed: unknown = null
  try { ok = await writeBag(h.owner, h.lookupId) } catch (err) { failed = err ?? new Error('') }
  if (ok) return
  // Whatever was held meanwhile (a change while this write was out) goes with what this one carried.
  const meanwhile = heldWrites.get(k)
  const acts = new Set([...h.acts, ...(meanwhile?.acts ?? [])])
  if (failed !== null && failureOf(failed) === 'pause') {
    if (meanwhile) { clearTimeout(meanwhile.timer); heldWrites.delete(k) }
    paused.add(k)
    sayHook(keptWords(oneAct(acts), failed))
    return
  }
  if (h.tries === 0) sayHook(NOT_YET[oneAct(acts)])
  const wait = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** h.tries)
  holdWrite(h.owner, h.lookupId, null, deps.now() + wait, h.tries + 1)
  for (const a of acts) heldWrites.get(k)?.acts.add(a)
}

/**
 * Every room of `owner`'s (the identity signed in) with changes not yet written, held for its next chance: the end of
 * its minute, or now. On start (a reload or a closed tab left them pending) and when an identity signs in again. A
 * room whose write was refused in this tab waits for your next change there.
 */
export function flushPendingWells(owner = deps.me()): void {
  if (!owner) return
  for (const lookupId of pendingWellRooms(owner)) {
    const k = heldKey(owner, lookupId)
    if (heldWrites.has(k) || paused.has(k)) continue
    holdWrite(owner, lookupId, null, (ownWellsIn(owner, lookupId)?.writtenAt ?? 0) * 1000 + WRITE_GAP_MS)
  }
}

/**
 * The page hidden or closing (best effort): every held write of the identity signed in whose time is up is written
 * now, as a hidden tab's timers may wait long or never run. One whose minute is not up stays pending in its row, for
 * the next load.
 */
function writeDueNow(): void {
  const me = deps.me()
  const now = deps.now()
  for (const [k, h] of [...heldWrites]) if (h.owner === me && h.due <= now) void runHeld(k)
}

/**
 * Open the placing card at the cell `at` (in `plane`): null when it opened, else why not. PLACE with a Well in hand
 * opens it with `item`, that Well's x (store/useTerrain.ts place; lib/gravityWell/wellItem.ts); held Singularity cores
 * no longer do (owner, 2026-12-30: cores place as blocks).
 */
export function beginWellPlacing(at: Position, plane: Plane, head: Position, item?: number): string | null {
  if (!deps.me()) return NOT_YOURS
  const far = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) > PLACE_NEAR
  if (far(at.x, head.x) || far(at.y, head.y) || far(at.z, head.z)) return TOO_FAR
  if (item !== undefined) {
    if (!wellItemOfCores(item) || deps.items.held(item) <= 0) return NO_WELL
    bump({ placing: { at, plane, item } })
    return null
  }
  if (!pool(deps.cores.held())) return NO_CORES
  bump({ placing: { at, plane } })
  return null
}

/** The placing card's choice as it stands: what the scene's ghost draws at the aim (scene/GravityWells.tsx). */
export const wellPlaceChoice = { cores: 1, strength: '1' as Strength }

/** Shut the placing card. */
export function cancelWellPlacing(): void {
  if (useGravityWells.getState().placing) bump({ placing: null })
}

/**
 * Place a well of `cores` (a step: 1, 2, 4 ... 32) at `strength` where the card aims: null when it began, else why
 * not. The cores held must reach the step; any left over stay held (§8.12.3). A picked-up entry of yours in that
 * room is re-used (§8.12.9).
 */
export function placeWell(cores: number, strength: Strength, head: Position): string | null {
  const me = deps.me()
  const aim = useGravityWells.getState().placing
  if (!me) return NOT_YOURS
  if (!aim) return null
  const far = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) > PLACE_NEAR
  if (far(aim.at.x, head.x) || far(aim.at.y, head.y) || far(aim.at.z, head.z)) return TOO_FAR
  if (writing) return BUSY
  // From a Well in hand: that Well's size, the Well taken. On a preview that holds test cores or the Wells' grant
  // (lib/gravityWell/wellGrant.ts) it is a test well, kept on that preview only.
  const item = aim.item
  let paid: WellPay
  let test: boolean
  if (item !== undefined) {
    if (cores !== item || deps.items.held(item) <= 0) return NO_WELL
    paid = { item, n: 1 }
    test = deps.cores.testing() || wellsGranted()
  } else {
    // While you hold a preview's test cores, a well takes those only (held() counts them alone) and is a test well.
    test = deps.cores.testing()
    const p = pool(Math.min(cores, deps.cores.held()))
    if (!p || p.cores !== cores) return NO_CORES
    paid = { cores }
  }
  bump({ placing: null })
  const base = roomBaseOf(aim.at)
  const here = deps.room()
  writing = true
  void (async () => {
    let rk: { key: Uint8Array; lookupId: string }
    try {
      rk = here && inRoom(here.base, base) ? { key: here.key, lookupId: here.lookupId } : await deps.regionKey(aim.at)
    } catch (err) { writing = false; sayHook(failedNow('place', err)); return }
    if (test) {
      writing = false
      await writeTest(rk.lookupId, rk.key, placingFields(aim.at, aim.plane, cores, strength, Math.floor(deps.now() / 1000), 'item' in paid), null, paid, 'place')
      return
    }
    // The relays' copy of your bag first: a picked-up entry it holds is re-used too, not only one this device knows.
    try {
      const relayOwn = await deps.relayWells(rk.key, rk.lookupId)
      if (relayOwn && deps.me() === me) keepRelayWells(me, rk.lookupId, relayOwn, bytesToHex(rk.key))
    } catch { /* not read: this device's copy only */ }
    writing = false
    const was = ownWellsIn(me, rk.lookupId)
    // Only a picked-up entry already written out is re-used. A pick-up still held for its minute (pending) never
    // reached the relays, so another device may still know that well only standing; re-using it would take its line
    // out of the bag, and that device would carry the standing copy back (a bag cannot say which line a re-use
    // retired: §8.12.4 allows no tag for it). It is re-used by the next placing, once its pick-up is out.
    const out = was?.entries.filter((e) => fieldsOf(e)?.out && !was.pending.includes(e.id)).sort((a, b) => a.created_at - b.created_at)[0] ?? null
    await writeOwn(rk.lookupId, rk.key, placingFields(aim.at, aim.plane, cores, strength, Math.floor(deps.now() / 1000), 'item' in paid), out?.id ?? null, paid, 'place', true)
  })()
  return null
}

/** Your well `id` in room `lookupId`, standing: its entry, fields and the room's key. */
function ownWell(lookupId: string, id: string): { entry: NostrEvent; fields: WellFields; key: Uint8Array; test: boolean } | null {
  const me = deps.me()
  if (!me) return null
  // A test well is kept on this preview only (store/wellTest.ts); every other is a well of your bag.
  const test = isTestWell(me, lookupId, id)
  const row = test ? testWellsIn(me, lookupId) : ownWellsIn(me, lookupId)
  const entry = row?.entries.find((e) => e.id === id)
  const f = entry ? fieldsOf(entry) : null
  if (!row || !entry || !f || f.out) return null
  return { entry, fields: f, key: hexToBytes(row.keyHex), test }
}

/** Change your well's strength (§8.12.9: the same C, cores and placed): null when it began, else why not. */
export function setWellStrength(lookupId: string, id: string, strength: Strength): string | null {
  const w = ownWell(lookupId, id)
  if (!w) return NOT_YOURS
  if (writing) return BUSY
  if (w.fields.strength === strength) return null
  if (w.test) { void writeTest(lookupId, w.key, strengthFields(w.fields, strength, Math.floor(deps.now() / 1000)), id, PAYS_NOTHING, 'strength'); return null }
  void writeOwn(lookupId, w.key, strengthFields(w.fields, strength, Math.floor(deps.now() / 1000)), id, PAYS_NOTHING, 'strength')
  return null
}

/**
 * Pick your well up: marked out, kept in the bag, and back in what you hold: the Well it was placed from, or the cores
 * a well placed from cores took (pickUpPay, by its entry's `from`).
 */
export async function pickUpWell(lookupId: string, id: string): Promise<boolean> {
  const w = ownWell(lookupId, id)
  if (!w || writing) return false
  // A test well gives its test cores back (or its Well); a well of your bag (read from this device or the relays) your own.
  if (w.test) return writeTest(lookupId, w.key, pickUpFields(w.fields, Math.floor(deps.now() / 1000)), id, pickUpPay(w.fields), 'pickup')
  return writeOwn(lookupId, w.key, pickUpFields(w.fields, Math.floor(deps.now() / 1000)), id, pickUpPay(w.fields), 'pickup')
}

// ---- the chip's own ----

/** Set an owner's wells aside for this session, or bring them back. */
export function toggleWells(owner: string): void {
  const off = new Set(useGravityWells.getState().off)
  if (off.has(owner)) off.delete(owner)
  else off.add(owner)
  bump({ off })
  apply()
}

/** Mute an owner's wells in this room and its twin, in the private half of your mute list. */
export async function muteWells(owner: string): Promise<string | null> {
  const r = useGravityWells.getState().room
  if (!r) return null
  const res = await useMutes.getState().muteWell(owner, r.lookupId)
  if (!res.ok) return res.reason
  deps.readAgain()
  return null
}

/** Whether `owner`'s wells in room `lookupId` are muted, by the owner or by their wells there. */
export function wellsMuted(owner: string, lookupId: string, muted: { pubkeys: ReadonlySet<string>; wells?: ReadonlySet<string> }): boolean {
  return muted.pubkeys.has(owner) || !!muted.wells?.has(auroraMuteKey(owner, lookupId))
}

/** The wells pulling now (standing, not set aside): what the chip glows for. */
export function wellsActive(s: Pick<WellsState, 'owners' | 'off'>): number {
  let n = 0
  for (const o of s.owners) if (!s.off.has(o.owner)) n += o.wells.length
  return n
}

/** The cores a well place card offers: the block the cores are. */
export const WELL_CORE_BLOCK = CORE_BLOCK

/** For a row: the well's coordinate as the entry writes it. */
export const wellCoord = (w: Pick<Well, 'at' | 'plane'>): string => positionHex(w.at, w.plane)

// ---- the loop ----

let started = false
const unsubs: Array<() => void> = []

/** Keep the room's wells read while the app is open (the Auroras' loop reads the room: store/useAuroras.ts startAuroras). */
export function startGravityWells(): void {
  if (started) return
  started = true
  unsubs.push(onRoomBags(takeRoom))
  unsubs.push(onOwnWells(() => bump({})))
  unsubs.push(onTestWells(() => bump({})))
  unsubs.push(useCyberspace.subscribe((s, p) => {
    if (s.identity.pubkey === p.identity.pubkey) return
    bump({ off: new Set(), placing: null })
    // Back to an identity with changes a switch left unwritten: written at their next chance.
    flushPendingWells(s.identity.pubkey)
  }))
  // A reload or a closed tab left changes unwritten: written at their next chance.
  flushPendingWells()
  if (typeof document !== 'undefined') {
    const page = document
    const onVisibility = (): void => { if (page.visibilityState === 'hidden') writeDueNow() }
    page.addEventListener('visibilitychange', onVisibility)
    unsubs.push(() => page.removeEventListener('visibilitychange', onVisibility))
  }
  if (typeof window !== 'undefined') {
    const win = window
    win.addEventListener('pagehide', writeDueNow)
    unsubs.push(() => win.removeEventListener('pagehide', writeDueNow))
  }
}

/** For tests: everything forgotten. */
export function resetGravityWellsForTest(): void {
  for (const u of unsubs.splice(0)) u()
  started = false
  room = null
  knownBase = null
  writing = false
  firstApply = true
  heldByRoom.clear()
  for (const h of heldWrites.values()) clearTimeout(h.timer)
  heldWrites.clear()
  inFlight.clear()
  paused.clear()
  readSeq = 0
  gate.clear()
  readAs = null
  if (gateTimer !== null) clearTimeout(gateTimer)
  gateTimer = null
  wellField.clear()
  useGravityWells.setState({ room: null, owners: [], off: new Set(), placing: null, cardShown: false, capped: false, version: 0 })
}

/** For tests: the bag writes held for their minute run, when it is up by the store's clock. */
export async function runHeldWritesForTest(): Promise<void> {
  for (const [k, h] of [...heldWrites]) if (h.due <= deps.now()) await runHeld(k)
}

/** For tests: the held writes, by owner and room, with when each is due and how many times it was tried. */
export function heldWritesForTest(): Array<{ owner: string; lookupId: string; due: number; tries: number }> {
  return [...heldWrites.values()].map((h) => ({ owner: h.owner, lookupId: h.lookupId, due: h.due, tries: h.tries }))
}

/** For tests: the gate's waiting changes applied as if their minute were up. */
export function tickWellGateForTest(): void {
  if (!room) return
  gate.tick(deps.now())
  apply()
}

/** For tests: wait until the room's read under way has been applied. */
export async function settleWellsForTest(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}
