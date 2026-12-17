/**
 * starredChunksRecord.ts: your saved (starred) TERRAIN chunks, the same on
 * every device signed in as you (owner, 2026-11-28: "I just found a chunk that
 * has two glowcore in it ... How can we provide a UI UX to save and star this
 * chunk so that I can find it later").
 *
 * THE EVENT. NIP-78 app data, as the hidden list's and MINING's records are
 * (lib/hidesRecord.ts, lib/miningRecord.ts): kind 30078, addressable, `d` =
 * `onosendai/starred`. One event: a saved chunk is a few hundred bytes before
 * deflating, and MAX_STARRED_CHUNKS of them fit with room to spare. Not a
 * Cyberspace kind, and the spec does not change.
 *
 * THE CONTENT. `1:<wrapped>:<body>`, exactly the hidden list's: `body` is the
 * record's JSON, deflated and base64'd, sealed with NIP-44 v2 under a random
 * 32-byte record key; `wrapped` is that key sealed with NIP-44 from you to you
 * through your signer. Only the `d` tag is public. A chunk's key names where
 * it is (its plane and corner), so it is only ever inside the sealed body:
 * never a tag, never the event's plaintext.
 *
 * WHAT IT HOLDS. For each saved chunk, keyed by its chunk key
 * (lib/terrain/coords.ts chunkKey: plane, then the corner in hex): when it was
 * starred, your note for it, and a snapshot of its survey card (ground type,
 * hardness, every kind with how many are left and how many you mined, the core
 * sample), so the saved card reads anywhere, even far from the chunk.
 *
 * AND YOUR STARRED PLACES (owner, 2026-12-12: "wednesday: we should sync
 * saved chunks and coordinates"). The coordinates you starred
 * (lib/starred.ts, store/useStarred.ts) ride in the same record, beside the
 * chunks, rather than a record of their own: one event, one signature, one
 * sync for everything you saved. Each place is keyed by placeId (its plane,
 * then its "x, y, z" text, what the list matches a place on), and the key, like
 * a chunk's, names where it is, so it too is only ever inside the sealed
 * body. A record from before (no `p`, no `px`) reads as one with no places,
 * and a build from before reads a record with places as its chunks alone and
 * writes back only those; every device keeps its places itself and merges
 * them back in, so that costs a place nothing (a record without places is
 * never read as "remove them").
 *
 * MERGING. Merge, never replace (mergeRecords), as the hidden list does: a
 * chunk taken off your list leaves a tombstone `{ c, t }`, so another device's
 * older copy does not bring it back; the newer of an entry and a tombstone
 * wins, and an entry wins a tie. An entry's time (`t`) is when it was last
 * starred, restored or renamed, never when its card was counted again, so a
 * visit on a device that has not heard of a removal yet never brings the chunk
 * back. Inside an entry each part is its own: the note by when it was written
 * (`nt`), the snapshot by when it was taken (`st`), so a rename on one device
 * and a fresh snapshot on another both survive. Commutative, associative and
 * idempotent. Tombstones are bounded (pruneGone): the newest MAX_TOMBSTONES,
 * none older than TOMBSTONE_MAX_AGE_S.
 * Places merge the same way with their own tombstones (`px`), the whole entry
 * by its time (`t`: when it was starred, restored or renamed): a place has
 * nothing that changes on its own the way a chunk's card does, so the newest
 * edit of it is the place.
 */

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import type { EventTemplate, NostrEvent } from './events'
import { fromBase64, newRecordKey, openShard, sealShard, shardContent, toBase64 } from './hidesRecord'
import { parseChunkKey } from './terrain/coords'
import { MAX_STARRED, cleanNickname, type StarredPlace } from './starred'

export { newRecordKey, openShard as openRecord, sealShard as sealRecord, shardContent as recordContent }

/** NIP-78 application-specific data. */
export const STARRED_KIND = 30078
export const STARRED_D = 'onosendai/starred'
/** The longest the sealed text may be, as one hidden-list shard (hidesRecord MAX_SHARD_CHARS): an event under 56 KB. */
export const MAX_RECORD_CHARS = 40_000
/** The most chunks kept on the list. */
export const MAX_STARRED_CHUNKS = 150
export const MAX_TOMBSTONES = 500
/** Some 400 days, as the hidden list's. */
export const TOMBSTONE_MAX_AGE_S = 400 * 86_400
/** A note is a name for the list, not a diary. */
export const MAX_NOTE = 48
/** The most kinds a snapshot carries: the rarest first, so a card's finds are always kept (a chunk rarely holds more). */
export const MAX_ROWS = 16
/**
 * The most starred places kept: starring past it takes the oldest off
 * (store/starredChunks.ts starPlace), as the list always has. The list's own
 * cap (lib/starred.ts MAX_STARRED), so the two agree.
 */
export const MAX_STARRED_PLACES = MAX_STARRED
/** A place's "x, y, z" text: three 85-bit axes in decimal are some 80 characters; anything far past that is not a place. */
export const MAX_PLACE_INPUT = 200
/** A place's label is the name it was starred under (a place on Earth, an avatar, a shard), or its shortened axes. */
export const MAX_PLACE_LABEL = 120
const FORMAT = 1

/** One kind on a saved card: [block id, how many are left, how many you mined, how many of those left you could see without digging]. */
export type SnapRow = [number, number, number, number]

/** A survey card as it was last seen: enough to draw the saved card. */
export interface ChunkSnapshot {
  /** The ground's family ("volcanic"), or null when not known. */
  g: string | null
  /** Hardness: terrain K of the costliest cube, and the mean, 0 to 16; null when not known. With `h`, folded: |K - 8| of the most extreme cube, and the mean, 0 to 8. */
  k: number | null
  m: number | null
  /** 1 when `k` and `m` are folded hardness (revision 4 ground, DECK-0009 §3.9); absent for terrain K (revisions 2 and 3). */
  h?: 1
  /** Every kind, rarest first, as the card lists them. */
  r: SnapRow[]
  /** The core sample: the kind each layer is mostly made of, bottom to top, as 64 hex characters (32 bytes). */
  d: string
  /** When the chunk was first surveyed, unix seconds, or 0 when not known. */
  v: number
}

/** One saved chunk. Short keys: there may be a couple of hundred. */
export interface StarEntry {
  /** The chunk key: plane, then the corner in hex. The key of the record. */
  c: string
  /** When it was starred, unix seconds. */
  a: number
  /** When it was last starred, restored or renamed, unix seconds (never a fresh snapshot): the newer of an entry and a tombstone wins. */
  t: number
  /** Your note for it, when you wrote one. */
  n?: string
  /** When the note was written (an empty note is a cleared one). */
  nt?: number
  /** Its survey card as last seen. */
  s?: ChunkSnapshot
  /** When the snapshot was taken. */
  st?: number
}

/** One starred place (a coordinate, lib/starred.ts StarredPlace). Short keys, as a chunk's. */
export interface PlaceEntry {
  /** The canonical "x, y, z" text the place is kept under. */
  i: string
  /** The label it was starred under. */
  l: string
  /** The plane it is read on. */
  p: 0 | 1
  /** When it was starred, in MILLISECONDS (StarredPlace.at, kept exact so the list reads the same on every device). */
  a: number
  /** The zoom it was starred at. */
  z?: number
  /** The nickname you gave it. */
  n?: string
  /** When it was last starred, restored or renamed, unix seconds: the newer of an entry and a tombstone wins. */
  t: number
}

/** The record: entries and tombstones, each by chunk key; and the starred places with their own tombstones, each by placeId. */
export interface StarredRecord {
  e: Record<string, StarEntry>
  /** Tombstones: chunk key to when it left the list. */
  x: Record<string, number>
  /** Starred places, by placeId. Absent in a record from before places were kept here: none. */
  p?: Record<string, PlaceEntry>
  /** Place tombstones: placeId to when it left the list, unix seconds. Absent: none. */
  px?: Record<string, number>
}

export function emptyRecord(): StarredRecord { return { e: {}, x: {}, p: {}, px: {} } }

function okTime(t: unknown): t is number { return typeof t === 'number' && Number.isInteger(t) && t >= 0 && t < 1e11 }
function okCount(n: unknown): n is number { return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 }
function okK(n: unknown): n is number { return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 16 }
const HEX64 = /^[0-9a-f]{64}$/
const FAMILY = /^[a-z][a-z0-9_-]{0,23}$/

/** Whether a string is a chunk key this client reads. */
export function isChunkKey(c: unknown): c is string {
  return typeof c === 'string' && c.length <= 80 && parseChunkKey(c) !== null
}

/** A note as typed, made fit to keep: spaces and line breaks made one space, the ends trimmed, cut to MAX_NOTE. */
export function cleanNote(typed: string): string {
  return typed.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE).trim()
}

/** A snapshot as read, or undefined: one malformed row is dropped alone. */
export function validSnapshot(o: unknown): ChunkSnapshot | undefined {
  if (!o || typeof o !== 'object') return undefined
  const v = o as Record<string, unknown>
  const rows: SnapRow[] = []
  for (const r of Array.isArray(v.r) ? v.r : []) {
    if (rows.length >= MAX_ROWS) break
    if (!Array.isArray(r) || r.length < 3) continue
    const [id, left, mined, seen] = r as unknown[]
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 255 || !okCount(left) || !okCount(mined)) continue
    if (rows.some((x) => x[0] === id)) continue
    // How many show, never more than are left (a 0/1 from before the card counted them reads as none or one).
    rows.push([id, left, mined, okCount(seen) ? Math.min(seen, left) : 0])
  }
  return {
    g: typeof v.g === 'string' && FAMILY.test(v.g) ? v.g : null,
    k: okK(v.k) ? v.k : null,
    m: okK(v.m) ? v.m : null,
    ...(v.h === 1 ? { h: 1 as const } : {}),
    r: rows,
    d: typeof v.d === 'string' && HEX64.test(v.d) ? v.d : '0'.repeat(64),
    v: okTime(v.v) ? v.v : 0,
  }
}

/** An entry as read, or null: one malformed entry is dropped alone. */
export function validEntry(o: unknown): StarEntry | null {
  if (!o || typeof o !== 'object') return null
  const v = o as Record<string, unknown>
  if (!isChunkKey(v.c) || !okTime(v.a) || !okTime(v.t)) return null
  const out: StarEntry = { c: v.c, a: v.a, t: v.t }
  if (typeof v.n === 'string' && okTime(v.nt)) {
    const n = cleanNote(v.n)
    out.nt = v.nt
    if (n) out.n = n
  }
  if (okTime(v.st)) {
    const s = validSnapshot(v.s)
    if (s) { out.s = s; out.st = v.st }
  }
  // An entry is never older than its note. Its snapshot's time stays its own: a card counted again never brings back a
  // chunk another device took off the list (review of the starred-chunks PR).
  out.t = Math.max(out.t, out.nt ?? 0)
  return out
}

/**
 * The key a starred place is kept under: its plane, then its "x, y, z" text,
 * exactly what the list matches a place on (lib/starred.ts isStarred). It
 * names a location, so it is only ever inside the sealed body.
 */
export function placeId(plane: 0 | 1, input: string): string {
  return `${plane}:${input}`
}

/** Whether a string is a placeId this client reads. */
export function isPlaceId(id: unknown): id is string {
  return typeof id === 'string' && id.length <= MAX_PLACE_INPUT + 2 && /^[01]:./.test(id)
}

function okMs(n: unknown): n is number { return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n < 1e14 }

/** A starred place's entry as read, or null: one malformed entry is dropped alone, never a throw. */
export function validPlace(o: unknown): PlaceEntry | null {
  if (!o || typeof o !== 'object') return null
  const v = o as Record<string, unknown>
  if (typeof v.i !== 'string' || v.i === '' || v.i.length > MAX_PLACE_INPUT) return null
  if (v.p !== 0 && v.p !== 1) return null
  if (typeof v.l !== 'string' || !okMs(v.a) || !okTime(v.t)) return null
  const out: PlaceEntry = { i: v.i, l: v.l.slice(0, MAX_PLACE_LABEL), p: v.p, a: v.a, t: v.t }
  if (typeof v.z === 'number' && Number.isFinite(v.z)) out.z = v.z
  if (typeof v.n === 'string') {
    const n = cleanNickname(v.n)
    if (n) out.n = n
  }
  return out
}

/** A place as the list holds it (lib/starred.ts StarredPlace), as an entry at time `t` (seconds); null when it does not read. */
export function placeEntry(place: StarredPlace, t: number): PlaceEntry | null {
  const at = typeof place.at === 'number' && Number.isFinite(place.at) && place.at >= 0 ? Math.floor(place.at) : 0
  return validPlace({ i: place.input, l: place.label, p: place.plane, a: at, z: place.scaleExp, n: place.nickname, t })
}

/** An entry as the list shows it: exactly a StarredPlace, nothing more. */
export function placeOf(e: PlaceEntry): StarredPlace {
  const out: StarredPlace = { input: e.i, label: e.l, plane: e.p, at: e.a }
  if (e.z !== undefined) out.scaleExp = e.z
  if (e.n !== undefined) out.nickname = e.n
  return out
}

/** A place entry as text in one fixed order, for ties and comparisons. */
function placeText(e: PlaceEntry): string {
  return JSON.stringify([e.i, e.l, e.p, e.a, e.z ?? null, e.n ?? null, e.t])
}

/** The starred places' entries, newest starred first (ties by key, so every device shows one order). */
export function placeEntriesOf(r: StarredRecord): PlaceEntry[] {
  const p = r.p ?? {}
  return Object.keys(p).sort((u, v) => p[v].a - p[u].a || (u < v ? -1 : 1)).map((k) => p[k])
}

/** An entry as text in one fixed order, whatever order its fields were made in: for ties and comparisons. */
function entryText(e: StarEntry): string {
  const s = e.s ? [e.s.g, e.s.k, e.s.m, e.s.h ?? 0, e.s.r, e.s.d, e.s.v] : null
  return JSON.stringify([e.c, e.a, e.t, e.n ?? null, e.nt ?? null, s, e.st ?? null])
}

/** A stable order for a tie, so a merge is the same whichever side is which. */
function laterBy<T>(a: T, b: T, ta: number, tb: number, text: (v: T) => string = (v) => JSON.stringify(v)): T {
  if (ta !== tb) return ta > tb ? a : b
  return text(a) >= text(b) ? a : b
}

const noteText = (v: { n?: string; nt: number }): string => JSON.stringify([v.n ?? null, v.nt])
const snapText = (v: { s: ChunkSnapshot; st: number }): string => JSON.stringify([v.s.g, v.s.k, v.s.m, v.s.h ?? 0, v.s.r, v.s.d, v.s.v, v.st])

/** Two entries for one chunk as one: each part the newer, the starred date from the newer entry. */
export function mergeEntry(a: StarEntry, b: StarEntry): StarEntry {
  const base = laterBy(a, b, a.t, b.t, entryText)
  const out: StarEntry = { c: base.c, a: base.a, t: Math.max(a.t, b.t) }
  const na = a.nt !== undefined ? { n: a.n, nt: a.nt } : null
  const nb = b.nt !== undefined ? { n: b.n, nt: b.nt } : null
  const note = na && nb ? laterBy(na, nb, na.nt, nb.nt, noteText) : na ?? nb
  if (note) { out.nt = note.nt; if (note.n) out.n = note.n }
  const sa = a.st !== undefined && a.s ? { s: a.s, st: a.st } : null
  const sb = b.st !== undefined && b.s ? { s: b.s, st: b.st } : null
  const snap = sa && sb ? laterBy(sa, sb, sa.st, sb.st, snapText) : sa ?? sb
  if (snap) { out.s = snap.s; out.st = snap.st }
  return out
}

/** The newest MAX_TOMBSTONES tombstones, none older than TOMBSTONE_MAX_AGE_S before `now` (when given). */
export function pruneGone(x: Record<string, number>, now?: number): Record<string, number> {
  let list = Object.entries(x)
  if (now !== undefined) list = list.filter(([, t]) => t >= now - TOMBSTONE_MAX_AGE_S)
  if (list.length > MAX_TOMBSTONES) list = list.sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1)).slice(0, MAX_TOMBSTONES)
  return Object.fromEntries(list)
}

/**
 * Two records as one (see MERGING above). Nothing either holds is dropped
 * unless the other holds something newer for the same chunk.
 */
export function mergeRecords(a: StarredRecord, b: StarredRecord, now?: number): StarredRecord {
  const out = emptyRecord()
  const keys = new Set([...Object.keys(a.e), ...Object.keys(b.e), ...Object.keys(a.x), ...Object.keys(b.x)])
  for (const c of keys) {
    const ea = a.e[c]
    const eb = b.e[c]
    const entry = ea && eb ? mergeEntry(ea, eb) : ea ?? eb
    const gone = Math.max(a.x[c] ?? -1, b.x[c] ?? -1)
    if (entry && entry.t >= gone) out.e[c] = entry
    else if (gone >= 0) out.x[c] = gone
  }
  out.x = pruneGone(out.x, now)
  // The places the same way. A side without any (a record from before, or a build from before that wrote only its
  // chunks) adds nothing and takes nothing away: only a tombstone removes a place.
  const ap = a.p ?? {}, bp = b.p ?? {}, ax = a.px ?? {}, bx = b.px ?? {}
  const p: Record<string, PlaceEntry> = {}
  const px: Record<string, number> = {}
  for (const id of new Set([...Object.keys(ap), ...Object.keys(bp), ...Object.keys(ax), ...Object.keys(bx)])) {
    const pa = ap[id]
    const pb = bp[id]
    const entry = pa && pb ? laterBy(pa, pb, pa.t, pb.t, placeText) : pa ?? pb
    const gone = Math.max(ax[id] ?? -1, bx[id] ?? -1)
    if (entry && entry.t >= gone) p[id] = entry
    else if (gone >= 0) px[id] = gone
  }
  out.p = p
  out.px = pruneGone(px, now)
  return out
}

function canonical(r: StarredRecord): string {
  const e = Object.keys(r.e).sort().map((c) => entryText(r.e[c]))
  const x = Object.keys(r.x).sort().map((c) => [c, r.x[c]])
  const pp = r.p ?? {}, ppx = r.px ?? {}
  const p = Object.keys(pp).sort().map((id) => [id, placeText(pp[id])])
  const px = Object.keys(ppx).sort().map((id) => [id, ppx[id]])
  return JSON.stringify([e, x, p, px])
}

/** Whether two records say the same thing. */
export function sameRecord(a: StarredRecord, b: StarredRecord): boolean {
  return canonical(a) === canonical(b)
}

/** An entry as text without its card: a fresh card alone never makes a write worth a signature. */
function entryCore(e: StarEntry): string {
  return JSON.stringify([e.c, e.a, e.t, e.n ?? null, e.nt ?? null])
}

/**
 * Whether `a` holds a star, rename or removal, of a chunk or a place, that
 * `b` does not: an entry `b` lacks or holds otherwise (its card aside), or a
 * tombstone `b` lacks or holds older. Only one way: what `b` holds beyond `a`
 * is not asked. With `a` the merge of a device's list and an arriving record
 * `b`, false means that record already says everything the device has, so
 * two devices answering each other's records stop after one write each.
 */
export function addsTo(a: StarredRecord, b: StarredRecord): boolean {
  for (const [c, e] of Object.entries(a.e)) if (!b.e[c] || entryCore(b.e[c]) !== entryCore(e)) return true
  for (const [c, t] of Object.entries(a.x)) if ((b.x[c] ?? -1) < t) return true
  const bp = b.p ?? {}, bx = b.px ?? {}
  for (const [id, e] of Object.entries(a.p ?? {})) if (!bp[id] || placeText(bp[id]) !== placeText(e)) return true
  for (const [id, t] of Object.entries(a.px ?? {})) if ((bx[id] ?? -1) < t) return true
  return false
}

/** The saved chunks, newest starred first. */
export function entriesOf(r: StarredRecord): StarEntry[] {
  return Object.values(r.e).sort((p, q) => q.a - p.a || (p.c < q.c ? -1 : 1))
}

// -- the event ---------------------------------------------------------------

/** The record's text before sealing: its JSON, deflated, base64. */
export function encodeRecord(r: StarredRecord): string {
  const e = Object.keys(r.e).sort().map((c) => r.e[c])
  const x = Object.keys(r.x).sort().map((c) => [c, r.x[c]])
  // Places only when there are any, so a list of chunks alone is written exactly as before.
  const pp = r.p ?? {}, ppx = r.px ?? {}
  const p = Object.keys(pp).sort().map((id) => pp[id])
  const px = Object.keys(ppx).sort().map((id) => [id, ppx[id]])
  return toBase64(deflateSync(strToU8(JSON.stringify({ v: FORMAT, e, x, ...(p.length ? { p } : {}), ...(px.length ? { px } : {}) })), { level: 9 }))
}

/** The record's text, read back. Throws when it is not a starred record at all; drops malformed entries one by one. */
export function decodeRecord(text: string): StarredRecord {
  const raw = JSON.parse(strFromU8(inflateSync(fromBase64(text)))) as { v?: unknown; e?: unknown; x?: unknown; p?: unknown; px?: unknown }
  if (raw.v !== FORMAT) throw new Error('not a starred chunks record this client reads')
  const rec = emptyRecord()
  for (const o of Array.isArray(raw.e) ? raw.e : []) {
    const e = validEntry(o)
    if (e) rec.e[e.c] = rec.e[e.c] ? mergeEntry(rec.e[e.c], e) : e
  }
  for (const o of Array.isArray(raw.x) ? raw.x : []) {
    if (!Array.isArray(o) || !isChunkKey(o[0]) || !okTime(o[1])) continue
    rec.x[o[0]] = Math.max(rec.x[o[0]] ?? 0, o[1])
  }
  const p: Record<string, PlaceEntry> = {}
  const px: Record<string, number> = {}
  for (const o of Array.isArray(raw.p) ? raw.p : []) {
    const e = validPlace(o)
    if (!e) continue
    const id = placeId(e.p, e.i)
    p[id] = p[id] ? laterBy(p[id], e, p[id].t, e.t, placeText) : e
  }
  for (const o of Array.isArray(raw.px) ? raw.px : []) {
    if (!Array.isArray(o) || !isPlaceId(o[0]) || !okTime(o[1])) continue
    px[o[0]] = Math.max(px[o[0]] ?? 0, o[1])
  }
  rec.p = p
  rec.px = px
  // A tombstone newer than its entry, as merging decides.
  return mergeRecords(rec, emptyRecord())
}

export class StarredTooLarge extends Error {
  constructor() { super('Your saved chunks and places are too many to save to the relay.') }
}

/** The record's text, checked against MAX_RECORD_CHARS. */
export function planRecord(r: StarredRecord): string {
  const text = encodeRecord(r)
  if (text.length > MAX_RECORD_CHARS) throw new StarredTooLarge()
  return text
}

/** Tombstones younger than this are always written: long enough for every device to have heard of a removal. */
export const TOMBSTONE_KEEP_S = 30 * 86_400

/** What a record had to leave out to fit one event (the device keeps all of it). */
export interface Fitted {
  text: string
  /** Tombstones left out (chunks' and places'), oldest first, never one younger than TOMBSTONE_KEEP_S. */
  tombstones: number
  /** Saved chunks written without their card (oldest starred first). */
  folded: number
  /** Saved chunks left out altogether (oldest starred first): kept on this device only. */
  dropped: number
  /** Starred places left out altogether (oldest starred first, with the chunks): kept on this device only. */
  places: number
}

/**
 * The record as one event, whatever its size, so a sync is never stuck (two
 * devices' full lists merged can be twice what fits). Left out in this order,
 * a tenth at a time, until it fits MAX_RECORD_CHARS: tombstones older than
 * TOMBSTONE_KEEP_S (oldest first, chunks' and places' together), then the
 * oldest saved chunks' cards, then the oldest saved chunks and starred places
 * themselves (one line by when each was starred, so it is never a newer one
 * before an older), then younger tombstones. Nothing is taken off the device:
 * what is left out here is written again once there is room.
 */
export function fitRecord(r: StarredRecord, nowS: number): Fitted {
  const out: Fitted = { text: encodeRecord(r), tombstones: 0, folded: 0, dropped: 0, places: 0 }
  if (out.text.length <= MAX_RECORD_CHARS) return out
  const e = { ...r.e }
  const x = { ...r.x }
  const p = { ...(r.p ?? {}) }
  const px = { ...(r.px ?? {}) }
  type Item = { take: () => void; t: number; k: string }
  const goneOf = (young: boolean): Item[] => [
    ...Object.entries(x).map(([c, t]) => ({ t, k: `c${c}`, take: () => { delete x[c]; out.tombstones++ } })),
    ...Object.entries(px).map(([id, t]) => ({ t, k: `p${id}`, take: () => { delete px[id]; out.tombstones++ } })),
  ].filter((v) => (v.t >= nowS - TOMBSTONE_KEEP_S) === young)
  const byTime = (u: Item, v: Item): number => u.t - v.t || (u.k < v.k ? -1 : 1)
  const oldGone = goneOf(false).sort(byTime)
  const youngGone = goneOf(true).sort(byTime)
  const oldest = entriesOf(r).reverse().map((v) => v.c)
  const cards: Item[] = oldest.map((c, n) => ({ t: n, k: c, take: () => { const v = e[c]; if (v?.s) { const { s: _s, st: _st, ...rest } = v; e[c] = rest; out.folded++ } } }))
  // A chunk's starred time is in seconds, a place's in milliseconds: one line in seconds.
  const saved: Item[] = [
    ...oldest.map((c) => ({ t: r.e[c].a, k: `c${c}`, take: () => { if (e[c]) { delete e[c]; out.dropped++ } } })),
    ...placeEntriesOf(r).map((v) => { const id = placeId(v.p, v.i); return { t: Math.floor(v.a / 1000), k: `p${id}`, take: () => { if (p[id]) { delete p[id]; out.places++ } } } }),
  ].sort(byTime)
  for (const step of [oldGone, cards, saved, youngGone]) {
    const batch = Math.max(1, Math.ceil(step.length / 10))
    for (let i = 0; i < step.length; i += batch) {
      for (const v of step.slice(i, i + batch)) v.take()
      out.text = encodeRecord({ e, x, p, px })
      if (out.text.length <= MAX_RECORD_CHARS) return out
    }
  }
  return out
}

/** The record's event, unsigned. Only the `d`: nothing else about it is public. */
export function recordTemplate(content: string, createdAt: number): EventTemplate {
  return { kind: STARRED_KIND, created_at: createdAt, tags: [['d', STARRED_D]], content }
}

/** The newest record event of this author's (a replaceable event: the newest, ties to the lowest id), or null. */
export function newestRecord(events: readonly NostrEvent[], me: string): NostrEvent | null {
  let out: NostrEvent | null = null
  for (const ev of events) {
    if (ev.pubkey !== me || ev.kind !== STARRED_KIND) continue
    if (ev.tags.find((t) => t[0] === 'd')?.[1] !== STARRED_D) continue
    if (!out || ev.created_at > out.created_at || (ev.created_at === out.created_at && ev.id < out.id)) out = ev
  }
  return out
}
