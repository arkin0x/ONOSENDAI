/**
 * useAuroras.ts - Auroras in play (DECK-0010 §8.8; the owner's rulings of 2026-12-15 and 2026-12-16). The rules
 * themselves are pure (lib/aurora/auroraEntry.ts, lib/aurora/auroraSky.ts); this is where they meet the relays, the
 * signer, the bag code and the screen.
 *
 * THE ROOM YOU STAND IN. Your head's room at height 12 (the walk's gibson while walking): its key derived off the
 * main thread, then every bag of it read, `{"kinds": [33330], "#d": [lookup id]}`, page after page past the relays'
 * cap (lib/loot.ts readPages), and one live subscription for its new bags. Each author's newest bag only, and never
 * an older one than this visit has seen there (§8.8.5). Bags are opened with the room's key, sealed entries too, the
 * viewer's own first, then the others oldest first, muted owners left out, until 64 Aurora entries were checked.
 *
 * WHAT YOU SEE. One Aurora per owner (§8.8.7), each change of another's held to one a minute (ChangeGate; your own
 * show at once), then yours if you have
 * one standing, else the first not muted and not set aside: `sky`, which scene/AuroraSky.tsx fades to.
 *
 * YOURS. Placed from the hotbar near where you stand (store/useTerrain.ts place, 16 gibsons on each axis), its colour
 * changed (one change a minute here too), picked up: each a new version of the one entry, signed, kept on this device
 * (store/auroraOwn.ts) and written into your bag of the room (store/useShards.ts writeAurora). LOCAL publishes
 * nothing. Never a deletion.
 *
 * MUTES. An owner muted (a BLOCK, `p`) or one Aurora muted (["aurora", owner, lookup id], private) is left out
 * before anything is counted or ordered (§8.8.8). The chip's toggle sets one aside for this session only.
 *
 * SPECTATING. The room read is the one you watch stands in, and the sky is theirs as they see it: their own Aurora
 * first, if it stands there and you have not muted or set it aside, else the first (owner, 2027-01-01: a spectator
 * far away saw no Aurora over him). Back at your own head, your own room again. The gravity wells, read with the
 * same bags, are the watched room's meanwhile; a spectation takes you out of WALK and out of your ship, so none of
 * them pulls at you.
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import { MAX_COMPUTE_HEIGHT, useCyberspace, ownStand, type CyberspaceState } from './useCyberspace'
import { avatarInBuild } from '../lib/buildCursor'
import { useMutes } from './useMutes'
import { useShards } from './useShards'
import { regionKeyOffThread } from '../lib/regionKeyOffThread'
import { readPages } from '../lib/loot'
import { queryChecked, subscribe } from '../lib/relay'
import { HIDDEN_KIND, bagEntries, dOf, isReference, learnSealed } from '../lib/hidden'
import { resolveReference } from '../lib/references'
import { sealedRefParts } from '../lib/sealed'
import { verifyOnce } from '../lib/verifiedSigs'
import { bytesToHex, hexToBytes, positionHex, type EventTemplate, type NostrEvent } from '../lib/events'
import type { Position } from '../lib/space'
import {
  AURORA_HEIGHT, AURORA_KIND, DEFAULT_AURORA_COLOR, auroraTemplate, inRoom, mutedHere, pickUpFields, placingFields, readAuroraEntry,
  readRoom, recolourFields, roomBaseOf, viewerSees, type Aurora, type AuroraFields, type AuroraMutes, type ReadContext,
} from '../lib/aurora/auroraEntry'
import { CHANGE_GAP_MS, ChangeGate } from '../lib/aurora/auroraSky'
import { keepOwnAurora, onOwnAuroras, ownAuroraIn, ownAuroras, setOwnAurora, type OwnAurora } from './auroraOwn'
import { auroraMuteKey } from '../lib/muteList'
import { placeOf } from '../lib/chests'

/** An Aurora standing in the room, as applied (one change a minute), with its coordinate as the entry writes it. */
export interface RoomAurora extends Aurora {
  c: string
}

/** The room you stand in, once its key is known. */
export interface AuroraRoom {
  lookupId: string
  base: Position
}

interface AurorasState {
  room: AuroraRoom | null
  /** Every standing Aurora of the room and its twin, one per owner, as applied; muted ones included (readers filter). */
  standing: RoomAurora[]
  /** Owners set aside with the chip's toggle, this session only. */
  off: ReadonlySet<string>
  /** The colour the sky heads for now (`#rrggbb`), or null for the client's own black. */
  sky: string | null
  /** Whose Aurora that is, or null. */
  seen: string | null
  /** Bumped each time you enter a room: the sky's fade there is 5 s, not 60. */
  entered: number
  /**
   * Bumped in the same step as the sky that your own Aurora's placing or pick-up brings, in the room you stand in: that
   * one fade is 5 s, as a room entered, not 60 (lib/aurora/auroraSky.ts skyFadeMs).
   */
  acted: number
  /** Bumped on every change, your own entries' included. */
  version: number
}

export const useAuroras = create<AurorasState>(() => ({ room: null, standing: [], off: new Set(), sky: null, seen: null, entered: 0, acted: 0, version: 0 }))

/** How near where you stand an Aurora is placed, gibsons on each axis (DECK-0010 §8.8.3: ONOSENDAI's 16). */
export const PLACE_NEAR = 16n
/** A bag page (the bag lists' own, hooks/useLoot.ts). */
const PAGE = 500
/**
 * A room's bags are read until a page brings nothing new (§8.8.7: every bag of the room is read; lib/loot.ts
 * readPages stops at a short page or at a full one adding nothing). This is only a safety cap against a relay that
 * pages forever, far above any real room: 400 pages of 500 is 200,000 bags, one per author.
 */
const MAX_PAGES = 400

/** Words on TERRAIN's line. */
export const TOO_FAR = 'Place it near you.'
export const NONE_LEFT = 'Every Aurora you hold is placed. Pick one up first.'
export const NOT_YOURS = 'That Aurora is not yours.'
export const BUSY = 'One moment.'
/** One change a minute (§8.8.10): the words with the seconds left. */
export function nextChangeWords(msLeft: number): string {
  return `One change a minute. The next in ${Math.max(1, Math.ceil(msLeft / 1000))} s.`
}

let sayHook: (words: string) => void = () => {}
/** Where a few words go (store/useTerrain.ts sets its own line). */
export function setAuroraSay(fn: ((words: string) => void) | null): void { sayHook = fn ?? (() => {}) }

// ---- what the store reaches, replaceable in tests ----

/** A room's bags as the relays gave them, and whether the main one answered (loot.ts readPages `trouble`). */
export interface BagsRead { events: NostrEvent[]; answered: boolean }

export interface AuroraDeps {
  now: () => number
  me: () => string
  head: () => Position
  /** Whom you spectate, whose sky is shown as they see it; null when you watch nobody. */
  watched: () => string | null
  sign: (t: EventTemplate) => Promise<NostrEvent>
  write: (entry: NostrEvent, key: Uint8Array, lookupId: string, place: { at: Position; plane: Plane }) => Promise<{ published: boolean; reason?: string }>
  regionKey: (at: Position) => Promise<{ key: Uint8Array; lookupId: string }>
  /** Every bag of the room, read until `alive` says the room was left. */
  readBags: (lookupId: string, alive: () => boolean) => Promise<BagsRead>
  subscribeBags: (lookupId: string, sinceS: number, on: (ev: NostrEvent) => void) => () => void
  openBag: (bag: NostrEvent, key: Uint8Array) => Promise<unknown[]>
  verify: (ev: NostrEvent) => boolean
  mutes: () => { pubkeys: ReadonlySet<string>; auroras?: ReadonlySet<string> }
  storage: Pick<Storage, 'getItem' | 'setItem'> | null
}

const APP_DEPS: AuroraDeps = {
  now: () => Date.now(),
  me: () => useCyberspace.getState().identity.pubkey,
  head: () => roomFocus(useCyberspace.getState()),
  watched: () => useCyberspace.getState().spectate?.pubkey ?? null,
  sign: (t) => useCyberspace.getState().signEvent(t),
  write: (entry, key, lookupId, place) => useShards.getState().writeAurora(entry, key, lookupId, place),
  regionKey: (at) => regionKeyOffThread(at, AURORA_HEIGHT, MAX_COMPUTE_HEIGHT),
  // Each author's newest bag only, held while paging: a flood of old versions is never kept.
  readBags: async (lookupId, alive) => {
    const r = await readPages(queryChecked, { kinds: [HIDDEN_KIND], '#d': [lookupId] }, PAGE, MAX_PAGES, { oneEach: (e) => e.pubkey, alive })
    // The main relay silent, or asking to be signed in to: what came is not all of it.
    return { events: r.events, answered: r.trouble === null }
  },
  subscribeBags: (lookupId, sinceS, on) => subscribe({ kinds: [HIDDEN_KIND], '#d': [lookupId], since: sinceS }, on),
  openBag: openWithSealed,
  verify: verifyOnce,
  mutes: () => useMutes.getState().muted,
  storage: (() => { try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null } })(),
}
let deps: AuroraDeps = APP_DEPS

/**
 * Where the room read stands: where the one you spectate stands, their chain's head or where they were last seen
 * (lib/buildCursor.ts avatarInBuild); else your head, the walk's gibson while walking (ownStand).
 */
export function roomFocus(cs: CyberspaceState): Position {
  return (cs.spectate ? avatarInBuild(cs, null)?.position : null) ?? ownStand(cs)
}
/** For tests: replace what the store reaches (null for the app's own). */
export function setAuroraDeps(next: Partial<AuroraDeps> | null): void { deps = next ? { ...APP_DEPS, ...next } : APP_DEPS }

/** Where you stand, as the room read takes it (the Region Marker reads the rooms next door from here). */
export const roomHead = (): Position => deps.head()
/** A bag's entries with its own sealed entries opened, as the room read opens them (a room next door's, for the Region Marker). */
export const openRoomBag = (bag: NostrEvent, key: Uint8Array): Promise<unknown[]> => deps.openBag(bag, key)

/** A bag's entries, with the items of its own sealed entries opened (§8.8.7: a reader reads both). */
async function openWithSealed(bag: NostrEvent, key: Uint8Array): Promise<unknown[]> {
  const entries = await bagEntries(bag, key)
  if (!entries.some((e) => isReference(e) && sealedRefParts(e)?.pubkey === bag.pubkey)) return entries
  const learned = await learnSealed(entries, bag.pubkey, key, resolveReference).catch(() => new Map())
  return [...entries.filter((e) => !isReference(e)), ...[...learned.values()].map((x) => x.item)]
}

// ---- the room you stand in ----

interface Current {
  lookupId: string
  key: Uint8Array
  keyHex: string
  base: Position
  bags: Map<string, NostrEvent>
  opened: Map<string, unknown[]>
  stop: (() => void) | null
  /** A read under way or due. */
  evalSeq: number
  /** The relays have answered for this room. */
  answered: boolean
}

let current: Current | null = null
/** The room being entered: its base, while its key is derived. */
let entering: string | null = null
/** Per room, the newest bag created_at seen of each author this visit (§8.8.5, never older). */
const seenByRoom = new Map<string, Map<string, number>>()
const gate = new ChangeGate<RoomAurora>()
let gateTimer: ReturnType<typeof setTimeout> | null = null
let evalTimer: ReturnType<typeof setTimeout> | null = null

const baseKey = (b: Position): string => `${b.x}:${b.y}:${b.z}`

/**
 * The room you stand in, as read here, for the gravity wells (store/useGravityWells.ts): the same bags opened once
 * for both (DECK-0010 §8.12.8 reads them as §8.8.7 does). Null when the room was left.
 */
export interface RoomBags {
  lookupId: string
  key: Uint8Array
  base: Position
  /** Each author's newest bag of the room, as kept. */
  bags: readonly NostrEvent[]
  /** A bag's entries, sealed ones opened, read once per bag. */
  open: (bag: NostrEvent) => Promise<readonly unknown[]>
  /** Whether you still stand in this room. */
  alive: () => boolean
  /** Whether the relays have answered for this room, `bags` holding what they had. */
  answered: boolean
}
const roomListeners = new Set<(r: RoomBags | null) => void>()
/** Hear every read of the room you stand in (null: it was left). Returns how to stop. */
export function onRoomBags(fn: (r: RoomBags | null) => void): () => void {
  roomListeners.add(fn)
  return () => { roomListeners.delete(fn) }
}
/** The room you stand in now, once its key is known: its lookup id, key and base corner. */
export function roomNow(): { lookupId: string; key: Uint8Array; base: Position } | null {
  return current ? { lookupId: current.lookupId, key: current.key, base: current.base } : null
}
/** Read the room you stand in again now (your own wells changed, or their mutes). */
export function readRoomAgain(): void {
  if (current) void evaluate(current)
}
function tellRoom(c: Current | null): void {
  if (roomListeners.size === 0) return
  const r: RoomBags | null = c ? {
    lookupId: c.lookupId,
    key: c.key,
    base: c.base,
    bags: [...c.bags.values()],
    open: async (bag) => {
      const had = c.opened.get(bag.id)
      if (had) return had
      const entries = await deps.openBag(bag, c.key).catch(() => [] as unknown[])
      c.opened.set(bag.id, entries)
      return entries
    },
    alive: () => current === c,
    answered: c.answered,
  } : null
  for (const fn of [...roomListeners]) { try { fn(r) } catch { /* a listener's own trouble */ } }
}

function bump(patch: Partial<AurorasState>): void {
  useAuroras.setState((s) => ({ ...patch, version: s.version + 1 }))
}

/** Look at where you stand: a new room is entered (its key, its bags), the same one changes nothing. */
export function checkRoom(): void {
  const head = deps.head()
  const base = roomBaseOf(head)
  const k = baseKey(base)
  if (current && baseKey(current.base) === k) return
  if (entering === k) return
  entering = k
  void deps.regionKey(head).then((rk) => {
    if (entering !== k) return
    entering = null
    enterRoom({ lookupId: rk.lookupId, key: rk.key, base })
  }).catch(() => { if (entering === k) entering = null })
}

/** Enter a room whose key is known: everything of the last one let go, this one's bags read and listened for. */
export function enterRoom(r: { lookupId: string; key: Uint8Array; base: Position }): void {
  leaveRoom()
  const c: Current = { lookupId: r.lookupId, key: r.key, keyHex: bytesToHex(r.key), base: r.base, bags: new Map(), opened: new Map(), stop: null, evalSeq: 0, answered: false }
  current = c
  gate.clear()
  bump({ room: { lookupId: r.lookupId, base: r.base }, standing: [], sky: null, seen: null, entered: useAuroras.getState().entered + 1 })
  // Yours from this device at once (LOCAL, or before any relay answers).
  void evaluate(c)
  try {
    c.stop = deps.subscribeBags(r.lookupId, Math.floor(deps.now() / 1000) - 5, (ev) => { if (current === c && takeBag(c, ev)) evaluateSoon() })
  } catch { c.stop = null }
  readRoomBags(r.lookupId).then(({ events, answered }) => {
    if (current !== c) return
    let any = false
    for (const ev of events) if (takeBag(c, ev)) any = true
    c.answered = answered
    // Nothing new: the wells are told all the same that this is all of it.
    if (any) void evaluate(c)
    else tellRoom(c)
  }).catch(() => { /* no relay answered: yours from this device stands */ })
}

/** The read of a room's bags under way, by lookup id: one at a time, a room entered again while it runs waits on it. */
const reading = new Map<string, Promise<BagsRead>>()

/** A room's bags, read once at a time; the read stops when you are no longer in that room. */
function readRoomBags(lookupId: string): Promise<BagsRead> {
  const under = reading.get(lookupId)
  if (under) return under
  let stopped = false
  const alive = (): boolean => { if (current?.lookupId === lookupId) return true; stopped = true; return false }
  const p: Promise<BagsRead> = deps.readBags(lookupId, alive).then((read) => {
    if (reading.get(lookupId) === p) reading.delete(lookupId)
    // Stopped when the room was left, and entered again before the answer: that answer is partial, so read anew.
    return stopped && current?.lookupId === lookupId ? readRoomBags(lookupId) : read
  }, (err: unknown) => {
    if (reading.get(lookupId) === p) reading.delete(lookupId)
    throw err
  })
  reading.set(lookupId, p)
  return p
}

function leaveRoom(): void {
  ownActed = false
  if (current?.stop) { try { current.stop() } catch { /* gone */ } }
  if (current) tellRoom(null)
  current = null
  if (gateTimer !== null) clearTimeout(gateTimer)
  gateTimer = null
  if (evalTimer !== null) clearTimeout(evalTimer)
  evalTimer = null
}

/** A bag of the room in: kept when it is its author's newest, never older than one seen (§8.8.5). Whether it changed anything. */
export function takeBag(c: Pick<Current, 'lookupId' | 'bags'>, ev: NostrEvent): boolean {
  if (ev.kind !== HIDDEN_KIND || dOf(ev) !== c.lookupId) return false
  let seen = seenByRoom.get(c.lookupId)
  if (!seen) { seen = new Map(); seenByRoom.set(c.lookupId, seen) }
  const floor = seen.get(ev.pubkey)
  if (floor !== undefined && ev.created_at < floor) return false
  const had = c.bags.get(ev.pubkey)
  if (had && !(ev.created_at > had.created_at || (ev.created_at === had.created_at && ev.id < had.id))) return false
  c.bags.set(ev.pubkey, ev)
  seen.set(ev.pubkey, Math.max(floor ?? 0, ev.created_at))
  return true
}

/** Read the room again soon: several changes together are one read. */
function evaluateSoon(ms = 250): void {
  if (evalTimer !== null) return
  evalTimer = setTimeout(() => { evalTimer = null; if (current) void evaluate(current) }, ms)
}

/** The mutes that bear on room `lookupId`. */
export function mutesIn(lookupId: string): AuroraMutes {
  const m = deps.mutes()
  const auroras = new Set<string>()
  for (const k of m.auroras ?? []) {
    const [owner, lookup] = k.split(':')
    if (lookup === lookupId) auroras.add(owner)
  }
  return { owners: m.pubkeys, auroras }
}

/** Your newest entry of a room: this device's, or a relay's when it is newer (another device of yours changed it). */
function newestOwn(me: string, c: Current, relayEntries: readonly unknown[]): OwnAurora | null {
  const local = ownAuroraIn(me, c.lookupId)
  const mine = relayEntries.filter((e): e is NostrEvent => !!e && typeof e === 'object' && !Array.isArray(e) && (e as NostrEvent).kind === AURORA_KIND && (e as NostrEvent).pubkey === me)
  const relay = mine.reduce<NostrEvent | null>((a, b) => (!a || b.created_at > a.created_at ? b : a), null)
  if (relay && (!local || relay.created_at > local.entry.created_at)) {
    const row: OwnAurora = { entry: relay, keyHex: c.keyHex, published: true, changedAt: local?.changedAt ?? 0 }
    keepOwnAurora(me, c.lookupId, row)
    return row
  }
  return local
}

/** The room's Auroras read again, through the gate, into the store. */
async function evaluate(c: Current): Promise<void> {
  const seq = ++c.evalSeq
  const me = deps.me()
  const nowS = Math.floor(deps.now() / 1000)
  const mutes = mutesIn(c.lookupId)
  const ctx = (bag: Pick<NostrEvent, 'pubkey' | 'created_at'>): ReadContext => ({ bagPubkey: bag.pubkey, bagCreatedAt: bag.created_at, roomBase: c.base, nowS, verify: deps.verify })
  const open = async (bag: NostrEvent): Promise<readonly unknown[]> => {
    const had = c.opened.get(bag.id)
    if (had) return had
    const entries = await deps.openBag(bag, c.key).catch(() => [] as unknown[])
    c.opened.set(bag.id, entries)
    return entries
  }
  const read = await readRoom([...c.bags.values()], { me, mutes, open, read: (e, bag) => readAuroraEntry(e, ctx(bag)) })
  if (current !== c || seq !== c.evalSeq) return
  // Yours: the newest of this device's and the relays', read as any other (a bag dated at the entry's own time).
  if (me) {
    const relayBag = c.bags.get(me)
    const own = newestOwn(me, c, relayBag ? c.opened.get(relayBag.id) ?? [] : [])
    if (own) {
      const a = readAuroraEntry(own.entry, ctx({ pubkey: me, created_at: Math.max(own.entry.created_at, relayBag?.created_at ?? 0) }))
      read.owners.set(me, a && !a.out ? a : null)
    }
  }
  const now = deps.now()
  // Others' changes are held to one a minute (§8.8.10). Yours show at once: picked up, its stone and its sky are gone
  // then, not a minute after you placed it (owner, 2026-12-18: "it was still sitting right there").
  for (const [owner, a] of read.owners) {
    const shown = a ? { ...a, c: positionHex(a.at, a.plane) } : null
    if (owner === me) gate.set(owner, shown, now)
    else gate.offer(owner, shown, now)
  }
  // An owner met before but absent from this read: muted ones were left out of it (§8.8.8), so they are let go and met
  // anew when unmuted; any other (their bag lost the entry, or fell past the cap) has none now, and their sky fades out.
  for (const owner of gate.owners()) {
    if (read.owners.has(owner)) continue
    if (owner !== me && mutedHere(owner, mutes)) gate.forget(owner)
    else if (owner === me) gate.set(owner, null, now)
    else gate.offer(owner, null, now)
  }
  publish(c, true)
  tellRoom(c)
}

/**
 * What the gate has applied, into the store; the next waiting change timed. `read`: called by a read of the room (the
 * one that carries your own placing or pick-up), not by the gate releasing a change that waited or by the chip.
 */
function publish(c: Current, read = false): void {
  if (current !== c) return
  const standing = gate.all().flatMap(([, a]) => (a ? [a] : []))
  const me = deps.me()
  const off = useAuroras.getState().off
  const mutes = mutesIn(c.lookupId)
  // Spectating: the sky they see, their own first; but never one you muted or set aside.
  const watched = deps.watched()
  const seen = watched && watched !== me
    ? viewerSees(standing.filter((a) => a.owner !== watched || (!off.has(watched) && !mutedHere(watched, mutes))), watched, mutes, off)
    : viewerSees(standing, me, mutes, off)
  const byHand = read && ownActed
  if (byHand) ownActed = false
  bump({ standing, sky: seen?.color ?? null, seen: seen?.owner ?? null, ...(byHand ? { acted: useAuroras.getState().acted + 1 } : {}) })
  if (gateTimer !== null) clearTimeout(gateTimer)
  gateTimer = null
  const due = gate.nextDue()
  if (due !== null) {
    gateTimer = setTimeout(() => {
      gateTimer = null
      if (current !== c) return
      gate.tick(deps.now())
      publish(c)
    }, Math.max(0, due - deps.now()) + 5)
  }
}

// ---- yours ----

/** The colour you last picked, kept on this device: every new placement starts in it (never derived from a place). */
const COLOR_KEY = (me: string): string => `onosendai:aurora-color:${me}`
export function lastColor(me: string): string {
  try {
    const c = deps.storage?.getItem(COLOR_KEY(me))
    return c && /^#[0-9a-f]{6}$/.test(c) ? c : DEFAULT_AURORA_COLOR
  } catch { return DEFAULT_AURORA_COLOR }
}
function keepColor(me: string, c: string): void {
  try { deps.storage?.setItem(COLOR_KEY(me), c) } catch { /* this visit only */ }
}

/** The fields an entry of yours says, or null when it is not one this reads. */
function fieldsOf(e: NostrEvent): (AuroraFields & { out: boolean }) | null {
  const place = placeOf(e)
  const color = e.tags.find((t) => t[0] === 'color')?.[1]
  const placed = Number(e.tags.find((t) => t[0] === 'placed')?.[1])
  if (!place || typeof color !== 'string' || !Number.isSafeInteger(placed)) return null
  return { at: place.at, plane: place.plane, color, placed, out: e.tags.some((t) => t[0] === 'status' && t[1] === 'out') }
}

/** Your entries standing now, by room lookup id. */
export function ownStanding(me: string): Array<{ lookupId: string; fields: AuroraFields; row: OwnAurora }> {
  return Object.entries(ownAuroras(me)).flatMap(([lookupId, row]) => {
    const f = fieldsOf(row.entry)
    return f && !f.out ? [{ lookupId, fields: f, row }] : []
  })
}

/** How many of `held` Auroras are in the bag: those not standing in a room. */
export function aurorasFree(held: number, me: string): number {
  return Math.max(0, held - ownStanding(me).length)
}

/** Your Aurora standing in the cell `at` (in `plane`): its room's lookup id, or null. */
export function ownAuroraStandingAt(at: Position, plane: Plane): string | null {
  const me = deps.me()
  if (!me) return null
  const hit = ownStanding(me).find((o) => o.fields.plane === plane && o.fields.at.x === at.x && o.fields.at.y === at.y && o.fields.at.z === at.z)
  return hit?.lookupId ?? null
}

/** Your Aurora in the room you stand in, standing, or null. */
export function ownHere(): { lookupId: string; fields: AuroraFields; row: OwnAurora } | null {
  const me = deps.me()
  const c = current
  if (!me || !c) return null
  return ownStanding(me).find((o) => o.lookupId === c.lookupId) ?? null
}

/** How long before your Aurora here may change colour again, ms (0 when it may now). */
export function colorWaitMs(lookupId: string | null = current?.lookupId ?? null): number {
  const me = deps.me()
  if (!me || !lookupId) return 0
  const row = ownAuroraIn(me, lookupId)
  if (!row) return 0
  return Math.max(0, row.changedAt + CHANGE_GAP_MS - deps.now())
}

let writing = false
/** Your own Aurora was placed or picked up in this room and the read that shows it is still to be published. */
let ownActed = false

/** Whether a write of yours is under way. */
export function auroraBusy(): boolean { return writing }

/**
 * One new version of your entry in room `lookupId`, signed, kept here, then written into your bag of the room. A
 * write that fails puts the entry back as it was, so nothing you were told did not happen rides a later rewrite.
 */
async function writeOwn(lookupId: string, key: Uint8Array, f: AuroraFields & { createdAt: number; out?: boolean }, changed: boolean, byHand = false): Promise<boolean> {
  const me = deps.me()
  const prev = ownAuroraIn(me, lookupId)
  writing = true
  try {
    let entry: NostrEvent
    try { entry = await deps.sign(auroraTemplate(f)) } catch { sayHook('Your signer did not sign it.'); return false }
    if (entry.pubkey !== me || deps.me() !== me) return false
    setOwnAurora(me, lookupId, { entry, keyHex: bytesToHex(key), published: prev?.published ?? false, changedAt: changed ? deps.now() : prev?.changedAt ?? 0 })
    // Signed, and in the room you stand in: the read that shows it is your own hand's (a slow signer changes nothing;
    // a refused one, or another room, never gets here).
    if (current?.lookupId === lookupId) { if (byHand) ownActed = true; void evaluate(current) }
    try {
      const r = await deps.write(entry, key, lookupId, { at: f.at, plane: f.plane })
      if (r.published) setOwnAurora(me, lookupId, { ...ownAuroraIn(me, lookupId)!, published: true })
      else if (r.reason) sayHook(r.reason)
      return true
    } catch (err) {
      setOwnAurora(me, lookupId, prev)
      if (current?.lookupId === lookupId) { if (byHand) ownActed = true; void evaluate(current) }
      sayHook(err instanceof Error ? err.message : 'It could not be placed.')
      return false
    }
  } finally {
    writing = false
  }
}

/**
 * Place an Aurora at `at` (cyberspace coordinates, in `plane`), from the hotbar: null when it began, else why not, in
 * a few words. Only within PLACE_NEAR of `head` on each axis. In a room where yours stands already, it moves there
 * (placing again, the same entry, a new placement time: §8.8.6); anywhere else it needs one in the bag.
 */
export function placeAurora(at: Position, plane: Plane, head: Position, held = Infinity): string | null {
  const me = deps.me()
  if (!me) return NOT_YOURS
  const far = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) > PLACE_NEAR
  if (far(at.x, head.x) || far(at.y, head.y) || far(at.z, head.z)) return TOO_FAR
  if (writing) return BUSY
  const base = roomBaseOf(at)
  const here = ownStanding(me).find((o) => inRoom(o.fields.at, base))
  if (!here && aurorasFree(held, me) <= 0) return NONE_LEFT
  writing = true
  void (async () => {
    let rk: { key: Uint8Array; lookupId: string }
    try {
      rk = current && baseKey(current.base) === baseKey(base) ? { key: current.key, lookupId: current.lookupId } : await deps.regionKey(at)
    } catch { writing = false; sayHook('It could not be placed.'); return }
    writing = false
    // The same entry re-used, its colour kept (or the colour you last picked), a new placement time.
    const was = ownAuroraIn(me, rk.lookupId)
    const color = (was && fieldsOf(was.entry)?.color) || lastColor(me)
    await writeOwn(rk.lookupId, rk.key, placingFields(at, plane, color, Math.floor(deps.now() / 1000)), true, true)
  })()
  return null
}

/** Change your Aurora's colour in the room you stand in: null when it began, else why not. One change a minute. */
export function recolourAurora(color: string): string | null {
  const me = deps.me()
  const own = ownHere()
  const c = current
  if (!me || !own || !c) return NOT_YOURS
  if (!/^#[0-9a-f]{6}$/.test(color)) return 'That is not a color.'
  if (writing) return BUSY
  const wait = colorWaitMs(c.lookupId)
  if (wait > 0) return nextChangeWords(wait)
  keepColor(me, color)
  if (color === own.fields.color) return null
  void writeOwn(c.lookupId, c.key, recolourFields(own.fields, color, Math.floor(deps.now() / 1000)), true)
  return null
}

/** Pick your Aurora up (room `lookupId`, the room you stand in by default): marked out, back in the bag. */
export async function pickUpAurora(lookupId: string | null = current?.lookupId ?? null): Promise<boolean> {
  const me = deps.me()
  if (!me || !lookupId || writing) return false
  const row = ownAuroraIn(me, lookupId)
  const f = row ? fieldsOf(row.entry) : null
  if (!row || !f || f.out) return false
  return writeOwn(lookupId, hexToBytes(row.keyHex), pickUpFields(f, Math.floor(deps.now() / 1000)), false, true)
}

// ---- the chip's own ----

/** Set one aside for this session, or bring it back. */
export function toggleAurora(owner: string): void {
  const off = new Set(useAuroras.getState().off)
  if (off.has(owner)) off.delete(owner)
  else off.add(owner)
  bump({ off })
  if (current) publish(current)
}

/** Mute one Aurora, this room's and its twin's, in the private half of your mute list. */
export async function muteAurora(owner: string): Promise<string | null> {
  const room = useAuroras.getState().room
  if (!room) return null
  const r = await useMutes.getState().muteAurora(owner, room.lookupId)
  if (!r.ok) return r.reason
  if (current) void evaluate(current)
  return null
}

/** Whether `owner`'s Aurora in the room you stand in is muted, by the owner or by the Aurora. */
export function auroraMuted(owner: string, lookupId: string, muted: { pubkeys: ReadonlySet<string>; auroras?: ReadonlySet<string> }): boolean {
  return muted.pubkeys.has(owner) || !!muted.auroras?.has(auroraMuteKey(owner, lookupId))
}

// ---- the loop ----

let started = false
let roomTimer: ReturnType<typeof setInterval> | null = null
const unsubs: Array<() => void> = []

/** Keep the room you stand in read while the app is open. */
export function startAuroras(): void {
  if (started) return
  started = true
  checkRoom()
  // Where you stand moves often; the room changes seldom. Looked at a few times a second at most.
  let last = 0
  unsubs.push(useCyberspace.subscribe((s, p) => {
    if (s.identity.pubkey !== p.identity.pubkey) { seenByRoom.clear(); leaveRoom(); bump({ room: null, standing: [], sky: null, seen: null }); checkRoom(); return }
    if (s.position === p.position && s.cursor === p.cursor && s.walking === p.walking && s.standing === p.standing && s.spectate === p.spectate) return
    const t = deps.now()
    if (t - last < 250) return
    last = t
    checkRoom()
  }))
  roomTimer = setInterval(checkRoom, 2000)
  unsubs.push(useMutes.subscribe((s, p) => { if (s.muted !== p.muted && current) void evaluate(current) }))
  unsubs.push(onOwnAuroras(() => bump({})))
}

/** For tests: everything forgotten. */
export function resetAurorasForTest(): void {
  leaveRoom()
  for (const u of unsubs.splice(0)) u()
  if (roomTimer !== null) clearInterval(roomTimer)
  roomTimer = null
  started = false
  entering = null
  writing = false
  ownActed = false
  seenByRoom.clear()
  reading.clear()
  gate.clear()
  useAuroras.setState({ room: null, standing: [], off: new Set(), sky: null, seen: null, entered: 0, acted: 0, version: 0 })
}

/** For tests: read the room again now. */
export async function evaluateNowForTest(): Promise<void> {
  if (evalTimer !== null) { clearTimeout(evalTimer); evalTimer = null }
  if (current) await evaluate(current)
}

/** For tests: the gate's waiting changes applied as if their minute were up. */
export function tickGateForTest(): void {
  if (!current) return
  gate.tick(deps.now())
  publish(current)
}
