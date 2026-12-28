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
import { queryChecked } from '../lib/relay'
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
import { crossedIn, neighboursToRead, roomKey } from '../lib/marker/markerWalls'
import { markerOn } from '../lib/marker/markerFlag'
import { keepOwnMarker, onOwnMarkers, ownMarkerIn, ownMarkers, setOwnMarker, type OwnMarker } from './markerOwn'

/** A Marker standing in the room, as applied (one change a minute), with its coordinate as the entry writes it. */
export interface RoomMarker extends Marker {
  c: string
}

/** Where the placing card aims. */
export interface MarkerPlacing { at: Position; plane: Plane }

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
  /** Whether the Marker's sheet is open. */
  sheet: boolean
  /** Bumped once per crossing into a named room: the chip's one glow. */
  crossed: number
  /** Bumped on every change, your own entries' included. */
  version: number
}

const EMPTY: Omit<MarkersState, 'crossed' | 'version'> = { room: null, standing: [], off: new Set(), seen: null, next: {}, placing: null, sheet: false }
export const useMarkers = create<MarkersState>(() => ({ ...EMPTY, crossed: 0, version: 0 }))

/** How near where you stand a Marker is placed, gibsons on each axis (§8.19.3: ONOSENDAI's 16). */
export const PLACE_NEAR = 16n

export const TOO_FAR = 'Place it near you.'
export const NONE_LEFT = 'Every Region Marker you hold is placed. Pick one up first.'
export const NOT_YOURS = 'That Region Marker is not yours.'
export const BUSY = 'One moment.'
export const NOT_HERE = 'Not inside a game.'
export const BAD_TEXT = 'A title of 1 to 32 characters on one line, and up to 280 for the description.'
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
  write: (entry: NostrEvent, key: Uint8Array, lookupId: string, place: { at: Position; plane: Plane }) => Promise<{ published: boolean; reason?: string }>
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
}

const APP_DEPS: MarkerDeps = {
  now: () => Date.now(),
  me: () => useCyberspace.getState().identity.pubkey,
  head: () => roomHead(),
  sign: (t) => useCyberspace.getState().signEvent(t),
  write: (entry, key, lookupId, place) => useShards.getState().writeMarker(entry, key, lookupId, place),
  regionKey: (at) => regionKeyOffThread(at, MARKER_HEIGHT, MAX_COMPUTE_HEIGHT),
  room: () => roomNow(),
  readAgain: () => readRoomAgain(),
  readBags: async (lookupId, alive) => { const r = await readPages(queryChecked, { kinds: [HIDDEN_KIND], '#d': [lookupId] }, 500, 40, { oneEach: (e) => e.pubkey, alive }); return { events: r.events, complete: r.complete } },
  openBag: openRoomBag,
  verify: verifyOnce,
  mutes: () => useMutes.getState().muted,
  inGame: () => !!useGame.getState().session,
}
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
  // The visit is over: what was set aside is forgotten (§8.19.8).
  bump({ room: null, standing: [], seen: null, off: new Set(), placing: null, sheet: false })
  crossing.see(null, false)
}

/** Your newest entry of a room: this device's, or a relay's when it is newer (another device of yours changed it). */
function newestOwn(me: string, lookupId: string, keyHex: string, relayEntries: readonly unknown[]): OwnMarker | null {
  const local = ownMarkerIn(me, lookupId)
  const mine = relayEntries.filter((e): e is NostrEvent => !!e && typeof e === 'object' && !Array.isArray(e) && (e as NostrEvent).kind === MARKER_KIND && (e as NostrEvent).pubkey === me)
  const relay = mine.reduce<NostrEvent | null>((a, b) => (!a || newerEntry(a, b) ? b : a), null)
  if (relay && (!local || (relay.id !== local.entry.id && newerEntry(local.entry, relay)))) {
    const row: OwnMarker = { entry: relay, keyHex, published: true, changedAt: local?.changedAt ?? 0 }
    keepOwnMarker(me, lookupId, row)
    return row
  }
  return local
}

/** One room's Markers read: by owner, each one's standing Marker (yours from the newest of this device's and the relays'). */
async function readOneRoom(r: Pick<RoomBags, 'lookupId' | 'key' | 'base' | 'bags' | 'open'>, me: string): Promise<Map<string, Marker | null>> {
  const nowS = Math.floor(deps.now() / 1000)
  const mutes = markerMutesIn(r.lookupId)
  const ctx = (bag: Pick<NostrEvent, 'pubkey' | 'created_at'>): MarkerReadContext => ({ bagPubkey: bag.pubkey, bagCreatedAt: bag.created_at, roomBase: r.base, nowS, verify: deps.verify })
  const read = await readMarkerRoom(r.bags, { me, mutes, open: r.open, read: (e, bag) => readMarkerEntry(e, ctx(bag)) })
  if (me) {
    const relayBag = r.bags.find((b) => b.pubkey === me)
    const own = newestOwn(me, r.lookupId, bytesToHex(r.key), relayBag ? await r.open(relayBag) : [])
    if (own) {
      const m = readMarkerEntry(own.entry, ctx({ pubkey: me, created_at: Math.max(own.entry.created_at, relayBag?.created_at ?? 0) }))
      read.owners.set(me, m && !m.out ? m : null)
    }
  }
  return read.owners
}

/** The room's Markers read again, through the gate, into the store. */
async function readMarkers(r: RoomBags): Promise<void> {
  const seq = ++readSeq
  const me = deps.me()
  const owners = await readOneRoom(r, me)
  if (room !== r || seq !== readSeq || !r.alive()) return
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
  const seen = markerSeen(standing, deps.me(), markerMutesIn(r.lookupId), useMarkers.getState().off)
  const crossed = crossing.see(r.lookupId, !!seen)
  bump({ standing, seen, ...(crossed ? { crossed: useMarkers.getState().crossed + 1 } : {}) })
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
interface NextRoom { lookupId: string; key: Uint8Array; base: Position; markers: Map<string, Marker | null>; at: number; sure: boolean }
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

/** The name you see in a room next door, from its read: your own first, then the first placed not muted. */
function nextName(n: NextRoom): string | null {
  const standing = [...n.markers.values()].filter((m): m is Marker => !!m)
  return markerSeen(standing, deps.me(), markerMutesIn(n.lookupId))?.title ?? null
}

function showNext(): void {
  const next: Record<string, string | null> = {}
  for (const [k, n] of nextRooms) next[k] = nextName(n)
  bump({ next })
}

/** Work out the rooms across the faces you stand near (lib/marker/markerWalls.ts neighboursToRead), one at a time. */
export function checkNextRooms(): void {
  if (!markerOn()) return
  const head = deps.head()
  const wanted = neighboursToRead(head)
  for (const base of wanted) {
    const k = roomKey(base)
    const had = nextRooms.get(k)
    if (nextWorking.has(k) || (had?.sure && deps.now() - had.at < NEXT_FRESH_MS)) continue
    const trouble = nextTrouble.get(k)
    if (trouble && deps.now() - trouble.at < nextRetryMs(trouble.tries)) continue
    if (nextWorking.size > 0) return
    nextWorking.add(k)
    void readNext(base, k).finally(() => { nextWorking.delete(k); checkNextRooms() })
    return
  }
}

async function readNext(base: Position, k: string): Promise<void> {
  const still = (): boolean => neighboursToRead(deps.head()).some((b) => roomKey(b) === k)
  try {
    const rk = await deps.regionKey(base)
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
    const markers = await readOneRoom({ lookupId: rk.lookupId, key: rk.key, base, bags: [...by.values()], open }, deps.me())
    // A short read shows what it found but is never taken as the room's whole answer: tried again, later each time.
    nextRooms.set(k, { lookupId: rk.lookupId, key: rk.key, base, markers, at: deps.now(), sure: complete })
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

/**
 * One new version of your entry in room `lookupId`, signed, kept here, then written into your bag of the room. A
 * write that fails puts the entry back as it was.
 */
async function writeOwn(lookupId: string, key: Uint8Array, f: MarkerFields & { createdAt: number; out?: boolean }, changed: boolean): Promise<boolean> {
  const me = deps.me()
  const prev = ownMarkerIn(me, lookupId)
  writing = true
  try {
    let entry: NostrEvent
    try { entry = await deps.sign(markerTemplate(f)) } catch { sayHook('Your signer did not sign it.'); return false }
    if (entry.pubkey !== me || deps.me() !== me) return false
    setOwnMarker(me, lookupId, { entry, keyHex: bytesToHex(key), published: prev?.published ?? false, changedAt: changed ? deps.now() : prev?.changedAt ?? 0 })
    if (room?.lookupId === lookupId) deps.readAgain()
    try {
      const r = await deps.write(entry, key, lookupId, { at: f.at, plane: f.plane })
      if (r.published) setOwnMarker(me, lookupId, { ...ownMarkerIn(me, lookupId)!, published: true })
      else if (r.reason) sayHook(r.reason)
      return true
    } catch (err) {
      setOwnMarker(me, lookupId, prev)
      if (room?.lookupId === lookupId) deps.readAgain()
      sayHook(err instanceof Error && err.message ? err.message : 'It could not be placed.')
      return false
    }
  } finally {
    writing = false
  }
}

const far = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) > PLACE_NEAR

/**
 * Open the placing card at the cell `at` (in `plane`), from PLACE with a Marker in hand: null when it opened, else why
 * not. Within 16 gibsons of `head` on each axis, never inside a game or the tour. In a room where yours stands it moves
 * there (§8.19.6, placing again); anywhere else it needs one free in the bag.
 */
export function beginMarkerPlacing(at: Position, plane: Plane, head: Position, held: number): string | null {
  const me = deps.me()
  if (!me) return NOT_YOURS
  if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
  if (deps.inGame()) return NOT_HERE
  if (far(at.x, head.x) || far(at.y, head.y) || far(at.z, head.z)) return TOO_FAR
  if (writing) return BUSY
  const here = ownMarkersStanding(me).find((o) => inRoom(o.fields.at, roomBaseOf(at)))
  if (!here && markersFree(held, me) <= 0) return NONE_LEFT
  bump({ placing: { at, plane }, sheet: false })
  return null
}

/** Shut the placing card. */
export function cancelMarkerPlacing(): void {
  if (useMarkers.getState().placing) bump({ placing: null })
}

/** The title and description a new placement starts with: yours in that room if you have one there, else empty. */
export function placingDraft(): { title: string; description: string } {
  const me = deps.me()
  const aim = useMarkers.getState().placing
  if (!me || !aim) return { title: '', description: '' }
  const was = ownMarkersStanding(me).find((o) => inRoom(o.fields.at, roomBaseOf(aim.at)))
  return was ? { title: was.fields.title, description: was.fields.description } : { title: '', description: '' }
}

/** Place where the card aims, with this title and description: null when it began, else why not. */
export function placeMarker(title: string, description: string, held: number): string | null {
  const me = deps.me()
  const aim = useMarkers.getState().placing
  if (!me) return NOT_YOURS
  if (!aim) return null
  const text = tidyText(title, description)
  if (!text) return BAD_TEXT
  if (far(aim.at.x, deps.head().x) || far(aim.at.y, deps.head().y) || far(aim.at.z, deps.head().z)) return TOO_FAR
  if (writing) return BUSY
  const base = roomBaseOf(aim.at)
  const here = ownMarkersStanding(me).find((o) => inRoom(o.fields.at, base))
  if (!here && markersFree(held, me) <= 0) return NONE_LEFT
  bump({ placing: null })
  const cur = deps.room()
  writing = true
  void (async () => {
    let rk: { key: Uint8Array; lookupId: string }
    try {
      rk = cur && inRoom(cur.base, base) ? { key: cur.key, lookupId: cur.lookupId } : await deps.regionKey(aim.at)
    } catch { writing = false; sayHook('It could not be placed.'); return }
    writing = false
    // The same entry re-used, a new placement time (§8.19.6): never the old one carried to a new place.
    await writeOwn(rk.lookupId, rk.key, placingFields(aim.at, aim.plane, text.title, text.description, Math.floor(deps.now() / 1000)), true)
  })()
  return null
}

/** Edit your Marker in the room you stand in: null when it began, else why not. One change a minute; `placed` kept. */
export function editMarker(title: string, description: string): string | null {
  const me = deps.me()
  const own = ownMarkerHere()
  const r = room
  if (!me || !own || !r) return NOT_YOURS
  const text = tidyText(title, description)
  if (!text) return BAD_TEXT
  if (writing) return BUSY
  const wait = editWaitMs(r.lookupId)
  if (wait > 0) return nextChangeWords(wait)
  if (text.title === own.fields.title && text.description === own.fields.description) return null
  void writeOwn(r.lookupId, r.key, editFields(own.fields, text.title, text.description, Math.floor(deps.now() / 1000)), true)
  return null
}

/** Pick your Marker up (room `lookupId`, the room you stand in by default): marked out, back in the bag. */
export async function pickUpMarker(lookupId: string | null = room?.lookupId ?? null): Promise<boolean> {
  const me = deps.me()
  if (!me || !lookupId || writing) return false
  const row = ownMarkerIn(me, lookupId)
  const f = row ? markerFieldsOf(row.entry) : null
  if (!row || !f || f.out) return false
  return writeOwn(lookupId, hexToBytes(row.keyHex), pickUpFields(f, Math.floor(deps.now() / 1000)), false)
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
export function startMarkers(): void {
  if (started || !markerOn()) return
  started = true
  unsubs.push(onRoomBags(takeMarkerRoom))
  unsubs.push(onOwnMarkers(() => { bump({}); if (room) deps.readAgain() }))
  let last = 0
  unsubs.push(useCyberspace.subscribe((s, p) => {
    if (s.identity.pubkey !== p.identity.pubkey) { nextRooms.clear(); nextTrouble.clear(); bump({ off: new Set(), placing: null, sheet: false, next: {} }); return }
    if (s.position === p.position && s.cursor === p.cursor && s.walking === p.walking) return
    const t = deps.now()
    if (t - last < 500) return
    last = t
    checkNextRooms()
  }))
  const timer = setInterval(checkNextRooms, 2000)
  unsubs.push(() => clearInterval(timer))
  unsubs.push(useMutes.subscribe((s, p) => { if (s.muted !== p.muted) { if (room) deps.readAgain(); showNext() } }))
  // The room you are in already read: met now.
  const r = roomNow()
  if (r) deps.readAgain()
  checkNextRooms()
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
