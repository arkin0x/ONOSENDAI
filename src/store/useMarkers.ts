/**
 * useMarkers.ts - Region Markers in play (DECK-0010 §8.19, draft; the owner's rulings of 2026-12-28). The rules are pure
 * (lib/marker/markerEntry.ts, lib/marker/markerWalls.ts); this is where they meet the room's bags, the signer, the bag
 * code and the screen. Nothing here runs while the Marker is off (lib/marker/markerFlag.ts).
 *
 * THE ROOM YOU STAND IN. Read with the Auroras' read (store/useAuroras.ts onRoomBags): the same bags, opened once, as
 * the gravity wells read them. Your own bag first, then everyone else's newest bag oldest first, muted owners left out
 * before they count, at most 64 Marker entries checked (§8.19.8).
 *
 * WHAT YOU SEE. One Marker per owner (§8.19.7), a change of another's held to one a minute (ChangeGate; yours at once),
 * then yours if you have one standing, else the first placed not muted and not set aside: `seen`, which the chip
 * (hud/MarkerChip.tsx) and the walls (scene/MarkerWall.tsx) show. Set aside is for this visit: leaving the room
 * forgets it.
 *
 * THE ROOMS NEXT DOOR. Within 64 gibsons of a face of your room, the room across it is worked out in the background
 * (its key off the main thread, its bags read once), so its wall can say NOW ENTERING with its name. No key yet, no
 * name (§8.19.9).
 *
 * YOURS. Placed from the hotbar within 16 gibsons of where you stand, with a title and perhaps a description (the
 * placing card, hud/MarkerPlaceCard.tsx); edited from the sheet while you stand in its room (one change a minute);
 * picked up. Each a new version of your one entry for that room, signed, kept on this device (store/markerOwn.ts),
 * written into your bag of the room (store/useShards.ts writeMarker), and synced to your other devices
 * (store/markerSync.ts). LOCAL publishes nothing. Never a deletion.
 *
 * MUTES. An owner muted (a BLOCK, `p`) or their Marker in this room muted (["marker", owner, lookup id], private) is
 * left out before anything is counted or ordered (§8.19.8).
 *
 * EVERY TIER (DECK-0010 §8.19.1, §8.19.12; owner's rulings of 2026-12-31). The Grid above is read with the Auroras'
 * room. The other sealed tiers (Chunk, Quarter, Strata) are read here, their rooms' keys off the main thread and their
 * bags in one query, once you have settled in a chunk. The public tiers (Lattice, Nexus, Sector) are read by their
 * name lookups (store/markerNames.ts), and their signs stand in the Grid's bags, drawn only when the owner's record
 * passes. Every tier's conflict is the Stack's: yours, your follows', everyone else's; the earliest; the lower pubkey.
 * `here` is what you see at each tier where you stand (the chip shows the smallest named, the sheet all of them, the
 * walls the largest crossed), `drawn` every Marker model near you.
 *
 * SIZES. Each size of Marker names its own tier or a smaller one (lib/marker/markerItems.ts). Placing takes the
 * smallest free size that can; your row keeps which (store/markerOwn.ts item), and picking it up gives that one back.
 * A public tier's placing runs its residue proof in the background with its progress in `proof`, then signs the record
 * and the sign; a relay that refuses the record's kind leaves it kept on this device and sent again later.
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import { MAX_COMPUTE_HEIGHT, useCyberspace } from './useCyberspace'
import { useMutes } from './useMutes'
import { useShards } from './useShards'
import { useGame } from './useGame'
import { onRoomBags, openRoomBag, readRoomAgain, roomHead, roomNow, type RoomBags } from './useAuroras'
import { regionKeyOffThread } from '../lib/regionKeyOffThread'
import { readPages } from '../lib/loot'
import { HIDDEN_KIND } from '../lib/hidden'
import { verifyOnce } from '../lib/verifiedSigs'
import { bytesToHex, hexToBytes, positionHex, type EventTemplate, type NostrEvent } from '../lib/events'
import type { Position } from '../lib/space'
import { auroraMuteKey } from '../lib/muteList'
import { ChangeGate, CHANGE_GAP_MS } from '../lib/aurora/auroraSky'
import { tourBuildsNothing, TOUR_BUILDS_NOTHING } from './tourBuilds'
import {
  MARKER_HEIGHT, MARKER_KIND, editFields, inRoom, markerFieldsOf, markerMutedHere, markerSeen, markerTemplate, newerEntry, pickUpFields,
  placingFields, readMarkerEntry, readMarkerRoom, roomBaseOf, tidyText, type Marker, type MarkerFields, type MarkerMutes,
  type MarkerReadContext,
} from '../lib/marker/markerEntry'
import { crossedIn, nextKey, roomKey, tierNeighboursToRead, tierRoomKey } from '../lib/marker/markerWalls'
import { markerOn } from '../lib/marker/markerFlag'
import { keepOwnMarker, lookupOfKey, onOwnMarkers, ownMarkerIn, ownMarkerKey, ownMarkers, setOwnMarker, type OwnMarker } from './markerOwn'
import { MARKER_TIERS, isPublicTier, tierName, type PublicTier } from '../lib/marker/markerTiers'
import { inRoomAt, roomBaseAt } from '../lib/marker/markerEntry'
import { markerFreeBySize, markersStandingBySize, rowItem, sizeForTier } from '../lib/marker/markerItems'
import type { Inventory } from '../lib/terrain/terrainDb'
import { baseOf, checkNameRecord, nameLookup, nameRecordTemplate, ownerRecordFor, regionBaseHex, signDrawn, nameMutesFrom, type NameFilter } from '../lib/marker/nameRecord'
import { estimateNameProofSeconds, type NameClaim, type NameProofClaim, type NameProofTags, type NameVerdict } from '../lib/marker/nameProof'
import { NameProofCancelled, proveNameOffThread, verifyNameOffThread } from '../lib/marker/nameProofOffThread'
import { checkNames, onMarkerNames, readNamesAgain, resetMarkerNamesForTest, setNameDeps, trustProof, useMarkerNames, verdictNow, verifyLater } from './markerNames'
import { followsKnown } from './terrainShare'
import { publish, queryChecked, type PublishResult } from '../lib/relay'
import type { TierChoice } from '../hud/MarkerTierPicker'

/** A Marker standing in the room, as applied (one change a minute), with its coordinate as the entry writes it. */
export interface RoomMarker extends Marker {
  c: string
}

/** Where the placing card aims, and the tier it names (the picker's; the Grid to begin with). */
export interface MarkerPlacing { at: Position; plane: Plane; tier: number }

/** What you see at one tier where you stand: the name (null for none), whose, and how many more stand behind it. */
export interface TierHere {
  tier: number
  /** The base of the region of this tier you stand in. */
  base: Position
  title: string | null
  description: string
  owner: string | null
  placed: number
  /** Others standing behind the one seen, in the Stack (the chip's stack mark). */
  others: number
}

/** A public tier's placing under way: its proof's progress, then its sending. */
export interface MarkerProof {
  /** The row it writes (store/markerOwn.ts ownMarkerKey). */
  key: string
  tier: number
  title: string
  /** 0 to 1. */
  fraction: number
  state: 'proving' | 'sending' | 'failed'
  words?: string
}

interface MarkersState {
  room: { lookupId: string; base: Position } | null
  /** Every standing Marker of the room and its twin, one per owner, as applied; muted ones included (readers filter). */
  standing: RoomMarker[]
  /** Owners set aside for this visit (the sheet's switch): forgotten when you leave the room. */
  off: ReadonlySet<string>
  /** The Marker you see here, or null. */
  seen: RoomMarker | null
  /** The rooms next door you see a name in, by room key (lib/marker/markerWalls.ts roomKey); absent while not known. */
  next: Readonly<Record<string, string | null>>
  /** The placing card's aim, or null when it is shut. */
  placing: MarkerPlacing | null
  /** What you see at each tier where you stand, by tier; a tier not read yet is absent. */
  here: Readonly<Record<number, TierHere>>
  /** Every Marker near enough to draw, every tier, mutes and set-asides left out (yours always in). */
  drawn: RoomMarker[]
  /** A public tier's placing under way, or null. */
  proof: MarkerProof | null
  /** Whether the Marker's sheet is open. */
  sheet: boolean
  /** Bumped once per crossing into a named room: the chip's one glow. */
  crossed: number
  /** Bumped on every change, your own entries' included. */
  version: number
}

const EMPTY: Omit<MarkersState, 'crossed' | 'version'> = { room: null, standing: [], off: new Set(), seen: null, next: {}, placing: null, sheet: false, here: {}, drawn: [], proof: null }
export const useMarkers = create<MarkersState>(() => ({ ...EMPTY, crossed: 0, version: 0 }))

/** How near where you stand a Marker is placed, gibsons on each axis (§8.19.3: ONOSENDAI's 16). */
export const PLACE_NEAR = 16n

export const TOO_FAR = 'Place it near you.'
export const NONE_LEFT = 'Every Region Marker you hold is placed. Pick one up first.'
export const NOT_YOURS = 'That Region Marker is not yours.'
export const BUSY = 'One moment.'
export const NOT_HERE = 'Not inside a game.'
export const BAD_TEXT = 'A title of 1 to 32 characters on one line, and up to 280 for the description.'
/** A Nexus or a Sector proof in a browser (lib/marker/nameProof.ts estimateNameProofSeconds). */
export const DESKTOP_ONLY = 'This proof needs a desktop prover. Nothing was spent.'
/** A relay refused a public tier's record (DECK-0010 §8.19.12.9: cyberspace-relay takes kind 33346 once #58 is out). */
export function refusedWords(tier: number): string {
  return `Saved on this device. The relay does not take ${tierName(tier)} names yet.`
}
export const UNSENT = 'Saved on this device. It goes to the relays when one answers.'
/** One change a minute (§8.19.6): the words with the seconds left. */
export function nextChangeWords(msLeft: number): string {
  return `One change a minute. The next in ${Math.max(1, Math.ceil(msLeft / 1000))} s.`
}

let sayHook: (words: string) => void = () => {}
/** Where a few words go (store/useTerrain.ts sets its own line). */
export function setMarkerSay(fn: ((words: string) => void) | null): void { sayHook = fn ?? (() => {}) }

// ---- what the store reaches, replaceable in tests ----

export interface MarkerDeps {
  now: () => number
  me: () => string
  head: () => Position
  sign: (t: EventTemplate) => Promise<NostrEvent>
  write: (entry: NostrEvent, key: Uint8Array, lookupId: string, place: { at: Position; plane: Plane }, height?: number) => Promise<{ published: boolean; reason?: string }>
  regionKey: (at: Position) => Promise<{ key: Uint8Array; lookupId: string }>
  room: () => { lookupId: string; key: Uint8Array; base: Position } | null
  readAgain: () => void
  /** Every bag of a room next door, read until `alive` says it is no longer wanted. */
  /** A room's bags; `complete` false when the read stopped short (relay trouble, or the room left). */
  readBags: (lookupId: string, alive: () => boolean) => Promise<{ events: NostrEvent[]; complete: boolean }>
  openBag: (bag: NostrEvent, key: Uint8Array) => Promise<unknown[]>
  verify: (ev: NostrEvent) => boolean
  mutes: () => { pubkeys: ReadonlySet<string>; markers?: ReadonlySet<string> }
  inGame: () => boolean
  /** Whether the tiers other than the Grid are read (the app: yes; the Grid's own tests: no). */
  tiersOn: () => boolean
  /** A room's key at any sealed tier's height. */
  regionKeyAt: (at: Position, height: number) => Promise<{ key: Uint8Array; lookupId: string }>
  /** The bags of several rooms at once, each author's newest of each. */
  readBagsOf: (lookupIds: readonly string[], alive: () => boolean) => Promise<{ events: NostrEvent[]; complete: boolean }>
  follows: () => ReadonlySet<string>
  /** The public tiers: relay reads of name records, a record sent, a proof made and a proof checked. */
  queryNames: (f: NameFilter) => Promise<readonly NostrEvent[]>
  publish: (ev: NostrEvent) => Promise<PublishResult>
  proveName: (claim: NameClaim, o: { onProgress?: (f: number) => void; signal?: AbortSignal }) => Promise<NameProofTags>
  verifyName: (claim: NameClaim & NameProofClaim) => Promise<NameVerdict>
}

const APP_DEPS: MarkerDeps = {
  now: () => Date.now(),
  me: () => useCyberspace.getState().identity.pubkey,
  head: () => roomHead(),
  sign: (t) => useCyberspace.getState().signEvent(t),
  write: (entry, key, lookupId, place, height) => useShards.getState().writeMarker(entry, key, lookupId, place, height),
  regionKey: (at) => regionKeyOffThread(at, MARKER_HEIGHT, MAX_COMPUTE_HEIGHT),
  room: () => roomNow(),
  readAgain: () => readRoomAgain(),
  readBags: async (lookupId, alive) => { const r = await readPages(queryChecked, { kinds: [HIDDEN_KIND], '#d': [lookupId] }, 500, 40, { oneEach: (e) => e.pubkey, alive }); return { events: r.events, complete: r.complete } },
  openBag: openRoomBag,
  verify: verifyOnce,
  mutes: () => useMutes.getState().muted,
  inGame: () => !!useGame.getState().session,
  tiersOn: () => true,
  regionKeyAt: (at, height) => (height === MARKER_HEIGHT ? deps.regionKey(at) : regionKeyOffThread(at, height, MAX_COMPUTE_HEIGHT)),
  readBagsOf: async (lookupIds, alive) => {
    // LOCAL reads no relay: your own entries come from this device (store/markerOwn.ts).
    if (!useCyberspace.getState().live) return { events: [], complete: true }
    const r = await readPages(queryChecked, { kinds: [HIDDEN_KIND], '#d': [...lookupIds] }, 500, 40, { oneEach: (e) => `${e.pubkey}:${dTag(e)}`, alive })
    return { events: r.events, complete: r.complete }
  },
  follows: () => followsKnown(deps.me()),
  queryNames: async (f) => (useCyberspace.getState().live ? (await queryChecked(f as Parameters<typeof queryChecked>[0])).events : []),
  // LOCAL sends nothing: the record is kept on this device, as a refused one is.
  publish: async (ev) => (useCyberspace.getState().live ? publish(ev) : { ok: false, reason: 'LOCAL' }),
  proveName: (claim, o) => proveNameOffThread(claim, o),
  verifyName: (claim) => verifyNameOffThread(claim),
}
const dTag = (e: NostrEvent): string => e.tags.find((t) => t[0] === 'd')?.[1] ?? ''
let deps: MarkerDeps = APP_DEPS
/** For tests: replace what the store reaches (null for the app's own). */
export function setMarkerDeps(next: Partial<MarkerDeps> | null): void { deps = next ? { ...APP_DEPS, ...next } : APP_DEPS }

function bump(patch: Partial<MarkersState>): void {
  useMarkers.setState((s) => ({ ...patch, version: s.version + 1 }))
}

/** The mutes that bear on room `lookupId`. */
export function markerMutesIn(lookupId: string): MarkerMutes {
  const m = deps.mutes()
  const markers = new Set<string>()
  for (const k of m.markers ?? []) {
    const [owner, lookup] = k.split(':')
    if (lookup === lookupId) markers.add(owner)
  }
  return { owners: m.pubkeys, markers }
}

/** Whether `owner`'s Marker in room `lookupId` is muted, by the owner or by the Marker. */
export function markerMuted(owner: string, lookupId: string, muted: { pubkeys: ReadonlySet<string>; markers?: ReadonlySet<string> }): boolean {
  return muted.pubkeys.has(owner) || !!muted.markers?.has(auroraMuteKey(owner, lookupId))
}

// ---- the room you stand in ----

/**
 * What the gate compares for one owner: the Marker's text, where it stands and when it was placed. The Aurora's gate
 * is the one used: `color` carries the text.
 */
interface Shown extends RoomMarker { color: string }
const shownOf = (m: Marker | null): Shown | null => (m ? { ...m, c: positionHex(m.at, m.plane), color: `${m.title}\u0000${m.description}` } : null)

let room: RoomBags | null = null
const gate = new ChangeGate<Shown>()
let gateTimer: ReturnType<typeof setTimeout> | null = null
let readSeq = 0
let readAs: string | null = null
const crossing = crossedIn()

/** A room read (or left: null), from store/useAuroras.ts. */
export function takeMarkerRoom(r: RoomBags | null): void {
  if (!r) {
    if (room) leave()
    return
  }
  if (!room || room.lookupId !== r.lookupId) {
    leave()
    bump({ room: { lookupId: r.lookupId, base: r.base }, standing: [], seen: null, off: new Set() })
  }
  room = r
  void readMarkers(r)
}

function leave(): void {
  room = null
  gate.clear()
  if (gateTimer !== null) clearTimeout(gateTimer)
  gateTimer = null
  gridSigns = []
  // The visit is over: what was set aside is forgotten (§8.19.8).
  useMarkers.setState({ room: null, standing: [], seen: null, off: new Set(), placing: null, sheet: false })
  crossing.see(null, false)
  refresh()
}

const entryTierOf = (e: NostrEvent): number => Number(e.tags.find((t) => t[0] === 'tier')?.[1] ?? MARKER_HEIGHT)

/**
 * Your newest entry of a tier in a bag: this device's, or a relay's when it is newer (another device of yours changed
 * it). `rowKey` is where the row is kept (store/markerOwn.ts ownMarkerKey).
 */
function newestOwn(me: string, rowKey: string, keyHex: string, relayEntries: readonly unknown[], tier: number = MARKER_HEIGHT): OwnMarker | null {
  const local = ownMarkerIn(me, rowKey)
  const mine = relayEntries.filter((e): e is NostrEvent => !!e && typeof e === 'object' && !Array.isArray(e) && (e as NostrEvent).kind === MARKER_KIND && (e as NostrEvent).pubkey === me && entryTierOf(e as NostrEvent) === tier)
  const relay = mine.reduce<NostrEvent | null>((a, b) => (!a || newerEntry(a, b) ? b : a), null)
  if (relay && (!local || (relay.id !== local.entry.id && newerEntry(local.entry, relay)))) {
    const row: OwnMarker = { entry: relay, keyHex, published: true, changedAt: local?.changedAt ?? 0 }
    keepOwnMarker(me, rowKey, row)
    return ownMarkerIn(me, rowKey) ?? row
  }
  return local
}

/**
 * One room's Markers of one tier read: by owner, each one's standing Marker (yours from the newest of this device's
 * and the relays'). `tier` is the room's own for a sealed tier, or a public tier for the signs in a Grid's bags.
 */
async function readOneRoom(r: Pick<RoomBags, 'lookupId' | 'key' | 'base' | 'bags' | 'open'>, me: string, tier: number = MARKER_HEIGHT): Promise<Map<string, Marker | null>> {
  const nowS = Math.floor(deps.now() / 1000)
  const mutes = markerMutesIn(r.lookupId)
  const roomHeight = isPublicTier(tier) ? MARKER_HEIGHT : tier
  const follows = deps.tiersOn() ? deps.follows() : new Set<string>()
  const ctx = (bag: Pick<NostrEvent, 'pubkey' | 'created_at'>): MarkerReadContext => ({ bagPubkey: bag.pubkey, bagCreatedAt: bag.created_at, roomBase: r.base, roomHeight, nowS, verify: deps.verify })
  const read = await readMarkerRoom(r.bags, { me, mutes, open: r.open, read: (e, bag) => readMarkerEntry(e, ctx(bag)), tier, follows })
  if (me) {
    const relayBag = r.bags.find((b) => b.pubkey === me)
    const own = newestOwn(me, ownMarkerKey(r.lookupId, tier), bytesToHex(r.key), relayBag ? await r.open(relayBag) : [], tier)
    if (own) {
      const m = readMarkerEntry(own.entry, ctx({ pubkey: me, created_at: Math.max(own.entry.created_at, relayBag?.created_at ?? 0) }))
      read.owners.set(me, m && !m.out ? m : null)
    }
  }
  return read.owners
}

/** The signs of the public tiers standing in the Grid you are in, as read (drawn only once their records pass). */
let gridSigns: Marker[] = []

/** The room's Markers read again, through the gate, into the store. */
async function readMarkers(r: RoomBags): Promise<void> {
  const seq = ++readSeq
  const me = deps.me()
  const owners = await readOneRoom(r, me)
  const signs: Marker[] = []
  if (deps.tiersOn()) {
    for (const t of PUBLIC_SIGN_TIERS) {
      const by = await readOneRoom(r, me, t)
      for (const m of by.values()) if (m) signs.push(m)
    }
  }
  if (room !== r || seq !== readSeq || !r.alive()) return
  gridSigns = signs
  const now = deps.now()
  if (readAs && readAs !== me) gate.forget(readAs)
  readAs = me
  for (const [owner, m] of owners) {
    if (owner === me) gate.set(owner, shownOf(m), now)
    else gate.offer(owner, shownOf(m), now)
  }
  const mutes = markerMutesIn(r.lookupId)
  for (const owner of gate.owners()) {
    if (owners.has(owner)) continue
    if (owner !== me && markerMutedHere(owner, mutes)) gate.forget(owner)
    else if (owner === me) gate.set(owner, null, now)
    else gate.offer(owner, null, now)
  }
  apply()
}

/** What the gate has applied, into the store; the next waiting change timed. */
function apply(): void {
  const r = room
  if (!r) return
  const standing: RoomMarker[] = gate.all().flatMap(([, s]) => (s ? [s] : []))
  const seen = markerSeen(standing, deps.me(), markerMutesIn(r.lookupId), useMarkers.getState().off, deps.tiersOn() ? deps.follows() : new Set())
  const crossed = crossing.see(r.lookupId, !!seen)
  useMarkers.setState({ standing, seen, ...(crossed ? { crossed: useMarkers.getState().crossed + 1 } : {}) })
  refresh()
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

// ---- the rooms next door ----

/** A room next door as read: `sure` only when the read was whole, so its names (or its having none) hold for NEXT_FRESH_MS. */
interface NextRoom { tier: number; lookupId: string; key: Uint8Array; base: Position; markers: Map<string, Marker | null>; at: number; sure: boolean }
/** The rooms next door worked out this session, by room key. */
const nextRooms = new Map<string, NextRoom>()
/** Room keys being worked out now. */
const nextWorking = new Set<string>()
/** A room next door read longer ago than this is read again when you come near it. */
const NEXT_FRESH_MS = 3 * 60_000
/** Rooms next door whose key or read failed, or came back short: how many times running, and when last. */
const nextTrouble = new Map<string, { tries: number; at: number }>()
/** The wait before such a room is tried again: 5 s, doubling each time, never over 2 minutes. */
export const nextRetryMs = (tries: number): number => Math.min(120_000, 5_000 * 2 ** Math.max(0, tries - 1))
function troubleAt(k: string): void {
  nextTrouble.set(k, { tries: (nextTrouble.get(k)?.tries ?? 0) + 1, at: deps.now() })
}

/** The name you see in a room next door, from its read: your own first, then the first in the Stack not muted. */
function nextName(n: NextRoom): string | null {
  const standing = [...n.markers.values()].filter((m): m is Marker => !!m)
  return markerSeen(standing, deps.me(), markerMutesIn(n.lookupId), new Set(), deps.tiersOn() ? deps.follows() : new Set())?.title ?? null
}

// ---- every tier where you stand ----

/** The sealed tiers read here, beside the Grid's room (which the Auroras' read brings). */
export const SEALED_READ: readonly number[] = [5, 8, 16]
/** The sealed tiers whose rooms next door are worked out. */
const SEALED_READ_NEXT: readonly number[] = [5, 8, 12, 16]
/** The public tiers whose signs stand in a Grid's bags. */
const PUBLIC_SIGN_TIERS: readonly PublicTier[] = [20, 24, 30]
/** How long you stay in a chunk before its rooms are read: walking through one reads nothing. */
export const SETTLE_MS = 600
/** A sealed room read longer ago than this is read again while you stay. */
const HERE_FRESH_MS = 90_000

/** A sealed room you stand in, as read. */
interface HereRoom { tier: number; lookupId: string; key: Uint8Array; base: Position; markers: Map<string, Marker | null>; at: number }
const hereRooms = new Map<number, HereRoom>()
let hereWorking = false
let hereDirty = false
let hereTrouble: { tries: number; at: number } | null = null
let settle: { key: string; at: number } | null = null

/** Read the sealed rooms you stand in that are not read yet, or are stale: their keys, then all their bags in one query. */
export async function checkHereRooms(): Promise<void> {
  if (!markerOn() || !deps.tiersOn() || hereWorking) return
  const head = deps.head()
  const now = deps.now()
  const chunk = roomKey(roomBaseAt(head, 5))
  if (!settle || settle.key !== chunk) { settle = { key: chunk, at: now }; if (SETTLE_MS > 0) return }
  if (now - settle.at < SETTLE_MS) return
  if (hereTrouble && now - hereTrouble.at < nextRetryMs(hereTrouble.tries)) return
  const again = hereDirty
  const wanted = SEALED_READ.filter((t) => {
    const had = hereRooms.get(t)
    return again || !had || !inRoomAt(head, had.base, t) || now - had.at > HERE_FRESH_MS
  })
  if (wanted.length === 0) return
  hereDirty = false
  hereWorking = true
  try {
    const me = deps.me()
    const rooms = await Promise.all(wanted.map(async (t) => {
      const base = roomBaseAt(head, t)
      return { t, base, ...(await deps.regionKeyAt(base, t)) }
    }))
    const stillHere = (): boolean => roomKey(roomBaseAt(deps.head(), 5)) === chunk
    const { events } = await deps.readBagsOf(rooms.map((r) => r.lookupId), stillHere)
    for (const r of rooms) {
      const by = new Map<string, NostrEvent>()
      for (const e of events) {
        if (dTag(e) !== r.lookupId) continue
        const had = by.get(e.pubkey)
        if (!had || e.created_at > had.created_at || (e.created_at === had.created_at && e.id < had.id)) by.set(e.pubkey, e)
      }
      const opened = new Map<string, readonly unknown[]>()
      const open = async (bag: NostrEvent): Promise<readonly unknown[]> => {
        const was = opened.get(bag.id)
        if (was) return was
        const entries = await deps.openBag(bag, r.key).catch(() => [] as unknown[])
        opened.set(bag.id, entries)
        return entries
      }
      const markers = await readOneRoom({ lookupId: r.lookupId, key: r.key, base: r.base, bags: [...by.values()], open }, me, r.t)
      hereRooms.set(r.t, { tier: r.t, lookupId: r.lookupId, key: r.key, base: r.base, markers, at: deps.now() })
    }
    hereTrouble = null
  } catch {
    hereTrouble = { tries: (hereTrouble?.tries ?? 0) + 1, at: deps.now() }
  } finally {
    hereWorking = false
  }
  refresh()
}

/** The public tiers' names where you stand and across near faces, read again where stale (store/markerNames.ts). */
function checkPublicNames(): void {
  if (!markerOn() || !deps.tiersOn()) return
  void checkNames(deps.head())
}

/** What one tier's read comes to where you stand. */
function hereOf(tier: number, base: Position, standing: readonly Marker[], lookupId: string, off: ReadonlySet<string>, me: string, follows: ReadonlySet<string>): { view: TierHere; shown: Marker[] } {
  const mutes = markerMutesIn(lookupId)
  const seen = markerSeen(standing, me, mutes, off, follows)
  const shown = standing.filter((m) => m.owner === me || (!off.has(m.owner) && !markerMutedHere(m.owner, mutes)))
  return {
    view: { tier, base, title: seen?.title ?? null, description: seen?.description ?? '', owner: seen?.owner ?? null, placed: seen?.placed ?? 0, others: seen ? shown.filter((m) => m.owner !== seen.owner).length : 0 },
    shown,
  }
}

/** Every tier's view where you stand, the Markers to draw, and the names next door, into the store at once. */
function refresh(): void {
  const s = useMarkers.getState()
  const me = deps.me()
  const head = deps.head()
  const off = s.off
  const tiersOn = deps.tiersOn()
  const follows = tiersOn ? deps.follows() : new Set<string>()
  const nowS = Math.floor(deps.now() / 1000)
  const here: Record<number, TierHere> = {}
  const drawn: RoomMarker[] = []
  const withC = (m: Marker): RoomMarker => ({ ...m, c: positionHex(m.at, m.plane) })
  // The Grid: the gate's standing, as the room's read applied it.
  if (s.room) {
    const g = hereOf(MARKER_HEIGHT, s.room.base, s.standing, s.room.lookupId, off, me, follows)
    here[MARKER_HEIGHT] = { ...g.view, title: s.seen?.title ?? null, description: s.seen?.description ?? '', owner: s.seen?.owner ?? null, placed: s.seen?.placed ?? 0 }
    drawn.push(...g.shown.map((m) => withC(m)))
  }
  if (tiersOn) {
    for (const t of SEALED_READ) {
      const r = hereRooms.get(t)
      if (!r || !inRoomAt(head, r.base, t)) continue
      const standing = [...r.markers.values()].filter((m): m is Marker => !!m)
      const h = hereOf(t, r.base, standing, r.lookupId, off, me, follows)
      here[t] = h.view
      drawn.push(...h.shown.map(withC))
    }
    const names = useMarkerNames.getState().byD
    for (const t of PUBLIC_SIGN_TIERS) {
      const baseHex = regionBaseHex(head, t)
      const n = names[nameLookup(t, baseHex)]
      if (!n) continue
      const b = baseOf(baseHex)
      here[t] = { tier: t, base: { x: b.x, y: b.y, z: b.z }, title: n.seen?.title ?? null, description: n.seen?.description ?? '', owner: n.seen?.owner ?? null, placed: n.seen?.placed ?? 0, others: n.others }
    }
    // The signs in this Grid: drawn when the owner's record of the region passes, and it carries the sign's placed.
    if (s.room) {
      for (const sign of gridSigns) {
        const d = nameLookup(sign.tier, regionBaseHex(sign.at, sign.tier))
        const n = names[d]
        const own = sign.owner === me ? ownRecords().filter((e) => dTag(e) === d) : []
        const rec = ownerRecordFor(sign, [...(n?.records ?? []), ...own])
        let verdict = rec ? verdictNow(rec) : null
        if (rec && !verdict) {
          const c = checkNameRecord(rec, nowS, deps.verify)
          if (c.ok && c.standing) verifyLater(rec, c.record, refresh)
          verdict = null
        }
        const mutes = nameMutesFrom(markerMutesIn(s.room.lookupId), d)
        const v = signDrawn(sign, rec, verdict, { nowS, mutes })
        if (v.draw && (sign.owner === me || !off.has(sign.owner))) drawn.push(withC({ ...sign, title: v.title, description: v.description }))
      }
    }
  }
  // The names next door: the sealed rooms worked out, then the public regions across near faces.
  const next: Record<string, string | null> = {}
  for (const [k, n] of nextRooms) next[k] = nextName(n)
  if (tiersOn) {
    for (const n of Object.values(useMarkerNames.getState().byD)) {
      const b = baseOf(n.base)
      next[tierRoomKey(n.tier, { x: b.x, y: b.y, z: b.z })] = n.seen?.title ?? null
    }
  }
  bump({ here, drawn, next })
}

/** Your own name records kept on this device (sent or not), for the names' read. */
function ownRecords(): NostrEvent[] {
  const me = deps.me()
  if (!me) return []
  return Object.values(ownMarkers(me)).flatMap((r) => (r.record ? [r.record] : []))
}

function showNext(): void {
  refresh()
}

/** The sealed tiers whose rooms next door are worked out: every one, or the Grid alone when the tiers are off. */
const nextTiers = (): readonly number[] => (deps.tiersOn() ? SEALED_READ_NEXT : [MARKER_HEIGHT])

/** Work out the rooms across the faces you stand near (lib/marker/markerWalls.ts tierNeighboursToRead), one at a time. */
export function checkNextRooms(): void {
  if (!markerOn()) return
  const head = deps.head()
  const wanted = tierNeighboursToRead(head, nextTiers())
  for (const { tier, base } of wanted) {
    const k = nextKey(tier, base)
    const had = nextRooms.get(k)
    if (nextWorking.has(k) || (had?.sure && deps.now() - had.at < NEXT_FRESH_MS)) continue
    const trouble = nextTrouble.get(k)
    if (trouble && deps.now() - trouble.at < nextRetryMs(trouble.tries)) continue
    if (nextWorking.size > 0) return
    nextWorking.add(k)
    void readNext(tier, base, k).finally(() => { nextWorking.delete(k); checkNextRooms() })
    return
  }
}

async function readNext(tier: number, base: Position, k: string): Promise<void> {
  const still = (): boolean => tierNeighboursToRead(deps.head(), nextTiers()).some((n) => nextKey(n.tier, n.base) === k)
  try {
    const rk = tier === MARKER_HEIGHT ? await deps.regionKey(base) : await deps.regionKeyAt(base, tier)
    if (!still()) return
    const { events, complete } = await deps.readBags(rk.lookupId, still)
    if (!still()) return
    // Each author's newest bag only.
    const by = new Map<string, NostrEvent>()
    for (const e of events) { const had = by.get(e.pubkey); if (!had || e.created_at > had.created_at || (e.created_at === had.created_at && e.id < had.id)) by.set(e.pubkey, e) }
    const opened = new Map<string, unknown[]>()
    const open = async (bag: NostrEvent): Promise<readonly unknown[]> => {
      const was = opened.get(bag.id)
      if (was) return was
      const entries = await deps.openBag(bag, rk.key).catch(() => [] as unknown[])
      opened.set(bag.id, entries)
      return entries
    }
    const markers = await readOneRoom({ lookupId: rk.lookupId, key: rk.key, base, bags: [...by.values()], open }, deps.me(), tier)
    // A short read shows what it found but is never taken as the room's whole answer: tried again, later each time.
    nextRooms.set(k, { tier, lookupId: rk.lookupId, key: rk.key, base, markers, at: deps.now(), sure: complete })
    if (complete) nextTrouble.delete(k)
    else troubleAt(k)
    showNext()
  } catch {
    // No key or no answer: no name, never a wrong one, and no try again at once (a failing key worker would loop).
    troubleAt(k)
  }
}

// ---- yours ----

/** Your entries standing now, by room lookup id. */
export function ownMarkersStanding(me: string): Array<{ lookupId: string; fields: MarkerFields; row: OwnMarker }> {
  return Object.entries(ownMarkers(me)).flatMap(([lookupId, row]) => {
    const f = markerFieldsOf(row.entry)
    return f && !f.out ? [{ lookupId, fields: f, row }] : []
  })
}

/** How many of `held` Markers are in the bag: those not standing in a room. */
export function markersFree(held: number, me: string): number {
  return Math.max(0, held - ownMarkersStanding(me).length)
}

/** Your Marker standing in the cell `at` (in `plane`): its room's lookup id, or null. */
export function ownMarkerStandingAt(at: Position, plane: Plane): string | null {
  const me = deps.me()
  if (!me || !markerOn()) return null
  const hit = ownMarkersStanding(me).find((o) => o.fields.plane === plane && o.fields.at.x === at.x && o.fields.at.y === at.y && o.fields.at.z === at.z)
  return hit?.lookupId ?? null
}

/** Your Marker in the room you stand in, standing, or null. */
export function ownMarkerHere(): { lookupId: string; fields: MarkerFields; row: OwnMarker } | null {
  const me = deps.me()
  const r = room
  if (!me || !r) return null
  return ownMarkersStanding(me).find((o) => o.lookupId === r.lookupId) ?? null
}

/** How long before your Marker in `lookupId` may change again, ms (0 when it may now). */
export function editWaitMs(lookupId: string | null = room?.lookupId ?? null): number {
  const me = deps.me()
  if (!me || !lookupId) return 0
  const row = ownMarkerIn(me, lookupId)
  if (!row) return 0
  return Math.max(0, row.changedAt + CHANGE_GAP_MS - deps.now())
}

let writing = false
/** Whether a write of yours is under way. */
export function markerBusy(): boolean { return writing }

/** What a row keeps beside its entry, when a write changes it. */
interface RowExtra { item?: number; record?: NostrEvent; recordSent?: boolean }

/**
 * One new version of your entry kept at `rowKey` (store/markerOwn.ts ownMarkerKey), signed, kept here, then written
 * into your bag: a sealed tier's room at its own height, or the Grid's for a public tier's sign. A write that fails
 * puts the entry back as it was.
 */
async function writeOwn(rowKey: string, key: Uint8Array, f: MarkerFields & { createdAt: number; out?: boolean }, changed: boolean, extra: RowExtra = {}): Promise<boolean> {
  const me = deps.me()
  const prev = ownMarkerIn(me, rowKey)
  const lookupId = lookupOfKey(rowKey)
  const tier = f.tier ?? MARKER_HEIGHT
  const height = isPublicTier(tier) ? MARKER_HEIGHT : tier
  writing = true
  try {
    let entry: NostrEvent
    try { entry = await deps.sign(markerTemplate(f)) } catch { sayHook('Your signer did not sign it.'); return false }
    if (entry.pubkey !== me || deps.me() !== me) return false
    const item = extra.item ?? prev?.item
    const record = extra.record ?? prev?.record
    const sent = extra.record ? extra.recordSent === true : prev?.recordSent
    setOwnMarker(me, rowKey, {
      entry, keyHex: bytesToHex(key), published: prev?.published ?? false, changedAt: changed ? deps.now() : prev?.changedAt ?? 0,
      ...(item !== undefined ? { item } : {}),
      ...(record ? { record, recordSent: sent === true, ...(!extra.record && prev?.recordRefused ? { recordRefused: prev.recordRefused } : {}) } : {}),
    })
    wroteIn(lookupId, tier)
    try {
      const r = await deps.write(entry, key, lookupId, { at: f.at, plane: f.plane }, height)
      if (r.published) setOwnMarker(me, rowKey, { ...ownMarkerIn(me, rowKey)!, published: true })
      else if (r.reason) sayHook(r.reason)
      return true
    } catch (err) {
      setOwnMarker(me, rowKey, prev)
      wroteIn(lookupId, tier)
      sayHook(err instanceof Error && err.message ? err.message : 'It could not be placed.')
      return false
    }
  } finally {
    writing = false
  }
}

/** A write of yours landed in a bag: the read it shows in, again. */
function wroteIn(lookupId: string, tier: number): void {
  if (room?.lookupId === lookupId) deps.readAgain()
  if ((SEALED_READ as readonly number[]).includes(tier)) { hereDirty = true; void checkHereRooms() }
  if (isPublicTier(tier)) readNamesAgain()
}

const far = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) > PLACE_NEAR

/** The bag's Markers as the placing counts them: held of each size (terrainDb.ts Inventory), or a Grid count (older callers). */
type Held = number | Pick<Inventory, 'markers' | 'markerTiers'>
let placingHeld: Held = 0
/** Free of each size: from the inventory (terrainDb.ts markersOfTier), or a count of Grid Markers held. */
function freeSizes(held: Held, me: string): Record<number, number> {
  if (typeof held !== 'number') return markerFreeBySize(held, me)
  return { [MARKER_HEIGHT]: Math.max(0, held - (markersStandingBySize(me)[MARKER_HEIGHT] ?? 0)) }
}

/** The region of `tier` holding `at`: a sealed tier's room, or a public tier's region. */
const regionOf = (at: Position, tier: number): Position => roomBaseAt(at, tier)

/** Your Marker of `tier` standing in the region of that tier holding `at`, or null: placing there again renames it. */
export function ownMarkerOfTierAt(at: Position, tier: number): { lookupId: string; fields: MarkerFields & { tier: number }; row: OwnMarker } | null {
  const me = deps.me()
  if (!me) return null
  const base = regionOf(at, tier)
  const hit = ownMarkersStanding(me).find((o) => (o.fields.tier ?? MARKER_HEIGHT) === tier && inRoomAt(o.fields.at, base, tier))
  return hit ? { ...hit, fields: { ...hit.fields, tier } } : null
}

/** Your Marker of `tier` in the region of that tier you stand in, or null (the sheet's EDIT and PICK UP). */
export function ownMarkerWhereYouStand(tier: number): ReturnType<typeof ownMarkerOfTierAt> {
  return ownMarkerOfTierAt(deps.head(), tier)
}

/** Whether a tier can be named at `at` with what you hold: yours stands there already, or a free size can name it. */
function canName(at: Position, tier: number, free: Readonly<Record<number, number>>): boolean {
  return !!ownMarkerOfTierAt(at, tier) || sizeForTier(free, tier) !== null
}

/** The tier the card opens on: the Grid (owner, 2026-12-31), else the biggest you can name there. */
function openingTier(at: Position, free: Readonly<Record<number, number>>): number | null {
  if (canName(at, MARKER_HEIGHT, free)) return MARKER_HEIGHT
  for (let i = MARKER_TIERS.length - 1; i >= 0; i--) if (canName(at, MARKER_TIERS[i], free)) return MARKER_TIERS[i]
  return null
}

/**
 * Open the placing card at the cell `at` (in `plane`), from PLACE with a Marker in hand: null when it opened, else why
 * not. Within 16 gibsons of `head` on each axis, never inside a game or the tour. It opens on the Grid; where yours
 * stands it renames it (§8.19.6, placing again); anywhere else it needs a free size that can name the tier.
 */
export function beginMarkerPlacing(at: Position, plane: Plane, head: Position, held: Held): string | null {
  const me = deps.me()
  if (!me) return NOT_YOURS
  if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
  if (deps.inGame()) return NOT_HERE
  if (far(at.x, head.x) || far(at.y, head.y) || far(at.z, head.z)) return TOO_FAR
  if (writing) return BUSY
  placingHeld = held
  const free = freeSizes(held, me)
  const tier = deps.tiersOn() ? openingTier(at, free) : canName(at, MARKER_HEIGHT, free) ? MARKER_HEIGHT : null
  if (tier === null) return NONE_LEFT
  bump({ placing: { at, plane, tier }, sheet: false })
  return null
}

/** The picker's choice: the tier the card names. */
export function setPlacingTier(tier: number): void {
  const p = useMarkers.getState().placing
  if (!p || p.tier === tier || !(MARKER_TIERS as readonly number[]).includes(tier)) return
  bump({ placing: { ...p, tier } })
}

/** Shut the placing card. */
export function cancelMarkerPlacing(): void {
  if (useMarkers.getState().placing) bump({ placing: null })
}

/** The name you see now at `tier` for the region holding `at`, when it is read (the picker's "now" line). */
function nameAt(at: Position, tier: number): string | null {
  const h = useMarkers.getState().here[tier]
  return h && inRoomAt(at, h.base, tier) ? h.title : null
}

/** The picker's seven rows for the card's aim: whether each can be named with what you hold, its name now, its proof. */
export function markerTierChoices(): TierChoice[] {
  const me = deps.me()
  const aim = useMarkers.getState().placing
  const free = me ? freeSizes(placingHeld, me) : {}
  return MARKER_TIERS.map((tier) => {
    const est = isPublicTier(tier) ? estimateNameProofSeconds(tier) : null
    return {
      tier,
      open: !!aim && canName(aim.at, tier, free),
      named: aim ? nameAt(aim.at, tier) : null,
      proof: est ? { seconds: est.seconds, browserCan: est.browserCan } : null,
    }
  })
}

/** The title and description a new placement starts with: yours of that tier there if you have one, else empty. */
export function placingDraft(): { title: string; description: string } {
  const aim = useMarkers.getState().placing
  if (!aim) return { title: '', description: '' }
  const was = ownMarkerOfTierAt(aim.at, aim.tier)
  return was ? { title: was.fields.title, description: was.fields.description } : { title: '', description: '' }
}

/** Place where the card aims, naming its tier, with this title and description: null when it began, else why not. */
export function placeMarker(title: string, description: string, held: Held): string | null {
  const me = deps.me()
  const aim = useMarkers.getState().placing
  if (!me) return NOT_YOURS
  if (!aim) return null
  const text = tidyText(title, description)
  if (!text) return BAD_TEXT
  if (far(aim.at.x, deps.head().x) || far(aim.at.y, deps.head().y) || far(aim.at.z, deps.head().z)) return TOO_FAR
  if (writing || (isPublicTier(aim.tier) && proofCtl)) return BUSY
  const tier = aim.tier
  const here = ownMarkerOfTierAt(aim.at, tier)
  const item = here ? rowItem(here.row) : sizeForTier(freeSizes(held, me), tier)
  if (item === null) return NONE_LEFT
  if (isPublicTier(tier) && !estimateNameProofSeconds(tier).browserCan) return DESKTOP_ONLY
  bump({ placing: null })
  const cur = deps.room()
  writing = true
  void (async () => {
    let rk: { key: Uint8Array; lookupId: string }
    try {
      const keyTier = isPublicTier(tier) ? MARKER_HEIGHT : tier
      rk = keyTier === MARKER_HEIGHT && cur && inRoom(cur.base, roomBaseOf(aim.at))
        ? { key: cur.key, lookupId: cur.lookupId }
        : keyTier === MARKER_HEIGHT ? await deps.regionKey(aim.at) : await deps.regionKeyAt(regionOf(aim.at, keyTier), keyTier)
    } catch { writing = false; sayHook('It could not be placed.'); return }
    writing = false
    const nowS = Math.floor(deps.now() / 1000)
    // The same entry re-used, a new placement time (§8.19.6): never the old one carried to a new place.
    const fields = placingFields(aim.at, aim.plane, text.title, text.description, nowS, tier)
    if (isPublicTier(tier)) await placePublic(ownMarkerKey(rk.lookupId, tier), rk.key, fields, item, here?.lookupId ?? null)
    else await writeOwn(ownMarkerKey(rk.lookupId, tier), rk.key, fields, true, { item })
  })()
  return null
}

// ---- a public tier's placing ----

let proofCtl: AbortController | null = null
let proofShownAt = 0

/** Stop a public tier's proof under way: nothing is written, nothing is spent. */
export function cancelMarkerProof(): void {
  proofCtl?.abort()
}

/**
 * A public tier's name: the residue proof (off the main thread, its progress in `proof`), the record signed, the sign
 * written into your Grid bag, then the record sent. `tags` re-uses a proof (an edit of the description alone: the
 * proof depends only on the owner, tier, base and title). `oldKey` is your sign of the same region in another Grid,
 * picked up first. Placing again and editing both come here.
 */
async function placePublic(rowKey: string, gridKey: Uint8Array, f: MarkerFields & { createdAt: number; tier: number }, item: number, oldKey: string | null, tags?: NameProofTags): Promise<boolean> {
  const me = deps.me()
  const tier = f.tier as PublicTier
  const baseHex = regionBaseHex(f.at, tier)
  let proof = tags
  if (!proof) {
    const ctl = new AbortController()
    proofCtl = ctl
    proofShownAt = 0
    bump({ proof: { key: rowKey, tier, title: f.title, fraction: 0, state: 'proving' } })
    try {
      proof = await deps.proveName({ pubkey: me, tier, baseHex, title: f.title }, {
        signal: ctl.signal,
        onProgress: (fraction) => {
          const t = deps.now()
          if (t - proofShownAt < 250 && fraction < 1) return
          proofShownAt = t
          const p = useMarkers.getState().proof
          if (p && p.key === rowKey) bump({ proof: { ...p, fraction } })
        },
      })
    } catch (err) {
      const cancelled = err instanceof NameProofCancelled || ctl.signal.aborted
      bump({ proof: cancelled ? null : { key: rowKey, tier, title: f.title, fraction: 0, state: 'failed', words: 'The proof did not finish. Nothing was spent.' } })
      return false
    } finally {
      if (proofCtl === ctl) proofCtl = null
    }
    if (deps.me() !== me) { bump({ proof: null }); return false }
  }
  const nowS = Math.floor(deps.now() / 1000)
  const createdAt = Math.max(nowS, f.placed)
  let record: NostrEvent
  try {
    record = await deps.sign(nameRecordTemplate({ tier, baseHex, title: f.title, description: f.description, placed: f.placed, createdAt, proof }))
  } catch { bump({ proof: null }); sayHook('Your signer did not sign it.'); return false }
  trustProof(record)
  if (oldKey && oldKey !== rowKey) await pickUpOwn(oldKey, false)
  const ok = await writeOwn(rowKey, gridKey, { ...f, createdAt }, true, { item, record, recordSent: false })
  if (!ok) { bump({ proof: null }); return false }
  bump({ proof: null })
  await sendRecord(rowKey)
  return true
}

/** Send a kept record of yours that no relay has taken yet; a refusal is kept, in words, and it is tried again later. */
export async function sendRecord(rowKey: string): Promise<void> {
  const me = deps.me()
  const row = me ? ownMarkerIn(me, rowKey) : null
  if (!row?.record || row.recordSent) return
  const record = row.record
  let r: PublishResult
  try { r = await deps.publish(record) } catch (err) { r = { ok: false, reason: err instanceof Error ? err.message : 'unreachable' } }
  const now = ownMarkerIn(me, rowKey)
  if (!now || now.record?.id !== record.id) return
  const tier = Number(record.tags.find((t) => t[0] === 'tier')?.[1])
  if (r.ok) {
    const { recordRefused: _gone, ...rest } = now
    void _gone
    setOwnMarker(me, rowKey, { ...rest, recordSent: true })
  } else {
    setOwnMarker(me, rowKey, { ...now, recordSent: false, recordRefused: r.refused ? refusedWords(tier) : UNSENT })
  }
  readNamesAgain()
  refresh()
}

/** Every kept record of yours not yet taken, sent again (on start, and every few minutes). */
export function sendKeptRecords(): void {
  const me = deps.me()
  if (!me) return
  for (const [k, row] of Object.entries(ownMarkers(me))) if (row.record && !row.recordSent) void sendRecord(k)
}

/** Edit your Marker of `tier` where you stand (the Grid by default): null when it began, else why not. One change a minute; `placed` kept. */
export function editMarker(title: string, description: string, tier: number = MARKER_HEIGHT): string | null {
  const me = deps.me()
  if (!me) return NOT_YOURS
  const own = tier === MARKER_HEIGHT ? ownMarkerHere() : ownMarkerOfTierAt(deps.head(), tier)
  if (!own) return NOT_YOURS
  const text = tidyText(title, description)
  if (!text) return BAD_TEXT
  if (writing || (isPublicTier(tier) && proofCtl)) return BUSY
  const wait = editWaitMs(own.lookupId)
  if (wait > 0) return nextChangeWords(wait)
  if (text.title === own.fields.title && text.description === own.fields.description) return null
  const f = editFields({ ...own.fields, tier }, text.title, text.description, Math.floor(deps.now() / 1000))
  const key = hexToBytes(own.row.keyHex)
  if (isPublicTier(tier)) {
    // The proof depends on the title: a new title is a new proof, a new description re-uses it.
    const was = own.row.record
    const tagOf = (n: string): string | undefined => was?.tags.find((t) => t[0] === n)?.[1]
    const keep = was && text.title === own.fields.title && tagOf('proof') && tagOf('mn') && tagOf('mp')
      ? { proof: tagOf('proof')!, mn: tagOf('mn')!, mp: tagOf('mp')! } : undefined
    void placePublic(own.lookupId, key, f, rowItem(own.row), null, keep)
    return null
  }
  void writeOwn(own.lookupId, key, f, true)
  return null
}

/** Pick one of yours up (kept at `rowKey`, or out of a public tier's record too): marked out, back in the bag. */
async function pickUpOwn(rowKey: string, sendOut: boolean): Promise<boolean> {
  const me = deps.me()
  const row = ownMarkerIn(me, rowKey)
  const f = row ? markerFieldsOf(row.entry) : null
  if (!row || !f || f.out) return false
  const nowS = Math.floor(deps.now() / 1000)
  if (isPublicTier(f.tier) && sendOut && row.record) {
    // The record picked up too (§8.19.12.3: status out, the proof MAY be left out), so the region's name goes with it.
    let out: NostrEvent | null = null
    try {
      out = await deps.sign(nameRecordTemplate({ tier: f.tier as PublicTier, baseHex: regionBaseHex(f.at, f.tier), title: f.title, description: f.description, placed: f.placed, createdAt: Math.max(nowS, f.placed, row.record.created_at), out: true }))
    } catch { out = null }
    const ok = await writeOwn(rowKey, hexToBytes(row.keyHex), pickUpFields(f, nowS), false, out ? { record: out, recordSent: false } : {})
    if (ok && out) await sendRecord(rowKey)
    return ok
  }
  return writeOwn(rowKey, hexToBytes(row.keyHex), pickUpFields(f, nowS), false)
}

/** Pick your Marker up (kept at `lookupId`, the Grid's room you stand in by default): marked out, back in the bag. */
export async function pickUpMarker(lookupId: string | null = room?.lookupId ?? null): Promise<boolean> {
  const me = deps.me()
  if (!me || !lookupId || writing) return false
  return pickUpOwn(lookupId, true)
}

// ---- the sheet's own ----

/** Open or shut the Marker's sheet. */
export function showMarkerSheet(open: boolean): void {
  if (useMarkers.getState().sheet !== open) bump({ sheet: open })
}

/** The offer's key (Y): the sheet of the Marker you see here, when there is one. Whether it opened. */
export function openMarkerByKey(): boolean {
  const s = useMarkers.getState()
  if (!markerOn() || !s.seen || s.sheet || s.placing) return false
  showMarkerSheet(true)
  return true
}

/** Set one aside for this visit, or bring it back. Your own is never set aside. */
export function toggleMarker(owner: string): void {
  if (owner === deps.me()) return
  const off = new Set(useMarkers.getState().off)
  if (off.has(owner)) off.delete(owner)
  else off.add(owner)
  bump({ off })
  apply()
}

/** Mute one owner's Marker in this room and its twin, in the private half of your mute list. */
export async function muteMarker(owner: string): Promise<string | null> {
  const r = useMarkers.getState().room
  if (!r) return null
  const res = await useMutes.getState().muteMarker(owner, r.lookupId)
  if (!res.ok) return res.reason
  deps.readAgain()
  return null
}

// ---- the loop ----

let started = false
const unsubs: Array<() => void> = []

/** Keep the room's Markers read while the app is open; nothing at all while the Marker is off. */
/** The names' reach into the relays and the proofs, from this store's own (store/markerNames.ts). */
function nameDeps(): Parameters<typeof setNameDeps>[0] {
  return {
    now: () => deps.now(), me: () => deps.me(), follows: () => deps.follows(),
    mutes: (d) => markerMutesIn(d), query: (f) => deps.queryNames(f), verifySig: (ev) => deps.verify(ev),
    verify: (claim) => deps.verifyName(claim), own: () => ownRecords(),
  }
}

/** Every read of every tier that is due: the rooms next door, the sealed rooms you stand in, the public names. */
function checkAll(): void {
  checkNextRooms()
  void checkHereRooms()
  checkPublicNames()
}

/** How often a kept record no relay has taken is sent again. */
const RESEND_MS = 5 * 60_000

export function startMarkers(): void {
  if (started || !markerOn()) return
  started = true
  setNameDeps(nameDeps())
  unsubs.push(onRoomBags(takeMarkerRoom))
  unsubs.push(onOwnMarkers(() => { bump({}); if (room) deps.readAgain() }))
  unsubs.push(onMarkerNames(() => refresh()))
  let last = 0
  unsubs.push(useCyberspace.subscribe((s, p) => {
    if (s.identity.pubkey !== p.identity.pubkey) {
      nextRooms.clear(); nextTrouble.clear(); hereRooms.clear(); gridSigns = []; readNamesAgain()
      bump({ off: new Set(), placing: null, sheet: false, next: {}, here: {}, drawn: [] })
      return
    }
    if (s.position === p.position && s.cursor === p.cursor && s.walking === p.walking) return
    const t = deps.now()
    if (t - last < 500) return
    last = t
    checkAll()
  }))
  const timer = setInterval(checkAll, 2000)
  unsubs.push(() => clearInterval(timer))
  const resend = setInterval(sendKeptRecords, RESEND_MS)
  unsubs.push(() => clearInterval(resend))
  unsubs.push(useMutes.subscribe((s, p) => { if (s.muted !== p.muted) { if (room) deps.readAgain(); hereDirty = true; readNamesAgain(); showNext() } }))
  // The room you are in already read: met now.
  const r = roomNow()
  if (r) deps.readAgain()
  checkAll()
  sendKeptRecords()
}

/** For tests: everything forgotten. */
export function resetMarkersForTest(): void {
  for (const u of unsubs.splice(0)) u()
  started = false
  room = null
  writing = false
  readSeq = 0
  readAs = null
  gate.clear()
  nextRooms.clear()
  nextWorking.clear()
  nextTrouble.clear()
  hereRooms.clear()
  hereWorking = false
  hereDirty = false
  hereTrouble = null
  settle = null
  gridSigns = []
  proofCtl?.abort()
  proofCtl = null
  placingHeld = 0
  resetMarkerNamesForTest()
  setNameDeps(nameDeps())
  if (gateTimer !== null) clearTimeout(gateTimer)
  gateTimer = null
  crossing.see(null, false)
  useMarkers.setState({ ...EMPTY, crossed: 0, version: 0 })
}

/** For tests: the gate's waiting changes applied as if their minute were up. */
export function tickMarkerGateForTest(): void {
  if (!room) return
  gate.tick(deps.now())
  apply()
}

/** For tests: wait until a read under way has been applied. */
export async function settleMarkersForTest(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}
