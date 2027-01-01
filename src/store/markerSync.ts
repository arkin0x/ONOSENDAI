/**
 * markerSync.ts - your Region Markers on every device signed in as you (owner, 2026-12-27: "no more shipping without
 * sync"). One private record (lib/selfRecord.ts, `d` = `onosendai/markers/<i>`, sealed to yourself), read and written
 * by store/selfRecordSync.ts as the player record is.
 *
 * | Section | What | Kept here in | Merge |
 * |---|---|---|---|
 * | `mk` | by room lookup id ("<lookup>:<tier>" for a public tier's sign), your newest Marker entry there, the room's key, the size standing there, and a name record not yet taken by a relay | store/markerOwn.ts | the newer entry (created_at, then the lower id) |
 *
 * Why its own record: a placed Marker's entry is also in your bag of its room, so any device standing there reads it;
 * what this carries is where they all are, so every device counts the Markers left in your bag the same
 * (store/useMarkers.ts markersFree), can pick one up from anywhere, and never writes a second one into a room. How many
 * you hold is TERRAIN's inventory (`marker`, lib/inventoryRecord.ts).
 *
 * PRIVATE. The record is sealed to you: no title, coordinate or key is in a tag or in plain text. Nothing is read or
 * written while the Marker is off (lib/marker/markerFlag.ts), or for a LOCAL identity, a tutorial run or a signer
 * without NIP-44.
 */

import type { NostrEvent } from '../lib/events'
import type { SectionRule, SelfRecord } from '../lib/selfRecord'
import { MARKER_KIND, newerEntry } from '../lib/marker/markerEntry'
import { markerOn } from '../lib/marker/markerFlag'
import { createSelfSync, setSelfDeps, READ_EVERY_MS, type SelfSync } from './selfRecordSync'
import { keepOwnMarker, onOwnMarkers, ownMarkerIn, ownMarkers } from './markerOwn'
import { LIVE_SELF_DEPS } from './playerSyncLive'
import { useCyberspace } from './useCyberspace'

export const MARKERS_D_PREFIX = 'onosendai/markers/'

/**
 * One room's entry as the record carries it: the signed entry and the room's key; `i`, the size of Marker standing there
 * when it is bigger than the entry's tier; and `r`, a public tier's name record (kind 33346) while no relay has taken it
 * yet, so another device of yours never loses a proof that may have cost hours.
 */
export interface MarkerMark { e: NostrEvent; k: string; i?: number; r?: NostrEvent }

const HEX64 = /^[0-9a-f]{64}$/
const SIG = /^[0-9a-f]{128}$/

/** A carried entry, or null: its shape only (a reader checks it again as any entry, store/useMarkers.ts). */
export function readMarkerMark(v: unknown): MarkerMark | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const e = o.e as Partial<NostrEvent> | undefined
  if (typeof o.k !== 'string' || !HEX64.test(o.k) || !e || typeof e !== 'object') return null
  if (e.kind !== MARKER_KIND || typeof e.id !== 'string' || !HEX64.test(e.id) || typeof e.pubkey !== 'string' || !HEX64.test(e.pubkey)) return null
  if (typeof e.sig !== 'string' || !SIG.test(e.sig) || !Number.isSafeInteger(e.created_at) || typeof e.content !== 'string') return null
  if (!Array.isArray(e.tags) || !e.tags.every((t) => Array.isArray(t) && t.every((x) => typeof x === 'string'))) return null
  const mark: MarkerMark = { e: { id: e.id, pubkey: e.pubkey, created_at: e.created_at!, kind: e.kind, tags: e.tags.map((t) => [...t]), content: e.content, sig: e.sig }, k: o.k }
  if (Number.isInteger(o.i) && [5, 8, 12, 16, 20, 24, 30].includes(o.i as number)) mark.i = o.i as number
  const r = o.r as Partial<NostrEvent> | undefined
  if (r && typeof r === 'object' && r.kind === 33346 && r.pubkey === e.pubkey && typeof r.id === 'string' && HEX64.test(r.id) && typeof r.sig === 'string' && SIG.test(r.sig)
    && Number.isSafeInteger(r.created_at) && typeof r.content === 'string' && Array.isArray(r.tags) && r.tags.every((t) => Array.isArray(t) && t.every((x) => typeof x === 'string'))) {
    mark.r = { id: r.id, pubkey: r.pubkey, created_at: r.created_at!, kind: r.kind, tags: r.tags.map((t) => [...t]), content: r.content, sig: r.sig }
  }
  return mark
}
const OWN_KEY = /^[0-9a-f]{64}(?::(?:20|24|30))?$/

/** The newer of two: created_at, then the lower id. */
export const newerMark = (a: MarkerMark, b: MarkerMark): MarkerMark => (newerEntry(a.e, b.e) ? b : a)

export const MARKER_RULES = { mk: { valid: readMarkerMark, merge: newerMark } satisfies SectionRule<MarkerMark> }

/** What this device holds for `me`, as the record. */
export function markersLocal(me: string): SelfRecord {
  const mk: Record<string, unknown> = {}
  for (const [lookup, row] of Object.entries(ownMarkers(me))) mk[lookup] = { e: row.entry, k: row.keyHex, ...(row.item !== undefined ? { i: row.item } : {}), ...(row.record && !row.recordSent ? { r: row.record } : {}) }
  return Object.keys(mk).length > 0 ? { mk } : {}
}

/** The relay's copy, each room's entry kept here when it is newer than this device's. */
export function markersAdopt(me: string, remote: SelfRecord): void {
  for (const [lookup, raw] of Object.entries(remote.mk ?? {})) {
    const m = readMarkerMark(raw)
    if (!m || !OWN_KEY.test(lookup) || m.e.pubkey !== me) continue
    const had = ownMarkerIn(me, lookup)
    keepOwnMarker(me, lookup, { entry: m.e, keyHex: m.k, published: true, changedAt: had?.changedAt ?? 0, ...(m.i !== undefined ? { item: m.i } : {}), ...(m.r ? { record: m.r, recordSent: false } : {}) })
  }
}

export const markerSync: SelfSync = createSelfSync({ name: 'markers', prefix: MARKERS_D_PREFIX, rules: MARKER_RULES, local: markersLocal, adopt: markersAdopt })

let started = false

/** Keep your Markers synced while the app is open: nothing at all while the Marker is off. */
export function startMarkerSync(): void {
  if (started || !markerOn()) return
  started = true
  setSelfDeps(LIVE_SELF_DEPS)
  const sync = markerSync
  onOwnMarkers(() => sync.changed())
  useCyberspace.subscribe((s, prev) => {
    if (s.identity.pubkey !== prev.identity.pubkey) sync.identityChanged()
    else if (s.live && !prev.live) void sync.sync(true)
  })
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') sync.hide()
      else sync.read()
    })
  }
  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => sync.hide())
  setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') sync.read() }, READ_EVERY_MS)
  sync.identityChanged()
}
