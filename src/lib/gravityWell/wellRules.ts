/**
 * wellRules.ts - the gravity well as DECK-0010 §8.12 writes and reads it (the owner's rulings of 2026-12-13 and
 * 2026-12-16; the spec's defaults of §14, items 18 to 30). Pure: no store, no relay, no signer, no frame.
 *
 * Where it stands. A placed well is a `kind 3345` entry, signed by its owner, inline in the owner's ordinary bag of
 * the room (`kind 33330`, `d` = the room's lookup id at height 12, sealed with the room's key), exactly where an
 * Aurora stands (lib/aurora/auroraEntry.ts). Never published on its own. An owner may have many, each its own entry.
 *
 * The entry's tags, and no others (a reader ignores a tag it does not know):
 *   ["version", "1"], ["C", <coord>], ["cores", "1|2|4|8|16|32"], ["strength", "0.5|1|2"], ["placed", "<seconds>"],
 *   ["status", "out"] (picked up only), ["-"].
 *
 * The life of one: placed (`placed` = its own created_at), its strength changed (same C, cores and placed), picked up
 * (the same, marked out: never removed, never a NIP-09 deletion), placed again (the mark cleared, a NEW placed, the C,
 * cores and strength of the new placement).
 *
 * The numbers. Cores pool in six steps, 1 to 32; a well's radius is 32 gibsons a core (2^5 to 2^10), its solid core
 * one gibson a core. The weight at distance d from the centre is 1 inside the core, falling in a straight line from
 * the core's surface to 0 at the radius. One well pulls s x f g toward its centre; wells add as vectors; the world's
 * gravity is faded by 1 - min(1, sum f). The walker's up is away from the total, held under 1/16 g.
 */

import { getEventHash } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord, type Plane } from 'cyberspace-core'
import { positionHex, type EventTemplate, type NostrEvent } from '../events'
import type { Position } from '../space'
import { inRoom, roomBaseOf } from '../aurora/auroraEntry'

/** The entry's kind: an item kind, after the card's 3343 and the Aurora's 3344, never published alone. */
export const WELL_KIND = 3345
/** The block a well is placed with: the Singularity core (DECK-0009 §2.3). */
export const CORE_BLOCK = 196
/** The rules this reads and writes. */
export const WELL_VERSION = '1'
/** A well's room: height 12, as an Aurora's. */
export const WELL_HEIGHT = 12
/** The six steps a well's cores come in. */
export const CORE_STEPS = [1, 2, 4, 8, 16, 32] as const
/** Radius per core, gibsons: 32 x cores, 2^5 to 2^10. */
export const GIBSONS_PER_CORE = 32
/** The strengths a placer picks from, as the entry spells them, 1x offered first (§8.12.3). */
export const STRENGTHS = ['1', '0.5', '2'] as const
export type Strength = (typeof STRENGTHS)[number]
/** The most standing wells a reader applies in a room and its twin, the viewer's own aside (§8.12.8). */
export const MAX_WELLS = 64
/** Below this pull, in g, the walker's up holds its last value (§8.12.7). */
export const UP_HOLD = 1 / 16
/** How far ahead of the reader's clock a bag may be dated, seconds (§8.12.8 check 3). */
export const FUTURE_SLACK_S = 300
/** The mute list's tag for an owner's wells in one room (§8.12.8): ["gravity-well", <owner>, <lookup id>], private only. */
export const WELL_MUTE_TAG = 'gravity-well'

const HEX64 = /^[0-9a-f]{64}$/
const SIG = /^[0-9a-f]{128}$/
const SECONDS = /^(0|[1-9][0-9]*)$/

/** A strength as a number of g. */
export function strengthOf(s: Strength): number {
  return s === '0.5' ? 0.5 : s === '2' ? 2 : 1
}

/** Whether a value is a strength the entry may carry, spelled exactly so. */
export function isStrength(s: unknown): s is Strength {
  return s === '0.5' || s === '1' || s === '2'
}

/** Whether a count is one of the six steps. */
export function isCoreStep(n: unknown): n is number {
  return typeof n === 'number' && (CORE_STEPS as readonly number[]).includes(n)
}

/** A well's radius for its cores, gibsons. */
export const radiusOf = (cores: number): number => GIBSONS_PER_CORE * cores
/** A well's solid core radius for its cores, gibsons. */
export const coreRadiusOf = (cores: number): number => cores

/**
 * What a count of held cores places (§8.12.3): the largest step at most the count, the rest kept. Null for fewer
 * than one.
 */
export function pool(held: number): { cores: number; radius: number; coreRadius: number; kept: number } | null {
  if (!Number.isInteger(held) || held < 1) return null
  let cores = 1
  for (const s of CORE_STEPS) if (s <= held) cores = s
  return { cores, radius: radiusOf(cores), coreRadius: coreRadiusOf(cores), kept: held - cores }
}

/** The steps a count of held cores can place, smallest first. */
export function stepsWithin(held: number): number[] {
  return CORE_STEPS.filter((s) => s <= held)
}

/** The weight at distance `d` from a well's centre (§8.12.6): 1 in the core, linear to 0 at the radius, 0 beyond. */
export function falloff(d: number, cores: number): number {
  const R = radiusOf(cores)
  const rc = coreRadiusOf(cores)
  if (d >= R) return 0
  if (d <= rc) return 1
  return (R - d) / (R - rc)
}

/** A well as the field takes it: the gibson of its C, its plane, its cores and its strength in g. */
export interface FieldWell { at: Position; plane: Plane; cores: number; strength: number }
/** A body: its gibson, its place inside it (each 0 to 1), its plane. */
export interface FieldBody { at: Position; frac: readonly [number, number, number]; plane: Plane }

/** Whether two gibsons are in the same room: equal above bit 12 on each axis (§8.12.5 rule 2). */
export function sameRoom(a: Position, b: Position): boolean {
  return inRoom(a, roomBaseOf(b))
}

/**
 * The total gravity on a body (§8.12.5, §8.12.6), in g: every well that pulls it summed, the world's -Y faded under
 * them. The reference module's field, for tests and anything that is not a frame (the frame's own is wellField.ts,
 * which allocates nothing). Differences are taken in integers before anything becomes a float.
 */
export function fieldAt(body: FieldBody, wells: readonly FieldWell[]): { G: [number, number, number]; W: number; each: Array<{ felt: boolean; d?: number; f?: number; pull?: [number, number, number] }> } {
  let W = 0
  const pull: [number, number, number] = [0, 0, 0]
  const each = wells.map((w) => {
    if (w.plane !== body.plane || !sameRoom(body.at, w.at)) return { felt: false }
    const v: [number, number, number] = [
      Number(body.at.x - w.at.x) + (body.frac[0] - 0.5),
      Number(body.at.y - w.at.y) + (body.frac[1] - 0.5),
      Number(body.at.z - w.at.z) + (body.frac[2] - 0.5),
    ]
    const d = Math.hypot(v[0], v[1], v[2])
    const f = falloff(d, w.cores)
    if (f === 0) return { felt: false, d }
    const a = d > 0 ? (w.strength * f) / d : 0
    const p: [number, number, number] = [-v[0] * a, -v[1] * a, -v[2] * a]
    pull[0] += p[0]; pull[1] += p[1]; pull[2] += p[2]
    W += f
    return { felt: true, d, f, pull: p }
  })
  W = Math.min(1, W)
  return { G: [pull[0], pull[1] - (1 - W), pull[2]], W, each }
}

/** The walker's up target (§8.12.7): away from G, or `previous` when G is weaker than UP_HOLD. */
export function upTarget(G: readonly [number, number, number], previous: readonly [number, number, number]): { up: [number, number, number]; held: boolean } {
  const m = Math.hypot(G[0], G[1], G[2])
  if (m < UP_HOLD) return { up: [previous[0], previous[1], previous[2]], held: true }
  return { up: [-G[0] / m, -G[1] / m, -G[2] / m], held: false }
}

// ---- the entry ----

/** What an entry says, as a writer writes it. */
export interface WellFields {
  at: Position
  plane: Plane
  cores: number
  strength: Strength
  placed: number
  /** Placed from a Well (lib/gravityWell/wellItem.ts, §8.21): `["from", "well"]`, so a pick-up gives the Well back. Absent: from cores. */
  fromWell?: true
}

/** The entry's template: exactly the spec's tags, in its order (§8.12.4). Unsigned. */
export function wellTemplate(f: WellFields & { createdAt: number; out?: boolean }): EventTemplate {
  return {
    kind: WELL_KIND,
    created_at: f.createdAt,
    content: '',
    tags: [
      ['version', WELL_VERSION],
      ['C', positionHex(f.at, f.plane)],
      ['cores', String(f.cores)],
      ['strength', f.strength],
      ['placed', String(f.placed)],
      ...(f.fromWell ? [['from', 'well']] : []),
      ...(f.out ? [['status', 'out']] : []),
      ['-'],
    ],
  }
}

/** A new placement (§8.12.3, §8.12.9): placed is its own created_at, never carried from an older one; from a Well or from cores, its own. */
export function placingFields(at: Position, plane: Plane, cores: number, strength: Strength, nowS: number, fromWell = false): WellFields & { createdAt: number } {
  return { at, plane, cores, strength, placed: nowS, createdAt: nowS, ...(fromWell ? { fromWell: true as const } : {}) }
}

/**
 * Whether an entry was placed from a Well (§8.12.4): exactly one `["from", "well"]`. Anything else, the tag absent, twice
 * or with another value, is a well placed from cores. No rule of §8.12 reads it: only what a pick-up gives back.
 */
export function placedFromWell(e: Pick<NostrEvent, 'tags'>): boolean {
  const from = e.tags.filter((t) => t[0] === 'from')
  return from.length === 1 && from[0].length === 2 && from[0][1] === 'well'
}

/** A strength change (§8.12.9): the same C, cores and placed, written now. */
export function strengthFields(was: WellFields, strength: Strength, nowS: number): WellFields & { createdAt: number } {
  return { ...was, strength, createdAt: Math.max(nowS, was.placed) }
}

/** A pick-up (§8.12.9): everything the same, marked out, written now. */
export function pickUpFields(was: WellFields, nowS: number): WellFields & { createdAt: number; out: true } {
  return { ...was, createdAt: Math.max(nowS, was.placed), out: true }
}

/** The fields an entry says, without the reader's checks (your own, kept on this device), or null. */
export function fieldsOf(e: Pick<NostrEvent, 'tags'>): (WellFields & { out: boolean }) | null {
  const tag = (n: string): string | undefined => e.tags.find((t) => t[0] === n)?.[1]
  const c = tag('C')
  const cores = Number(tag('cores'))
  const strength = tag('strength')
  const placed = Number(tag('placed'))
  if (typeof c !== 'string' || !HEX64.test(c) || !isCoreStep(cores) || !isStrength(strength) || !Number.isSafeInteger(placed)) return null
  try {
    const p = coordToXyz(hexToCoord(c))
    return { at: { x: p.x, y: p.y, z: p.z }, plane: p.plane, cores, strength, placed, out: e.tags.some((t) => t[0] === 'status' && t[1] === 'out'), ...(placedFromWell(e) ? { fromWell: true as const } : {}) }
  } catch { return null }
}

/** What a reader checks an entry's shape against: any gibson of the room, and the bag that holds it. */
export interface ShapeContext { room: Position; bag: { pubkey: string; created_at: number } }

/**
 * The shape checks of §8.12.8 (rules 1 without the signature, 2 and 4), with the reason a reader drops an entry, in
 * the reference module's words (decks/gravity-well-reference.mjs checkEntry), so the spec's vectors read the same.
 */
export function checkWellShape(entry: { kind?: unknown; pubkey?: unknown; created_at?: unknown; tags?: unknown }, ctx: ShapeContext): { ok: true; standing: boolean } | { ok: false; reason: string } {
  if (entry.kind !== WELL_KIND) return { ok: false, reason: 'kind' }
  if (entry.pubkey !== ctx.bag.pubkey) return { ok: false, reason: 'signer is not the bag author' }
  if (!Array.isArray(entry.tags) || !Number.isSafeInteger(entry.created_at)) return { ok: false, reason: 'malformed' }
  const tags = entry.tags as unknown[]
  const named = (name: string): unknown[][] => tags.filter((t): t is unknown[] => Array.isArray(t) && t[0] === name)
  for (const name of ['version', 'C', 'cores', 'strength', 'placed']) {
    const t = named(name)
    if (t.length !== 1) return { ok: false, reason: t.length === 0 ? `missing ${name}` : `${name} twice` }
    if (t[0].length !== 2 || typeof t[0][1] !== 'string') return { ok: false, reason: `${name} malformed` }
  }
  const val = (name: string): string => named(name)[0][1] as string
  if (val('version') !== WELL_VERSION) return { ok: false, reason: 'unknown version' }
  if (!HEX64.test(val('C'))) return { ok: false, reason: 'C malformed' }
  let at: Position
  try { const p = coordToXyz(hexToCoord(val('C'))); at = { x: p.x, y: p.y, z: p.z } } catch { return { ok: false, reason: 'C malformed' } }
  if (!sameRoom(at, ctx.room)) return { ok: false, reason: 'C outside the room and its twin' }
  if (!CORE_STEPS.map(String).includes(val('cores'))) return { ok: false, reason: 'cores not a step' }
  if (!isStrength(val('strength'))) return { ok: false, reason: 'strength not a step' }
  if (!SECONDS.test(val('placed'))) return { ok: false, reason: 'placed malformed' }
  const status = named('status')
  if (status.length > 1) return { ok: false, reason: 'status twice' }
  if (status.length === 1 && (status[0].length !== 2 || status[0][1] !== 'out')) return { ok: false, reason: 'status malformed' }
  const placed = Number(val('placed'))
  if (!Number.isSafeInteger(placed) || placed > (entry.created_at as number)) return { ok: false, reason: 'placed after created_at' }
  if ((entry.created_at as number) > ctx.bag.created_at) return { ok: false, reason: 'created_at after the bag' }
  return { ok: true, standing: status.length === 0 }
}

/** A well entry as a reader holds it once checked. */
export interface Well {
  owner: string
  id: string
  at: Position
  plane: Plane
  cores: number
  strength: Strength
  placed: number
  createdAt: number
  /** Picked up (status out): pulls nothing. */
  out: boolean
}

/** What a reader checks an entry against: the bag that holds it, the room, and its clock. */
export interface WellReadContext {
  bagPubkey: string
  bagCreatedAt: number
  /** The room's base corner (either plane: the twin is the same room). */
  roomBase: Position
  nowS: number
  verify: (ev: NostrEvent) => boolean
}

/**
 * An entry checked as §8.12.8 asks, or null when it fails any check (ignored alone). Checks 1 to 4: an item of the
 * bag's author whose signature verifies; the tags; inside the room or its twin; the bag not dated more than 300 s
 * ahead; placed <= created_at <= the bag's.
 */
export function readWellEntry(e: unknown, ctx: WellReadContext): Well | null {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null
  const ev = e as Partial<NostrEvent>
  if (ev.kind !== WELL_KIND) return null
  if (typeof ev.id !== 'string' || !HEX64.test(ev.id) || typeof ev.sig !== 'string' || !SIG.test(ev.sig)) return null
  if (typeof ev.pubkey !== 'string' || ev.pubkey !== ctx.bagPubkey || !HEX64.test(ev.pubkey)) return null
  if (!Number.isSafeInteger(ev.created_at) || typeof ev.content !== 'string' || !Array.isArray(ev.tags)) return null
  if (!ev.tags.every((t) => Array.isArray(t) && t.every((x) => typeof x === 'string'))) return null
  const event = ev as NostrEvent
  const shape = checkWellShape(event, { room: ctx.roomBase, bag: { pubkey: ctx.bagPubkey, created_at: ctx.bagCreatedAt } })
  if (!shape.ok) return null
  if (ctx.bagCreatedAt > ctx.nowS + FUTURE_SLACK_S) return null
  try { if (getEventHash(event) !== event.id) return null } catch { return null }
  if (!ctx.verify(event)) return null
  const f = fieldsOf(event)
  if (!f) return null
  return { owner: event.pubkey, id: event.id, at: f.at, plane: f.plane, cores: f.cores, strength: f.strength, placed: f.placed, createdAt: event.created_at, out: !shape.standing }
}

/** The order wells are taken in within one bag (§8.12.8): placed, then the lower entry id. */
export function wellOrder(a: Pick<Well, 'placed' | 'id'>, b: Pick<Well, 'placed' | 'id'>): number {
  if (a.placed !== b.placed) return a.placed - b.placed
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** What a viewer has muted, for one room: owners (`p`) and owners' wells in this room (`gravity-well`). */
export interface WellMutes {
  owners: ReadonlySet<string>
  wells: ReadonlySet<string>
}

/** Whether an owner's wells in this room are muted, by the owner or by their wells here. */
export function wellsMutedHere(owner: string, m: WellMutes): boolean {
  return m.owners.has(owner) || m.wells.has(owner)
}

/** A bag as the reader keeps it. */
export interface WellBag { pubkey: string; id: string; created_at: number }

/** What one room's read came to. */
export interface WellRoomRead {
  /** By owner: every standing well of theirs kept (an empty list when all were picked up or failed). */
  owners: Map<string, Well[]>
  /** Standing wells counted toward the cap (the viewer's own aside). */
  counted: number
  capped: boolean
}

/**
 * A room's wells (§8.12.8): the viewer's own always, then everyone else's newest bag oldest first (then the lower
 * id), muted owners left out before they count; within a bag the standing wells by placed, then the lower id; at
 * most `cap` counted. An owner whose bag holds well entries but none standing is kept with an empty list, so a
 * pick-up is seen as a change.
 */
export async function readWellRoom<T extends WellBag>(
  bags: readonly T[],
  o: { me: string; mutes: WellMutes; open: (bag: T) => Promise<readonly unknown[]>; read: (entry: unknown, bag: T) => Well | null; cap?: number },
): Promise<WellRoomRead> {
  const cap = o.cap ?? MAX_WELLS
  const owners = new Map<string, Well[]>()
  let counted = 0
  const own = bags.filter((b) => b.pubkey === o.me)
  const rest = bags.filter((b) => b.pubkey !== o.me && !wellsMutedHere(b.pubkey, o.mutes))
    .sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const bag of [...own, ...rest]) {
    const mine = bag.pubkey === o.me
    if (!mine && counted >= cap) return { owners, counted, capped: true }
    let entries: readonly unknown[]
    try { entries = await o.open(bag) } catch { continue }
    const kinds = entries.filter((e) => !!e && typeof e === 'object' && !Array.isArray(e) && (e as { kind?: unknown }).kind === WELL_KIND)
    if (kinds.length === 0) continue
    const standing = kinds.map((e) => o.read(e, bag)).filter((w): w is Well => w !== null && !w.out).sort(wellOrder)
    if (mine) { owners.set(bag.pubkey, standing); continue }
    const room = cap - counted
    const kept = standing.slice(0, Math.max(0, room))
    counted += kept.length
    owners.set(bag.pubkey, kept)
    if (kept.length < standing.length) return { owners, counted, capped: true }
  }
  return { owners, counted, capped: false }
}

/** The mute list's tag for an owner's wells in a room (§8.12.8). */
export function wellMuteTag(owner: string, lookupId: string): [string, string, string] {
  return [WELL_MUTE_TAG, owner, lookupId]
}

/** A well's identity across its versions: the same placement keeps its C, cores and placed (§8.12.9). */
export function placementKey(w: Pick<Well, 'owner' | 'plane' | 'cores' | 'placed' | 'at'>): string {
  return `${w.owner}|${positionHex(w.at, w.plane)}|${w.cores}|${w.placed}`
}

/** A well as the field knows it (wellField.ts AppliedWell key): its placement at its strength. */
export const wellKey = (w: Pick<Well, 'owner' | 'plane' | 'cores' | 'placed' | 'at' | 'strength'>): string => `${placementKey(w)}|${w.strength}`
