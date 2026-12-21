/**
 * codexPast.ts - what your EARLIER chains proved for the CODEX (owner, 2026-12-21: "My Codex landmarks reset when I
 * de-resbed"). A derezz starts a new chain, and the CODEX read only the one you are on; what you found is yours on
 * whichever chain you found it. This keeps it, per identity, and store/codexFinds.ts shows it with the current chain's.
 *
 * It is filled from two places:
 * - the chain a derezz retires, as it is retired (store/codexFinds.ts bankChain): its landmarks at once, its nebula
 *   tiers in the background. Moves never published count too: they are on no relay.
 * - your rides before the current chain's spawn, asked of the main relay while the CODEX is open (readPastRides): the
 *   famous blocks first, in one small question, then every ride, newest first, RIDES_A_PAGE at a time. Each page is
 *   kept as it lands with the place reached, so a read cut off goes on from there, and once done it is never asked
 *   again: after the next derezz only what is newer. Nothing at startup, and never a whole chain: a 12,000-action one
 *   holds a handful of rides.
 *
 * NOT CHECKED for a ride read from the relay: whether its chain broke before it (that takes the whole chain). It is
 * your own signed hyperjump all the same. Nor are an earlier chain's nebula tiers read from the relay: those need the
 * terrain under every action it holds.
 *
 * Kept in IndexedDB, one record per pubkey, `onosendai:codex-past:<pubkey>` (lib/kvStore.ts MOVED_PREFIXES). Nothing
 * is published.
 */

import type { Filter } from 'nostr-tools/filter'
import { FAMOUS_BLOCKS, emptyFinds, joinFinds, readFinds, type Arrival, type ChainFinds } from '../lib/codex'
import { ACTION_KIND, parseAction, type ActionEvent, type NostrEvent } from '../lib/events'
import { kvGet, kvSet } from '../lib/kvStore'
import { CYBERSPACE_RELAY, queryAny } from '../lib/relay'

/** The record's prefix; the pubkey follows. */
export const CODEX_PAST_PREFIX = 'onosendai:codex-past:'
/** Rides asked for at once: a ride is about 30 KB, its openings with it. */
export const RIDES_A_PAGE = 40
/** How long the main relay is given for one page. */
const PAGE_WAIT_MS = 10_000

/** The kept record: the finds, and how far the relay has been read (unix seconds). */
interface PastRecord {
  firsts: Record<string, number>
  arrivals: Record<number, Arrival>
  /** Every ride up to here has been read. */
  readTo: number
  /** A read under way: up to `top`, with everything newer than `until` in. */
  reading: { top: number; until: number } | null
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
    const reading = r?.reading && isTime(r.reading.top) && isTime(r.reading.until) ? r.reading : null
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

/** One question to the main relay: what came, and whether it answered whole. */
export type AskRides = (filter: Filter) => Promise<{ events: NostrEvent[]; whole: boolean }>
const askMain: AskRides = async (filter) => {
  let whole = false
  const events = await queryAny([CYBERSPACE_RELAY], filter, PAGE_WAIT_MS, { offThread: true, onAnswers: (_answers, w) => { whole = w } })
  return { events, whole }
}

/** Bumped on every new read, so a read overtaken stops. */
let run = 0

/** The CODEX closed: a read under way stops; what it read is kept, and the next goes on from there. */
export function stopPastRides(): void {
  run++
}

/**
 * Read `pubkey`'s rides on the chains before the one that began with `spawn`, and keep the blocks they arrived at;
 * `onKept` after each answer that is kept. A question that fails, or is not answered whole, ends the read: the next
 * time the CODEX opens goes on from the last page that was.
 */
export async function readPastRides(pubkey: string, spawn: { id: string; createdAt: number }, onKept: () => void, ask: AskRides = askMain): Promise<void> {
  const mine = ++run
  const top = spawn.createdAt
  const start = recordFor(pubkey)
  if (start.readTo >= top) return
  const seen = new Set<string>()
  /** One question's rides, kept: how many were new and the oldest one's time, or null when the read ends here. */
  const page = async (extra: Partial<Filter>, until: number): Promise<{ fresh: number; oldest: number } | null> => {
    let got: Awaited<ReturnType<AskRides>>
    try {
      got = await ask({ kinds: [ACTION_KIND], authors: [pubkey], ...extra, until, ...(start.readTo > 0 ? { since: start.readTo } : {}), limit: RIDES_A_PAGE })
    } catch { return null }
    if (mine !== run) return null
    const news = got.events.filter((e) => e.pubkey === pubkey && !seen.has(e.id))
    for (const e of news) seen.add(e.id)
    const rides = news.map((e) => parseAction(e)).filter((a): a is ActionEvent => a?.type === 'hyperjump' && a.genesisId !== spawn.id && a.fromHeight !== a.toHeight)
    if (rides.length > 0) { keepPast(pubkey, landmarksOf(rides)); onKept() }
    return got.whole ? { fresh: news.length, oldest: news.reduce((t, e) => Math.min(t, e.created_at), until) } : null
  }
  let until = top
  if (start.reading?.top === top) until = start.reading.until
  else {
    if (!await page({ '#B': FAMOUS_BLOCKS.map((e) => String(e.height)) }, top)) return
    // Asked again among all the rides below, whose pages end where nothing new comes.
    seen.clear()
  }
  for (;;) {
    const got = await page({ '#A': ['hyperjump'] }, until)
    if (!got) return
    if (got.fresh === 0) break
    until = got.oldest
    save(pubkey, { ...recordFor(pubkey), reading: { top, until } })
  }
  save(pubkey, { ...recordFor(pubkey), readTo: top, reading: null })
}
