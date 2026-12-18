/**
 * auroraEntry.ts - the Aurora as a bag entry (DECK-0010 §8.8, as reworked by cyberspace #144; the owner's rulings of
 * 2026-12-15 and 2026-12-16), and how a reader picks the one a viewer sees. Pure: no store, no relay, no signer.
 *
 * Where it stands. A placed Aurora is a `kind 3344` entry, signed by its owner, inline in the owner's ordinary bag of
 * the room (`kind 33330`, `d` = the room's lookup id at height 12, sealed with the room's region key). It is never
 * published on its own. A room and its twin share one lookup id and one key, so they share one bag per author and one
 * sky; the entry's `C` names the plane the Aurora itself stands in.
 *
 * The entry's tags, and no others (a writer writes nothing else; a reader ignores a tag it does not know):
 *   ["version", "1"], ["C", <coord>], ["color", "#rrggbb"], ["placed", "<seconds>"], ["status", "out"] (picked up
 *   only), ["-"].
 *
 * The life of one: placed (`placed` = its own created_at), its colour changed (same C and placed), picked up (the
 * same, with status out: never removed, never a NIP-09 deletion), placed again (the mark cleared, a NEW placed).
 *
 * What a reader keeps (§8.8.7): per author's newest bag, every 3344 entry that is signed by the bag's author and
 * verifies, carries each required tag exactly once with a well-formed value, stands inside the room or its twin, in a
 * bag at most 300 s ahead of the reader's clock, with placed <= created_at <= the bag's. Picked-up and failed entries
 * are left out; among the owner's others, the earliest placed (then the lower id). One per owner for a room and its
 * twin.
 *
 * Which one a viewer sees (§8.8.8): your own when you have one standing; else the first: the smallest placed, ties to
 * the lower owner pubkey, leaving out muted owners and muted Auroras (["aurora", owner, lookup] in the private half of
 * the mute list). First one wins (owner, 2026-12-15): a later Aurora never pushes an earlier one aside.
 *
 * How many are checked (§8.8.8): at most 64 per room, the bags opened oldest first, muted ones left out before they
 * count, a bag with no Aurora entry not counted, and the viewer's own always checked and never counted.
 */

import { getEventHash } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord, type Plane } from 'cyberspace-core'
import { positionHex, type EventTemplate, type NostrEvent } from '../events'
import type { Position } from '../space'

/** The entry's kind: an item kind, like the card's 3343, never published alone. */
export const AURORA_KIND = 3344
/** A room's height: the chat height, the reach of a passive scan. */
export const AURORA_HEIGHT = 12
/** The rules this reads and writes. */
export const AURORA_VERSION = '1'
/** How far ahead of the reader's clock a bag may be dated, seconds (§8.8.7 check 3). */
export const FUTURE_SLACK_S = 300
/** The most Aurora entries a reader checks in one room, the viewer's own aside (§8.8.8). */
export const ROOM_CHECKS = 64
/** The mute list's tag for one Aurora (§8.8.8): ["aurora", <owner pubkey>, <lookup id>], private only. */
export const AURORA_MUTE_TAG = 'aurora'
/** The colour an Aurora is placed in before its owner ever picks one: a deep violet blue (the spec's own example). */
export const DEFAULT_AURORA_COLOR = '#3a2fd0'

const HEX64 = /^[0-9a-f]{64}$/
const SIG = /^[0-9a-f]{128}$/
const COLOR = /^#[0-9a-f]{6}$/
const SECONDS = /^(0|[1-9]\d{0,11})$/

/** What an entry says, as a writer writes it. */
export interface AuroraFields {
  at: Position
  plane: Plane
  color: string
  placed: number
}

/** The entry's template: exactly the spec's tags, in its order (§8.8.4). Unsigned. */
export function auroraTemplate(f: AuroraFields & { createdAt: number; out?: boolean }): EventTemplate {
  return {
    kind: AURORA_KIND,
    created_at: f.createdAt,
    content: '',
    tags: [
      ['version', AURORA_VERSION],
      ['C', positionHex(f.at, f.plane)],
      ['color', f.color],
      ['placed', String(f.placed)],
      ...(f.out ? [['status', 'out']] : []),
      ['-'],
    ],
  }
}

/** Whether a colour is one the entry may carry: `#` and six lowercase hex digits. */
export function isAuroraColor(c: unknown): c is string {
  return typeof c === 'string' && COLOR.test(c)
}

/** A colour as the entry writes it, or null: `#RGB`, `#rrggbb` in any case. */
export function tidyColor(c: string): string | null {
  const s = c.trim().toLowerCase()
  if (COLOR.test(s)) return s
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`
  return null
}

/**
 * The entry for placing: a new placement, its `placed` its own created_at, never carrying an older one (§8.8.6,
 * placing again: a picked-up Aurora must not keep its place in the order while it was away).
 */
export function placingFields(at: Position, plane: Plane, color: string, nowS: number): AuroraFields & { createdAt: number } {
  return { at, plane, color, placed: nowS, createdAt: nowS }
}

/** The entry for a colour change: the same C and placed, written now. A change never moves its place in the order. */
export function recolourFields(was: AuroraFields, color: string, nowS: number): AuroraFields & { createdAt: number } {
  return { at: was.at, plane: was.plane, color, placed: was.placed, createdAt: Math.max(nowS, was.placed) }
}

/** The entry for picking up: everything the same, marked out, written now. */
export function pickUpFields(was: AuroraFields, nowS: number): AuroraFields & { createdAt: number; out: true } {
  return { at: was.at, plane: was.plane, color: was.color, placed: was.placed, createdAt: Math.max(nowS, was.placed), out: true }
}

/** An Aurora entry as a reader holds it once checked. */
export interface Aurora {
  /** The owner: the entry's and the bag's pubkey. */
  owner: string
  /** The entry's id. */
  id: string
  at: Position
  plane: Plane
  color: string
  placed: number
  createdAt: number
  /** Picked up (status out): stands for nothing. */
  out: boolean
}

/** What a reader checks an entry against: the bag that holds it, the room, and its clock. */
export interface ReadContext {
  bagPubkey: string
  bagCreatedAt: number
  /** The room's base corner: each axis aligned to 2^12. Either plane: the twin is the same room. */
  roomBase: Position
  nowS: number
  /** The signature check (verifiedSigs.verifyOnce in the app). */
  verify: (ev: NostrEvent) => boolean
}

/** Whether a cyberspace position lies in the room whose base is `base` (height 12, either plane). */
export function inRoom(at: Position, base: Position): boolean {
  const h = BigInt(AURORA_HEIGHT)
  return (at.x >> h) === (base.x >> h) && (at.y >> h) === (base.y >> h) && (at.z >> h) === (base.z >> h)
}

/** The room's base corner holding a position: each axis aligned down to 2^12. */
export function roomBaseOf(at: Position): Position {
  const h = BigInt(AURORA_HEIGHT)
  return { x: (at.x >> h) << h, y: (at.y >> h) << h, z: (at.z >> h) << h }
}

/** The one tag of this name, when there is exactly one and it has exactly two elements; undefined when none; null when malformed. */
function oneTag(tags: readonly unknown[], name: string): string | undefined | null {
  const all = tags.filter((t): t is unknown[] => Array.isArray(t) && t[0] === name)
  if (all.length === 0) return undefined
  if (all.length > 1) return null
  const t = all[0]
  return t.length === 2 && typeof t[1] === 'string' ? t[1] : null
}

/**
 * An entry checked as §8.8.7 asks, or null when it fails any check (ignored alone; never an error shown). A bag entry
 * of another kind is null too. Checks 1 to 4: signed by the bag's author and verifying; each required tag exactly
 * once and well formed; inside the room or its twin; the bag not dated more than 300 s ahead; placed <= created_at <=
 * the bag's.
 */
export function readAuroraEntry(e: unknown, ctx: ReadContext): Aurora | null {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null
  const ev = e as Partial<NostrEvent>
  if (ev.kind !== AURORA_KIND) return null
  // 1. A signed item of the bag's author, whose signature verifies.
  if (typeof ev.id !== 'string' || !HEX64.test(ev.id) || typeof ev.sig !== 'string' || !SIG.test(ev.sig)) return null
  if (ev.pubkey !== ctx.bagPubkey || typeof ev.pubkey !== 'string' || !HEX64.test(ev.pubkey)) return null
  if (!Number.isSafeInteger(ev.created_at) || typeof ev.content !== 'string' || !Array.isArray(ev.tags)) return null
  if (!ev.tags.every((t) => Array.isArray(t) && t.every((x) => typeof x === 'string'))) return null
  const event = ev as NostrEvent
  try { if (getEventHash(event) !== event.id) return null } catch { return null }
  if (!ctx.verify(event)) return null
  // 2. The tags: version known, C, color, placed exactly once each; status, when there, exactly once and `out`.
  const version = oneTag(event.tags, 'version')
  if (version !== AURORA_VERSION) return null
  const c = oneTag(event.tags, 'C')
  const color = oneTag(event.tags, 'color')
  const placedRaw = oneTag(event.tags, 'placed')
  const status = oneTag(event.tags, 'status')
  if (typeof c !== 'string' || !HEX64.test(c) || !isAuroraColor(color) || typeof placedRaw !== 'string' || !SECONDS.test(placedRaw)) return null
  if (status === null || (status !== undefined && status !== 'out')) return null
  let at: Position
  let plane: Plane
  try {
    const p = coordToXyz(hexToCoord(c))
    at = { x: p.x, y: p.y, z: p.z }
    plane = p.plane
  } catch { return null }
  if (!inRoom(at, ctx.roomBase)) return null
  // 3. The bag not dated ahead of the reader's clock by more than the slack.
  if (ctx.bagCreatedAt > ctx.nowS + FUTURE_SLACK_S) return null
  // 4. placed <= created_at <= the bag's created_at.
  const placed = Number(placedRaw)
  if (placed > event.created_at || event.created_at > ctx.bagCreatedAt) return null
  return { owner: event.pubkey, id: event.id, at, plane, color, placed, createdAt: event.created_at, out: status === 'out' }
}

/**
 * The owner's one Aurora for a room and its twin (§8.8.7, One Aurora per owner): picked-up entries left out first
 * (checks already dropped the failed ones), then the earliest placed, then the lower entry id. Null when none stands.
 */
export function oneStanding(entries: readonly Aurora[]): Aurora | null {
  let best: Aurora | null = null
  for (const a of entries) {
    if (a.out) continue
    if (!best || a.placed < best.placed || (a.placed === best.placed && a.id < best.id)) best = a
  }
  return best
}

/** The order of §8.8.8: smaller placed first, then the lower owner pubkey. */
export function firstOrder(a: Pick<Aurora, 'placed' | 'owner'>, b: Pick<Aurora, 'placed' | 'owner'>): number {
  if (a.placed !== b.placed) return a.placed - b.placed
  return a.owner < b.owner ? -1 : a.owner > b.owner ? 1 : 0
}

/** What a viewer has muted, for one room: owners (`p`) and single Auroras (`aurora` tags naming this room). */
export interface AuroraMutes {
  owners: ReadonlySet<string>
  /** Owners whose Aurora in this room (and its twin) is muted. */
  auroras: ReadonlySet<string>
}

/** Whether an owner's Aurora in this room is muted, by the owner or by the Aurora. */
export function mutedHere(owner: string, m: AuroraMutes): boolean {
  return m.owners.has(owner) || m.auroras.has(owner)
}

/**
 * The first of a room's standing Auroras (one per owner), muted ones left out; null when none remains. The order is
 * total, so every reader with the same bags gets the same first.
 */
export function firstAurora<T extends Pick<Aurora, 'placed' | 'owner'>>(standing: readonly T[], m: AuroraMutes): T | null {
  let best: T | null = null
  for (const a of standing) {
    if (mutedHere(a.owner, m)) continue
    if (!best || firstOrder(a, best) < 0) best = a
  }
  return best
}

/**
 * What a viewer sees (§8.8.8): their own standing Aurora, whatever its place in the order; else the first of the
 * others not muted and not set aside (`off`: the chip's toggle, this session only); null for the client's own sky.
 */
export function viewerSees<T extends Pick<Aurora, 'placed' | 'owner'>>(standing: readonly T[], me: string, m: AuroraMutes, off: ReadonlySet<string> = new Set()): T | null {
  const own = me ? standing.find((a) => a.owner === me) : undefined
  if (own) return own
  return firstAurora(standing.filter((a) => !off.has(a.owner)), m)
}

/** The mute list's tag for an owner's Aurora in a room (§8.8.8). */
export function auroraMuteTag(owner: string, lookupId: string): [string, string, string] {
  return [AURORA_MUTE_TAG, owner, lookupId]
}

/** The owners whose Aurora in room `lookupId` the mute list's tags mute (either half: a reader leaves out both). */
export function auroraMutesIn(tags: readonly unknown[], lookupId: string): Set<string> {
  const out = new Set<string>()
  for (const t of tags) {
    if (!Array.isArray(t) || t[0] !== AURORA_MUTE_TAG || typeof t[1] !== 'string' || typeof t[2] !== 'string') continue
    const owner = t[1].trim().toLowerCase()
    if (HEX64.test(owner) && t[2].trim().toLowerCase() === lookupId) out.add(owner)
  }
  return out
}

/** A bag as the reader keeps it: newest of its author. */
export interface RoomBag {
  pubkey: string
  id: string
  created_at: number
}

/**
 * Each author's newest bag, by created_at then the lower id (§8.8.5), never older than one this reader has already
 * seen of that author in this room (`seen`, by pubkey: the newest created_at met, updated in place). A republished
 * old bag therefore cannot stand a picked-up Aurora again.
 */
export function newestBags<T extends RoomBag>(events: readonly T[], seen: Map<string, number>): T[] {
  const by = new Map<string, T>()
  for (const e of events) {
    const had = by.get(e.pubkey)
    if (!had || e.created_at > had.created_at || (e.created_at === had.created_at && e.id < had.id)) by.set(e.pubkey, e)
  }
  const out: T[] = []
  for (const [pubkey, bag] of by) {
    const floor = seen.get(pubkey)
    if (floor !== undefined && bag.created_at < floor) continue
    seen.set(pubkey, Math.max(floor ?? 0, bag.created_at))
    out.push(bag)
  }
  return out
}

/**
 * The bags a reader opens, in order (§8.8.8): the viewer's own first, always, then everyone else's oldest first (then
 * the lower id), muted owners left out before they count.
 */
export function checkOrder<T extends RoomBag>(bags: readonly T[], me: string, m: AuroraMutes): T[] {
  const own = bags.filter((b) => b.pubkey === me)
  const rest = bags.filter((b) => b.pubkey !== me && !mutedHere(b.pubkey, m))
    .sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return [...own, ...rest]
}

/** What one room's read came to: one entry per owner checked (standing or not), and how many entries were checked. */
export interface RoomRead {
  /** By owner: the owner's one standing Aurora, or null when every entry of theirs was picked up or failed. */
  owners: Map<string, Aurora | null>
  /** Aurora entries checked toward the cap (the viewer's own aside). */
  checked: number
  /** Whether the cap stopped the read before every bag was opened. */
  capped: boolean
}

/**
 * A room's Auroras, read as §8.8.7 and §8.8.8 ask: the bags opened in checkOrder's order, each one's entries (inline
 * and sealed, as `open` gives them) checked by `read`, at most `cap` Aurora entries counted (a bag holding none
 * counts nothing; the viewer's own never counts). An owner with entries but none standing is kept as null, so a
 * pick-up is seen as a change.
 */
export async function readRoom<T extends RoomBag>(
  bags: readonly T[],
  o: { me: string; mutes: AuroraMutes; open: (bag: T) => Promise<readonly unknown[]>; read: (entry: unknown, bag: T) => Aurora | null; cap?: number },
): Promise<RoomRead> {
  const cap = o.cap ?? ROOM_CHECKS
  const owners = new Map<string, Aurora | null>()
  let checked = 0
  const order = checkOrder(bags, o.me, o.mutes)
  for (let i = 0; i < order.length; i++) {
    const bag = order[i]
    const own = bag.pubkey === o.me
    if (!own && checked >= cap) return { owners, checked, capped: true }
    let entries: readonly unknown[]
    try { entries = await o.open(bag) } catch { continue }
    const kinds = entries.filter((e) => !!e && typeof e === 'object' && !Array.isArray(e) && (e as { kind?: unknown }).kind === AURORA_KIND)
    if (kinds.length === 0) continue
    if (!own) checked += kinds.length
    const kept = kinds.map((e) => o.read(e, bag)).filter((a): a is Aurora => a !== null)
    owners.set(bag.pubkey, oneStanding(kept))
  }
  return { owners, checked, capped: false }
}

/**
 * The owner's one Aurora entry in a bag a writer is about to rewrite (§8.8.4: a writer never writes a second): among
 * `owner`'s 3344 entries, the newest written (created_at, then the lower id) is kept and every other is dropped, so a
 * relay's older copy and this device's newer one never both go back in. Entries of every other kind pass unchanged.
 */
export function oneAuroraEntry<T>(entries: readonly T[], owner: string): T[] {
  const mine = entries.filter((e): e is T & NostrEvent => isAuroraOf(e, owner))
  if (mine.length <= 1) return entries.filter((e) => !isAuroraKind(e) || isAuroraOf(e, owner))
  const keep = mine.reduce((a, b) => (b.created_at > a.created_at || (b.created_at === a.created_at && b.id < a.id) ? b : a))
  return entries.filter((e) => !isAuroraKind(e) || e === keep)
}

function isAuroraKind(e: unknown): boolean {
  return !!e && typeof e === 'object' && !Array.isArray(e) && (e as { kind?: unknown }).kind === AURORA_KIND
}

function isAuroraOf(e: unknown, owner: string): boolean {
  return isAuroraKind(e) && (e as { pubkey?: unknown }).pubkey === owner
}
