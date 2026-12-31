/**
 * markerEntry.ts - the Region Marker as a bag entry (DECK-0010 §8.19, cyberspace draft #159; the owner's rulings of
 * 2026-12-28), and how a reader picks the one a viewer sees. Pure: no store, no relay, no signer.
 *
 * Where it stands. A placed Marker is a `kind 3346` entry, signed by its owner, inline in the owner's ordinary bag of
 * the room (`kind 33330`, `d` = the room's lookup id at height 12, sealed with the room's region key), as the Aurora's
 * 3344 and the gravity well's 3345 are. It is never published on its own. A room and its twin share one lookup id, one
 * key and one bag per author, so one Marker names both; the entry's `C` names the plane the Marker itself stands in.
 *
 * The entry's tags, and no others: ["version", "1"], ["tier", "12"], ["C", <coord>], ["title", <1 to 32 code points>],
 * ["placed", "<seconds>"], ["status", "out"] (picked up only), ["-"]. The description, 0 to 280 code points with line
 * feeds kept, is the entry's content. The tier is the height of the region the Marker names: only "12" is defined (the
 * spec reserves every other height for later), and a reader drops an entry whose tier is missing or any other value.
 *
 * Its life: placed (`placed` = its own created_at), edited (the same C and placed: an edit keeps its place in the
 * order), picked up (the same, with status out: never removed, never a NIP-09 deletion), placed again (the mark
 * cleared, a NEW placed).
 *
 * Which one a viewer sees (§8.19.8): your own when you have one standing; else the first, the smallest placed, ties to
 * the lower owner pubkey, leaving out muted owners, muted Markers (["marker", owner, lookup] in the private half of
 * the mute list) and those set aside for this visit. At most 64 checked per room, the bags opened oldest first, a bag
 * with no Marker entry not counted, the count stopping inside a bag, and the viewer's own always checked.
 *
 * The order and the room helpers are the Aurora's (lib/aurora/auroraEntry.ts): the same rule, "same as Auroric".
 */

import { getEventHash } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord, type Plane } from 'cyberspace-core'
import { positionHex, type EventTemplate, type NostrEvent } from '../events'
import type { Position } from '../space'
import { FUTURE_SLACK_S, firstOrder, inRoom, type RoomBag } from '../aurora/auroraEntry'

export { inRoom, roomBaseOf } from '../aurora/auroraEntry'

/** The entry's kind: an item kind, after the card's 3343, the Aurora's 3344 and the well's 3345; never published alone. */
export const MARKER_KIND = 3346
/** A Marker's room: its height 12 region. */
export const MARKER_HEIGHT = 12
/** The rules this reads and writes. */
export const MARKER_VERSION = '1'
/** The tier this writes, and the only one it reads (§8.19.4: other heights are reserved for later revisions). */
export const MARKER_TIER = String(MARKER_HEIGHT)
/**
 * Each tier's name, by the height of the region it names (owner, 2026-12-30). Only the Grid (h12) is read and
 * written; the rest are ruled names for later tiers.
 */
export const MARKER_TIER_NAMES: Readonly<Record<number, string>> = { 5: 'Chunk', 8: 'Quarter', 12: 'Grid', 16: 'Strata', 20: 'Lattice', 24: 'Nexus', 30: 'Sector' }
/** A tier's name, or its height as hN for a height with no name. */
export const markerTierName = (height: number): string => MARKER_TIER_NAMES[height] ?? `h${height}`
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
}

/** The entry's template: exactly the spec's tags, in its order (§8.19.4). Unsigned. */
export function markerTemplate(f: MarkerFields & { createdAt: number; out?: boolean }): EventTemplate {
  return {
    kind: MARKER_KIND,
    created_at: f.createdAt,
    content: f.description,
    tags: [
      ['version', MARKER_VERSION],
      ['tier', MARKER_TIER],
      ['C', positionHex(f.at, f.plane)],
      ['title', f.title],
      ['placed', String(f.placed)],
      ...(f.out ? [['status', 'out']] : []),
      ['-'],
    ],
  }
}

/** Placing: a new placement, its `placed` its own created_at, never carrying an older one (§8.19.6). */
export function placingFields(at: Position, plane: Plane, title: string, description: string, nowS: number): MarkerFields & { createdAt: number } {
  return { at, plane, title, description, placed: nowS, createdAt: nowS }
}

/** An edit: the same C and placed, written now. An edit never moves its place in the order. */
export function editFields(was: MarkerFields, title: string, description: string, nowS: number): MarkerFields & { createdAt: number } {
  return { at: was.at, plane: was.plane, title, description, placed: was.placed, createdAt: Math.max(nowS, was.placed) }
}

/** Picking up: everything the same, marked out, written now. */
export function pickUpFields(was: MarkerFields, nowS: number): MarkerFields & { createdAt: number; out: true } {
  return { ...was, createdAt: Math.max(nowS, was.placed), out: true }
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
}

/** What a reader checks an entry against: the bag that holds it, the room, and its clock. */
export interface MarkerReadContext {
  bagPubkey: string
  bagCreatedAt: number
  /** The room's base corner (either plane: the twin is the same room). */
  roomBase: Position
  nowS: number
  verify: (ev: NostrEvent) => boolean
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
  // Exactly one tier, and one this reads: only "12" (§8.19.4, §8.19.7). Missing, twice, malformed or reserved: dropped.
  if (oneTag(ev.tags, 'tier') !== MARKER_TIER) return null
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
  if (!inRoom(at, ctx.roomBase)) return null
  if (ctx.bagCreatedAt > ctx.nowS + FUTURE_SLACK_S) return null
  const placed = Number(placedRaw)
  if (placed > ev.created_at || ev.created_at > ctx.bagCreatedAt) return null
  return { owner: ev.pubkey, id: ev.id ?? '', at, plane, title: title as string, description: ev.content, placed, createdAt: ev.created_at, out: status === 'out' }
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

/** The owner's one Marker for a room and its twin (§8.19.7): picked-up entries out, then the earliest placed, then the lower id. */
export function oneStandingMarker(entries: readonly Marker[]): Marker | null {
  let best: Marker | null = null
  for (const m of entries) {
    if (m.out) continue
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

/**
 * What a viewer sees (§8.19.8): their own standing Marker, whatever its place in the order; else the first of the
 * others not muted and not set aside (`off`, this visit only); null for no name.
 */
export function markerSeen<T extends Pick<Marker, 'placed' | 'owner'>>(standing: readonly T[], me: string, m: MarkerMutes, off: ReadonlySet<string> = new Set()): T | null {
  const own = me ? standing.find((a) => a.owner === me) : undefined
  if (own) return own
  let best: T | null = null
  for (const a of standing) {
    if (off.has(a.owner) || markerMutedHere(a.owner, m)) continue
    if (!best || firstOrder(a, best) < 0) best = a
  }
  return best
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
 * A room's Markers, read as §8.19.7 and §8.19.8 ask: the viewer's own bag first, always and never counted, then the
 * others oldest first (then the lower id), muted owners left out before they count, a bag with no Marker entry not
 * counted, at most `cap` entries checked, the count stopping inside a bag (the spec's reference does the same).
 */
export async function readMarkerRoom<T extends RoomBag>(
  bags: readonly T[],
  o: { me: string; mutes: MarkerMutes; open: (bag: T) => Promise<readonly unknown[]>; read: (entry: unknown, bag: T) => Marker | null; cap?: number },
): Promise<MarkerRoomRead> {
  const cap = o.cap ?? MARKER_CHECKS
  const owners = new Map<string, Marker | null>()
  let checked = 0
  let capped = false
  const own = bags.filter((b) => b.pubkey === o.me)
  const rest = bags.filter((b) => b.pubkey !== o.me && !markerMutedHere(b.pubkey, o.mutes))
    .sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const bag of [...own, ...rest]) {
    const mine = bag.pubkey === o.me
    if (!mine && checked >= cap) { capped = true; break }
    let entries: readonly unknown[]
    try { entries = await o.open(bag) } catch { continue }
    let kinds = entries.filter((e) => !!e && typeof e === 'object' && !Array.isArray(e) && (e as { kind?: unknown }).kind === MARKER_KIND)
    if (kinds.length === 0) continue
    if (!mine) {
      kinds = kinds.slice(0, cap - checked)
      checked += kinds.length
    }
    const kept = kinds.map((e) => o.read(e, bag)).filter((a): a is Marker => a !== null)
    owners.set(bag.pubkey, oneStandingMarker(kept))
  }
  return { owners, checked, capped }
}

/** Whether an entry is a Marker entry of `owner`'s. */
export function isMarkerOf(e: unknown, owner: string): boolean {
  return !!e && typeof e === 'object' && !Array.isArray(e) && (e as { kind?: unknown }).kind === MARKER_KIND && (e as { pubkey?: unknown }).pubkey === owner
}

/**
 * The owner's one Marker entry in a bag a writer is about to rewrite (§8.19.4: never a second): among `owner`'s 3346
 * entries the newest written (created_at, then the lower id) is kept. Every other kind, and others' entries, pass.
 */
/** Whether entry `b` replaces `a` as one owner's newest: the later written, a tie to the lower id (as markerSync.ts newerMark). */
export function newerEntry(a: Pick<NostrEvent, 'created_at' | 'id'>, b: Pick<NostrEvent, 'created_at' | 'id'>): boolean {
  return b.created_at > a.created_at || (b.created_at === a.created_at && b.id < a.id)
}

export function oneMarkerEntry<T>(entries: readonly T[], owner: string): T[] {
  const mine = entries.filter((e): e is T & NostrEvent => isMarkerOf(e, owner))
  if (mine.length <= 1) return [...entries]
  const keep = mine.reduce((a, b) => (newerEntry(a, b) ? b : a))
  return entries.filter((e) => !isMarkerOf(e, owner) || e === keep)
}

/** The fields an entry of yours says, or null when it is not one this reads (no signature or room check: your own). */
export function markerFieldsOf(e: Pick<NostrEvent, 'tags' | 'content'>): (MarkerFields & { out: boolean }) | null {
  const c = e.tags.find((t) => t[0] === 'C')?.[1]
  const title = e.tags.find((t) => t[0] === 'title')?.[1]
  const placed = Number(e.tags.find((t) => t[0] === 'placed')?.[1])
  if (typeof c !== 'string' || !HEX64.test(c) || typeof title !== 'string' || !Number.isSafeInteger(placed)) return null
  try {
    const p = coordToXyz(hexToCoord(c))
    return { at: { x: p.x, y: p.y, z: p.z }, plane: p.plane, title, description: e.content, placed, out: e.tags.some((t) => t[0] === 'status' && t[1] === 'out') }
  } catch { return null }
}
