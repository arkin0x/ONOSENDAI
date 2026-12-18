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
 * `placed`, §8.12.9), and of each line the newest version is kept, from either side. A line missing from one side is
 * kept from the other: a bag that lacks a well may have been written by a device that never saw it (a race, a relay
 * that lags), and a placed well, with the cores spent on it, is never let go on that. The one line let go is one this
 * device retired itself: a picked-up entry it re-used for a new placement (`gone`), which never comes back from an
 * older copy, this device's or a relay's. (The entry carries no tag that names a line it retired, and §8.12.4 allows
 * no other tags, so another device's re-use cannot be told from absence: see the note on useGravityWells placeWell.)
 *
 * Two tabs share the store: a save merges in whatever another tab stored since this one last read it (save), and a
 * change from another tab is read again when the browser says so (the storage event).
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
   * The `created_at` (seconds) of the last bag carrying this room's wells that this device wrote and that went out:
   * a writer changes a well no more than once a minute (§8.12.6), so a change made sooner is kept here at once and
   * written when the minute is up. Never set by a write that failed.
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
/** What this tab last read from, or wrote to, each owner's stored copy: a different one there is another tab's. */
let lastRaw = new Map<string, string | null>()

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
    // Seconds; a copy stored as milliseconds before (any value past the year 5000 in seconds) is read as such.
    const at = Number.isFinite(r.writtenAt) ? Number(r.writtenAt) : 0
    const writtenAt = at > 1e11 ? Math.floor(at / 1000) : at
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
  hearOtherTabs()
  let raw: string | null = null
  try { raw = storage()?.getItem(KEY(owner)) ?? null } catch { raw = null }
  const read = parsed(raw, owner)
  memory.set(owner, read)
  lastRaw.set(owner, raw)
  return read
}

function parsed(raw: string | null, owner: string): Record<string, OwnWells> {
  try { return tidy(JSON.parse(raw ?? 'null'), owner) } catch { return {} }
}

let hearing = false
/** Another tab saved: this tab's copy is read again at its next use, and everything that shows it hears. */
function hearOtherTabs(): void {
  if (hearing || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  hearing = true
  window.addEventListener('storage', (ev: StorageEvent) => {
    if (!ev.key?.startsWith(KEY(''))) return
    const owner = ev.key.slice(KEY('').length)
    memory.delete(owner)
    lastRaw.delete(owner)
    for (const fn of [...listeners]) { try { fn() } catch { /* a listener's own trouble */ } }
  })
}

/**
 * One room's row from this tab and another's, merged so neither erases the other: every line either holds (its
 * newest version), less those either retired; every line either retired; every change either has not yet written.
 */
function mergeRows(mine: OwnWells, theirs: OwnWells): OwnWells {
  const gone = [...new Set([...theirs.gone, ...mine.gone])].slice(-GONE_KEPT)
  const entries = mergeOwnWells(mine.entries, theirs.entries, gone)
  const ids = new Set(entries.map((e) => e.id))
  const pending = [...new Set([...mine.pending, ...theirs.pending])].filter((id) => ids.has(id))
  return { entries, keyHex: mine.keyHex, published: mine.published || theirs.published, writtenAt: Math.max(mine.writtenAt, theirs.writtenAt), gone, pending }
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

/**
 * Store `owner`'s rooms. When another tab stored a copy since this tab last read or wrote it, that copy is merged in
 * first, room by room (mergeRows), so two tabs never erase each other's wells, `pending` or `gone`.
 */
function save(owner: string, all: Record<string, OwnWells>): void {
  let next = all
  const store = storage()
  try {
    const raw = store?.getItem(KEY(owner)) ?? null
    if (store && lastRaw.has(owner) && raw !== lastRaw.get(owner)) {
      const theirs = parsed(raw, owner)
      next = { ...theirs, ...all }
      for (const k of Object.keys(theirs)) if (all[k]) next[k] = mergeRows(all[k], theirs[k])
    }
  } catch { /* nothing to read: this tab's own */ }
  memory.set(owner, next)
  try {
    const out = JSON.stringify(next)
    store?.setItem(KEY(owner), out)
    lastRaw.set(owner, out)
  } catch { /* private mode: this visit's own */ }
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
 * Change `owner`'s row for room `lookupId` by `change`, applied to the row as it is stored NOW: what another tab stored
 * since this tab last looked is read first, so a change made after a wait (a signer, a write) never sets back the row
 * to what this tab knew before it, and never erases another tab's wells, `pending` or `gone`. Returns the row saved.
 */
export function updateOwnWells(owner: string, lookupId: string, change: (row: OwnWells | null) => OwnWells | null): OwnWells | null {
  freshen(owner)
  const next = change(ownWellsIn(owner, lookupId))
  setOwnWells(owner, lookupId, next)
  return next
}

/** This tab's copy of `owner`'s rows, read again when the stored copy is not the one this tab last read or wrote. */
function freshen(owner: string): void {
  const store = storage()
  if (!owner || !store) return
  let raw: string | null
  try { raw = store.getItem(KEY(owner)) } catch { return }
  if (memory.has(owner) && lastRaw.has(owner) && raw === lastRaw.get(owner)) return
  memory.set(owner, parsed(raw, owner))
  lastRaw.set(owner, raw)
}

/** A well's line of versions: what every change and pick-up of it keeps (§8.12.9: its C, cores and placed). */
export function wellLine(e: Pick<NostrEvent, 'id' | 'tags'>): string {
  const tag = (n: string): string | undefined => e.tags.find((t) => t[0] === n)?.[1]
  const c = tag('C')
  const cores = tag('cores')
  const placed = tag('placed')
  return c && cores && placed ? `${c}|${cores}|${placed}` : `id:${e.id}`
}

/**
 * This device's well entries and a relay's newest bag's (or another tab's), merged, never one set for the other: of
 * each line the newest version, this device's on a tie; a line either side alone holds, kept; a line in `gone`
 * (retired here by a re-use, §8.12.9), left out from both. Oldest first.
 */
export function mergeOwnWells(local: readonly NostrEvent[], relay: readonly NostrEvent[], gone: readonly string[] = []): NostrEvent[] {
  const retired = new Set(gone)
  const by = new Map<string, NostrEvent>()
  for (const e of relay) {
    const k = wellLine(e)
    if (retired.has(k)) continue
    const had = by.get(k)
    if (!had || e.created_at > had.created_at) by.set(k, e)
  }
  for (const e of local) {
    const k = wellLine(e)
    if (retired.has(k)) continue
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
 * A relay's newest bag of `owner`'s room `lookupId`, read: merged into this device's set (mergeOwnWells), so another
 * device's wells, changes and pick-ups are known here. Whether anything changed here.
 */
export function keepRelayWells(owner: string, lookupId: string, entries: readonly NostrEvent[], keyHex: string): boolean {
  const had = ownWellsIn(owner, lookupId)
  const mine = entries.filter((e) => e.kind === WELL_KIND && e.pubkey === owner)
  if (mine.length === 0 && !had) return false
  const merged = mergeOwnWells(had?.entries ?? [], mine, had?.gone ?? [])
  if (had && sameIds(had.entries, merged)) return false
  const ids = new Set(merged.map((e) => e.id))
  // Published when the relay's copy holds every one; else this device still has some to write.
  setOwnWells(owner, lookupId, { entries: merged, keyHex: had?.keyHex ?? keyHex, published: sameIds(mine, merged) || (had?.published ?? false), writtenAt: had?.writtenAt ?? 0, gone: had?.gone ?? [], pending: (had?.pending ?? []).filter((p) => ids.has(p)) })
  return true
}

/**
 * Your well entries for a rewrite of your bag (§8.12.9: never removed): this device's and the relay's newest bag's
 * merged (mergeOwnWells), so no well another device of yours wrote is dropped and none this device re-used stands
 * again. Entries of every other kind, and other authors', pass unchanged.
 */
export function withOwnWells<T>(entries: readonly T[], owner: string, row: Pick<OwnWells, 'entries' | 'gone'> | null): T[] {
  const isMine = (e: unknown): boolean => !!e && typeof e === 'object' && !Array.isArray(e) && (e as NostrEvent).kind === WELL_KIND && (e as NostrEvent).pubkey === owner
  if (!row) return [...entries]
  const relay = entries.filter(isMine) as unknown as NostrEvent[]
  return [...entries.filter((e) => !isMine(e)), ...(mergeOwnWells(row.entries, relay, row.gone) as unknown as T[])]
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
  lastRaw = new Map()
}

/** For tests: everything forgotten, storage included for these owners. */
export function resetOwnWellsForTest(owners: readonly string[] = []): void {
  memory = new Map()
  lastRaw = new Map()
  hearing = false
  for (const o of owners) { try { storage()?.removeItem(KEY(o)) } catch { /* none */ } }
  listeners.clear()
}
