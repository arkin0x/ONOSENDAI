/**
 * auroraOwn.ts - your own Auroras' entries, as this device last wrote or read them (DECK-0010 §8.8.4), kept per
 * identity in localStorage: by room lookup id, the signed `kind 3344` entry, the room's key, and when its last change
 * was made here. No store of its own and nothing imported from the bag code, so the bag code can read it.
 *
 * Why it is kept: an owner has one Aurora entry per room, re-used for every change, and never removed (picked up is a
 * mark). Every rewrite of that bag carries it forward: a relay's copy does, and in LOCAL, where no relay is read, this
 * one does (store/useShards.ts gatherInners). The newest written wins over a relay's older copy (oneAuroraEntry).
 */

import type { NostrEvent } from '../lib/events'
import { AURORA_KIND } from '../lib/aurora/auroraEntry'

/** One room's own entry. */
export interface OwnAurora {
  /** The signed entry, standing or picked up. */
  entry: NostrEvent
  /** The room's region key at height 12, hex. */
  keyHex: string
  /** Whether a relay took a bag carrying this entry. */
  published: boolean
  /** When its last change was made on this device (ms), for one change a minute (§8.8.10). */
  changedAt: number
}

const KEY = (owner: string): string => `onosendai:aurora-own:${owner}`
const HEX64 = /^[0-9a-f]{64}$/

let memory = new Map<string, Record<string, OwnAurora>>()

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

function tidy(v: unknown, owner: string): Record<string, OwnAurora> {
  const out: Record<string, OwnAurora> = {}
  if (!v || typeof v !== 'object') return out
  for (const [lookup, raw] of Object.entries(v as Record<string, unknown>)) {
    const r = raw as Partial<OwnAurora> | null
    if (!HEX64.test(lookup) || !r || typeof r !== 'object' || !r.entry || typeof r.entry !== 'object') continue
    const e = r.entry as NostrEvent
    if (e.kind !== AURORA_KIND || e.pubkey !== owner || typeof e.id !== 'string' || !Array.isArray(e.tags)) continue
    if (typeof r.keyHex !== 'string' || !HEX64.test(r.keyHex)) continue
    out[lookup] = { entry: e, keyHex: r.keyHex, published: r.published === true, changedAt: Number.isFinite(r.changedAt) ? Number(r.changedAt) : 0 }
  }
  return out
}

/** Every room's own entry for `owner`. */
export function ownAuroras(owner: string): Record<string, OwnAurora> {
  if (!owner) return {}
  const had = memory.get(owner)
  if (had) return had
  let read: Record<string, OwnAurora> = {}
  try { read = tidy(JSON.parse(storage()?.getItem(KEY(owner)) ?? 'null'), owner) } catch { read = {} }
  memory.set(owner, read)
  return read
}

/** `owner`'s entry in room `lookupId`, or null. */
export function ownAuroraIn(owner: string, lookupId: string): OwnAurora | null {
  return ownAuroras(owner)[lookupId] ?? null
}

/** The entry a rewrite of `owner`'s bag `lookupId` carries from this device (store/useShards.ts gatherInners), or null. */
export function ownAuroraEntry(owner: string, lookupId: string): NostrEvent | null {
  return ownAuroraIn(owner, lookupId)?.entry ?? null
}

const listeners = new Set<() => void>()
/** Hear every change of your own entries. Returns how to stop. */
export function onOwnAuroras(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Keep `owner`'s entry for room `lookupId`. A newer entry only: an older one (a relay's stale copy) changes nothing. */
export function keepOwnAurora(owner: string, lookupId: string, row: OwnAurora): boolean {
  const all = { ...ownAuroras(owner) }
  const had = all[lookupId]
  if (had && (had.entry.created_at > row.entry.created_at || (had.entry.id === row.entry.id && had.published === row.published && had.changedAt === row.changedAt))) return false
  all[lookupId] = row
  memory.set(owner, all)
  try { storage()?.setItem(KEY(owner), JSON.stringify(all)) } catch { /* private mode: this visit's own */ }
  for (const fn of [...listeners]) { try { fn() } catch { /* a listener's own trouble */ } }
  return true
}

/** Set `owner`'s entry for room `lookupId` as it is, older or not, or take it away (null): this device's own write and its undo. */
export function setOwnAurora(owner: string, lookupId: string, row: OwnAurora | null): void {
  const all = { ...ownAuroras(owner) }
  if (row) all[lookupId] = row
  else delete all[lookupId]
  memory.set(owner, all)
  try { storage()?.setItem(KEY(owner), JSON.stringify(all)) } catch { /* private mode: this visit's own */ }
  for (const fn of [...listeners]) { try { fn() } catch { /* a listener's own trouble */ } }
}

/** For tests: everything forgotten, storage included for these owners. */
export function resetOwnAurorasForTest(owners: readonly string[] = []): void {
  memory = new Map()
  for (const o of owners) { try { storage()?.removeItem(KEY(o)) } catch { /* none */ } }
  listeners.clear()
}
