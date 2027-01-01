/**
 * nameRecord.ts - the public name record of a Lattice, Nexus or Sector (DECK-0010 §8.19.12; the owner's rulings of
 * 2026-12-29 to 2026-12-31), everything but the proof's math (lib/marker/nameProof.ts): where a region's records are
 * found, the record's shape and checks, the verdict cache's key, the Stack order, which name a viewer sees (verified
 * in order, the first that passes wins, a cap on paid failures), the two-step fetch that pages past free junk, the
 * sign in the Grid bag, the mute and the size bound.
 *
 * A sealed name costs its reader the room's key; above height 16 no passer-by can afford one, so these three tiers are
 * named in the open instead. The lookup d is one hash of the tier and the region's base, so anyone finds a region's
 * records with no Cantor work, and the record's name proof costs its namer the region's roots.
 *
 * Pure: no store, no relay, no signer. Relay access (query), signature checks (verifySig) and proof verdicts (verify,
 * price) are passed in.
 */

import { getEventHash } from 'nostr-tools/pure'
import { bytesToHex, coordToHex, coordToXyz, hexToBytes, hexToCoord, sha256, xyzToCoord, type Plane } from 'cyberspace-core'
import type { EventTemplate, NostrEvent } from '../events'
import type { Position } from '../space'
import { MARKER_MUTE_TAG, descriptionProblem, titleProblem, type Marker, type MarkerMutes } from './markerEntry'
import { PUBLIC_TIERS, TIER_NAMES, isPublicTier, type PublicTier } from './markerTiers'

/** The name record: addressable, published on its own, `d` = the region's lookup. */
export const NAME_RECORD_KIND = 33346
/** The rules this reads and writes. */
export const NAME_RECORD_VERSION = '1'
/** What a writer puts in `alt` for clients that do not know the kind (NIP-31). */
export const NAME_ALT_DEFAULT = 'A Cyberspace region name'
/** The alt tag's longest, UTF-8 bytes. */
export const ALT_MAX_BYTES = 280
/** A record at most this far ahead of the reader's clock, seconds. */
export const CLOCK_SLACK_S = 300
/** Within this many gibsons of a face, a reader also asks for the region across it. */
export const FACE_REACH = 64
/** Paid failures a reader tries in one region before it stops (§8.19.12.7): Lattice, Nexus, Sector. */
export const MAX_PAID_FAILURES: Readonly<Record<PublicTier, number>> = { 20: 4096, 24: 256, 30: 64 }
/** Strangers' records passing the price a reader holds for one region. */
export const STRANGER_LIMIT = 256
/** The limit of one page of strangers' records. */
export const PAGE_LIMIT = 256
/** Strangers' records a reader downloads for one region from one relay, at most. */
export const FETCH_BUDGET = 1024
/** Signs of one tier a reader checks in one Grid, the viewer's own aside. */
export const MAX_SIGNS = 64
/** What a relay SHOULD cap the kind at, bytes: the next multiple of 4,096 above the longest Sector record's message. */
export const NAME_RELAY_CAP_BYTES = 36_864

const enc = new TextEncoder()
const NAME_LOOKUP_DOMAIN = enc.encode('CYBERSPACE_NAME_LOOKUP_V1')
const HEX64 = /^[0-9a-f]{64}$/
const SECONDS = /^(0|[1-9][0-9]*)$/
const HEIGHT = /^(0|[1-9][0-9]*)$/
const AXIS_MAX = (1n << 85n) - 1n

const cmpHex = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

// ---------- the region, its base and its lookup (§8.19.12.1, §8.19.12.2) ----------

/** A region's base as a coordinate with plane bit 0, 64 lowercase hex: the lowest `tier` bits of each axis zero. */
export function regionBaseHex(pos: Position, tier: number): string {
  const h = BigInt(tier)
  return coordToHex(xyzToCoord((pos.x >> h) << h, (pos.y >> h) << h, (pos.z >> h) << h, 0))
}

/** A base (or any coordinate) read back: its axes and plane. */
export function baseOf(hex: string): Position & { plane: Plane } {
  const p = coordToXyz(hexToCoord(hex))
  return { x: p.x, y: p.y, z: p.z, plane: p.plane }
}

/** d = SHA256("CYBERSPACE_NAME_LOOKUP_V1" || u8(tier) || base), 64 lowercase hex: one hash, no key. */
export function nameLookup(tier: number, baseHex: string): string {
  return bytesToHex(sha256(concat(NAME_LOOKUP_DOMAIN, Uint8Array.of(tier), hexToBytes(baseHex))))
}

/** One region of a public tier, as a reader asks for it. */
export interface NameRegion {
  tier: PublicTier
  name: string
  base: string
  d: string
}

/** The three regions a viewer stands in, one per public tier, smallest first. */
export function namesWhereStanding(pos: Position): NameRegion[] {
  return PUBLIC_TIERS.map((tier) => {
    const base = regionBaseHex(pos, tier)
    return { tier, name: TIER_NAMES[tier], base, d: nameLookup(tier, base) }
  })
}

/** A region across a face, asked for so the walls can show the name beyond. */
export interface FarRegion {
  tier: PublicTier
  axis: 'x' | 'y' | 'z'
  toward: '+' | '-'
  base: string
  d: string
}

/**
 * The regions across every face of the viewer's three regions within 64 gibsons (§8.19.12.2). A face at either end of
 * an axis, at 0 or at 2^85, has nothing beyond it, so nothing is asked there: a region's neighbor never wraps.
 */
export function nearFaceNames(pos: Position): FarRegion[] {
  const far: FarRegion[] = []
  const reach = BigInt(FACE_REACH)
  for (const tier of PUBLIC_TIERS) {
    const h = BigInt(tier)
    const side = 1n << h
    const r = { x: (pos.x >> h) << h, y: (pos.y >> h) << h, z: (pos.z >> h) << h }
    for (const axis of ['x', 'y', 'z'] as const) {
      const off = pos[axis] - r[axis]
      const step = off < reach ? -side : off >= side - reach ? side : 0n
      if (step === 0n) continue
      const n = { ...r }
      n[axis] += step
      if (n[axis] < 0n || n[axis] > AXIS_MAX) continue
      const base = coordToHex(xyzToCoord(n.x, n.y, n.z, 0))
      far.push({ tier, axis, toward: step > 0n ? '+' : '-', base, d: nameLookup(tier, base) })
    }
  }
  return far
}

/** Every lookup a reader at `pos` asks for: the three here, then the regions across near faces. */
export function nameLookupsAt(pos: Position): string[] {
  return [...namesWhereStanding(pos).map((r) => r.d), ...nearFaceNames(pos).map((r) => r.d)]
}

// ---------- the record (§8.19.12.3) ----------

/** What a writer writes. */
export interface NameRecordFields {
  tier: PublicTier
  baseHex: string
  title: string
  description: string
  placed: number
  createdAt: number
  /** The three proof tags; a standing record carries them, a picked-up one MAY leave them out. */
  proof?: { proof: string; mn: string; mp: string }
  /** Picked up: ["status", "out"]. */
  out?: boolean
  /** The NIP-31 alt; the default when left out, none when null. */
  alt?: string | null
}

/** The record's template: exactly the spec's tags, in its order. Unsigned. Never a C, a height, a hint or a "-". */
export function nameRecordTemplate(f: NameRecordFields): EventTemplate {
  const alt = f.alt === undefined ? NAME_ALT_DEFAULT : f.alt
  return {
    kind: NAME_RECORD_KIND,
    created_at: f.createdAt,
    content: f.description,
    tags: [
      ['d', nameLookup(f.tier, f.baseHex)],
      ['version', NAME_RECORD_VERSION],
      ['tier', String(f.tier)],
      ['base', f.baseHex],
      ['title', f.title],
      ['placed', String(f.placed)],
      ...(f.proof ? [['proof', f.proof.proof], ['mn', f.proof.mn], ['mp', f.proof.mp]] : []),
      ...(f.out ? [['status', 'out']] : []),
      ...(alt !== null ? [['alt', alt]] : []),
    ],
  }
}

/** A record as a reader holds it once checked. */
export interface NameRecord {
  owner: string
  id: string
  d: string
  tier: PublicTier
  base: string
  title: string
  description: string
  placed: number
  createdAt: number
  /** Picked up: stands for nothing, and its proof is not checked. */
  out: boolean
  /** The proof's tags, each null when absent (a picked-up record may leave them out). */
  proof: string | null
  mn: string | null
  mp: string | null
  event: NostrEvent
}

/** Why the alt tag's text may not stand, or null: at most 280 bytes of UTF-8 on one line, no control character. */
export function altProblem(a: string): string | null {
  if (enc.encode(a).length > ALT_MAX_BYTES) return 'alt too long'
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(a)) return 'alt holds a control character'
  return null
}

const val = (e: { tags: string[][] }, name: string): string | undefined => e.tags.find((t) => t[0] === name)?.[1]

/** Check 1 of §8.19.12.6: the kind, a valid NIP-01 id, and a signature that verifies. Null, or why not. */
export function authenticProblem(ev: NostrEvent, verifySig: (ev: NostrEvent) => boolean): string | null {
  if (!ev || typeof ev !== 'object' || ev.kind !== NAME_RECORD_KIND) return 'kind'
  if (typeof ev.id !== 'string' || !HEX64.test(ev.id) || typeof ev.pubkey !== 'string' || !HEX64.test(ev.pubkey)) return 'id'
  if (!Number.isSafeInteger(ev.created_at) || typeof ev.content !== 'string' || !Array.isArray(ev.tags)) return 'id'
  if (!ev.tags.every((t) => Array.isArray(t) && t.every((x) => typeof x === 'string'))) return 'id'
  try { if (getEventHash(ev) !== ev.id) return 'id' } catch { return 'id' }
  if (!verifySig(ev)) return 'signature'
  return null
}

export type NameCheck = { ok: true; standing: boolean; record: NameRecord } | { ok: false; reason: string }

/**
 * Checks 1, 3 and 4 of §8.19.12.6 on one record: authentic (kind, id, signature), its shape exactly (one each of d,
 * version, tier, base, title and placed, at most one status and one alt, and on a standing record one each of proof,
 * mn and mp, each with two elements; version 1; a public tier; a base of 64 lowercase hex, plane bit 0, aligned to
 * the tier; d its lookup; the text rules; placed a plain decimal not after created_at; status out), and not more than
 * 300 seconds ahead of the reader's clock. The proof tags' widths are Level 1's form, checked with the proof. The
 * reasons are marker-names-reference.mjs checkRecord's. Check 2 (newest per owner) is newestPerOwner's.
 */
export function checkNameRecord(ev: NostrEvent, nowS: number, verifySig: (ev: NostrEvent) => boolean): NameCheck {
  const a = authenticProblem(ev, verifySig)
  if (a) return { ok: false, reason: a }
  const once = (name: string): string | null => {
    const all = ev.tags.filter((t) => t[0] === name)
    if (all.length !== 1) return all.length === 0 ? `${name} missing` : `${name} twice`
    return all[0].length === 2 ? null : `${name} malformed`
  }
  for (const name of ['d', 'version', 'tier', 'base', 'title', 'placed']) { const p = once(name); if (p) return { ok: false, reason: p } }
  const status = ev.tags.filter((t) => t[0] === 'status')
  if (status.length > 1) return { ok: false, reason: 'status twice' }
  if (status.length === 1 && (status[0].length !== 2 || status[0][1] !== 'out')) return { ok: false, reason: 'status malformed' }
  const alts = ev.tags.filter((t) => t[0] === 'alt')
  if (alts.length > 1) return { ok: false, reason: 'alt twice' }
  if (alts.length === 1) {
    if (alts[0].length !== 2) return { ok: false, reason: 'alt malformed' }
    const ap = altProblem(alts[0][1]); if (ap) return { ok: false, reason: ap }
  }
  const standing = status.length === 0
  if (standing) for (const name of ['proof', 'mn', 'mp']) { const p = once(name); if (p) return { ok: false, reason: p } }
  if (val(ev, 'version') !== NAME_RECORD_VERSION) return { ok: false, reason: 'unknown version' }
  const tierRaw = val(ev, 'tier') as string
  if (!HEIGHT.test(tierRaw)) return { ok: false, reason: 'tier malformed' }
  const tier = Number(tierRaw)
  if (!isPublicTier(tier)) return { ok: false, reason: 'not a public tier' }
  const base = val(ev, 'base') as string
  if (!HEX64.test(base)) return { ok: false, reason: 'base malformed' }
  const b = baseOf(base)
  if (b.plane !== 0) return { ok: false, reason: 'base plane bit set' }
  const mask = (1n << BigInt(tier)) - 1n
  if ((b.x & mask) || (b.y & mask) || (b.z & mask)) return { ok: false, reason: 'base not aligned to the tier' }
  if (coordToHex(xyzToCoord(b.x, b.y, b.z, 0)) !== base) return { ok: false, reason: 'base malformed' }
  const d = val(ev, 'd') as string
  if (d !== nameLookup(tier, base)) return { ok: false, reason: 'd is not the lookup of tier and base' }
  const title = val(ev, 'title') as string
  const tp = titleProblem(title); if (tp) return { ok: false, reason: tp }
  const dp = descriptionProblem(ev.content); if (dp) return { ok: false, reason: dp }
  const placedRaw = val(ev, 'placed') as string
  if (!SECONDS.test(placedRaw)) return { ok: false, reason: 'placed malformed' }
  const placed = Number(placedRaw)
  if (placed > ev.created_at) return { ok: false, reason: 'placed after created_at' }
  if (ev.created_at > nowS + CLOCK_SLACK_S) return { ok: false, reason: 'created_at too far ahead' }
  return {
    ok: true,
    standing,
    record: {
      owner: ev.pubkey, id: ev.id, d, tier, base, title, description: ev.content, placed, createdAt: ev.created_at, out: !standing,
      proof: val(ev, 'proof') ?? null, mn: val(ev, 'mn') ?? null, mp: val(ev, 'mp') ?? null, event: ev,
    },
  }
}

/** Whether `b` replaces `a` as one owner's newest: the later created_at, a tie to the lower id (NIP-01). */
const newer = (a: Pick<NostrEvent, 'created_at' | 'id'>, b: Pick<NostrEvent, 'created_at' | 'id'>): boolean =>
  b.created_at > a.created_at || (b.created_at === a.created_at && b.id < a.id)

/**
 * Check 2 of §8.19.12.6: each owner's newest record among those that are authentic (`authentic`, check 1, run first
 * so a forged newer record cannot hide its owner's real one). A reader never falls back to an older record, so the
 * newest decides even when it later fails a check. Records of one region (one d) are expected.
 */
export function newestPerOwner(records: readonly NostrEvent[], authentic: (ev: NostrEvent) => boolean = () => true): Map<string, NostrEvent> {
  const out = new Map<string, NostrEvent>()
  for (const r of records) {
    if (!authentic(r)) continue
    const was = out.get(r.pubkey)
    if (!was || newer(was, r)) out.set(r.pubkey, r)
  }
  return out
}

/**
 * The verdict cache's key (§8.19.12.6): SHA256 of the JSON array [pubkey, tier, base, title, proof, mn, mp], null for
 * an absent tag. A proof's verdict depends on these and nothing else, so an edit of the description, placed, alt or
 * created_at reuses it.
 */
export function verdictKey(ev: Pick<NostrEvent, 'pubkey' | 'tags'>): string {
  const v = (n: string): string | null => val(ev, n) ?? null
  return bytesToHex(sha256(enc.encode(JSON.stringify([ev.pubkey, v('tier'), v('base'), v('title'), v('proof'), v('mn'), v('mp')]))))
}

/**
 * The Stack order of §8.19.12.7 (the same as a sealed room's, §8.19.8): the viewer's own, then those the viewer
 * follows, then everyone else; within a rank the smaller placed; then the lower owner pubkey; then the lower id.
 * Every key is public, so the order is known before any proof is checked.
 */
export function stackOrder<T extends Pick<NameRecord, 'owner' | 'placed' | 'id'>>(records: readonly T[], viewer: string, follows: ReadonlySet<string> = new Set()): T[] {
  const rank = (pk: string): number => (viewer && pk === viewer ? 0 : follows.has(pk) ? 1 : 2)
  return [...records].sort((a, b) => rank(a.owner) - rank(b.owner) || a.placed - b.placed || cmpHex(a.owner, b.owner) || cmpHex(a.id, b.id))
}

/** What a viewer has muted, for names: owners, and one owner's records of one region as `${owner}:${d}` (muteList auroraMuteKey). */
export interface NameMutes {
  owners: ReadonlySet<string>
  records: ReadonlySet<string>
}

export const NO_NAME_MUTES: NameMutes = { owners: new Set(), records: new Set() }

/** Whether a record is left out by a mute: its owner, or its owner's records of its region. */
export function nameMuted(owner: string, d: string, m: NameMutes): boolean {
  return m.owners.has(owner) || m.records.has(`${owner}:${d}`)
}

/** A proof's verdict for the cap (lib/marker/nameProof.ts classifyNameFailures). */
export type NameVerdict = 'pass' | 'free-fail' | 'paid-fail'

export interface PickedName {
  /** The region's name for this viewer, or null. */
  seen: NameRecord | null
  /** Every record left in the order, first to last. */
  order: NameRecord[]
  /** The records whose proofs were checked, in order, with their verdicts. */
  tried: { owner: string; verdict: NameVerdict }[]
  /** Records that paid the price and failed a residue or a path. */
  paidFailures: number
  /** Their owners, which a client MAY offer its user to mute. */
  failedOwners: string[]
  /** Stopped at the cap with no name verified. */
  capped: boolean
}

/**
 * Which name a viewer sees for one region (§8.19.12.7): the records that pass checks 1 to 5, one per owner (check 2),
 * picked-up and set-aside ones left out, in the Stack order; then proofs checked in that order, the first that passes
 * the name. Only paid failures count toward the cap (4,096 in a Lattice, 256 in a Nexus, 64 in a Sector). The
 * viewer's own record MAY be taken as passed when `trustOwn` says its proof was made and checked here.
 */
export async function pickName(records: readonly NostrEvent[], o: {
  viewer: string
  follows?: ReadonlySet<string>
  mutes?: NameMutes
  /** Owners set aside for this visit. */
  off?: ReadonlySet<string>
  nowS: number
  verifySig?: (ev: NostrEvent) => boolean
  verify: (rec: NameRecord) => Promise<NameVerdict>
  /** The cap; MAX_PAID_FAILURES of the records' tier when left out. */
  cap?: number
  trustOwn?: (rec: NameRecord) => boolean
}): Promise<PickedName> {
  const verifySig = o.verifySig ?? (() => true)
  const mutes = o.mutes ?? NO_NAME_MUTES
  const off = o.off ?? new Set<string>()
  const kept: NameRecord[] = []
  for (const ev of newestPerOwner(records, (e) => authenticProblem(e, verifySig) === null).values()) {
    const c = checkNameRecord(ev, o.nowS, verifySig)
    if (!c.ok || !c.standing) continue
    if (nameMuted(c.record.owner, c.record.d, mutes) || off.has(c.record.owner)) continue
    kept.push(c.record)
  }
  const order = stackOrder(kept, o.viewer, o.follows)
  const tried: PickedName['tried'] = []
  const failedOwners: string[] = []
  let paid = 0
  for (const r of order) {
    if (paid >= (o.cap ?? MAX_PAID_FAILURES[r.tier])) return { seen: null, order, tried, paidFailures: paid, failedOwners, capped: true }
    const verdict: NameVerdict = o.viewer && r.owner === o.viewer && o.trustOwn?.(r) ? 'pass' : await o.verify(r)
    tried.push({ owner: r.owner, verdict })
    if (verdict === 'pass') return { seen: r, order, tried, paidFailures: paid, failedOwners, capped: false }
    if (verdict === 'paid-fail') { paid++; failedOwners.push(r.owner) }
  }
  return { seen: null, order, tried, paidFailures: paid, failedOwners, capped: false }
}

// ---------- the fetch (§8.19.12.2) ----------

/** A relay filter as the two queries ask. */
export interface NameFilter {
  /** Shaped as nostr-tools' Filter, so a relay pool takes it as it is. */
  [tag: `#${string}`]: string[] | undefined
  kinds: number[]
  '#d': string[]
  authors?: string[]
  limit?: number
  until?: number
}

/** The first query: the viewer's and its follows' records of every region asked, with no limit. */
export function knownQuery(ds: readonly string[], viewer: string, follows: Iterable<string>): NameFilter {
  return { kinds: [NAME_RECORD_KIND], '#d': [...ds], authors: [...(viewer ? [viewer] : []), ...follows] }
}

/**
 * What a reader makes of one stranger's record while paging: held (valid, standing, not ahead, not muted, and its
 * proof's form and price pass), forged (check 1 fails: dropped, and never counted as its owner's newest), or dropped
 * with a reason. Each costs microseconds.
 */
export type FetchCheck = 'held' | 'forged' | { drop: string }

/**
 * The usual check for strangers' records: checkNameRecord, standing, the mutes, then `price` (nameProof.ts
 * checkNamePrice's failures, empty when the form and price pass). Reasons as marker-names-reference.mjs's.
 */
export function strangerCheck(o: { nowS: number; verifySig: (ev: NostrEvent) => boolean; mutes?: NameMutes; price: (rec: NameRecord) => readonly string[] }): (ev: NostrEvent) => FetchCheck {
  return (ev) => {
    const a = authenticProblem(ev, o.verifySig)
    if (a) return a === 'kind' ? { drop: 'kind' } : 'forged'
    const c = checkNameRecord(ev, o.nowS, () => true)
    if (!c.ok) return { drop: c.reason }
    if (!c.standing) return { drop: 'picked up' }
    if (nameMuted(c.record.owner, c.record.d, o.mutes ?? NO_NAME_MUTES)) return { drop: 'muted' }
    const p = o.price(c.record)
    return p.length === 0 ? 'held' : { drop: `proof ${p[0].split(':')[0]}` }
  }
}

/** What paging one region's strangers on one relay came to. */
export interface StrangerWindow {
  held: NostrEvent[]
  downloaded: number
  pages: number
  dropped: Record<string, number>
  /** held: the window is full; budget: the download budget is spent; history: the relay has no more. */
  ended: 'held' | 'budget' | 'history'
}

/**
 * The strangers' records a reader holds for one region from one relay (§8.19.12.2): pages of `limit` 256, newest
 * first as a relay answers, paged back with `until` set to the oldest created_at of the last page, or one second
 * earlier when a page brought nothing new; every record dropped before the price takes no place and does not stop the
 * paging. It stops holding 256 that pass, at 1,024 downloaded, or when a page brings nothing new even one second
 * further back. A short page is not the end. Only each stranger's newest record counts (check 2).
 */
export async function strangerWindow(
  d: string,
  o: { known: ReadonlySet<string>; query: (f: NameFilter) => Promise<readonly NostrEvent[]>; check: (ev: NostrEvent) => FetchCheck; limit?: number; budget?: number; pageLimit?: number },
): Promise<StrangerWindow> {
  const limitHeld = o.limit ?? STRANGER_LIMIT
  const budget = o.budget ?? FETCH_BUDGET
  const pageLimit = o.pageLimit ?? PAGE_LIMIT
  const seen = new Set<string>()
  const held = new Map<string, NostrEvent>()
  const latest = new Map<string, NostrEvent>()
  const dropped: Record<string, number> = {}
  const drop = (why: string): void => { dropped[why] = (dropped[why] ?? 0) + 1 }
  let until: number | undefined
  let downloaded = 0
  let pages = 0
  let ended: StrangerWindow['ended'] = 'history'
  let stepped = false
  for (;;) {
    if (held.size >= limitHeld) { ended = 'held'; break }
    if (downloaded >= budget) { ended = 'budget'; break }
    const limit = Math.min(pageLimit, budget - downloaded)
    const filter: NameFilter = { kinds: [NAME_RECORD_KIND], '#d': [d], limit, ...(until === undefined ? {} : { until }) }
    const page = await o.query(filter)
    pages++
    downloaded += page.length
    let fresh = 0
    let oldest = Infinity
    for (const e of page) {
      oldest = Math.min(oldest, e.created_at)
      if (seen.has(e.id)) continue
      seen.add(e.id)
      fresh++
      if (o.known.has(e.pubkey)) continue // the first query fetched these in full
      const verdict = o.check(e)
      if (verdict === 'forged') { drop('signature'); continue }
      const prev = latest.get(e.pubkey)
      if (prev && !newer(prev, e)) continue
      latest.set(e.pubkey, e)
      if (verdict !== 'held') { drop(verdict.drop); held.delete(e.pubkey); continue }
      held.set(e.pubkey, e)
      if (held.size >= limitHeld) break
    }
    if (held.size >= limitHeld) { ended = 'held'; break }
    if (fresh === 0 && (page.length === 0 || stepped)) break
    stepped = fresh === 0
    until = stepped ? oldest - 1 : oldest
  }
  return { held: [...held.values()], downloaded, pages, dropped, ended }
}

/**
 * Both queries for the regions asked, from one relay (§8.19.12.2): the viewer's and its follows' records in full,
 * then each region's strangers paged by strangerWindow. The budget is per region and per relay; a caller that asks
 * several relays calls this for each.
 */
export async function fetchNameRecords(o: {
  ds: readonly string[]
  viewer: string
  follows: Iterable<string>
  query: (f: NameFilter) => Promise<readonly NostrEvent[]>
  check: (ev: NostrEvent) => FetchCheck
  limit?: number
  budget?: number
}): Promise<{ known: NostrEvent[]; regions: Map<string, StrangerWindow> }> {
  const kq = knownQuery(o.ds, o.viewer, o.follows)
  const known = kq.authors && kq.authors.length > 0 ? [...await o.query(kq)] : []
  const knownSet = new Set(kq.authors)
  const windows = await Promise.all(o.ds.map((d) => strangerWindow(d, { known: knownSet, query: o.query, check: o.check, limit: o.limit, budget: o.budget })))
  return { known, regions: new Map(o.ds.map((d, i) => [d, windows[i]])) }
}

/**
 * What a relay that accepts the kind accepts (§8.19.12.9): a valid record not more than 300 seconds ahead whose proof's
 * form and price pass; a picked-up record only when it replaces one the relay holds of the same owner and d.
 */
export function relayAccepts(ev: NostrEvent, nowS: number, holds: (owner: string, d: string) => boolean, price: (rec: NameRecord) => readonly string[], verifySig: (ev: NostrEvent) => boolean = () => true): { ok: true } | { ok: false; reason: string } {
  const c = checkNameRecord(ev, nowS, verifySig)
  if (!c.ok) return c
  if (!c.standing) return holds(c.record.owner, c.record.d) ? { ok: true } : { ok: false, reason: 'picks up nothing this relay holds' }
  const p = price(c.record)
  return p.length === 0 ? { ok: true } : { ok: false, reason: `proof ${p[0].split(':')[0]}` }
}

// ---------- the sign (§8.19.12.4) ----------

/** The lookup of the region a sign names: its tier's region holding its C. */
export function signLookup(sign: Pick<Marker, 'at' | 'tier'>): string {
  return nameLookup(sign.tier, regionBaseHex(sign.at, sign.tier))
}

/** The owner's newest authentic record for the region a sign names, or null (check 2; the caller checks the rest). */
export function ownerRecordFor(sign: Pick<Marker, 'at' | 'tier' | 'owner'>, records: readonly NostrEvent[], authentic: (ev: NostrEvent) => boolean = () => true): NostrEvent | null {
  const d = signLookup(sign)
  return newestPerOwner(records.filter((r) => r.pubkey === sign.owner && val(r, 'd') === d), authentic).get(sign.owner) ?? null
}

export type SignDraw = { draw: true; title: string; description: string } | { draw: false; reason: string }

/**
 * Whether a reader draws one valid standing sign (§8.19.12.4): its owner not muted, its owner's record of the region
 * not muted; the owner's newest record of the region that holds C valid and standing, with the sign's placed, and its
 * proof passed. It then shows the record's title and description, which win over the sign's own. `ownerRecord` is
 * that newest record (ownerRecordFor), `verdict` its proof's (from the cache). Reasons as the reference's drawSign.
 */
export function signDrawn(sign: Marker, ownerRecord: NostrEvent | null, verdict: NameVerdict | null, o: { nowS: number; mutes?: NameMutes; verifySig?: (ev: NostrEvent) => boolean }): SignDraw {
  const mutes = o.mutes ?? NO_NAME_MUTES
  if (!isPublicTier(sign.tier)) return { draw: false, reason: 'not a public tier' }
  if (mutes.owners.has(sign.owner)) return { draw: false, reason: 'owner muted' }
  if (mutes.records.has(`${sign.owner}:${signLookup(sign)}`)) return { draw: false, reason: 'record muted' }
  if (!ownerRecord) return { draw: false, reason: 'no record' }
  const c = checkNameRecord(ownerRecord, o.nowS, o.verifySig ?? (() => true))
  if (!c.ok) return { draw: false, reason: `record invalid: ${c.reason}` }
  if (!c.standing) return { draw: false, reason: 'record picked up' }
  if (c.record.placed !== sign.placed) return { draw: false, reason: 'placed differs from the record' }
  if (verdict !== 'pass') return { draw: false, reason: 'record fails its proof' }
  return { draw: true, title: c.record.title, description: c.record.description }
}

/**
 * The signs of one tier a reader draws in one Grid (§8.19.12.4): one kept sign per owner (markerEntry
 * oneStandingMarker at the tier), the viewer's own always checked and never counted, then the bags of owners the
 * viewer follows, then everyone else's, each group oldest first by the bag's created_at, then the lower bag id;
 * mutes left out before counting; at most 64 checked. `recordOf` gives each sign's owner record and `verdictOf` its
 * verdict (from the cache, so a record already checked for the region's name costs nothing more).
 */
export function drawSigns(
  signs: readonly { sign: Marker; bag: { created_at: number; id: string } }[],
  o: {
    viewer: string
    follows?: ReadonlySet<string>
    mutes?: NameMutes
    nowS: number
    recordOf: (sign: Marker) => NostrEvent | null
    verdictOf: (record: NostrEvent) => NameVerdict | null
    cap?: number
  },
): { drawn: { owner: string; title: string; description: string; sign: Marker }[]; checked: number } {
  const follows = o.follows ?? new Set<string>()
  const mutes = o.mutes ?? NO_NAME_MUTES
  const cap = o.cap ?? MAX_SIGNS
  const rank = (pk: string): number => (o.viewer && pk === o.viewer ? 0 : follows.has(pk) ? 1 : 2)
  const ordered = signs.filter(({ sign }) => !nameMuted(sign.owner, signLookup(sign), mutes))
    .sort((a, b) => rank(a.sign.owner) - rank(b.sign.owner) || a.bag.created_at - b.bag.created_at || cmpHex(a.bag.id, b.bag.id))
  const drawn: { owner: string; title: string; description: string; sign: Marker }[] = []
  let checked = 0
  for (const { sign } of ordered) {
    if (!(o.viewer && sign.owner === o.viewer)) {
      if (checked >= cap) break
      checked++
    }
    const rec = o.recordOf(sign)
    const r = signDrawn(sign, rec, rec ? o.verdictOf(rec) : null, { nowS: o.nowS, mutes })
    if (r.draw) drawn.push({ owner: sign.owner, title: r.title, description: r.description, sign })
  }
  return { drawn, checked }
}

/** MarkerMutes for the sealed rooms, read as NameMutes for one region d: the same owners, and `marker` tags naming d. */
export function nameMutesFrom(m: MarkerMutes, d: string): NameMutes {
  return { owners: m.owners, records: new Set([...m.markers].map((owner) => `${owner}:${d}`)) }
}

// ---------- the mute and the size bound ----------

/** The private mute item for one owner's name of one region (§8.19.12.7): the sealed rooms' tag with d. */
export function nameMuteTag(owner: string, d: string): [string, string, string] {
  return [MARKER_MUTE_TAG, owner, d]
}

/** A full event's size as NIP-01 JSON, bytes. */
export function eventJsonBytes(ev: NostrEvent): number {
  return enc.encode(JSON.stringify(ev)).length
}

/** An ["EVENT", <event>] message's size, bytes: the event and 10 more. */
export function eventMessageBytes(ev: NostrEvent): number {
  return eventJsonBytes(ev) + enc.encode('["EVENT",]').length
}

/**
 * The size a relay that escapes more than NIP-01 counts (§8.19.12.9): every 4-byte character as a pair of \u escapes
 * (8 bytes more each) and every alt character as a 6-byte \u escape. Kept under NAME_RELAY_CAP_BYTES by every record.
 */
export function escapedMessageBytes(ev: NostrEvent): number {
  let extra = 0
  const text = [ev.content, ...ev.tags.filter((t) => t[0] !== 'alt').flat()].join('')
  for (const ch of text) if ((ch.codePointAt(0) ?? 0) > 0xffff) extra += 8
  const alt = val(ev, 'alt') ?? ''
  for (const ch of alt) extra += 6 * ch.length - enc.encode(JSON.stringify(ch).slice(1, -1)).length
  return eventMessageBytes(ev) + extra
}
