/**
 * markerEntry.ts - the Region Marker as a bag entry (DECK-0010 §8.19 as merged; the owner's rulings of 2026-12-28 to
 * 2026-12-31), and how a reader picks the one a viewer sees. Pure: no store, no relay, no signer.
 *
 * Where it stands. A placed Marker is a `kind 3346` entry, signed by its owner, inline in the owner's ordinary bag of
 * the room of its tier (`kind 33330`, `d` = that room's lookup id, sealed with that room's region key), as the
 * Aurora's 3344 and the gravity well's 3345 are. It is never published on its own. A room and its twin share one
 * lookup id, one key and one bag per author, so one Marker names both; the entry's `C` names the plane the Marker
 * itself stands in.
 *
 * Tiers (lib/marker/markerTiers.ts). A sealed tier (5 Chunk, 8 Quarter, 12 Grid, 16 Strata) stands only in the bag of
 * the room of its own height. A public tier (20 Lattice, 24 Nexus, 30 Sector) is named by a public record
 * (lib/marker/nameRecord.ts); its placed Marker, the sign, is an entry of that tier in the owner's Grid bag (h12).
 * A Grid bag can so hold one Grid Marker and one sign of each public tier, and they never compete.
 *
 * The entry's tags, and no others: ["version", "1"], ["tier", "<height>"], ["C", <coord>], ["title", <1 to 32 code
 * points>], ["placed", "<seconds>"], ["status", "out"] (picked up only), ["-"]. The description, 0 to 280 code points
 * with line feeds kept, is the entry's content.
 *
 * Its life: placed (`placed` = its own created_at), edited (the same C and placed: an edit keeps its place in the
 * order), picked up (the same, with status out: never removed, never a NIP-09 deletion), placed again (the mark
 * cleared, a NEW placed).
 *
 * Which one a viewer sees (§8.19.8), per room and tier: your own when you have one standing; else the first in the
 * Stack order of DECK-0009 §7 without the home: the owners you follow before everyone else, within a rank the
 * smallest placed, then the lower owner pubkey, then the lower entry id; muted owners, muted Markers (["marker", owner,
 * lookup] in the private half of the mute list) and those set aside for this visit left out. At most 64 entries of
 * the tier checked per room, your own bag first and never counted, then the bags of those you follow, then the rest,
 * each group oldest first; a bag with no Marker entry of the tier is not counted, and the count stops inside a bag.
 */

import { getEventHash } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord, type Plane } from 'cyberspace-core'
import { positionHex, type EventTemplate, type NostrEvent } from '../events'
import type { Position } from '../space'
import { FUTURE_SLACK_S, type RoomBag } from '../aurora/auroraEntry'
import { MARKER_TIERS, SIGN_ROOM_HEIGHT, TIER_NAMES, isPublicTier, isSealedTier, tierName } from './markerTiers'

/** The h12 room helpers, kept for callers that only know the Grid; inRoomAt and roomBaseAt take any height. */
export { inRoom, roomBaseOf } from '../aurora/auroraEntry'
export { MARKER_TIERS, PUBLIC_TIERS, SEALED_TIERS, SIGN_ROOM_HEIGHT, isPublicTier, isSealedTier, tierName, type MarkerTier } from './markerTiers'

/** Whether a position lies in the room of `height` whose base (or any gibson of it) is `base`. Either plane: twins are one room. */
export function inRoomAt(at: Position, base: Position, height: number): boolean {
  const h = BigInt(height)
  return (at.x >> h) === (base.x >> h) && (at.y >> h) === (base.y >> h) && (at.z >> h) === (base.z >> h)
}

/** The base corner of the room of `height` holding a position: each axis aligned down to 2^height. */
export function roomBaseAt(at: Position, height: number): Position {
  const h = BigInt(height)
  return { x: (at.x >> h) << h, y: (at.y >> h) << h, z: (at.z >> h) << h }
}

/** The entry's kind: an item kind, after the card's 3343, the Aurora's 3344 and the well's 3345; never published alone. */
export const MARKER_KIND = 3346
/** The Grid's height: the tier callers that know one tier mean, and the room of every sign (§8.19.12.4). */
export const MARKER_HEIGHT = 12
/** The rules this reads and writes. */
export const MARKER_VERSION = '1'
/** The Grid's tier as the tag writes it: what a writer that names no tier writes. */
export const MARKER_TIER = String(MARKER_HEIGHT)
/** Each tier's name, by the height of the region it names (owner, 2026-12-30): markerTiers.ts TIER_NAMES. */
export const MARKER_TIER_NAMES: Readonly<Record<number, string>> = TIER_NAMES
/** A tier's name, or its height as hN for a height with no name. */
export const markerTierName = (height: number): string => tierName(height)
/** The most Marker entries a reader checks in one room and its twin, the viewer's own aside (§8.19.8). */
export const MARKER_CHECKS = 64
/** The mute list's tag for one owner's Marker in one room (§8.19.8): ["marker", <owner pubkey>, <lookup id>], private only. */
export const MARKER_MUTE_TAG = 'marker'
/** A title's length, code points. */
export const TITLE_MAX = 32
/** A description's length, code points. */
export const DESCRIPTION_MAX = 280

const HEX64 = /^[0-9a-f]{64}$/
const SIG = /^[0-9a-f]{128}$/
const SECONDS = /^(0|[1-9]\d{0,11})$/
/** A height as the tier tag writes it: a decimal with no sign and no leading zeros. */
const HEIGHT = /^(0|[1-9]\d{0,3})$/

// ---------- the text (§8.19.4) ----------

/** C0 controls, DEL and C1 controls, and the two Unicode line and paragraph separators. */
const isControl = (cp: string): boolean => { const c = cp.codePointAt(0) ?? 0; return c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029 }
const isWhite = (cp: string): boolean => /^\s$/u.test(cp)

/** A string's length in code points, as the spec counts it. */
export const codePoints = (s: string): number => [...s].length

/** Why a title may not stand, or null: 1 to 32 code points, one line, no control character, not only white space. */
export function titleProblem(t: unknown): string | null {
  if (typeof t !== 'string') return 'title malformed'
  const cps = [...t]
  if (cps.length === 0) return 'title empty'
  if (cps.length > TITLE_MAX) return 'title too long'
  if (cps.some(isControl)) return 'title has a control character'
  if (cps.every(isWhite)) return 'title empty'
  return null
}

/** Why a description may not stand, or null: 0 to 280 code points, line feeds kept, no other control character. */
export function descriptionProblem(d: unknown): string | null {
  if (typeof d !== 'string') return 'content malformed'
  const cps = [...d]
  if (cps.length > DESCRIPTION_MAX) return 'description too long'
  if (cps.some((cp) => cp !== '\n' && isControl(cp))) return 'description has a control character'
  return null
}

/**
 * What a writer writes from what was typed: the title as typed, a line break the browser gave as \r\n or \r made \n,
 * and nothing else changed (never trimmed, never cased: §8.19.4). Null when it still breaks a rule.
 */
export function tidyText(title: string, description: string): { title: string; description: string } | null {
  const d = description.replace(/\r\n?/g, '\n')
  if (titleProblem(title) || descriptionProblem(d)) return null
  return { title, description: d }
}

/** A title cut for a chip: at most `max` code points, "..." at the end when it was longer. */
export function cutTitle(title: string, max: number): string {
  const cps = [...title]
  return cps.length <= max ? title : `${cps.slice(0, Math.max(1, max - 3)).join('').trimEnd()}...`
}

// ---------- the entry ----------

/** What an entry says, as a writer writes it. */
export interface MarkerFields {
  at: Position
  plane: Plane
  title: string
  description: string
  placed: number
  /** The tier the Marker names; the Grid (12) when left out, as every entry was before the other tiers. */
  tier?: number
}

/** The entry's template: exactly the spec's tags, in its order (§8.19.4). Unsigned. */
export function markerTemplate(f: MarkerFields & { createdAt: number; out?: boolean }): EventTemplate {
  return {
    kind: MARKER_KIND,
    created_at: f.createdAt,
    content: f.description,
    tags: [
      ['version', MARKER_VERSION],
      ['tier', String(f.tier ?? MARKER_HEIGHT)],
      ['C', positionHex(f.at, f.plane)],
      ['title', f.title],
      ['placed', String(f.placed)],
      ...(f.out ? [['status', 'out']] : []),
      ['-'],
    ],
  }
}

/**
 * Placing: a new placement, its `placed` its own created_at, never carrying an older one (§8.19.6). The tier is the
 * Grid unless given; a sign of a public tier is placed the same way, in the Grid bag, with the record's placed.
 */
export function placingFields(at: Position, plane: Plane, title: string, description: string, nowS: number, tier: number = MARKER_HEIGHT): MarkerFields & { createdAt: number; tier: number } {
  return { at, plane, title, description, placed: nowS, createdAt: nowS, tier }
}

/** An edit: the same C, placed and tier, written now. An edit never moves its place in the order. */
export function editFields(was: MarkerFields, title: string, description: string, nowS: number): MarkerFields & { createdAt: number; tier: number } {
  return { at: was.at, plane: was.plane, title, description, placed: was.placed, createdAt: Math.max(nowS, was.placed), tier: was.tier ?? MARKER_HEIGHT }
}

/** Picking up: everything the same, tier included, marked out, written now. */
export function pickUpFields(was: MarkerFields, nowS: number): MarkerFields & { createdAt: number; out: true; tier: number } {
  return { ...was, tier: was.tier ?? MARKER_HEIGHT, createdAt: Math.max(nowS, was.placed), out: true }
}

/** A Marker entry as a reader holds it once checked. */
export interface Marker {
  owner: string
  id: string
  at: Position
  plane: Plane
  title: string
  description: string
  placed: number
  createdAt: number
  /** Picked up (status out): stands for nothing. */
  out: boolean
  /** The tier it names: a sealed tier equal to its room's height, or a public tier (a sign, in a Grid bag). */
  tier: number
}

/** What a reader checks an entry against: the bag that holds it, the room, and its clock. */
export interface MarkerReadContext {
  bagPubkey: string
  bagCreatedAt: number
  /** The room's base corner, or any gibson of it (either plane: the twin is the same room). */
  roomBase: Position
  /** The height of the room whose lookup id is the bag's d; 12 (the Grid) when left out. */
  roomHeight?: number
  /**
   * The tiers this reader supports; all seven when left out. A reader of the sealed tiers alone drops a sign as a
   * height it does not support (§8.19.4), which is what decks/marker-vectors.json's "tier 20" case expects.
   */
  tiers?: readonly number[]
  nowS: number
  verify: (ev: NostrEvent) => boolean
}

/**
 * Whether a tier tag's value stands in a bag of this height (§8.19.4, §8.19.7, §8.19.12.4): a sealed tier only in the
 * bag of its own height, a public tier (a sign) only in a Grid bag. The tier read, or null when it may not stand.
 */
export function tierInRoom(tierTag: unknown, roomHeight: number, tiers: readonly number[] = MARKER_TIERS): number | null {
  if (typeof tierTag !== 'string' || !HEIGHT.test(tierTag)) return null
  const t = Number(tierTag)
  if (!tiers.includes(t)) return null
  if (isSealedTier(t)) return t === roomHeight ? t : null
  if (isPublicTier(t)) return roomHeight === SIGN_ROOM_HEIGHT ? t : null
  return null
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
 * Checks 2 to 4 of §8.19.7 on an entry whose signature is someone else's business (readMarkerEntry checks it; the
 * spec's vectors carry none): the tags, the text, the room, the clocks. Null when it fails any.
 */
export function checkMarkerTags(ev: Pick<NostrEvent, 'kind' | 'pubkey' | 'created_at' | 'content' | 'tags'> & { id?: string }, ctx: Omit<MarkerReadContext, 'verify'>): Marker | null {
  if (ev.kind !== MARKER_KIND || ev.pubkey !== ctx.bagPubkey) return null
  if (!Number.isSafeInteger(ev.created_at) || !Array.isArray(ev.tags)) return null
  const version = oneTag(ev.tags, 'version')
  if (version !== MARKER_VERSION) return null
  // Exactly one tier, one of the seven, and one that stands in this bag: a sealed tier in the room of its own height,
  // a public tier (a sign) in a Grid bag (§8.19.4, §8.19.7, §8.19.12.4). Missing, twice, malformed, reserved or in the
  // wrong bag: dropped.
  const roomHeight = ctx.roomHeight ?? MARKER_HEIGHT
  const tier = tierInRoom(oneTag(ev.tags, 'tier'), roomHeight, ctx.tiers)
  if (tier === null) return null
  const c = oneTag(ev.tags, 'C')
  const title = oneTag(ev.tags, 'title')
  const placedRaw = oneTag(ev.tags, 'placed')
  const status = oneTag(ev.tags, 'status')
  if (typeof c !== 'string' || !HEX64.test(c) || typeof placedRaw !== 'string' || !SECONDS.test(placedRaw)) return null
  if (titleProblem(title) || descriptionProblem(ev.content)) return null
  if (status === null || (status !== undefined && status !== 'out')) return null
  let at: Position
  let plane: Plane
  try {
    const p = coordToXyz(hexToCoord(c))
    at = { x: p.x, y: p.y, z: p.z }
    plane = p.plane
  } catch { return null }
  // C lies in the bag's room or its twin: the room of the tier, or the Grid for a sign.
  if (!inRoomAt(at, ctx.roomBase, roomHeight)) return null
  if (ctx.bagCreatedAt > ctx.nowS + FUTURE_SLACK_S) return null
  const placed = Number(placedRaw)
  if (placed > ev.created_at || ev.created_at > ctx.bagCreatedAt) return null
  return { owner: ev.pubkey, id: ev.id ?? '', at, plane, title: title as string, description: ev.content, placed, createdAt: ev.created_at, out: status === 'out', tier }
}

/** An entry checked as §8.19.7 asks, signature included, or null when it fails any check (ignored alone). */
export function readMarkerEntry(e: unknown, ctx: MarkerReadContext): Marker | null {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null
  const ev = e as Partial<NostrEvent>
  if (ev.kind !== MARKER_KIND) return null
  if (typeof ev.id !== 'string' || !HEX64.test(ev.id) || typeof ev.sig !== 'string' || !SIG.test(ev.sig)) return null
  if (typeof ev.pubkey !== 'string' || !HEX64.test(ev.pubkey) || ev.pubkey !== ctx.bagPubkey) return null
  if (!Number.isSafeInteger(ev.created_at) || typeof ev.content !== 'string' || !Array.isArray(ev.tags)) return null
  if (!ev.tags.every((t) => Array.isArray(t) && t.every((x) => typeof x === 'string'))) return null
  const event = ev as NostrEvent
  try { if (getEventHash(event) !== event.id) return null } catch { return null }
  if (!ctx.verify(event)) return null
  return checkMarkerTags(event, ctx)
}

/**
 * The owner's one Marker of a tier for a room and its twin (§8.19.7, §8.19.12.4): entries of other tiers and
 * picked-up entries out, then the earliest placed, then the lower id. The tier is the Grid when left out, so a Grid
 * bag's signs never stand in for its Grid Marker.
 */
export function oneStandingMarker(entries: readonly Marker[], tier: number = MARKER_HEIGHT): Marker | null {
  let best: Marker | null = null
  for (const m of entries) {
    if (m.out || (m.tier ?? MARKER_HEIGHT) !== tier) continue
    if (!best || m.placed < best.placed || (m.placed === best.placed && m.id < best.id)) best = m
  }
  return best
}

/** What a viewer has muted, for one room: owners (`p`), and owners whose Marker here is muted (`marker` tags naming this room). */
export interface MarkerMutes {
  owners: ReadonlySet<string>
  markers: ReadonlySet<string>
}

/** Whether an owner's Marker in this room is muted, by the owner or by the Marker. */
export function markerMutedHere(owner: string, m: MarkerMutes): boolean {
  return m.owners.has(owner) || m.markers.has(owner)
}

const cmpHex = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** An owner's rank in the Stack without the home (DECK-0009 §7.3): the viewer 0, those the viewer follows 1, everyone else 2. */
export function stackRank(owner: string, me: string, follows: ReadonlySet<string>): 0 | 1 | 2 {
  return me && owner === me ? 0 : follows.has(owner) ? 1 : 2
}

/**
 * The Stack order of §8.19.8, negative when `a` comes first: by rank (own, follows, everyone else), then the smaller
 * placed, then the lower owner pubkey, then the lower entry id. Total, so every reader with the same follows agrees.
 */
export function markerStackOrder(a: Pick<Marker, 'placed' | 'owner'> & { id?: string }, b: Pick<Marker, 'placed' | 'owner'> & { id?: string }, me: string, follows: ReadonlySet<string> = new Set()): number {
  return stackRank(a.owner, me, follows) - stackRank(b.owner, me, follows) || a.placed - b.placed ||
    cmpHex(a.owner, b.owner) || cmpHex(a.id ?? '', b.id ?? '')
}

/**
 * What a viewer sees (§8.19.8): their own standing Marker, whatever its place in the order; else the first of the
 * others not muted and not set aside (`off`, this visit only) in the Stack order; null for no name. `follows` are the
 * pubkeys of the viewer's kind 3; left out, nobody is followed and the order is the first revision's.
 */
export function markerSeen<T extends Pick<Marker, 'placed' | 'owner'> & { id?: string }>(standing: readonly T[], me: string, m: MarkerMutes, off: ReadonlySet<string> = new Set(), follows: ReadonlySet<string> = new Set()): T | null {
  const own = me ? standing.find((a) => a.owner === me) : undefined
  if (own) return own
  let best: T | null = null
  for (const a of standing) {
    if (off.has(a.owner) || markerMutedHere(a.owner, m)) continue
    if (!best || markerStackOrder(a, best, me, follows) < 0) best = a
  }
  return best
}

/** Every standing Marker of a room not muted and not set aside, in the Stack order: the sheet's list of the others. */
export function markerStack<T extends Pick<Marker, 'placed' | 'owner'> & { id?: string }>(standing: readonly T[], me: string, m: MarkerMutes, off: ReadonlySet<string> = new Set(), follows: ReadonlySet<string> = new Set()): T[] {
  return standing.filter((a) => !off.has(a.owner) && !markerMutedHere(a.owner, m)).sort((a, b) => markerStackOrder(a, b, me, follows))
}

/** The mute list's tag for an owner's Marker in a room (§8.19.8). */
export function markerMuteTag(owner: string, lookupId: string): [string, string, string] {
  return [MARKER_MUTE_TAG, owner, lookupId]
}

/** What one room's read came to: by owner their one standing Marker (null when every entry was picked up or failed). */
export interface MarkerRoomRead {
  owners: Map<string, Marker | null>
  checked: number
  capped: boolean
}

/**
 * Whether a bag entry is a Marker entry that counts for `tier`: of kind 3346 and not plainly of another tier. An
 * entry whose tier tag is missing or malformed counts (it is a Marker entry the reader must check and will drop), so
 * junk cannot dodge the count; an entry that names another tier well formed, such as a sign in a Grid bag, is that
 * tier's business and neither counts nor is read here (§8.19.12.4: a Grid's order counts only tier 12).
 */
export function markerEntryOfTier(e: unknown, tier: number): boolean {
  if (!e || typeof e !== 'object' || Array.isArray(e) || (e as { kind?: unknown }).kind !== MARKER_KIND) return false
  const tags = (e as { tags?: unknown }).tags
  if (!Array.isArray(tags)) return true
  const t = oneTag(tags, 'tier')
  return typeof t === 'string' && HEIGHT.test(t) ? Number(t) === tier : true
}

/**
 * A room's Markers of one tier, read as §8.19.7 and §8.19.8 ask (and §8.19.12.4 for the signs of a public tier in a
 * Grid): the viewer's own bag first, always and never counted; then the bags of the owners the viewer follows; then
 * everyone else's; each group oldest first by created_at, then the lower id. Muted owners and muted Markers are left
 * out before they count, a bag with no Marker entry of the tier is not counted, at most `cap` entries of the tier are
 * checked, and the count stops inside a bag (the spec's reference does the same). `tier` is the Grid when left out,
 * and `follows` empty, which reads exactly as the first revision did.
 */
export async function readMarkerRoom<T extends RoomBag>(
  bags: readonly T[],
  o: {
    me: string
    mutes: MarkerMutes
    open: (bag: T) => Promise<readonly unknown[]>
    read: (entry: unknown, bag: T) => Marker | null
    cap?: number
    follows?: ReadonlySet<string>
    tier?: number
  },
): Promise<MarkerRoomRead> {
  const cap = o.cap ?? MARKER_CHECKS
  const tier = o.tier ?? MARKER_HEIGHT
  const follows = o.follows ?? new Set<string>()
  const owners = new Map<string, Marker | null>()
  let checked = 0
  let capped = false
  const own = bags.filter((b) => !!o.me && b.pubkey === o.me)
  const rest = bags.filter((b) => !(o.me && b.pubkey === o.me) && !markerMutedHere(b.pubkey, o.mutes))
    .sort((a, b) => stackRank(a.pubkey, o.me, follows) - stackRank(b.pubkey, o.me, follows) ||
      a.created_at - b.created_at || cmpHex(a.id, b.id))
  for (const bag of [...own, ...rest]) {
    const mine = !!o.me && bag.pubkey === o.me
    if (!mine && checked >= cap) { capped = true; break }
    let entries: readonly unknown[]
    try { entries = await o.open(bag) } catch { continue }
    let ofTier = entries.filter((e) => markerEntryOfTier(e, tier))
    if (ofTier.length === 0) continue
    if (!mine) {
      ofTier = ofTier.slice(0, cap - checked)
      checked += ofTier.length
    }
    const kept = ofTier.map((e) => o.read(e, bag)).filter((a): a is Marker => a !== null)
    owners.set(bag.pubkey, oneStandingMarker(kept, tier))
  }
  return { owners, checked, capped }
}

/** Whether an entry is a Marker entry of `owner`'s, and of `tier` when one is given (as entryTier groups it). */
export function isMarkerOf(e: unknown, owner: string, tier?: number): boolean {
  return !!e && typeof e === 'object' && !Array.isArray(e) && (e as { kind?: unknown }).kind === MARKER_KIND && (e as { pubkey?: unknown }).pubkey === owner &&
    (tier === undefined || entryTier(e) === tier)
}

/** Whether entry `b` replaces `a` as one owner's newest: the later written, a tie to the lower id (as markerSync.ts newerMark). */
export function newerEntry(a: Pick<NostrEvent, 'created_at' | 'id'>, b: Pick<NostrEvent, 'created_at' | 'id'>): boolean {
  return b.created_at > a.created_at || (b.created_at === a.created_at && b.id < a.id)
}

/**
 * The tier an entry's tag names, as a writer groups its own entries: the tag's number when it is one well-formed
 * decimal, else the Grid (every entry before the other tiers was a Grid's, so a missing or malformed tag is grouped
 * with them).
 */
export function entryTier(e: unknown): number {
  const tags = (e as { tags?: unknown })?.tags
  if (!Array.isArray(tags)) return MARKER_HEIGHT
  const t = oneTag(tags, 'tier')
  return typeof t === 'string' && HEIGHT.test(t) ? Number(t) : MARKER_HEIGHT
}

/**
 * The owner's Marker entries in a bag a writer is about to rewrite, one per tier (§8.19.4, §8.19.12.4: never a second
 * of a tier): among `owner`'s 3346 entries of one tier the newest written (created_at, then the lower id) is kept.
 * With `tier` given only that tier's entries are thinned; left out, every tier is, which for a bag of Grid Markers
 * alone is exactly the old one-per-bag rule. Every other kind, and others' entries, pass.
 */
export function oneMarkerEntry<T>(entries: readonly T[], owner: string, tier?: number): T[] {
  const mine = entries.filter((e): e is T & NostrEvent => isMarkerOf(e, owner, tier))
  if (mine.length <= 1) return [...entries]
  const keep = new Map<number, T & NostrEvent>()
  for (const e of mine) {
    const t = entryTier(e)
    const was = keep.get(t)
    if (!was || newerEntry(was, e)) keep.set(t, e)
  }
  const kept = new Set<unknown>(keep.values())
  return entries.filter((e) => !mine.includes(e as T & NostrEvent) || kept.has(e))
}

/** The fields an entry of yours says, tier included, or null when it is not one this reads (no signature or room check: your own). */
export function markerFieldsOf(e: Pick<NostrEvent, 'tags' | 'content'>): (MarkerFields & { out: boolean; tier: number }) | null {
  const c = e.tags.find((t) => t[0] === 'C')?.[1]
  const title = e.tags.find((t) => t[0] === 'title')?.[1]
  const placed = Number(e.tags.find((t) => t[0] === 'placed')?.[1])
  const tier = entryTier(e)
  if (typeof c !== 'string' || !HEX64.test(c) || typeof title !== 'string' || !Number.isSafeInteger(placed)) return null
  if (!(MARKER_TIERS as readonly number[]).includes(tier)) return null
  try {
    const p = coordToXyz(hexToCoord(c))
    return { at: { x: p.x, y: p.y, z: p.z }, plane: p.plane, title, description: e.content, placed, out: e.tags.some((t) => t[0] === 'status' && t[1] === 'out'), tier }
  } catch { return null }
}
