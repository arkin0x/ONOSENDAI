/**
 * wellOwn.ts - your own gravity wells' entries, as this device last wrote or read them (DECK-0010 §8.12.4), kept per
 * identity in localStorage: by room lookup id, every signed `kind 3345` entry of yours in that room's bag (standing
 * and picked up), the room's key, and when each was last changed here. No store of its own and nothing imported from
 * the bag code, so the bag code can read it (store/useShards.ts gatherInners carries these into every rewrite).
 *
 * Why it is kept: a well entry is never removed, only marked (§8.12.9), and every rewrite of that bag must carry
 * every one of them forward. A relay's copy does, and in LOCAL, where no relay is read, this one does.
 *
 * Merged, never replaced (mergeOwnWells): another device of yours may have placed, changed or picked up a well in the
 * same bag. Each well is one line of versions, known by what a change and a pick-up keep (its `C`, `cores` and
 * `placed`, §8.12.9), and of each line the newest version is kept. Placing again re-uses a picked-up entry for a new
 * placement, a new line: the old line is then `gone`, and never comes back from an older copy, this device's or a
 * relay's. A line only this device holds is kept while it is this device's change not yet written (`pending`); one
 * a newer bag of yours on the relays no longer holds was re-used from another device, and is let go, as that bag says.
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
  /**
   * When this device last wrote a bag carrying this room's wells (ms): a writer changes a well no more than once a
   * minute (§8.12.6), so a change made sooner is kept here at once and written when the minute is up.
   */
  writtenAt: number
  /** Lines (wellLine) this device re-used for a new placement: never carried back from an older copy. */
  gone: string[]
  /**
   * Entry ids changed here and not yet in a bag written to the relays: written when the room's minute is up (§8.12.6),
   * kept across a reload or an identity switch until they are (store/useGravityWells.ts flushes them).
   */
  pending: string[]
}

/** How many re-used lines a room keeps (`gone`): far more than any room's wells. */
const GONE_KEPT = 256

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
    const writtenAt = Number.isFinite(r.writtenAt) ? Number(r.writtenAt) : 0
    const gone = Array.isArray(r.gone) ? r.gone.filter((g): g is string => typeof g === 'string' && g.length < 256).slice(-GONE_KEPT) : []
    const ids = new Set(entries.map((e) => e.id))
    const pending = Array.isArray(r.pending) ? r.pending.filter((g): g is string => typeof g === 'string' && ids.has(g)) : []
    out[lookup] = { entries, keyHex: r.keyHex, published: r.published === true, writtenAt, gone, pending }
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

/** A well's line of versions: what every change and pick-up of it keeps (§8.12.9: its C, cores and placed). */
export function wellLine(e: Pick<NostrEvent, 'id' | 'tags'>): string {
  const tag = (n: string): string | undefined => e.tags.find((t) => t[0] === n)?.[1]
  const c = tag('C')
  const cores = tag('cores')
  const placed = tag('placed')
  return c && cores && placed ? `${c}|${cores}|${placed}` : `id:${e.id}`
}

/** What a merge knows of this device's side besides its entries: the lines re-used here, its unwritten changes, its last write. */
export type OwnSide = Pick<OwnWells, 'gone' | 'pending' | 'writtenAt'>

/**
 * This device's well entries and a relay's newest bag's, merged (never one set for the other):
 * - a line `gone` here (re-used for a new placement) is left out, from either side;
 * - of a line both sides hold, the newer version, this device's on a tie;
 * - a line only the relay holds is kept (another device of yours placed it);
 * - a line only this device holds is kept when it is a change of this device's not yet written (`pending`), or when
 *   the relay's bag (`relayAt`, seconds; null for none read) is older than this device's last write; else that newer
 *   bag let it go, re-used from another device (§8.12.9), and so does this one.
 * Oldest first.
 */
export function mergeOwnWells(local: readonly NostrEvent[], relay: readonly NostrEvent[], side: OwnSide | null, relayAt: number | null): NostrEvent[] {
  const gone = new Set(side?.gone ?? [])
  const pending = new Set(side?.pending ?? [])
  const relayStale = relayAt === null || relayAt < Math.floor((side?.writtenAt ?? 0) / 1000)
  const by = new Map<string, NostrEvent>()
  const onRelay = new Set<string>()
  for (const e of relay) {
    const k = wellLine(e)
    if (gone.has(k)) continue
    onRelay.add(k)
    const had = by.get(k)
    if (!had || e.created_at > had.created_at) by.set(k, e)
  }
  for (const e of local) {
    const k = wellLine(e)
    if (gone.has(k)) continue
    if (!onRelay.has(k) && !pending.has(e.id) && !relayStale) continue
    const had = by.get(k)
    if (!had || e.created_at >= had.created_at) by.set(k, e)
  }
  return [...by.values()].sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

const sameIds = (a: readonly NostrEvent[], b: readonly NostrEvent[]): boolean => {
  if (a.length !== b.length) return false
  const ids = new Set(a.map((e) => e.id))
  return b.every((e) => ids.has(e.id))
}

/**
 * A relay's newest bag of `owner`'s room `lookupId` (`relayAt`, its created_at), read: merged into this device's set
 * (mergeOwnWells), so another device's wells and re-uses are known here. Whether anything changed here.
 */
export function keepRelayWells(owner: string, lookupId: string, entries: readonly NostrEvent[], keyHex: string, relayAt: number | null): boolean {
  const had = ownWellsIn(owner, lookupId)
  const mine = entries.filter((e) => e.kind === WELL_KIND && e.pubkey === owner)
  if (mine.length === 0 && !had) return false
  const merged = mergeOwnWells(had?.entries ?? [], mine, had, relayAt)
  if (had && sameIds(had.entries, merged)) return false
  const ids = new Set(merged.map((e) => e.id))
  // Published when the relay's copy holds every one; else this device still has some to write.
  setOwnWells(owner, lookupId, { entries: merged, keyHex: had?.keyHex ?? keyHex, published: sameIds(mine, merged) || (had?.published ?? false), writtenAt: had?.writtenAt ?? 0, gone: had?.gone ?? [], pending: (had?.pending ?? []).filter((p) => ids.has(p)) })
  return true
}

/**
 * Your well entries for a rewrite of your bag (§8.12.9: never removed): this device's and the relay's newest bag's
 * merged (mergeOwnWells: `relayAt` that bag's created_at, null when none was read), so no well another device of
 * yours wrote is dropped and no re-used one stands again. Entries of every other kind, and other authors', pass
 * unchanged.
 */
export function withOwnWells<T>(entries: readonly T[], owner: string, row: (OwnSide & { entries: readonly NostrEvent[] }) | null, relayAt: number | null): T[] {
  const isMine = (e: unknown): boolean => !!e && typeof e === 'object' && !Array.isArray(e) && (e as NostrEvent).kind === WELL_KIND && (e as NostrEvent).pubkey === owner
  if (!row) return [...entries]
  const relay = entries.filter(isMine) as unknown as NostrEvent[]
  return [...entries.filter((e) => !isMine(e)), ...(mergeOwnWells(row.entries, relay, row, relayAt) as unknown as T[])]
}

/** `gone` with `line` added (a re-used well's old line), the oldest let go past GONE_KEPT. */
export function goneWith(gone: readonly string[], line: string): string[] {
  return [...gone.filter((g) => g !== line), line].slice(-GONE_KEPT)
}

/** Every room of `owner`'s with changes not yet written (store/useGravityWells.ts flushes them). */
export function pendingWellRooms(owner: string): string[] {
  return Object.entries(ownWellRooms(owner)).filter(([, r]) => r.pending.length > 0).map(([k]) => k)
}

/** For tests: what this tab holds in memory forgotten, what is stored kept (a reload). */
export function reloadOwnWellsForTest(): void {
  memory = new Map()
}

/** For tests: everything forgotten, storage included for these owners. */
export function resetOwnWellsForTest(owners: readonly string[] = []): void {
  memory = new Map()
  for (const o of owners) { try { storage()?.removeItem(KEY(o)) } catch { /* none */ } }
  listeners.clear()
}
