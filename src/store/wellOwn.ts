/**
 * wellOwn.ts - your own gravity wells' entries, as this device last wrote or read them (DECK-0010 §8.12.4), kept per
 * identity in localStorage: by room lookup id, every signed `kind 3345` entry of yours in that room's bag (standing
 * and picked up), the room's key, and when each was last changed here. No store of its own and nothing imported from
 * the bag code, so the bag code can read it (store/useShards.ts gatherInners carries these into every rewrite).
 *
 * Why it is kept: a well entry is never removed, only marked (§8.12.9), and every rewrite of that bag must carry
 * every one of them forward. A relay's copy does, and in LOCAL, where no relay is read, this one does. The newest
 * written set wins over a relay's older one: `at` is the newest created_at among them.
 */

import type { NostrEvent } from '../lib/events'
import { WELL_KIND } from '../lib/gravityWell/wellRules'

/** One room's own wells. */
export interface OwnWells {
  /** Every entry of yours in the room's bag, signed, standing or picked up. */
  entries: NostrEvent[]
  /** The room's key at height 12, hex. */
  keyHex: string
  /** Whether a relay took a bag carrying this set. */
  published: boolean
  /** When each well was last changed here (ms), by the entry id that carries the change: one change a minute (§8.12.6). */
  changedAt: Record<string, number>
}

const KEY = (owner: string): string => `onosendai:well-own:${owner}`
const HEX64 = /^[0-9a-f]{64}$/

let memory = new Map<string, Record<string, OwnWells>>()

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

function tidy(v: unknown, owner: string): Record<string, OwnWells> {
  const out: Record<string, OwnWells> = {}
  if (!v || typeof v !== 'object') return out
  for (const [lookup, raw] of Object.entries(v as Record<string, unknown>)) {
    const r = raw as Partial<OwnWells> | null
    if (!HEX64.test(lookup) || !r || typeof r !== 'object' || !Array.isArray(r.entries)) continue
    if (typeof r.keyHex !== 'string' || !HEX64.test(r.keyHex)) continue
    const entries = r.entries.filter((e): e is NostrEvent => !!e && typeof e === 'object' && (e as NostrEvent).kind === WELL_KIND && (e as NostrEvent).pubkey === owner && typeof (e as NostrEvent).id === 'string' && Array.isArray((e as NostrEvent).tags))
    const changedAt: Record<string, number> = {}
    if (r.changedAt && typeof r.changedAt === 'object') for (const [k, t] of Object.entries(r.changedAt)) if (Number.isFinite(t)) changedAt[k] = Number(t)
    out[lookup] = { entries, keyHex: r.keyHex, published: r.published === true, changedAt }
  }
  return out
}

/** Every room's own wells for `owner`. */
export function ownWellRooms(owner: string): Record<string, OwnWells> {
  if (!owner) return {}
  const had = memory.get(owner)
  if (had) return had
  let read: Record<string, OwnWells> = {}
  try { read = tidy(JSON.parse(storage()?.getItem(KEY(owner)) ?? 'null'), owner) } catch { read = {} }
  memory.set(owner, read)
  return read
}

/** `owner`'s wells in room `lookupId`, or null. */
export function ownWellsIn(owner: string, lookupId: string): OwnWells | null {
  return ownWellRooms(owner)[lookupId] ?? null
}

/** The entries a rewrite of `owner`'s bag `lookupId` carries from this device (store/useShards.ts gatherInners). */
export function ownWellEntries(owner: string, lookupId: string): NostrEvent[] {
  return ownWellsIn(owner, lookupId)?.entries ?? []
}

/** The newest created_at among a set of entries (0 for none): how new a set is. */
export function newestOf(entries: readonly Pick<NostrEvent, 'created_at'>[]): number {
  let t = 0
  for (const e of entries) if (e.created_at > t) t = e.created_at
  return t
}

const listeners = new Set<() => void>()
/** Hear every change of your own wells. Returns how to stop. */
export function onOwnWells(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function save(owner: string, all: Record<string, OwnWells>): void {
  memory.set(owner, all)
  try { storage()?.setItem(KEY(owner), JSON.stringify(all)) } catch { /* private mode: this visit's own */ }
  for (const fn of [...listeners]) { try { fn() } catch { /* a listener's own trouble */ } }
}

/** Set `owner`'s wells for room `lookupId` as they are, or take them away (null): this device's own write and its undo. */
export function setOwnWells(owner: string, lookupId: string, row: OwnWells | null): void {
  const all = { ...ownWellRooms(owner) }
  if (row) all[lookupId] = row
  else delete all[lookupId]
  save(owner, all)
}

/**
 * A relay's set for `owner`'s bag `lookupId`, kept when it is newer than this device's (another device of yours
 * changed it): the relay's entries replace these, the key and the times of changes kept. Whether it was taken.
 */
export function keepRelayWells(owner: string, lookupId: string, entries: readonly NostrEvent[], keyHex: string): boolean {
  const had = ownWellsIn(owner, lookupId)
  const mine = entries.filter((e) => e.kind === WELL_KIND && e.pubkey === owner)
  if (mine.length === 0) return false
  if (had && newestOf(had.entries) >= newestOf(mine)) return false
  setOwnWells(owner, lookupId, { entries: [...mine], keyHex: had?.keyHex ?? keyHex, published: true, changedAt: had?.changedAt ?? {} })
  return true
}

/**
 * Your well entries for a rewrite of your bag (§8.12.9: never removed): this device's set when it is at least as new
 * as the relay's, else the relay's. Entries of every other kind, and other authors', pass unchanged.
 */
export function withOwnWells<T>(entries: readonly T[], owner: string, local: readonly NostrEvent[]): T[] {
  const isMine = (e: unknown): boolean => !!e && typeof e === 'object' && !Array.isArray(e) && (e as NostrEvent).kind === WELL_KIND && (e as NostrEvent).pubkey === owner
  const relay = entries.filter(isMine) as unknown as NostrEvent[]
  if (local.length === 0 || newestOf(relay) > newestOf(local)) return [...entries]
  return [...entries.filter((e) => !isMine(e)), ...(local as unknown as T[])]
}

/** For tests: everything forgotten, storage included for these owners. */
export function resetOwnWellsForTest(owners: readonly string[] = []): void {
  memory = new Map()
  for (const o of owners) { try { storage()?.removeItem(KEY(o)) } catch { /* none */ } }
  listeners.clear()
}
