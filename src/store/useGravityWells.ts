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
 * YOURS. Placed from held Singularity cores near where you stand (16 gibsons on each axis), pooled into the largest
 * step they reach, the rest kept; their strength changed; picked up. Each a new version of an entry (§8.12.9: a
 * picked-up entry re-used when one is there, never removed, never a deletion), signed, kept on this device
 * (store/wellOwn.ts), and written into your bag of the room (store/useShards.ts writeWells). The cores leave what you
 * hold when the entry is signed and come back when it is picked up. LOCAL publishes nothing.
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
import { useShards } from './useShards'
import { onRoomBags, readRoomAgain, roomNow, type RoomBags } from './useAuroras'
import { regionKeyOffThread } from '../lib/regionKeyOffThread'
import { verifyOnce } from '../lib/verifiedSigs'
import { bytesToHex, hexToBytes, positionHex, type EventTemplate, type NostrEvent } from '../lib/events'
import type { Position } from '../lib/space'
import { auroraMuteKey } from '../lib/muteList'
import { inRoom, roomBaseOf } from '../lib/aurora/auroraEntry'
import { ChangeGate } from '../lib/aurora/auroraSky'
import {
  CORE_BLOCK, MAX_WELLS, WELL_HEIGHT, WELL_KIND, fieldsOf, placementKey, placingFields, pickUpFields, pool, readWellEntry,
  readWellRoom, strengthFields, strengthOf, wellOrder, wellTemplate, type Strength, type Well, type WellFields, type WellMutes,
  type WellReadContext,
} from '../lib/gravityWell/wellRules'
import type { AppliedWell } from '../lib/gravityWell/wellField'
import { goneWith, ownWellRooms, ownWellsIn, setOwnWells, keepRelayWells, onOwnWells, type OwnWells } from './wellOwn'
import { wellField } from './wellHold'

/** One owner's wells in the room, as applied. */
export interface OwnerWells {
  owner: string
  wells: Well[]
}

/** Where the placing card aims: the cell, its plane, and the cores held when it opened. */
export interface WellPlacing { at: Position; plane: Plane }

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
  write: (key: Uint8Array, lookupId: string, place: { at: Position; plane: Plane }) => Promise<{ published: boolean; reason?: string }>
  regionKey: (at: Position) => Promise<{ key: Uint8Array; lookupId: string }>
  room: () => { lookupId: string; key: Uint8Array; base: Position } | null
  readAgain: () => void
  verify: (ev: NostrEvent) => boolean
  mutes: () => { pubkeys: ReadonlySet<string>; wells?: ReadonlySet<string> }
  /** The Singularity cores you hold (store/useTerrain.ts): how many, and taking some out or putting some back. */
  cores: { held: () => number; spend: (n: number) => void; back: (n: number) => void }
}

let coresHook: WellDeps['cores'] = { held: () => 0, spend: () => {}, back: () => {} }
/** The inventory's own hands on the cores (store/useTerrain.ts sets them). */
export function setWellCores(c: WellDeps['cores'] | null): void { coresHook = c ?? { held: () => 0, spend: () => {}, back: () => {} } }

const APP_DEPS: WellDeps = {
  now: () => Date.now(),
  clock: () => performance.now(),
  me: () => useCyberspace.getState().identity.pubkey,
  sign: (t) => useCyberspace.getState().signEvent(t),
  write: (key, lookupId, place) => useShards.getState().writeWells(key, lookupId, place),
  regionKey: (at) => regionKeyOffThread(at, WELL_HEIGHT, MAX_COMPUTE_HEIGHT),
  room: () => roomNow(),
  readAgain: () => readRoomAgain(),
  verify: verifyOnce,
  mutes: () => useMutes.getState().muted,
  cores: { held: () => coresHook.held(), spend: (n) => coresHook.spend(n), back: (n) => coresHook.back(n) },
}
let deps: WellDeps = APP_DEPS
/** For tests: replace what the store reaches (null for the app's own). */
export function setWellDeps(next: Partial<WellDeps> | null): void { deps = next ? { ...APP_DEPS, ...next } : APP_DEPS }

// ---- the room you stand in ----

/**
 * What the gate compares for one owner: the set of their standing wells, as one string (each well's placement and
 * strength), so a bag rewritten for something else is no change. The Aurora's gate (lib/aurora/auroraSky.ts) is the
 * one used: `color` carries the set's print, `c` and `placed` are unused.
 */
interface Shown { color: string; c: string; placed: number; wells: Well[] }
const printOf = (wells: readonly Well[]): string => wells.map((w) => `${placementKey(w)}|${w.strength}`).join(',')
const shownOf = (wells: readonly Well[]): Shown | null => (wells.length === 0 ? null : { color: printOf(wells), c: '', placed: 0, wells: [...wells] })

let room: RoomBags | null = null
const gate = new ChangeGate<Shown>()
let gateTimer: ReturnType<typeof setTimeout> | null = null
let readSeq = 0
/**
 * The wells each room had applied this session, by lookup id: entering a room again, those are there at once (§8.12.6:
 * "a room whose wells the reader already holds"); a well read for the first time eases in over 2 s, as every change.
 */
const heldByRoom = new Map<string, Set<string>>()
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
  gate.clear()
  if (gateTimer !== null) clearTimeout(gateTimer)
  gateTimer = null
  // Out over 2 s: none of them pulls outside its own room anyway (§8.12.5).
  wellField.set([], deps.clock())
  bump({ room: null, owners: [], capped: false, placing: null })
}

/** Your own standing wells in room `lookupId`, read as any other's (§8.12.8), from this device's set. */
function ownStandingIn(me: string, lookupId: string, base: Position): Well[] {
  const own = ownWellsIn(me, lookupId)
  if (!own) return []
  const nowS = Math.floor(deps.now() / 1000)
  const bagAt = own.entries.reduce((t, e) => Math.max(t, e.created_at), 0)
  const ctx: WellReadContext = { bagPubkey: me, bagCreatedAt: bagAt, roomBase: base, nowS, verify: deps.verify }
  return own.entries.map((e) => readWellEntry(e, ctx)).filter((w): w is Well => w !== null && !w.out).sort(wellOrder)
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
    if (own.length > 0 || read.owners.has(me) || ownWellsIn(me, r.lookupId)) read.owners.set(me, own)
  }
  const now = deps.now()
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
      const key = `${placementKey(w)}|${w.strength}`
      pulling.push({ key, at: w.at, plane: w.plane, cores: w.cores, strength: strengthOf(w.strength), instant: firstApply && held.has(key) })
      held.add(key)
    }
  }
  wellField.set(pulling, deps.clock())
  firstApply = false
  bump({ owners, capped })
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

/** Your wells standing now, in every room this device knows, with each room's key. */
export function ownWellsStanding(me: string): Array<{ lookupId: string; row: OwnWells; entry: NostrEvent; fields: WellFields }> {
  return Object.entries(ownWellRooms(me)).flatMap(([lookupId, row]) => row.entries.flatMap((entry) => {
    const f = fieldsOf(entry)
    return f && !f.out ? [{ lookupId, row, entry, fields: f }] : []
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

/** A room's bag write held back for its minute: written when it is up, with your wells as they stand then. */
interface HeldWrite { owner: string; key: Uint8Array; place: { at: Position; plane: Plane }; due: number; timer: ReturnType<typeof setTimeout> }
const heldWrites = new Map<string, HeldWrite>()

/**
 * Your wells in room `lookupId` with `next` written: signed, put in place of `replace` (an entry id) or added, kept
 * here and shown at once. `cores`: how many cores leave what you hold when it is signed (a placing), or come back (a
 * pick-up, negative). `reuse`: `replace` is a picked-up entry re-used for a new placement (§8.12.9).
 *
 * The bag is written at once when this room's was last written a minute ago or more; else the write waits for the
 * minute, and every change meanwhile goes in that one write, as they stand then (§8.12.6). A write at once that fails
 * puts everything back as it was; one that waited keeps what you did here, to go with the next write.
 */
async function writeOwn(lookupId: string, key: Uint8Array, next: WellFields & { createdAt: number; out?: boolean }, replace: string | null, cores: number, reuse = false): Promise<boolean> {
  const me = deps.me()
  const prev = ownWellsIn(me, lookupId)
  writing = true
  try {
    let entry: NostrEvent
    try { entry = await deps.sign(wellTemplate(next)) } catch { sayHook('Your signer did not sign it.'); return false }
    if (entry.pubkey !== me || deps.me() !== me) return false
    const entries = prev ? prev.entries.filter((e) => e.id !== replace) : []
    entries.push(entry)
    const gone = reuse && replace ? goneWith(prev?.gone ?? [], replace) : prev?.gone ?? []
    setOwnWells(me, lookupId, { entries, keyHex: bytesToHex(key), published: prev?.published ?? false, writtenAt: prev?.writtenAt ?? 0, gone })
    if (cores > 0) deps.cores.spend(cores)
    else if (cores < 0) deps.cores.back(-cores)
    if (room?.lookupId === lookupId) deps.readAgain()
    const place = { at: next.at, plane: next.plane }
    const due = (prev?.writtenAt ?? 0) + WRITE_GAP_MS
    if (heldWrites.has(lookupId) || deps.now() < due) { holdWrite(me, lookupId, key, place, due); return true }
    try {
      await writeBag(me, lookupId, key, place)
      return true
    } catch (err) {
      setOwnWells(me, lookupId, prev)
      if (cores > 0) deps.cores.back(cores)
      else if (cores < 0) deps.cores.spend(-cores)
      if (room?.lookupId === lookupId) deps.readAgain()
      sayHook(err instanceof Error ? err.message : 'It could not be placed.')
      return false
    }
  } finally {
    writing = false
  }
}

/** Write `owner`'s bag of room `lookupId` with their wells as they stand (useShards writeWells), the time noted. */
async function writeBag(owner: string, lookupId: string, key: Uint8Array, place: { at: Position; plane: Plane }): Promise<void> {
  const row = ownWellsIn(owner, lookupId)
  if (row) setOwnWells(owner, lookupId, { ...row, writtenAt: deps.now() })
  const r = await deps.write(key, lookupId, place)
  const now = ownWellsIn(owner, lookupId)
  if (r.published && now) setOwnWells(owner, lookupId, { ...now, published: true })
  else if (!r.published && r.reason) sayHook(r.reason)
}

/** Hold room `lookupId`'s write until `due` (the minute since its last): one write then, whatever changed meanwhile. */
function holdWrite(owner: string, lookupId: string, key: Uint8Array, place: { at: Position; plane: Plane }, due: number): void {
  const had = heldWrites.get(lookupId)
  if (had) { had.key = key; had.place = place; return }
  const at = Math.max(due, deps.now())
  const timer = setTimeout(() => { void runHeld(lookupId) }, Math.max(0, at - deps.now()))
  heldWrites.set(lookupId, { owner, key, place, due: at, timer })
}

/** A held write, its minute up: written with your wells as they stand now. Kept as it is here if it fails. */
async function runHeld(lookupId: string): Promise<void> {
  const h = heldWrites.get(lookupId)
  if (!h) return
  heldWrites.delete(lookupId)
  clearTimeout(h.timer)
  // Another identity since: its own wells are not these.
  if (deps.me() !== h.owner || !ownWellsIn(h.owner, lookupId)) return
  try { await writeBag(h.owner, lookupId, h.key, h.place) } catch (err) { sayHook(err instanceof Error ? err.message : 'It could not be placed.') }
}

/** Open the placing card at the cell `at` (in `plane`), from PLACE with cores in hand: null when it opened, else why not. */
export function beginWellPlacing(at: Position, plane: Plane, head: Position): string | null {
  if (!deps.me()) return NOT_YOURS
  const far = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) > PLACE_NEAR
  if (far(at.x, head.x) || far(at.y, head.y) || far(at.z, head.z)) return TOO_FAR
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
  const p = pool(Math.min(cores, deps.cores.held()))
  if (!p || p.cores !== cores) return NO_CORES
  bump({ placing: null })
  const base = roomBaseOf(aim.at)
  const here = deps.room()
  writing = true
  void (async () => {
    let rk: { key: Uint8Array; lookupId: string }
    try {
      rk = here && inRoom(here.base, base) ? { key: here.key, lookupId: here.lookupId } : await deps.regionKey(aim.at)
    } catch { writing = false; sayHook('It could not be placed.'); return }
    writing = false
    const was = ownWellsIn(me, rk.lookupId)
    const out = was?.entries.filter((e) => fieldsOf(e)?.out).sort((a, b) => a.created_at - b.created_at)[0] ?? null
    await writeOwn(rk.lookupId, rk.key, placingFields(aim.at, aim.plane, cores, strength, Math.floor(deps.now() / 1000)), out?.id ?? null, cores, true)
  })()
  return null
}

/** Your well `id` in room `lookupId`, standing: its entry, fields and the room's key. */
function ownWell(lookupId: string, id: string): { entry: NostrEvent; fields: WellFields; key: Uint8Array } | null {
  const me = deps.me()
  const row = me ? ownWellsIn(me, lookupId) : null
  const entry = row?.entries.find((e) => e.id === id)
  const f = entry ? fieldsOf(entry) : null
  if (!row || !entry || !f || f.out) return null
  return { entry, fields: f, key: hexToBytes(row.keyHex) }
}

/** Change your well's strength (§8.12.9: the same C, cores and placed): null when it began, else why not. */
export function setWellStrength(lookupId: string, id: string, strength: Strength): string | null {
  const w = ownWell(lookupId, id)
  if (!w) return NOT_YOURS
  if (writing) return BUSY
  if (w.fields.strength === strength) return null
  void writeOwn(lookupId, w.key, strengthFields(w.fields, strength, Math.floor(deps.now() / 1000)), id, 0)
  return null
}

/** Pick your well up: marked out, kept in the bag, its cores back in what you hold. */
export async function pickUpWell(lookupId: string, id: string): Promise<boolean> {
  const w = ownWell(lookupId, id)
  if (!w || writing) return false
  return writeOwn(lookupId, w.key, pickUpFields(w.fields, Math.floor(deps.now() / 1000)), id, -w.fields.cores)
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
  unsubs.push(useCyberspace.subscribe((s, p) => { if (s.identity.pubkey !== p.identity.pubkey) bump({ off: new Set(), placing: null }) }))
}

/** For tests: everything forgotten. */
export function resetGravityWellsForTest(): void {
  for (const u of unsubs.splice(0)) u()
  started = false
  room = null
  writing = false
  firstApply = true
  heldByRoom.clear()
  for (const h of heldWrites.values()) clearTimeout(h.timer)
  heldWrites.clear()
  readSeq = 0
  gate.clear()
  if (gateTimer !== null) clearTimeout(gateTimer)
  gateTimer = null
  wellField.clear()
  useGravityWells.setState({ room: null, owners: [], off: new Set(), placing: null, cardShown: false, capped: false, version: 0 })
}

/** For tests: the bag writes held for their minute run, when it is up by the store's clock. */
export async function runHeldWritesForTest(): Promise<void> {
  for (const [lookupId, h] of [...heldWrites]) if (h.due <= deps.now()) await runHeld(lookupId)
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
