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
/**
 * Most rounds one group is asked in one search. A group still full after
 * them is not taken as done: its names not yet settled come back in `rest`,
 * and the next search asks about them first (usePresence runScan), so a
 * busy spot costs more searches, never a neighbor.
 */
export const ROUNDS_PER_GROUP = 6

export interface ScanResult {
  /** At least one relay answered (the first question, or a resumed round). */
  answered: boolean
  /** Every question asked was answered by at least one relay and nobody is left to ask about: the search is finished. */
  complete: boolean
  /** The authors found, you included if the relay named you. */
  named: Set<string>
  /** Names still to ask about by author (a group still full after ROUNDS_PER_GROUP, or a question unanswered): the next search's `resume`. */
  rest: string[]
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
  /** False: the first question only, never by author (the open list's periodic look; the live feed carries the rest). */
  byAuthor?: boolean
  /** Carry on an unfinished search: ask by author about these names only, with no first question and no spawn read. */
  resume?: string[]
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
  let answered = false
  let wanted: string[]
  if (o.resume) {
    wanted = o.resume
  } else {
    // A catch-up asks for less: a minute of your own walking would fill FIRST_LIMIT anyway.
    const firstLimit = o.since === undefined ? FIRST_LIMIT : ROUND_LIMIT
    const first = answeredOf(await o.ask({ ...o.filter, ...since, limit: firstLimit }))
    if (first.length === 0) return { answered: false, complete: false, named, rest: [] }
    answered = true
    const events = newestFirst(first)
    for (const e of events) named.add(e.pubkey)
    if (events.length > 0) o.onEvents(events)
    if (!cut(first, firstLimit) || o.byAuthor === false) return { answered, complete: true, named, rest: [] }
    if (stopped()) return { answered, complete: false, named, rest: [] }
    const actors = await o.actors()
    if (actors === null) return { answered, complete: false, named, rest: [] }
    wanted = actors
  }
  wanted = [...new Set(wanted)].filter((pk) => pk !== o.me && !o.skip.has(pk) && !named.has(pk)).sort()
  const rest: string[] = []
  let unanswered = false
  for (let i = 0; i < wanted.length; i += AUTHORS_PER_ASK) {
    let left = wanted.slice(i, i + AUTHORS_PER_ASK)
    // After one unanswered question the rest wait for the next search: no relay is answering now.
    if (unanswered || stopped()) { rest.push(...left); continue }
    let settled = false
    for (let round = 0; round < ROUNDS_PER_GROUP; round++) {
      const answers = answeredOf(await o.ask({ ...o.filter, authors: left, ...since, limit: ROUND_LIMIT }))
      if (answers.length === 0) { unanswered = true; break }
      answered = true
      const got = newestFirst(answers)
      const here = new Set(got.map((e) => e.pubkey))
      for (const pk of here) named.add(pk)
      if (got.length > 0) o.onEvents(got)
      left = left.filter((pk) => !here.has(pk))
      if (!cut(answers, ROUND_LIMIT) || here.size === 0 || left.length === 0) { settled = true; break }
      if (stopped()) break
    }
    if (!settled) rest.push(...left)
  }
  return { answered, complete: rest.length === 0 && !unanswered, named, rest }
}

/** Most spawns one page of knownActors asks for (relay.onosendai.tech's own cap). */
export const SPAWN_PAGE = 500
/**
 * Most pages one read of the spawns makes. A read that stops here keeps
 * what it read and where it stopped, and the next read carries on from
 * there: no page is read twice, however many spawns there are.
 */
export const SPAWN_PAGES = 12
/** How long the spawns held are used before asking for the newer ones. */
export const ACTORS_FRESH_MS = 30 * 60 * 1000

/**
 * Where the keys read are kept on the device (lib/kvStore.ts, IndexedDB):
 * public keys only, about 55 KB for 850 of them, so the next visit asks
 * only for the spawns since, not for half a megabyte of spawns again.
 */
export const ACTORS_KEY = 'onosendai:presence-actors'
/**
 * How long a read back to the first spawn stands. Asking only from the
 * newest spawn on misses a spawn a relay was handed late with its old time
 * (a chain copied over from another relay), so a week on, everything is
 * read again, a page budget at a time.
 */
export const ACTORS_REREAD_MS = 7 * 24 * 60 * 60 * 1000

/**
 * A stretch of spawns still to read, newest first: from `until` (or from
 * now) back to `down` (0: the first spawn there is).
 */
export interface SpawnRange { until?: number; down: number }

interface Held {
  pubkeys: Set<string>
  /** The newest spawn time read: where the next look for newer spawns starts. */
  newest: number
  /** When newer spawns were last asked for (ms); -Infinity: not this visit. */
  at: number
  /** When a read back to the first spawn last finished (ms). */
  readAt: number
  /** Stretches still to read, the next one first. */
  todo: SpawnRange[]
}

let held: Held | null = null
let reading: Promise<string[] | null> | null = null
let loaded = false
/** What the device holds now: written again only when that changes. */
let savedAs = ''

const signature = (h: Held): string => `${h.pubkeys.size}:${h.newest}:${h.readAt}:${JSON.stringify(h.todo)}`

function validRange(r: unknown): r is SpawnRange {
  const v = r as SpawnRange
  return !!v && typeof v.down === 'number' && (v.until === undefined || typeof v.until === 'number')
}

/** What an earlier visit kept, read once. */
function loadHeld(): void {
  if (loaded) return
  loaded = true
  if (held) return
  try {
    const raw = kvGet(ACTORS_KEY)
    if (!raw) return
    const v = JSON.parse(raw) as { pubkeys?: unknown; newest?: unknown; readAt?: unknown; todo?: unknown }
    if (!Array.isArray(v.pubkeys) || typeof v.newest !== 'number' || typeof v.readAt !== 'number') return
    const pubkeys = new Set(v.pubkeys.filter((p): p is string => typeof p === 'string' && /^[0-9a-f]{64}$/.test(p)))
    const todo = Array.isArray(v.todo) ? v.todo.filter(validRange) : []
    if (pubkeys.size === 0) return
    held = { pubkeys, newest: v.newest, at: -Infinity, readAt: v.readAt, todo }
    savedAs = signature(held)
  } catch { /* nothing kept, or not readable: read them again */ }
}

/** Kept only in IndexedDB: localStorage is full on some devices (kvStore's header), and this is only a saving. */
function saveHeld(): void {
  if (!held || held.pubkeys.size === 0 || kvMode() !== 'idb') return
  const as = signature(held)
  if (as === savedAs) return
  savedAs = as
  try { kvSet(ACTORS_KEY, JSON.stringify({ pubkeys: [...held.pubkeys], newest: held.newest, readAt: held.readAt, todo: held.todo })) } catch { /* only a saving */ }
}

/**
 * Everyone who has ever spawned, from their spawn actions (about 600 bytes
 * each, 850 keys on 2026-12-03): every chain starts with one. Read back to
 * the first spawn, at most SPAWN_PAGES pages a read, carrying on where the
 * last read stopped; kept on the device; then only the newer ones every
 * ACTORS_FRESH_MS. Null when no relay answered and nothing is held; what is
 * held otherwise.
 */
export function knownActors(ask: Ask, nowMs = Date.now()): Promise<string[] | null> {
  loadHeld()
  if (held) {
    if (!(nowMs - held.readAt < ACTORS_REREAD_MS) && !held.todo.some((r) => r.down === 0)) held.todo.push({ down: 0 })
    if (nowMs - held.at < ACTORS_FRESH_MS && held.todo.length === 0) return Promise.resolve([...held.pubkeys])
  }
  reading ??= readActors(ask, nowMs).finally(() => { reading = null })
  return reading
}

/**
 * Where the next page of a stretch starts, or null when it is read. Each
 * relay is judged on its own answer: one that sent fewer than SPAWN_PAGE
 * sent all it holds in the stretch, so only the full answers say there is
 * more, and the next page starts from the NEWEST of their oldest spawns.
 * Starting from the oldest across every answer would jump past what a
 * busier relay never sent, whenever another relay holds a few older spawns
 * (measured: one old spawn on a second relay skipped 254 spawns of the
 * main one). The other full relays are asked a little of what they already
 * sent again, which costs only repeats.
 *
 * A relay that sends spawns newer than `until` is not honouring it and
 * would send the same page forever: it is not counted. A full page all in
 * the second of `until` steps one second back.
 */
export function nextUntil(answers: RelayAnswer[], until: number | undefined): number | null {
  let next: number | null = null
  for (const a of answers) {
    const times = a.events.map((e) => e.created_at)
    if (new Set(a.events.map((e) => e.id)).size < SPAWN_PAGE) continue
    if (until !== undefined && times.some((t) => t > until)) continue
    const oldest = Math.min(...times)
    const from = until !== undefined && oldest >= until ? until - 1 : oldest
    if (next === null || from > next) next = from
  }
  return next
}

async function readActors(ask: Ask, nowMs: number): Promise<string[] | null> {
  const h: Held = held ?? { pubkeys: new Set(), newest: 0, at: -Infinity, readAt: 0, todo: [{ down: 0 }] }
  // Stale: the spawns since the newest held come first. A read from the top
  // already waiting covers them.
  if (!(nowMs - h.at < ACTORS_FRESH_MS) && h.newest > 0 && !h.todo.some((r) => r.until === undefined)) {
    h.todo.unshift({ down: h.newest - 60 })
  }
  let pages = 0
  let answeredAny = false
  while (h.todo.length > 0 && pages < SPAWN_PAGES) {
    const r = h.todo[0]
    const answers = answeredOf(await ask({
      kinds: [ACTION_KIND], '#A': ['spawn'],
      ...(r.down > 0 ? { since: r.down } : {}), ...(r.until === undefined ? {} : { until: r.until }), limit: SPAWN_PAGE,
    }))
    pages++
    if (answers.length === 0) break
    answeredAny = true
    // Asked once newer spawns are being read: no need to ask again this half hour.
    h.at = nowMs
    for (const a of answers) for (const e of a.events) { h.pubkeys.add(e.pubkey); h.newest = Math.max(h.newest, e.created_at) }
    const next = nextUntil(answers, r.until)
    if (next === null) {
      h.todo.shift()
      if (r.down === 0) h.readAt = nowMs
      continue
    }
    r.until = next
  }
  if (!answeredAny && h.pubkeys.size === 0) return null
  held = h
  saveHeld()
  return [...h.pubkeys]
}

/** For tests and presence's stop: forget everyone read. */
export function forgetActors(): void {
  held = null
  reading = null
  loaded = false
  savedAs = ''
}
