/**
 * markerOwn.ts - your own Region Markers' entries, as this device last wrote or read them (DECK-0010 §8.19.4), kept per
 * identity in localStorage: by room lookup id, the signed `kind 3346` entry, the room's key, and when its last change
 * was made here. No store of its own and nothing imported from the bag code, so the bag code can read it.
 *
 * Why it is kept: an owner has one Marker entry per room, re-used for every change, and never removed (picked up is a
 * mark). Every rewrite of that bag carries it forward: a relay's copy does, and in LOCAL, where no relay is read, this
 * one does (store/useShards.ts gatherInners). The newest written wins over a relay's older copy (lib/marker/markerEntry.ts oneMarkerEntry).
 */

import type { NostrEvent } from '../lib/events'
import { MARKER_KIND, newerEntry } from '../lib/marker/markerEntry'

/** One room's own entry. */
export interface OwnMarker {
  /** The signed entry, standing or picked up. */
  entry: NostrEvent
  /** The room's region key at height 12, hex. */
  keyHex: string
  /** Whether a relay took a bag carrying this entry. */
  published: boolean
  /** When its last change was made on this device (ms), for one change a minute (§8.19.6). */
  changedAt: number
}

const KEY = (owner: string): string => `onosendai:marker-own:${owner}`
const HEX64 = /^[0-9a-f]{64}$/

let memory = new Map<string, Record<string, OwnMarker>>()

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

function tidy(v: unknown, owner: string): Record<string, OwnMarker> {
  const out: Record<string, OwnMarker> = {}
  if (!v || typeof v !== 'object') return out
  for (const [lookup, raw] of Object.entries(v as Record<string, unknown>)) {
    const r = raw as Partial<OwnMarker> | null
    if (!HEX64.test(lookup) || !r || typeof r !== 'object' || !r.entry || typeof r.entry !== 'object') continue
    const e = r.entry as NostrEvent
    if (e.kind !== MARKER_KIND || e.pubkey !== owner || typeof e.id !== 'string' || !Array.isArray(e.tags)) continue
    if (typeof r.keyHex !== 'string' || !HEX64.test(r.keyHex)) continue
    out[lookup] = { entry: e, keyHex: r.keyHex, published: r.published === true, changedAt: Number.isFinite(r.changedAt) ? Number(r.changedAt) : 0 }
  }
  return out
}

/** Every room's own entry for `owner`. */
export function ownMarkers(owner: string): Record<string, OwnMarker> {
  if (!owner) return {}
  const had = memory.get(owner)
  if (had) return had
  let read: Record<string, OwnMarker> = {}
  try { read = tidy(JSON.parse(storage()?.getItem(KEY(owner)) ?? 'null'), owner) } catch { read = {} }
  memory.set(owner, read)
  return read
}

/** `owner`'s entry in room `lookupId`, or null. */
export function ownMarkerIn(owner: string, lookupId: string): OwnMarker | null {
  return ownMarkers(owner)[lookupId] ?? null
}

/** The entry a rewrite of `owner`'s bag `lookupId` carries from this device (store/useShards.ts gatherInners), or null. */
export function ownMarkerEntry(owner: string, lookupId: string): NostrEvent | null {
  return ownMarkerIn(owner, lookupId)?.entry ?? null
}

const listeners = new Set<() => void>()
/** Hear every change of your own entries. Returns how to stop. */
export function onOwnMarkers(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Keep `owner`'s entry for room `lookupId`. A newer entry only: an older one (a relay's stale copy) changes nothing. */
export function keepOwnMarker(owner: string, lookupId: string, row: OwnMarker): boolean {
  const all = { ...ownMarkers(owner) }
  const had = all[lookupId]
  // The same rule as the record's merge (markerSync.ts newerMark): the later written, a tie to the lower id.
  if (had && had.entry.id !== row.entry.id && !newerEntry(had.entry, row.entry)) return false
  if (had && had.entry.id === row.entry.id && had.published === row.published && had.changedAt === row.changedAt) return false
  all[lookupId] = row
  memory.set(owner, all)
  try { storage()?.setItem(KEY(owner), JSON.stringify(all)) } catch { /* private mode: this visit's own */ }
  for (const fn of [...listeners]) { try { fn() } catch { /* a listener's own trouble */ } }
  return true
}

/** Set `owner`'s entry for room `lookupId` as it is, older or not, or take it away (null): this device's own write and its undo. */
export function setOwnMarker(owner: string, lookupId: string, row: OwnMarker | null): void {
  const all = { ...ownMarkers(owner) }
  if (row) all[lookupId] = row
  else delete all[lookupId]
  memory.set(owner, all)
  try { storage()?.setItem(KEY(owner), JSON.stringify(all)) } catch { /* private mode: this visit's own */ }
  for (const fn of [...listeners]) { try { fn() } catch { /* a listener's own trouble */ } }
}

/** For tests: everything forgotten, storage included for these owners. */
export function resetOwnMarkersForTest(owners: readonly string[] = []): void {
  memory = new Map()
  for (const o of owners) { try { storage()?.removeItem(KEY(o)) } catch { /* none */ } }
  listeners.clear()
}
