/**
 * codexPast.ts - what your EARLIER chains proved for the CODEX (owner, 2026-12-21: "My Codex landmarks reset when I
 * de-resbed"). A derezz starts a new chain, and the CODEX read only the one you are on; what you found is yours on
 * whichever chain you found it. This keeps it, per identity, and store/codexFinds.ts shows it with the current chain's.
 *
 * It is filled from two places:
 * - the chain a derezz retires, as it is retired (store/codexFinds.ts bankChain): its landmarks at once, its nebula
 *   tiers in the background. Moves never published count too: they are on no relay.
 * - your rides before the current chain's spawn, asked of the main relay while the CODEX is open (readPastRides): the
 *   famous blocks first, one ride each, then every ride, newest first, a page at a time. Once done it is never asked
 *   again: after the next derezz only what is newer. Nothing at startup, and never a whole chain.
 *
 * A SLOW LINK goes on from where it got to, every time. A page is small at first and grows while pages come whole
 * (FIRST_PAGE to RIDES_A_PAGE); a question lasts as long as the relay keeps sending (PAGE_SILENT); and one cut off
 * keeps the rides that did come, with the place they reached, so a single ride landed is a step made.
 *
 * MANY RIDES IN ONE SECOND. The read goes back by time, and rides may share a second. A page that is all one second and
 * full is asked again with a larger limit (up to SECOND_MAX). One that was cut off is stepped past, so a slow link still
 * gets on, and its second is noted as owed: asked on its own at the end, and until every such second is in, the read is
 * not done.
 *
 * HOW MUCH. A ride is about 30 KB, its openings with it. On 2026-12-21 the relay held 64 rides by 29 players, 13 of
 * them (0.4 MB) the most by one, so everyone's come in one opening. RIDES_AN_OPENING bounds it for a player with
 * hundreds: about 3 MB each time the CODEX opens, the rest at the next. The famous blocks are outside that bound.
 *
 * NOT CHECKED for a ride read from the relay: whether its chain broke before it (that takes the whole chain). It is
 * your own signed hyperjump all the same. Nor are an earlier chain's nebula tiers read from the relay: those need the
 * terrain under every action it holds.
 *
 * Kept in IndexedDB, one record per pubkey, `onosendai:codex-past:<pubkey>` (lib/kvStore.ts MOVED_PREFIXES). Nothing
 * is published.
 */

import type { Filter } from 'nostr-tools/filter'
import { FAMOUS_BLOCKS, blockId, emptyFinds, joinFinds, readFinds, type Arrival, type ChainFinds } from '../lib/codex'
import { ACTION_KIND, parseAction, type ActionEvent, type NostrEvent } from '../lib/events'
import { kvGet, kvSet } from '../lib/kvStore'
import { CYBERSPACE_RELAY, answersWhole, queryEach, type UntilSilent } from '../lib/relay'
import { mergeAnswers } from '../lib/relayOutcome'

/** The record's prefix; the pubkey follows. */
export const CODEX_PAST_PREFIX = 'onosendai:codex-past:'
/** Rides asked for at once: the first page, doubled after each that came whole, up to the most. */
export const FIRST_PAGE = 4
export const RIDES_A_PAGE = 32
/** The most rides read in one opening of the CODEX, about 3 MB; the next opening goes on from there. */
export const RIDES_AN_OPENING = 100
/** The most asked for at once, for a second that holds more rides than a page: what the main relay sends at most. */
export const SECOND_MAX = 500
/** How long the main relay is given to connect. */
const PAGE_WAIT_MS = 10_000
/** A question lasts while the relay is still sending: it ends once nothing at all has come for this long. */
const PAGE_SILENT: UntilSilent = { silenceMs: 20_000, stallMs: 30_000 }

/** The kept record: the finds, and how far the relay has been read (unix seconds). */
interface PastRecord {
  firsts: Record<string, number>
  arrivals: Record<number, Arrival>
  /** Every ride up to here has been read. */
  readTo: number
  /** A read under way: up to `top`, with every ride newer than `until` in; `famous` once each famous block was asked after; `owed`, the seconds whose rides may not all be in. */
  reading: { top: number; until: number; famous: boolean; owed?: number[] } | null
}

const EMPTY: PastRecord = { firsts: {}, arrivals: {}, readTo: 0, reading: null }
const isTime = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0

/** A stored record, or an empty one; anything malformed in it is left out. */
function readRecord(raw: string | null): PastRecord {
  if (!raw) return EMPTY
  try {
    const r = JSON.parse(raw) as Partial<PastRecord> | null
    const firsts = Object.fromEntries(Object.entries(r?.firsts ?? {}).filter(([, at]) => isTime(at)))
    const arrivals = Object.fromEntries(Object.entries(r?.arrivals ?? {}).filter(([, a]) => isTime(a?.height) && isTime(a.first) && typeof a.coordHex === 'string' && typeof a.landfall === 'boolean'))
    const reading = r?.reading && isTime(r.reading.top) && isTime(r.reading.until) ? { top: r.reading.top, until: r.reading.until, famous: r.reading.famous === true, ...(Array.isArray(r.reading.owed) && r.reading.owed.some(isTime) ? { owed: r.reading.owed.filter(isTime) } : {}) } : null
    return { firsts, arrivals, readTo: isTime(r?.readTo) ? r.readTo : 0, reading }
  } catch {
    return EMPTY
  }
}

/** What the page holds, by pubkey: parsed once, and kept when the device refuses a write. */
const memory = new Map<string, { raw: string | null; record: PastRecord }>()

function recordFor(pubkey: string): PastRecord {
  const raw = kvGet(CODEX_PAST_PREFIX + pubkey)
  const had = memory.get(pubkey)
  if (had && had.raw === raw) return had.record
  const record = readRecord(raw)
  memory.set(pubkey, { raw, record })
  return record
}

function save(pubkey: string, record: PastRecord): void {
  const key = CODEX_PAST_PREFIX + pubkey
  try { kvSet(key, JSON.stringify(record)) } catch { /* refused: kept for this page's life */ }
  memory.set(pubkey, { raw: kvGet(key), record })
}

/** For tests: forget what the page holds, as a reload does. */
export function forgetCodexPast(): void {
  memory.clear()
  run++
}

/** `finds` (the current chain's) with what `pubkey`'s earlier chains proved; `finds` itself when they proved nothing. */
export function withPast(pubkey: string, finds: ChainFinds): ChainFinds {
  const past = recordFor(pubkey)
  return Object.keys(past.firsts).length === 0 ? finds : joinFinds(finds, past)
}

/** Keep what an earlier chain of `pubkey`'s proved, beside what is kept already. */
export function keepPast(pubkey: string, finds: Pick<ChainFinds, 'firsts' | 'arrivals'>): void {
  const was = recordFor(pubkey)
  const { firsts, arrivals } = joinFinds({ ...emptyFinds(), ...finds }, was)
  save(pubkey, { ...was, firsts, arrivals })
}

/** What `actions` prove of landmarks alone: no terrain read, so quick on any chain. */
export function landmarksOf(actions: readonly ActionEvent[]): ChainFinds {
  return readFinds(emptyFinds(), actions, 0, actions.length, () => null)
}

/** One question to the main relay: what came, in the order it came, and whether the relay answered in full. */
export type AskRides = (filter: Filter) => Promise<{ events: NostrEvent[]; whole: boolean }>
const askMain: AskRides = async (filter) => {
  const answers = await queryEach(filter, PAGE_WAIT_MS, { only: [CYBERSPACE_RELAY], offThread: true, untilSilent: PAGE_SILENT })
  return { events: mergeAnswers(answers), whole: answersWhole(answers) }
}

/** Bumped on every new read, so a read overtaken stops. */
let run = 0

/** The CODEX closed: a read under way asks nothing more; what it read is kept, and the next goes on from there. */
export function stopPastRides(): void {
  run++
}

/**
 * Read `pubkey`'s rides on the chains before the one that began with `spawn`, and keep the blocks they arrived at;
 * `onKept` after each answer that brought any. It ends when every ride is in, when an answer brings nothing and was
 * not in full (the link is gone), or after RIDES_AN_OPENING; the next time the CODEX opens goes on from there.
 */
export async function readPastRides(pubkey: string, spawn: { id: string; createdAt: number }, onKept: () => void, ask: AskRides = askMain): Promise<void> {
  const mine = ++run
  const top = spawn.createdAt
  const start = recordFor(pubkey)
  if (start.readTo >= top) return
  /** One question's rides, kept whatever else happens; null when it failed. */
  const page = async (extra: Partial<Filter>): Promise<{ events: NostrEvent[]; whole: boolean } | null> => {
    let got: Awaited<ReturnType<AskRides>>
    try {
      got = await ask({ kinds: [ACTION_KIND], authors: [pubkey], ...(start.readTo > 0 ? { since: start.readTo } : {}), ...extra })
    } catch { return null }
    const events = got.events.filter((e) => e.pubkey === pubkey)
    const rides = events.map((e) => parseAction(e)).filter((a): a is ActionEvent => a?.type === 'hyperjump' && a.genesisId !== spawn.id && a.fromHeight !== a.toHeight)
    if (rides.length > 0) { keepPast(pubkey, landmarksOf(rides)); onKept() }
    return { events, whole: got.whole }
  }
  const resumed = start.reading?.top === top ? start.reading : null
  let until = resumed?.until ?? top
  let famous = resumed?.famous ?? false
  const owed = new Set(resumed?.owed ?? [])
  const reached = (): void => save(pubkey, { ...recordFor(pubkey), reading: { top, until, famous, ...(owed.size > 0 ? { owed: [...owed] } : {}) } })

  // The famous blocks first, what is missed most: the newest ride to each not known yet, each a question of its own, so
  // one that fails holds up no other. The rest of the read finds the first visit's date.
  if (!famous) {
    let asked = true
    for (const { height } of FAMOUS_BLOCKS) {
      if (recordFor(pubkey).firsts[blockId(height)] !== undefined) continue
      const got = await page({ '#B': [String(height)], until: top, limit: 1 })
      if (mine !== run) return
      if (!got || (!got.whole && got.events.length === 0)) asked = false
    }
    famous = asked
    if (famous) reached()
  }

  let limit = FIRST_PAGE
  /** Rides brought in this opening, each once. */
  const seen = new Set<string>()
  const count = (events: readonly NostrEvent[]): void => { for (const e of events) seen.add(e.id) }
  /** Asking for one second again with a larger limit: it is finished whatever the opening's bound says, or no opening ever would. */
  let growing = false
  let bottom = false
  while (growing || seen.size < RIDES_AN_OPENING) {
    const got = await page({ '#A': ['hyperjump'], until, limit })
    if (!got || mine !== run) return
    const times = got.events.map((e) => e.created_at)
    if (times.length === 0) {
      if (!got.whole) return
      bottom = true
      break
    }
    count(got.events)
    // Cut off, what came is the newest of the page: a relay sends newest first (NIP-01 `limit`; the main relay does).
    const oldest = Math.min(...times)
    if (oldest < Math.max(...times)) until = oldest // from the oldest one's second again, where another ride may share it
    else if (!got.whole) { owed.add(oldest); until = oldest - 1 }
    else if (times.length < limit) until = oldest - 1
    else if (limit < SECOND_MAX) { growing = true; limit = Math.min(SECOND_MAX, limit * 2); continue }
    else { owed.add(oldest); until = oldest - 1 }
    growing = false
    reached()
    limit = got.whole ? Math.min(RIDES_A_PAGE, limit * 2) : Math.max(1, Math.floor(limit / 2))
  }
  if (!bottom) return
  // The seconds owed, each on its own, so a whole answer is short. A link that still cuts one off leaves it owed.
  for (const second of [...owed]) {
    if (seen.size >= RIDES_AN_OPENING) return
    for (let room = FIRST_PAGE; owed.has(second); room = Math.min(SECOND_MAX, room * 2)) {
      const got = await page({ '#A': ['hyperjump'], since: second, until: second, limit: room })
      if (!got || mine !== run || !got.whole) return
      count(got.events)
      if (got.events.length < room) { owed.delete(second); reached() } else if (room >= SECOND_MAX) return
    }
  }
  save(pubkey, { ...recordFor(pubkey), readTo: top, reading: null })
}
