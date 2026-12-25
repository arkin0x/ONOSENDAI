/**
 * savedMelodies.ts: the melodies you saved from playing the Voidsiren for fun, the same on every device signed in as
 * you (owner, 2026-12-25: "you can save the melody into the Bag > Items > Other Loot > Melody tab, which is a new tab").
 *
 * ONE MELODY: its notes in order, the time between them as you played them, and when it was saved. Nothing else, so the
 * same record can later be a chest's or a door's melody (lib/melody/format.ts: 3 to 16 notes from C5 to C7, the rhythm
 * beside it), be put in a chest, placed in the world or played there as spatial audio.
 *   - `id`: 16 hex characters, random, its name in the record;
 *   - `notes`: MIDI note numbers, LOWEST to HIGHEST (the Voidsiren's own two octaves), 1 to MAX_SAVED_NOTES;
 *   - `gaps`: ms from each note to the next, one fewer than the notes, whole numbers from 0 (a strum's notes come
 *     a few ms apart) to MAX_GAP_KEPT_MS (a longer pause is kept as that);
 *   - `at`: when it was saved, unix seconds;
 *   - `title` (optional, owner 2026-12-25): its name, as you gave it, 1 to MAX_TITLE_CHARS characters on one line;
 *     "You played <title>" when it is played again;
 *   - `titledAt` (with a title given or taken off): when, unix seconds, so the last one wins across devices.
 * Its notes, rhythm and time never change once saved; only its title does.
 *
 * THE EVENT. NIP-78 app data, as the starred chunks' record is (lib/starredChunksRecord.ts): kind 30078, addressable,
 * `d` = `onosendai/saved-melodies`, content `1:<wrapped>:<body>`, the body deflated, base64'd and sealed with NIP-44 v2
 * under a random record key, that key sealed from you to you by your signer. Only the `d` tag is public. A record of its
 * own: the melody locks' record (store/melodySync.ts) is written on a timetable of its own, and an older build would not
 * carry these through.
 *
 * MERGING. Merge, never replace (mergeRecords). A melody deleted leaves a tombstone (its id and when), so another
 * device's older copy does not bring it back; a tombstone always wins, since a melody is never saved again under the same
 * id. Two copies of one melody: the one titled last. Tombstones are bounded (pruneGone). Commutative, associative and
 * idempotent.
 *
 * THE BUDGET. MAX_SAVED_MELODIES of MAX_SAVED_NOTES notes each, with MAX_TOMBSTONES tombstones, fit one event whole
 * (MAX_RECORD_CHARS) however the notes fall: a melody past the count is refused when it is saved, never later.
 *
 * Pure: no store, no React.
 */

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import type { EventTemplate, NostrEvent } from '../events'
import { fromBase64, newRecordKey, openShard, sealShard, shardContent, toBase64 } from '../hidesRecord'
import { HIGHEST, LOWEST, MAX_NOTES } from './format'

export { newRecordKey, openShard as openRecord, sealShard as sealRecord, shardContent as recordContent }

/** NIP-78 application-specific data. */
export const SAVED_MELODIES_KIND = 30078
export const SAVED_MELODIES_D = 'onosendai/saved-melodies'
/** The longest the record's text may be before sealing, as the starred chunks' (an event under 56 KB). */
export const MAX_RECORD_CHARS = 40_000
/** The most notes one melody keeps: a melody lock's most (lib/melody/format.ts MAX_NOTES), so any saved one of 3 or more can be one. */
export const MAX_SAVED_NOTES = MAX_NOTES
/** The most melodies kept. */
export const MAX_SAVED_MELODIES = 100
/** The longest pause between two notes that is kept, ms: a longer one is kept as this. */
export const MAX_GAP_KEPT_MS = 4000
export const MAX_TOMBSTONES = 300
/** Some 400 days, as the hidden list's. */
export const TOMBSTONE_MAX_AGE_S = 400 * 86_400
/** The longest title, in characters. */
export const MAX_TITLE_CHARS = 40
const FORMAT = 1

export interface SavedMelody {
  id: string
  notes: number[]
  gaps: number[]
  at: number
  title?: string
  titledAt?: number
}

/** The record: melodies and tombstones, each by id. */
export interface SavedMelodiesRecord {
  melodies: Record<string, SavedMelody>
  gone: Record<string, number>
}

export function emptyRecord(): SavedMelodiesRecord { return { melodies: {}, gone: {} } }

const ID = /^[0-9a-f]{16}$/
const okTime = (t: unknown): t is number => typeof t === 'number' && Number.isInteger(t) && t >= 0 && t < 1e11
const okNote = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= LOWEST && n <= HIGHEST
const okGap = (g: unknown): g is number => typeof g === 'number' && Number.isInteger(g) && g >= 0 && g <= MAX_GAP_KEPT_MS

export const isMelodyId = (id: unknown): id is string => typeof id === 'string' && ID.test(id)

/** A title as typed, as it is kept: on one line, spaces run together, no more than MAX_TITLE_CHARS characters; '' for none. */
export function cleanTitle(text: string): string {
  // eslint-disable-next-line no-control-regex
  const one = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim()
  return Array.from(one).slice(0, MAX_TITLE_CHARS).join('').trim()
}

/** A fresh id: 8 random bytes as hex. */
export function newMelodyId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** A melody as read, or null: one malformed melody is dropped alone. */
export function validMelody(o: unknown): SavedMelody | null {
  if (!o || typeof o !== 'object') return null
  const v = o as Record<string, unknown>
  if (!isMelodyId(v.id) || !okTime(v.at) || !Array.isArray(v.notes) || !Array.isArray(v.gaps)) return null
  const { notes, gaps } = v
  if (notes.length < 1 || notes.length > MAX_SAVED_NOTES || !notes.every(okNote)) return null
  if (gaps.length !== notes.length - 1 || !gaps.every(okGap)) return null
  const m: SavedMelody = { id: v.id, notes: [...notes], gaps: [...gaps], at: v.at }
  // A title that does not read is left off; the melody stays.
  if (typeof v.title === 'string' && v.title !== '' && cleanTitle(v.title) === v.title) m.title = v.title
  if (okTime(v.titledAt)) m.titledAt = v.titledAt
  return m
}

/** The saved melody these notes are, played from the first, all of it and nothing more; the rhythm is not asked. A titled one first, then the newest. */
export function knownMelody(melodies: readonly SavedMelody[], notes: readonly number[]): SavedMelody | null {
  let out: SavedMelody | null = null
  for (const m of melodies) {
    if (m.notes.length !== notes.length || !m.notes.every((n, i) => n === notes[i])) continue
    if (!out || (!!m.title && !out.title) || (!!m.title === !!out.title && m.at > out.at)) out = m
  }
  return out
}

/**
 * The melody to save from what was played: the notes (LOWEST to HIGHEST, the first MAX_SAVED_NOTES) and when each
 * sounded, ms on any one clock. Null when there is no note to save.
 */
export function melodyFromPlay(played: ReadonlyArray<{ midi: number; ms: number }>, at: number, id: string = newMelodyId()): SavedMelody | null {
  const kept = played.filter((p) => okNote(p.midi) && Number.isFinite(p.ms)).slice(0, MAX_SAVED_NOTES)
  if (kept.length === 0) return null
  const gaps = kept.slice(1).map((p, i) => Math.round(Math.min(MAX_GAP_KEPT_MS, Math.max(0, p.ms - kept[i].ms))))
  return { id, notes: kept.map((p) => p.midi), gaps, at: Math.floor(at) }
}

/** When each note of a saved melody sounds, ms from the first: exactly as it was played. */
export function melodyTimes(m: Pick<SavedMelody, 'notes' | 'gaps'>): number[] {
  const out = [0]
  for (let i = 1; i < m.notes.length; i++) out.push(out[i - 1] + (m.gaps[i - 1] ?? 0))
  return out
}

const melodyText = (m: SavedMelody): string => JSON.stringify([m.id, m.notes, m.gaps, m.at, m.titledAt ?? 0, m.title ?? ''])

/** The newest MAX_TOMBSTONES tombstones, none older than TOMBSTONE_MAX_AGE_S before `now` (when given). */
export function pruneGone(gone: Record<string, number>, now?: number): Record<string, number> {
  let list = Object.entries(gone)
  if (now !== undefined) list = list.filter(([, t]) => t >= now - TOMBSTONE_MAX_AGE_S)
  if (list.length > MAX_TOMBSTONES) list = list.sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1)).slice(0, MAX_TOMBSTONES)
  return Object.fromEntries(list)
}

/** Two records as one (see MERGING above). */
export function mergeRecords(a: SavedMelodiesRecord, b: SavedMelodiesRecord, now?: number): SavedMelodiesRecord {
  const out = emptyRecord()
  const ids = new Set([...Object.keys(a.melodies), ...Object.keys(b.melodies), ...Object.keys(a.gone), ...Object.keys(b.gone)])
  for (const id of ids) {
    const gone = Math.max(a.gone[id] ?? -1, b.gone[id] ?? -1)
    if (gone >= 0) { out.gone[id] = gone; continue }
    const ma = a.melodies[id], mb = b.melodies[id]
    // The one titled last; two that differ otherwise (a damaged one) settle the same way on every device.
    const m = ma && mb ? ((ma.titledAt ?? 0) !== (mb.titledAt ?? 0) ? ((ma.titledAt ?? 0) > (mb.titledAt ?? 0) ? ma : mb) : melodyText(ma) >= melodyText(mb) ? ma : mb) : ma ?? mb
    if (m) out.melodies[id] = m
  }
  out.gone = pruneGone(out.gone, now)
  return out
}

function canonical(r: SavedMelodiesRecord): string {
  return JSON.stringify([Object.keys(r.melodies).sort().map((id) => melodyText(r.melodies[id])), Object.keys(r.gone).sort().map((id) => [id, r.gone[id]])])
}

/** Whether two records say the same thing. */
export function sameRecord(a: SavedMelodiesRecord, b: SavedMelodiesRecord): boolean {
  return canonical(a) === canonical(b)
}

/** The melodies, newest saved first. */
export function melodiesOf(r: SavedMelodiesRecord): SavedMelody[] {
  return Object.values(r.melodies).sort((p, q) => q.at - p.at || (p.id < q.id ? 1 : -1))
}

/** A record as stored on this device or read from the relay's text: every melody and tombstone that reads. */
export function readRecord(o: unknown): SavedMelodiesRecord {
  const rec = emptyRecord()
  if (!o || typeof o !== 'object') return rec
  const v = o as { melodies?: unknown; gone?: unknown }
  const list = Array.isArray(v.melodies) ? v.melodies : v.melodies && typeof v.melodies === 'object' ? Object.values(v.melodies) : []
  for (const raw of list) {
    const m = validMelody(raw)
    const was = m && rec.melodies[m.id]
    if (m) rec.melodies[m.id] = was ? mergeRecords({ melodies: { [m.id]: was }, gone: {} }, { melodies: { [m.id]: m }, gone: {} }).melodies[m.id] : m
  }
  const gone = Array.isArray(v.gone) ? v.gone : v.gone && typeof v.gone === 'object' ? Object.entries(v.gone) : []
  for (const g of gone) {
    if (!Array.isArray(g) || !isMelodyId(g[0]) || !okTime(g[1])) continue
    rec.gone[g[0]] = Math.max(rec.gone[g[0]] ?? 0, g[1])
  }
  return mergeRecords(rec, emptyRecord())
}

// -- the event ---------------------------------------------------------------

/** The record's text before sealing: its JSON, deflated, base64. */
export function encodeRecord(r: SavedMelodiesRecord): string {
  const melodies = Object.keys(r.melodies).sort().map((id) => r.melodies[id])
  const gone = Object.keys(r.gone).sort().map((id) => [id, r.gone[id]])
  return toBase64(deflateSync(strToU8(JSON.stringify({ v: FORMAT, melodies, gone })), { level: 9 }))
}

/** The record's text, read back. Throws when it is not a saved melodies record at all; drops malformed melodies one by one. */
export function decodeRecord(text: string): SavedMelodiesRecord {
  const raw = JSON.parse(strFromU8(inflateSync(fromBase64(text)))) as { v?: unknown }
  if (raw.v !== FORMAT) throw new Error('not a saved melodies record this client reads')
  return readRecord(raw)
}

/** What a record had to leave out to fit one event (the device keeps all of it). */
export interface Fitted {
  text: string
  /** Tombstones left out, oldest first. */
  tombstones: number
  /** Melodies left out, oldest saved first: kept on this device only. */
  dropped: number
}

/**
 * The record as one event, whatever its size, so a sync is never stuck (two devices' lists merged can be more than
 * MAX_SAVED_MELODIES). Left out a tenth at a time until it fits MAX_RECORD_CHARS: the oldest tombstones, then the oldest
 * melodies. Nothing is taken off the device: what is left out here is written again once there is room.
 */
export function fitRecord(r: SavedMelodiesRecord): Fitted {
  const out: Fitted = { text: encodeRecord(r), tombstones: 0, dropped: 0 }
  if (out.text.length <= MAX_RECORD_CHARS) return out
  const melodies = { ...r.melodies }
  const gone = { ...r.gone }
  const steps: Array<{ ids: string[]; take: (id: string) => void }> = [
    { ids: Object.entries(gone).sort((p, q) => p[1] - q[1]).map(([id]) => id), take: (id) => { delete gone[id]; out.tombstones++ } },
    { ids: melodiesOf(r).reverse().map((m) => m.id), take: (id) => { delete melodies[id]; out.dropped++ } },
  ]
  for (const step of steps) {
    const batch = Math.max(1, Math.ceil(step.ids.length / 10))
    for (let i = 0; i < step.ids.length; i += batch) {
      for (const id of step.ids.slice(i, i + batch)) step.take(id)
      out.text = encodeRecord({ melodies, gone })
      if (out.text.length <= MAX_RECORD_CHARS) return out
    }
  }
  return out
}

/** The record's event, unsigned. Only the `d`: nothing else about it is public. */
export function recordTemplate(content: string, createdAt: number): EventTemplate {
  return { kind: SAVED_MELODIES_KIND, created_at: createdAt, tags: [['d', SAVED_MELODIES_D]], content }
}

/** The newest record event of this author's (a replaceable event: the newest, ties to the lowest id), or null. */
export function newestRecord(events: readonly NostrEvent[], me: string): NostrEvent | null {
  let out: NostrEvent | null = null
  for (const ev of events) {
    if (ev.pubkey !== me || ev.kind !== SAVED_MELODIES_KIND) continue
    if (ev.tags.find((t) => t[0] === 'd')?.[1] !== SAVED_MELODIES_D) continue
    if (!out || ev.created_at > out.created_at || (ev.created_at === out.created_at && ev.id < out.id)) out = ev
  }
  return out
}
