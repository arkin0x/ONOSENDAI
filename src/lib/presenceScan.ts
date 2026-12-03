/**
 * presenceScan.ts: finding everyone near you, however busy one of them is.
 *
 * A relay answers a filter with its newest matches up to `limit`, and
 * relay.onosendai.tech gives at most 500 for one question. The neighborhood
 * filter (usePresence neighborhoodFilter) matches every action anyone made
 * in the 27 sectors around you, so one person who moves a lot fills the
 * whole answer with their own steps, and a neighbor whose last action is
 * older than that run is never seen (arkinox, 2026-12-03: "Sometimes its
 * empty. sometimes an avatar right next to me isnt listed"). Measured that
 * day at his position: the 500 newest actions there were all his own and
 * spanned eight minutes, while five other people stood in the neighborhood,
 * the nearest idle for eleven hours, the rest for two to sixteen days. The
 * person crowding the answer is most often you, since you are always in
 * your own neighborhood.
 *
 * A filter cannot say "everyone but these". It can name authors, so when the
 * first answer is full, the question is asked again by author: everyone who
 * has ever spawned (knownActors), minus you and whoever is already in hand,
 * in groups of AUTHORS_PER_ASK, each with a small limit. A group whose
 * answer is full again is asked once more without the people it named,
 * since a newest-first answer holds each named person's newest action here;
 * every such round finds at least one more person, so a busy neighbor costs
 * a round, not the answer. Groups with nobody here answer with nothing.
 *
 * Pure apart from what it is handed: the asking is the caller's (lib/relay
 * queryEach in the app, a fake relay in the tests).
 */

import type { Filter } from 'nostr-tools/filter'
import { ACTION_KIND, type NostrEvent } from './events'
import { kvGet, kvMode, kvSet } from './kvStore'
import type { RelayAnswer } from './relayOutcome'

/** One question to the relays, each relay's answer kept (lib/relay queryEach). */
export type Ask = (filter: Filter) => Promise<RelayAnswer[]>

/** Newest actions asked for first: enough for a quiet neighborhood to be answered whole. */
export const FIRST_LIMIT = 100
/** Most actions one group's round asks for. */
export const ROUND_LIMIT = 25
/** Most authors named in one filter: about 13 KB of REQ, well inside a relay's message limit. */
export const AUTHORS_PER_ASK = 200
/** Most rounds one group is asked before what it found is taken as enough. */
export const ROUNDS_PER_GROUP = 6

export interface ScanResult {
  /** At least one relay answered the first question. */
  answered: boolean
  /** Every question asked was answered by at least one relay: the search is finished. */
  complete: boolean
  /** The authors found, you included if the relay named you. */
  named: Set<string>
}

export interface ScanOptions {
  /** The neighborhood: kinds and the three sector tags. */
  filter: Filter
  /** Only actions from then on (a catch-up after a finished search). */
  since?: number
  /** You: never asked about by author. */
  me: string
  /** Authors already in hand (the people here, whom usePresence confirms by author): not asked about again. */
  skip: ReadonlySet<string>
  /** Everyone who could be here, or null when no relay said. Called only when the first answer is full. */
  actors: () => Promise<string[] | null>
  ask: Ask
  /** Each answer's events, as they come, newest first. */
  onEvents: (events: NostrEvent[]) => void
  /**
   * True once nobody wants the answer any more (a newer search, a sector
   * crossing, presence stopped): no further question is asked, and the
   * search returns unfinished.
   */
  stopped?: () => boolean
}

function answeredOf(answers: RelayAnswer[]): RelayAnswer[] {
  return answers.filter((a) => a.outcome === 'answered')
}

function newestFirst(answers: RelayAnswer[]): NostrEvent[] {
  const byId = new Map<string, NostrEvent>()
  for (const a of answers) for (const e of a.events) if (!byId.has(e.id)) byId.set(e.id, e)
  return [...byId.values()].sort((a, b) => b.created_at - a.created_at)
}

/** Whether some relay's answer reached `limit`: what it did not send may still be there. */
function cut(answers: RelayAnswer[], limit: number): boolean {
  return answers.some((a) => new Set(a.events.map((e) => e.id)).size >= limit)
}

/** Ask about the neighborhood until everyone in it is found or no relay answers. */
export async function scanNeighborhood(o: ScanOptions): Promise<ScanResult> {
  const named = new Set<string>()
  const stopped = o.stopped ?? (() => false)
  const since = o.since === undefined ? {} : { since: o.since }
  // A catch-up asks for less: a minute of your own walking would fill FIRST_LIMIT anyway.
  const firstLimit = o.since === undefined ? FIRST_LIMIT : ROUND_LIMIT
  const first = answeredOf(await o.ask({ ...o.filter, ...since, limit: firstLimit }))
  if (first.length === 0) return { answered: false, complete: false, named }
  const events = newestFirst(first)
  for (const e of events) named.add(e.pubkey)
  if (events.length > 0) o.onEvents(events)
  if (!cut(first, firstLimit)) return { answered: true, complete: true, named }

  if (stopped()) return { answered: true, complete: false, named }
  const actors = await o.actors()
  if (actors === null) return { answered: true, complete: false, named }
  const wanted = [...new Set(actors)].filter((pk) => pk !== o.me && !o.skip.has(pk) && !named.has(pk)).sort()
  let complete = true
  for (let i = 0; i < wanted.length; i += AUTHORS_PER_ASK) {
    let left = wanted.slice(i, i + AUTHORS_PER_ASK)
    for (let round = 0; round < ROUNDS_PER_GROUP && left.length > 0; round++) {
      if (stopped()) return { answered: true, complete: false, named }
      const answers = answeredOf(await o.ask({ ...o.filter, authors: left, ...since, limit: ROUND_LIMIT }))
      if (answers.length === 0) { complete = false; break }
      const got = newestFirst(answers)
      const here = new Set(got.map((e) => e.pubkey))
      for (const pk of here) named.add(pk)
      if (got.length > 0) o.onEvents(got)
      if (!cut(answers, ROUND_LIMIT) || here.size === 0) break
      left = left.filter((pk) => !here.has(pk))
    }
  }
  return { answered: true, complete, named }
}

/** Most spawns one page of knownActors asks for (relay.onosendai.tech's own cap). */
export const SPAWN_PAGE = 500
/** Most pages one read of the spawns makes. */
export const SPAWN_PAGES = 12
/** How long a finished read of everyone who has spawned is used before asking for the newer spawns. */
export const ACTORS_FRESH_MS = 30 * 60 * 1000

/**
 * Where the keys read are kept on the device (lib/kvStore.ts, IndexedDB):
 * public keys only, about 55 KB for 850 of them, so the next visit asks
 * only for the spawns since, not for half a megabyte of spawns again.
 */
export const ACTORS_KEY = 'onosendai:presence-actors'
/**
 * How long what the device keeps stands for a whole read. Asking only from
 * the newest spawn on misses a spawn a relay was handed late with its old
 * time (a chain copied over from another relay), so a week on, everything
 * is read again.
 */
export const ACTORS_REREAD_MS = 7 * 24 * 60 * 60 * 1000

let held: { pubkeys: Set<string>; newest: number; at: number } | null = null
let reading: Promise<string[] | null> | null = null
let loaded = false
/** What the device holds now, as size, newest and readAt: written again only when that changes. */
let savedAs = ''
/** When the list held was last read from the first spawn on (ms). */
let readAt = 0

/** What an earlier visit kept, read once; stale (never read this visit), so the first use asks for the newer spawns. */
function loadHeld(nowMs: number): void {
  if (loaded) return
  loaded = true
  if (held) return
  try {
    const raw = kvGet(ACTORS_KEY)
    if (!raw) return
    const v = JSON.parse(raw) as { pubkeys?: unknown; newest?: unknown; readAt?: unknown }
    if (!Array.isArray(v.pubkeys) || typeof v.newest !== 'number' || typeof v.readAt !== 'number') return
    if (!(nowMs - v.readAt < ACTORS_REREAD_MS)) return
    const pubkeys = new Set(v.pubkeys.filter((p): p is string => typeof p === 'string' && /^[0-9a-f]{64}$/.test(p)))
    if (pubkeys.size > 0) { held = { pubkeys, newest: v.newest, at: -Infinity }; readAt = v.readAt; savedAs = `${pubkeys.size}:${v.newest}:${v.readAt}` }
  } catch { /* nothing kept, or not readable: read them again */ }
}

/** Kept only in IndexedDB: localStorage is full on some devices (kvStore's header), and this is only a saving. */
function saveHeld(): void {
  if (!held || held.newest === 0 || kvMode() !== 'idb') return
  const as = `${held.pubkeys.size}:${held.newest}:${readAt}`
  if (as === savedAs) return
  savedAs = as
  try { kvSet(ACTORS_KEY, JSON.stringify({ pubkeys: [...held.pubkeys], newest: held.newest, readAt })) } catch { /* only a saving */ }
}

/**
 * Everyone who has ever spawned, from their spawn actions (about 600 bytes
 * each, 850 keys on 2026-12-03): every chain starts with one. Read once,
 * paged back, kept on the device, then only the newer ones every
 * ACTORS_FRESH_MS. Null when no relay answered and nothing is held; what is
 * held otherwise.
 */
export function knownActors(ask: Ask, nowMs = Date.now()): Promise<string[] | null> {
  loadHeld(nowMs)
  if (held && nowMs - held.at < ACTORS_FRESH_MS) return Promise.resolve([...held.pubkeys])
  reading ??= readActors(ask, nowMs).finally(() => { reading = null })
  return reading
}

async function readActors(ask: Ask, nowMs: number): Promise<string[] | null> {
  const fromStart = !held || held.newest === 0
  const pubkeys = new Set(held?.pubkeys ?? [])
  let newest = held?.newest ?? 0
  const base: Filter = { kinds: [ACTION_KIND], '#A': ['spawn'], ...(held && held.newest > 0 ? { since: held.newest - 60 } : {}) }
  let until: number | undefined
  let whole = false
  for (let page = 0; page < SPAWN_PAGES; page++) {
    const answers = answeredOf(await ask({ ...base, ...(until === undefined ? {} : { until }), limit: SPAWN_PAGE }))
    if (answers.length === 0) break
    const got = newestFirst(answers)
    for (const e of got) { pubkeys.add(e.pubkey); newest = Math.max(newest, e.created_at) }
    if (!cut(answers, SPAWN_PAGE) || got.length === 0) { whole = true; break }
    const oldest = got[got.length - 1].created_at
    // A page of spawns all in one second would ask for itself again.
    until = until !== undefined && oldest >= until ? until - 1 : oldest
  }
  if (pubkeys.size === 0 && !whole) return held ? [...held.pubkeys] : null
  // Only a whole read is fresh, and only it says from when the next one may start; a partial one is used now and read again next time.
  held = { pubkeys, newest: whole ? newest : held?.newest ?? 0, at: whole ? nowMs : -Infinity }
  if (whole && fromStart) readAt = nowMs
  if (whole) saveHeld()
  return [...pubkeys]
}

/** For tests and presence's stop: forget everyone read. */
export function forgetActors(): void {
  held = null
  reading = null
  loaded = false
  savedAs = ''
  readAt = 0
}
