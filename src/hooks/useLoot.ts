/**
 * useLoot.ts — the relay's bags, fetched once and kept for the session.
 *
 * One backfill query for every kind:33330 envelope and one live subscription
 * for new or rewritten ones, merged by bag key so a republished bag replaces
 * its older self instead of appearing twice.
 *
 * The list lives outside React. It used to live in the panel's own state, so
 * closing the menu threw it away and opening it again showed LOADING, then an
 * empty list, then everything at once: the panel jumped every time. Now the
 * fetch runs once per relay set, the subscription stays open for the session,
 * and reopening the panel shows what is already known. A relay added in the
 * Relays panel starts a fresh backfill, and the rows already on screen stay
 * there while it runs.
 *
 * Only an answer from the canonical relay can say what is there. One it
 * refused (it gates reads on NIP-42 AUTH, and a bunker away in another app
 * cannot sign in) or never gave read as an empty answer: the panel said
 * "Nothing hidden on the relay yet", the rows and their cache were replaced
 * by nothing, and no later read came for the rest of the visit (the owner's
 * phone, 2026-11-04, with 105 bags on the relay). Now that read only adds
 * what it brought, says why (`trouble`), and is asked again when the relay
 * signs this visit in, when the connection is reissued, and on RETRY.
 *
 * Your sector first (owner, 2026-11-14). The newest LOOT_BACKFILL bags from
 * anywhere can leave out every bag hidden where you stand, so a second read
 * asks for the bags whose hint names your sector: a hinted bag carries the
 * sector tags of its hint (`S` "sx-sy-sz", spec §7.7, §10), and a bag
 * without a hint carries none. Its answer joins the same list (one row per
 * bag), and the panel shows the bags of your sector first. It is read again
 * whenever your sector changes, and with every backfill, so the same
 * trouble, retries and AUTH answer it as the newest bags.
 *
 * Only what changed (owner, 2026-12-09: bags "should also be stored locally
 * in a durable indexeddb so we arent constantly fetching them"). Every bag
 * in full was read again at every visit, and on a slow link again at every
 * retry: 325 bags, 5.7 MB, each time, and an answer slow to come read as
 * "Could not reach" and was asked again within seconds. Now every row is
 * kept on the device, and once the canonical relay has answered a whole read
 * for this relay set, a backfill asks only for the bags signed since that
 * answer (a day before it, LOOT_SINCE_MARGIN_S, for stragglers) and the
 * deletions of bags since then (NIP-09, `k` 33330), which take their rows
 * down. A whole read again when the player is idle and the connection has
 * nothing outstanding, at most hourly (LOOT_IDLE_FULL_EVERY_MS): a bag signed
 * long ago and only now made live carries its old date, and only a whole read
 * finds it (owner, 2026-12-09). Whole regardless once a day
 * (LOOT_FULL_EVERY_MS), and when what changed fills every page it may read
 * (LOOT_MAX_PAGES).
 */

import { useEffect } from 'react'
import { activeSpeakeasy, useActiveSpeakeasy } from '../store/speakeasyMode'
import { create } from 'zustand'
import { xyzToSectorId } from 'cyberspace-core'
import { HIDDEN_KIND } from '../lib/hidden'
import { mergeLoot, readPages, summarizeBag, type LootItem } from '../lib/loot'
import { CYBERSPACE_RELAY, onCanonicalSignIn, onResume, queryChecked, subscribe, unansweredFor, type ReadTrouble } from '../lib/relay'
import { useRelays } from '../store/useRelays'
import { useShards } from '../store/useShards'
import { useCyberspace } from '../store/useCyberspace'
import { readCached, takeLocal, writeCachedSoon } from '../lib/deviceCache'
import type { Position } from '../lib/space'

/** Bags taken down from this device, which no relay's answer can bring back. */
function standing(items: LootItem[]): LootItem[] {
  const gone = useShards.getState().deletedBags
  return items.some((it) => gone[it.key]) ? items.filter((it) => !gone[it.key]) : items
}

export interface Loot {
  items: LootItem[]
  status: 'loading' | 'ready' | 'error'
  /** Why the canonical relay gave the last backfill nothing, while it has not answered one since. */
  trouble: ReadTrouble | null
  /**
   * The sector your chain head stands in, "sx-sy-sz" as a hint's sector is
   * written (LootItem sector). Null only in the store before any panel has
   * read it; the hook always has one (before the saved chain is in, the
   * place known then, as everything else that follows the head).
   */
  sector: string | null
}

/** The sector a position is in, as the `S` tag and LootItem.sector write it. */
export function sectorOf(p: Position): string {
  const s = xyzToSectorId(p.x, p.y, p.z)
  return `${s.sx}-${s.sy}-${s.sz}`
}

/**
 * A list with your sector's bags first (owner, 2026-11-14): those whose hint
 * names `sector`, then every other bag, each group newest first as the list
 * already is. A bag without a hint is never in your sector's group.
 */
export function sectorFirst(items: LootItem[], sector: string | null): { here: LootItem[]; elsewhere: LootItem[] } {
  if (sector === null) return { here: [], elsewhere: items }
  const here: LootItem[] = []
  const elsewhere: LootItem[] = []
  for (const it of items) (it.sector === sector ? here : elsewhere).push(it)
  return { here, elsewhere }
}

/** One page of bags (the relay's cap); 325 bags on 2026-12-10, so one page today. */
export const LOOT_BACKFILL = 500
/**
 * The most pages of LOOT_BACKFILL one read goes to (lib/loot.ts readPages): past one page the whole read pages on
 * (owner, 2026-12-10). A bag is about 17 KB, so 6 pages are 3,000 bags and about 50 MB from each relay read; past
 * them a read is not whole, as one full page was not before.
 */
export const LOOT_MAX_PAGES = 6

interface LootState extends Loot {
  /** The relay set the current subscription and backfill belong to. */
  source: string
}

const CACHE_KEY = 'onosendai:loot'
/**
 * How many rows are kept for the next visit: every bag, so a visit asks only
 * for what changed (a row is a summary, a few hundred bytes, never the bag).
 */
const CACHE_MAX = 5_000
/** The device cache's record for the list. */
export const LOOT_CACHE_KEY = 'loot'

/**
 * The last list, kept for the next visit.
 *
 * Holding it outside React stopped the panel blinking when the menu closed,
 * but a reload still opened on LOADING and an empty list and then dropped two
 * dozen rows in at once, moving everything under them. The rows are small and
 * they do not spoil: a bag that has been rewritten comes back in the same
 * backfill and replaces itself.
 */
function keptItems(list: unknown): LootItem[] {
  return Array.isArray(list) ? (list as LootItem[]).filter((i) => i && typeof i.key === 'string' && typeof i.createdAt === 'number') : []
}

/** What an older build left in localStorage, moved to the device cache once (lib/deviceCache.ts takeLocal). */
function readCache(): LootItem[] {
  return keptItems(takeLocal(CACHE_KEY, LOOT_CACHE_KEY))
}

/** Kept on the device in IndexedDB (lib/deviceCache.ts), never localStorage (arkinox, 2026-11-17). */
function writeCache(items: LootItem[]): void {
  // Never what a speakeasy holds: the list kept on the device is normal cyberspace's (SPEAKEASY MODE).
  if (activeSpeakeasy()) return
  writeCachedSoon(LOOT_CACHE_KEY, items.slice(0, CACHE_MAX))
}

// Filtered on the way in: a bag taken down here must not come back from
// this device's own cache either.
const cached = standing(readCache())

export const useLootStore = create<LootState>(() => ({
  items: cached,
  // Rows already on screen are not a loading state, whatever the relay is doing.
  status: cached.length > 0 ? 'ready' : 'loading',
  trouble: null,
  source: '',
  sector: null,
}))

/** Set once a backfill has answered this visit. */
let backfilled = false

/** A whole read of every bag at most this often for a relay set; between them, only what changed. */
export const LOOT_FULL_EVERY_MS = 24 * 60 * 60_000
/** What changed is asked from a day before the last answer: stragglers (a bag signed on a clock behind, or published late) are not missed (owner, 2026-12-09). */
export const LOOT_SINCE_MARGIN_S = 24 * 60 * 60
/** A whole read while the player is idle, at most this often: an old bag made live late is found within the hour. */
export const LOOT_IDLE_FULL_EVERY_MS = 60 * 60_000
/** Idle: no pointer, key, wheel or touch for this long. */
export const LOOT_IDLE_AFTER_MS = 2 * 60_000
/** How often idleness is looked for. */
const IDLE_CHECK_MS = 60_000
/** The device cache's record of when each relay set was last answered. */
export const LOOT_SYNC_KEY = 'lootSync'

/**
 * For one relay set: when the canonical relay last answered a read of it
 * (seconds, the time the read was asked), and when it last answered a whole
 * one (ms). Without one, the next backfill reads every bag.
 */
interface SyncMark { answeredAt: number; fullAt: number }
let marks: Record<string, SyncMark> = {}

export function keptMarks(data: unknown): Record<string, SyncMark> {
  if (!data || typeof data !== 'object') return {}
  const out: Record<string, SyncMark> = {}
  // A mark dated ahead of this clock (written while it ran fast) would ask from the future and hold off every whole read: none.
  const now = Date.now()
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    const m = v as Partial<SyncMark> | null
    if (m && typeof m.answeredAt === 'number' && typeof m.fullAt === 'number' && m.fullAt <= now + 60_000 && m.answeredAt * 1000 <= now + 60_000) out[k] = { answeredAt: m.answeredAt, fullAt: m.fullAt }
  }
  return out
}

/** How long the first backfill waits for the kept marks: a device database that never opens must not hold the bag list's read up. */
const MARKS_WAIT_MS = 1_500

/** The marks kept on the device, read before the first backfill decides what to ask (MARKS_WAIT_MS at most). Never rejects. */
const marksRead: Promise<void> = Promise.race([
  readCached(LOOT_SYNC_KEY).then((data) => { marks = { ...keptMarks(data), ...marks } }, () => undefined),
  new Promise<void>((r) => setTimeout(r, MARKS_WAIT_MS)),
])

function setMark(source: string, mark: SyncMark | null): void {
  if (mark) marks = { ...marks, [source]: mark }
  else { const { [source]: _gone, ...rest } = marks; marks = rest }
  writeCachedSoon(LOOT_SYNC_KEY, marks)
}

/** The bags `deletions` take down (NIP-09 by address, by their own author, signed at or after the bag): their keys. */
export function deletedKeys(deletions: Parameters<typeof summarizeBag>[0][], items: LootItem[]): Set<string> {
  const at = new Map<string, number>()
  for (const d of deletions) {
    if (d.kind !== 5) continue
    for (const t of d.tags) {
      if (t[0] !== 'a' || typeof t[1] !== 'string') continue
      const [kind, author, lookupId] = t[1].split(':')
      if (kind !== String(HIDDEN_KIND) || author !== d.pubkey || !lookupId) continue
      const key = `${author}:${lookupId.toLowerCase()}`
      at.set(key, Math.max(at.get(key) ?? -Infinity, d.created_at))
    }
  }
  const gone = new Set<string>()
  for (const it of items) { const when = at.get(it.key); if (when !== undefined && it.createdAt <= when) gone.add(it.key) }
  return gone
}

/**
 * The list kept on the device, merged in once at start (mergeLoot: the newest
 * copy of each bag wins), a moment after the first frame. Rows already on
 * screen stay; the status turns ready if this is the first the list has.
 */
export const lootHydrated: Promise<void> = readCached(LOOT_CACHE_KEY).then((data) => {
  // A backfill already in says what is gone: the kept list would only bring it back.
  if (backfilled) return
  const kept = standing(keptItems(data))
  useLootStore.setState((s) => {
    const items = kept.length > 0 ? standing(mergeLoot(kept, s.items)) : s.items
    return { items, status: items.length > 0 ? 'ready' : s.status }
  })
  // The merged list, in place of any write made before the kept one was read
  // (nothing kept, or a read that failed: nothing to put back, so no write).
  if (data !== undefined) writeCache(useLootStore.getState().items)
}, () => undefined)

let close: (() => void) | null = null

/** Start (or restart, for a new relay set) the backfill and the subscription. */
export function ensureLoot(relays: string[]): void {
  // SPEAKEASY MODE: the active speakeasy is part of the source, and another
  // speakeasy, or none, is another list: nothing of the last one stays.
  const room = activeSpeakeasy()
  const source = relays.join(',') + (room ? `|${room.relay}` : '')
  const was = useLootStore.getState().source
  if (was === source) return
  close?.()
  const roomOf = (src: string): string => src.split('|')[1] ?? ''
  if (was && roomOf(was) !== roomOf(source)) useLootStore.setState({ items: [], trouble: null })

  const known = useLootStore.getState().items
  // Anything already known stays on screen while the new relays are read, so
  // the panel never blinks back to nothing.
  useLootStore.setState({ source, status: known.length > 0 ? 'ready' : 'loading' })

  const since = Math.floor(Date.now() / 1000) - 60
  close = subscribe({ kinds: [HIDDEN_KIND], since }, (ev) => {
    const item = summarizeBag(ev)
    if (item && useLootStore.getState().source === source) {
      useLootStore.setState((s) => {
        const items = standing(mergeLoot(s.items, [item]))
        writeCache(items)
        return { items }
      })
    }
  })

  watchForAnswers()
  backfill(source)
}

/** A backfill is running, and whether another was asked for meanwhile. */
let reading = false
let again = false

/**
 * A backfill the canonical relay did not answer in full is asked again, on
 * its own, sooner first: a busy socket at startup, a signer still signing in.
 * The rows it did bring stay meanwhile. An answer ends the retries.
 */
const RETRY_AFTER_MS = [3_000, 10_000, 30_000, 60_000, 120_000]
let retries = 0
let retryTimer: ReturnType<typeof setTimeout> | null = null
function scheduleRetry(failed: boolean): void {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
  if (!failed) { retries = 0; return }
  const wait = RETRY_AFTER_MS[Math.min(retries, RETRY_AFTER_MS.length - 1)]
  retries++
  retryTimer = setTimeout(() => { retryTimer = null; askAgainIfRefused() }, wait)
}

/** The bags whose hint names `sector`: a hinted bag carries its hint's sector tags (spec §7.7), an unhinted one none. */
function sectorFilter(sector: string): { kinds: number[]; '#S': string[]; limit: number } {
  return { kinds: [HIDDEN_KIND], '#S': [sector], limit: LOOT_BACKFILL }
}

const summarize = (events: Parameters<typeof summarizeBag>[0][]): LootItem[] => events.map(summarizeBag).filter((x): x is LootItem => x !== null)

/**
 * Read every bag from the relays, and your sector's (sectorFilter), once at
 * a time. The newest bags decide what is gone and what the trouble is; your
 * sector's are added to them, and a read of them the canonical relay did not
 * answer is trouble too, asked again like any.
 */
/** The next backfill reads every bag, whatever the mark says (an idle whole read). */
let wholeNext = false
/** How long a whole read stopped by trouble may be gone on with (resume), rather than begun again. */
export const LOOT_RESUME_MS = 10 * 60_000
/**
 * A whole read stopped by trouble partway (review of #1290): its retry goes on from the page not answered, not from
 * the newest page again, which on a relay that fails at the same page every time downloaded the same pages at every
 * retry. `keys`: the bags its answered pages brought (their rows are in the list), counted as brought when it is done.
 */
let resume: { source: string; until: number; pages: number; keys: Set<string>; askedAt: number; at: number } | null = null
/** When an idle whole read was last tried (ms), answered or not: tried at most every LOOT_IDLE_FULL_EVERY_MS. */
let idleTriedAt = 0

function backfill(source: string): void {
  if (reading) { again = true; return }
  reading = true
  const done = (): void => {
    reading = false
    if (again) { again = false; backfill(useLootStore.getState().source) }
  }
  // The sector as it is now: one learned while the marks are read is read by setLootSector, not twice.
  const sector = useLootStore.getState().sector
  // The marks kept on the device first: read before them, every visit was a whole read again.
  void marksRead.then(() => read(source, sector, done))
}

function read(source: string, sector: string | null, done: () => void): void {
  const none = Promise.resolve({ events: [], trouble: null, complete: true })
  const mark = marks[source]
  // Only what changed since the last answer, once a whole read for this relay set is in and fresh.
  const idle = wholeNext
  const since = !wholeNext && mark && Date.now() - mark.fullAt < LOOT_FULL_EVERY_MS ? mark.answeredAt - LOOT_SINCE_MARGIN_S : undefined
  wholeNext = false
  // A whole read goes on from where one stopped by trouble left off, while that is fresh.
  const from = since === undefined && resume !== null && resume.source === source && Date.now() - resume.at < LOOT_RESUME_MS ? resume : null
  if (since !== undefined || from === null) resume = null
  // A read gone on with dates from when it began: what was signed since is asked for by the next read of what changed.
  const askedAt = from ? from.askedAt : Math.floor(Date.now() / 1000)
  // Paged past LOOT_BACKFILL (readPages): a whole read is complete when its last page comes back short.
  const newestFilter = since !== undefined ? { kinds: [HIDDEN_KIND], since } : from ? { kinds: [HIDDEN_KIND], until: from.until } : { kinds: [HIDDEN_KIND] }
  const newestAsk = readPages(queryChecked, newestFilter, LOOT_BACKFILL, from ? Math.max(1, LOOT_MAX_PAGES - from.pages) : LOOT_MAX_PAGES)
  const deletionsAsk = since === undefined ? none : readPages(queryChecked, { kinds: [5], '#k': [String(HIDDEN_KIND)], since }, LOOT_BACKFILL, LOOT_MAX_PAGES)
  Promise.all([newestAsk, sector ? queryChecked(sectorFilter(sector)) : none, deletionsAsk]).then(
    ([{ events, trouble: newestTrouble, complete, next, pages }, near, deletions]) => {
      if (useLootStore.getState().source !== source) return
      const found = summarize(events)
      // A whole read stopped by trouble partway: the next goes on from the page not answered.
      if (since === undefined) {
        resume = newestTrouble && next !== undefined && (from?.pages ?? 0) + pages > 0
          ? { source, until: next, pages: (from?.pages ?? 0) + pages, keys: new Set([...(from?.keys ?? []), ...found.map((it) => it.key)]), askedAt, at: from?.at ?? Date.now() }
          : null
      }
      // A read of what changed is answered only when its deletions were too: a bag taken down must not stay listed.
      const newest = newestTrouble ?? deletions.trouble
      if (!newest) {
        // A whole read cut short (LOOT_MAX_PAGES full pages): what it left out is not known, so it is not a whole answer.
        if (since === undefined) setMark(source, { answeredAt: askedAt, fullAt: complete ? Date.now() : (mark?.fullAt ?? 0) })
        // So much changed that even the pages ran out: what is missing below them is not known, so the next read is whole.
        else if (!complete || !deletions.complete) { setMark(source, { answeredAt: askedAt, fullAt: 0 }); again = true }
        else setMark(source, { answeredAt: askedAt, fullAt: mark.fullAt })
      }
      if (sector !== null) noteSectorRead(sector, near.trouble)
      // An idle whole read that was not answered leaves the list as it was: the rows in hand are fine, and it is tried again within the hour.
      if (idle && newest && mark) {
        useLootStore.setState((s) => { const items = standing(mergeLoot(s.items, found)); writeCache(items); return { items } })
        return
      }
      // The newest bags' trouble, else your sector's: a backfill that began
      // before you were known to be where you are now did not ask about it,
      // so a refusal setLootSector heard meanwhile stands, and so does its retry.
      const trouble = newest ?? sectorTroubleNow()
      useLootStore.setState((s) => {
        // Your sector's bags: this read's, when it asked for the sector you
        // are in now; else the ones already known there (setLootSector reads
        // them on its own), which an answer about the newest bags never drops.
        const here = sector !== null && sector === s.sector && !near.trouble ? summarize(near.events) : s.items.filter((it) => s.sector !== null && it.sector === s.sector)
        // Without the canonical relay's answer nothing is known to be gone: keep every row, add what came.
        // A read of what changed adds it, and takes down what its deletions name; only a whole read drops what it did not bring.
        // A whole read drops what it did not bring only when it is complete: cut short, it only adds. What it brought
        // counts the pages an earlier try of it brought (resume), and a bag signed since it began (the live feed's) stays.
        const kept = (it: LootItem): boolean => (from?.keys.has(it.key) ?? false) || it.createdAt >= askedAt
        const merged = mergeLoot(newest || since !== undefined || !complete ? mergeLoot(s.items, found) : mergeLoot(s.items.filter(kept), found), here)
        const gone = deletedKeys(deletions.events, merged)
        const items = standing(gone.size > 0 ? merged.filter((it) => !gone.has(it.key)) : merged)
        writeCache(items)
        // Only the canonical relay's answer says what is gone; a refused read keeps every row, kept ones included.
        if (!newest) backfilled = true
        return { items, status: trouble && items.length === 0 ? 'error' : 'ready', trouble }
      })
      scheduleRetry(trouble !== null)
    },
    () => {
      if (useLootStore.getState().source !== source) return
      // An idle whole read that failed is no one's trouble: the rows in hand are fine, and it is tried again within the hour.
      if (idle && mark) return
      // A failed read leaves whatever is already known standing.
      useLootStore.setState((s) => ({ status: s.items.length > 0 ? 'ready' : 'error', trouble: 'unreachable' }))
      scheduleRetry(true)
    },
  ).finally(done)
}

/** The last read of a sector's bags that the canonical relay did not answer, until one of that sector is answered. */
let sectorRefusal: { sector: string; trouble: ReadTrouble } | null = null

function noteSectorRead(sector: string, trouble: ReadTrouble | null): void {
  // Only about where you are now: a late answer for a sector already left says nothing.
  if (useLootStore.getState().sector !== sector) return
  if (trouble) sectorRefusal = { sector, trouble }
  else if (sectorRefusal?.sector === sector) sectorRefusal = null
}

/** The trouble of your current sector's read, if its last read was not answered. */
function sectorTroubleNow(): ReadTrouble | null {
  return sectorRefusal !== null && sectorRefusal.sector === useLootStore.getState().sector ? sectorRefusal.trouble : null
}

/**
 * Your sector is `sector` now: its bags are read at once (and with every
 * backfill after). What they bring joins the list; a read the canonical relay
 * did not answer is trouble, asked again (scheduleRetry) by a whole backfill,
 * unless you have left that sector by the time it comes back.
 */
export function setLootSector(sector: string | null): void {
  const { source, sector: was } = useLootStore.getState()
  if (sector === was) return
  useLootStore.setState({ sector })
  if (!source || !sector) return
  queryChecked(sectorFilter(sector)).then(
    ({ events, trouble: refused }) => {
      if (useLootStore.getState().source !== source) return
      noteSectorRead(sector, refused)
      // A late answer for a sector already left: its bags still join, its refusal is no one's trouble now.
      const trouble = sectorTroubleNow()
      const here = summarize(events)
      useLootStore.setState((s) => {
        const items = standing(mergeLoot(s.items, here))
        writeCache(items)
        // An answer here says nothing about the newest bags' trouble; a refusal is trouble of its own.
        return { items, ...(trouble && !s.trouble ? { trouble } : {}), ...(items.length > 0 && s.status !== 'ready' ? { status: 'ready' as const } : {}) }
      })
      if (trouble) scheduleRetry(true)
    },
    () => {
      if (useLootStore.getState().source !== source) return
      noteSectorRead(sector, 'unreachable')
      if (!sectorTroubleNow()) return
      if (!useLootStore.getState().trouble) useLootStore.setState({ trouble: 'unreachable' })
      scheduleRetry(true)
    },
  )
}

/** Read the bags again (RETRY), keeping the rows on screen while it runs. */
export function refreshLoot(): void {
  const { source, items } = useLootStore.getState()
  if (!source) return
  if (items.length === 0) useLootStore.setState({ status: 'loading' })
  backfill(source)
}

/** Asked again once the relay could answer: it signed this visit in, or the connection came back. */
function askAgainIfRefused(): void {
  if (useLootStore.getState().trouble) refreshLoot()
}
let watching = false
function watchForAnswers(): void {
  if (watching) return
  watching = true
  onCanonicalSignIn(askAgainIfRefused)
  onResume(askAgainIfRefused)
  watchIdle()
}

/** When the player last touched anything (ms). */
let lastInput = Date.now()

/**
 * A whole read of every bag when the player is idle (LOOT_IDLE_AFTER_MS) and
 * the canonical socket owes nothing (unansweredFor), at most every
 * LOOT_IDLE_FULL_EVERY_MS: the read that finds an old bag made live late,
 * kept out of the way of anything the player is doing.
 */
function watchIdle(): void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  const touched = (): void => { lastInput = Date.now() }
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(type, touched, { passive: true, capture: true })
  // Back in sight counts as a touch: a tab hidden for hours does not start a whole read the moment it returns.
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') touched() })
  setInterval(lootIdleCheck, IDLE_CHECK_MS)
}

/** One look for idleness (every IDLE_CHECK_MS): a whole read when it has been an hour, the player is idle and the socket owes nothing. Exported for tests. */
export function lootIdleCheck(): void {
  const { source, trouble } = useLootStore.getState()
  const mark = source ? marks[source] : undefined
  if (!mark || trouble || reading) return
  // A tab out of sight is not a player at rest: an open tab left overnight would read every bag every hour.
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
  const now = Date.now()
  if (now - mark.fullAt < LOOT_IDLE_FULL_EVERY_MS || now - idleTriedAt < LOOT_IDLE_FULL_EVERY_MS || now - lastInput < LOOT_IDLE_AFTER_MS) return
  if (unansweredFor(CYBERSPACE_RELAY) > 0) return
  idleTriedAt = now
  wholeNext = true
  backfill(source)
}

export function useLoot(): Loot {
  const relays = useRelays((s) => s.relays)
  const room = useActiveSpeakeasy()
  const items = useLootStore((s) => s.items)
  const status = useLootStore((s) => s.status)
  const trouble = useLootStore((s) => s.trouble)
  // Where you stand: your chain head's sector, read again as it changes.
  const sector = useCyberspace((s) => sectorOf(s.position))
  useEffect(() => { ensureLoot(relays) }, [relays, room])
  useEffect(() => { setLootSector(sector) }, [sector])
  return { items, status, trouble, sector }
}
