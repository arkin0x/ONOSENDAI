/**
 * tickerChain.ts: the ticker's CHAIN OF n ACTIONS, counted, not read.
 *
 * Until 2026-12 the ticker read every event of the avatar on screen
 * (loadChainHistory: askAll of the key's kind 3333), on every site viewer's
 * phone too, through the tape's 25,000 cap: when the owner was on screen
 * that was about 22,500 events, about 180 MB (found in #1029). Now the
 * number is counted as CYBERSPACE STATS counts LONGEST CHAIN
 * (lib/tv/chainTally), as of the moment on tape:
 *
 * - the key's current spawn as of that moment: the census's when it was read
 *   past the moment, else one small question (its newest spawn, about 600
 *   bytes);
 * - NIP-45 COUNT of the key's kind 3333 naming that spawn, plus the spawn;
 * - the edges by the board's own rules (tallyChain: the head read forward
 *   from the spawn until it is done, the tail the newest TAIL_K), so the
 *   ticker and the board say one number. A short chain is read whole by its
 *   head and needs no tail.
 *
 * If no relay answers the COUNT (or the hour's budget is spent) the number is
 * null and the ticker shows no CHAIN OF line: never a wrong number, and
 * nothing is downloaded instead.
 *
 * What is kept: the ticker's own TallyCache, at most TICKER_CHAINS_KEPT
 * chains, the least lately asked let go. A head or tail read past the moment
 * asked is dropped (a new tape can start earlier than the last), since what it
 * holds would count rows after the moment. Where the stats count on the same
 * TV (the stream box) with the same version 1 hop list, a head they have read
 * for good, wholly before the moment, is taken as it is (`shared`): a done head
 * is never changed again, so both can hold it.
 *
 * Counts only: no coordinate, sector or place is read out of any event here.
 */

import type { Filter } from 'nostr-tools'
import { ACTION_KIND, type NostrEvent } from '../events'
import { isV2Spawn } from '../countingRules'
import { BudgetSpent, NoCount, tallyChain, type Reader, type TallyCache } from './chainTally'
import type { Census } from './stats'

/** How many chains the ticker keeps between asks (heads and tails): a stream box runs for days. */
export const TICKER_CHAINS_KEPT = 32
/**
 * What the ticker may spend an hour: COUNTs, events read and questions a
 * minute. A first ask of a long chain costs a head (at most HEAD_MAX events,
 * once) and a tail; each ask after it a COUNT or two and only what is new.
 */
export const TICKER_BUDGET = { counts: 600, events: 2_000, perMin: 60 }
/** How many of a key's newest spawns one question asks for: the newest v2 one among them is the current. */
const SPAWN_ASK = 4

/** The ticker's chain numbers for one key: each as of a moment on tape, `n` null while asked or when none could be counted. */
export interface ChainCounts {
  pubkey: string
  points: Array<{ at: number; n: number | null }>
}

/**
 * The chain length the ticker shows at `t`: the newest point at or before
 * `t`, or 0 (no line) when there is none, it is still being counted, or it
 * could not be. Never an older point past a newer one still counting.
 */
export function chainLengthAt(c: ChainCounts | undefined, t: number): number {
  if (!c) return 0
  let best: { at: number; n: number | null } | null = null
  for (const p of c.points) if (p.at <= t && (!best || p.at > best.at)) best = p
  return best?.n ?? 0
}

/** Newest first by time, the larger id later on a tie (lib/countingRules spawnsOf, reversed). */
const newer = (a: NostrEvent, b: NostrEvent): boolean => a.created_at > b.created_at || (a.created_at === b.created_at && a.id > b.id)

/**
 * A key's current spawn as of `asOf` (lib/countingRules: its newest v2
 * spawn), or null: from the census when it was read at or after `asOf` and
 * holds one, else asked (SPAWN_ASK of its newest, a few hundred bytes each).
 */
export async function currentSpawn(r: Reader, pubkey: string, asOf: number, census: Census | null): Promise<NostrEvent | null> {
  const pick = (evs: Iterable<NostrEvent>): NostrEvent | null => {
    let best: NostrEvent | null = null
    for (const e of evs) if (e.pubkey === pubkey && e.created_at <= asOf && isV2Spawn(e) && (!best || newer(e, best))) best = e
    return best
  }
  if (census?.spawns && census.readAt >= asOf) {
    const s = pick(census.spawns)
    if (s) return s
  }
  // No `since`: a v1 spawn (before V2_EPOCH) is told apart by isV2Spawn, and the newest of a key is never one once it has a v2 spawn.
  const f: Filter = { kinds: [ACTION_KIND], authors: [pubkey], '#A': ['spawn'], until: asOf, limit: SPAWN_ASK }
  return pick((await r.req(f)).events)
}

/** Keep `spawnId` as the most lately asked, and let the least lately asked go past TICKER_CHAINS_KEPT. */
function touch(cache: TallyCache, spawnId: string): void {
  const k = cache.chains.get(spawnId)
  if (!k) return
  cache.chains.delete(spawnId)
  cache.chains.set(spawnId, k)
  while (cache.chains.size > TICKER_CHAINS_KEPT) cache.chains.delete(cache.chains.keys().next().value as string)
}

/**
 * Fit what the ticker keeps of a chain to the moment asked: a head read past
 * it is let go (its rows after the moment would count), and so is a tail
 * read as of a later moment. With nothing kept, a head `shared` has read for
 * good, wholly before the moment, is taken.
 */
function fit(cache: TallyCache, spawn: NostrEvent, asOf: number, shared: TallyCache | null): void {
  const k = cache.chains.get(spawn.id)
  // A head holds every event signed before its readTo: as of any moment from readTo - 1 on, and no earlier.
  if (k && k.head.readTo > asOf + 1) cache.chains.delete(spawn.id)
  else if (k && k.tail && k.tail.asOf > asOf) k.tail = null
  if (cache.chains.has(spawn.id)) return
  const theirs = shared?.chains.get(spawn.id)?.head
  if (theirs?.done && theirs.readTo <= asOf + 1) cache.chains.set(spawn.id, { head: theirs, tail: null, others: null, value: null, asOf: 0 })
}

/**
 * CHAIN OF n ACTIONS for `pubkey` as of `asOf`: LONGEST CHAIN's number for
 * its current chain (tallyChain), 0 with no spawn on the relays, null when no
 * relay could COUNT or the budget is spent (the ticker then shows no line).
 */
export async function countChainAt(r: Reader, cache: TallyCache, pubkey: string, asOf: number, opts: { census?: Census | null; list?: ReadonlySet<string> | null; shared?: TallyCache | null } = {}): Promise<number | null> {
  try {
    const spawn = await currentSpawn(r, pubkey, asOf, opts.census ?? null)
    if (!spawn) return 0
    fit(cache, spawn, asOf, opts.shared ?? null)
    const others = await r.must({ kinds: [ACTION_KIND], authors: [spawn.pubkey], '#e': [spawn.id], until: asOf })
    const n = await tallyChain(r, cache, spawn, asOf, opts.list ?? null, others)
    touch(cache, spawn.id)
    return n
  } catch (e) {
    if (e instanceof NoCount || e instanceof BudgetSpent) return null
    throw e
  }
}
