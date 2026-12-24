/**
 * chains.ts — other people's chains, from the relay.
 *
 * The relay holds every kind:3333 ever published to it, and almost all of it
 * is v1: drift and noop actions from the proof-of-work era, which this client
 * cannot place. Those must never swamp a feed or a chain the moment an old
 * client comes back online. Two kinds of question are asked here, and each
 * keeps the v1 flood out its own way:
 *
 * | Question | Filter | Why it keeps v1 out |
 * |---|---|---|
 * | where is anyone (the feed, presence, targets) | `#A` = the recognized actions | v1's names are not in the list |
 * | what is this one identity's chain | its spawns by `#A` = spawn, then `#e` = the newest spawn's id | v1 events name v1 genesis events, never a v2 spawn |
 *
 * The first question can list names because only a recognized action can
 * say where an identity is (spec §8.9 rule 5, §8.11.4 rules 1 and 7): an
 * action this client does not recognize never moves anyone, and a game's
 * moves inside a bracket never move the identity in cyberspace. The second
 * cannot: a chain is followed through every one of its events, whatever its
 * action is called (§8.9 rule 1), and a game names its own actions inside a
 * bracket (§8.11.2). Asking a chain by name made every chain stop before the
 * first action outside the list, so a game client playing on the same
 * identity was invisible, and this client's next move forked the chain from
 * an earlier point, which ends it (§8.7.3 rule 4). Asking by the
 * genesis returns every event of the current chain and nothing of any other.
 *
 * Pure helpers first, so the ordering, merging and paging rules can be
 * tested without a socket; the relay calls below are thin.
 */

import type { Filter } from 'nostr-tools/filter'
import { ChainGapIndex, RECOGNIZED_ACTIONS, actionLink, buildChain, chainGap, newestSpawn, parseAction, type ActionEvent, type NostrEvent } from './events'
import { nip19 } from 'nostr-tools'
import { CYBERSPACE_RELAY, SIDE_LANES, signInOwed, authPending, dropRelays, query, queryEach, queryEachSettled, readRelaySet, subscribe, type ReadOptions, type UntilSilent } from './relay'
import { normalizeURL } from 'nostr-tools/utils'
import { PARTIAL_CHAIN_REASON, mergeAnswers, type RelayAnswer, AUTH_STALLED } from './relayOutcome'
import { chainHolders, noteHoldersFrom } from './chainHolders'
import { noteCanonicalAnswers } from './canonicalHeld'
import { isReadFallbackRelay } from '../store/useRelays'
import { frameBudget, yieldTask } from './hopStage'
import { stretchReader } from './chainStretches'

export { PARTIAL_CHAIN_REASON }

/**
 * The actions that say where an identity is, and therefore the only ones the
 * position feeds ask for: every recognized action (events.ts
 * RECOGNIZED_ACTIONS), the bracket actions included, since an enter-virtual
 * says the identity is held where it entered.
 */
export const PLACING_ACTIONS: string[] = [...RECOGNIZED_ACTIONS]

const KIND = 3333

/**
 * The newest placing action per pubkey, newest pubkey first. Each one's
 * `position` is where that action leaves the identity in cyberspace: for an
 * enter-virtual the position it entered from, never a place inside a game.
 */
export function latestByPubkey(events: NostrEvent[]): ActionEvent[] {
  const best = new Map<string, ActionEvent>()
  for (const ev of events) {
    const a = parseAction(ev)
    if (!a) continue
    const cur = best.get(a.pubkey)
    if (!cur || isNewerAction(a, cur)) best.set(a.pubkey, a)
  }
  return [...best.values()].sort(byNewest)
}

/**
 * Whether `a` is a newer action than `cur`: the later created_at, and on the
 * same second the larger id. Actions are regular events, not replaceable
 * ones, so NIP-01's lowest-id rule for replaceable events does not apply;
 * this is only a stable choice of which to show.
 */
export function isNewerAction(a: { createdAt: number; id: string }, cur: { createdAt: number; id: string }): boolean {
  return a.createdAt > cur.createdAt || (a.createdAt === cur.createdAt && a.id > cur.id)
}

/** Newest first, in the same order isNewerAction picks. */
export function byNewest(x: { createdAt: number; id: string }, y: { createdAt: number; id: string }): number {
  return y.createdAt - x.createdAt || (x.id < y.id ? 1 : -1)
}

/** Union by id, order preserved: what was there first stays first. */
export function mergeEvents(existing: NostrEvent[], incoming: NostrEvent[]): NostrEvent[] {
  const seen = new Set(existing.map((e) => e.id))
  const out = existing.slice()
  for (const e of incoming) {
    if (seen.has(e.id)) continue
    seen.add(e.id)
    out.push(e)
  }
  return out
}

/** Every spawn an identity has signed: few, and what says which chain is current (§8.7.3 rule 1). */
export function spawnsFilter(pubkey: string): Filter {
  return { kinds: [KIND], authors: [pubkey], '#A': ['spawn'] }
}

/**
 * Every event of the chain a spawn starts, whatever its actions are called:
 * each one names the spawn in its `e` genesis tag (§8.7.3 rule 2), and a
 * relay indexes `e`. `until` asks for the page older than a page already in
 * hand (inclusive, so nothing at the boundary second is lost).
 */
export function chainFilter(pubkey: string, spawnId: string, until?: number): Filter {
  return { kinds: [KIND], authors: [pubkey], '#e': [spawnId], ...(until !== undefined ? { until } : {}) }
}

/** The id of the spawn the active chain starts from (§8.7.3 rule 1), or null with none. */
export function newestSpawnId(events: NostrEvent[], pubkey?: string): string | null {
  // Valid or not: an invalid newest spawn still names the chain, which is
  // dead from it, and an older spawn's chain is never asked for (Q7). Only
  // the identity's own spawns count.
  return newestSpawn(events, pubkey)?.id ?? null
}

/** How many events of the chain in hand gatherChain reads into its hole index between looks at the frame budget. */
const HAVE_SLICE = 1_000

/** The most extra questions one chain fetch asks to fill holes (chainGap). */
export const MAX_CHAIN_PAGES = 60

/**
 * Past the first answer, a long stretch of your own chain (another device's
 * moves) is paged as a catch-up, not as a head check (owner's tablet,
 * 2026-11-27: 3,760 moves behind, 28 MB, the self-check gave up at its
 * 60-question cap with nothing kept):
 *
 * | | Head check | Catch-up (catchUpAsker) |
 * |---|---|---|
 * | the first question | every read relay, the newest 500 | the canonical relay its newest CATCH_UP_PAGE, every other read relay its head alone (HEAD_LIMIT, and its newest second whole when that holds several moves: wholeNewestSecond); with `headOnly` (a retry, or pages kept already) the canonical relay its head alone too |
 * | pages (`until`) | every read relay | ONE relay: the canonical one (pageSource), or, when it did not answer, one other relay that holds the chain; after a hole it left was filled by another holder, that holder (filledBy) |
 * | a missing event (`ids`) | every read relay | the canonical relay and the relays known to hold the chain that answered the first question (pageRelays): never a hung one, a dead one, or the read-only old relay |
 * | page size | the relay's cap (500) | catchUpPageSize: CATCH_UP_PAGE to start, then fitted to the throughput measured, CATCH_UP_PAGE_MIN to CATCH_UP_PAGE_MAX |
 * | a relay still sending | cut off at the deadline | never cut off while its socket is receiving (relay.ts ReadOptions untilSilent): only silence ends a question |
 * | signatures | as each event lands | in the worker (offThread) |
 * | bound | MAX_CHAIN_PAGES questions | CATCH_UP_MAX_PAGES questions, and one deadline over the whole attempt (`deadline`), past which no new page is asked |
 * | what each page brought | in memory, lost with a hole | handed to `onAnswers` as it lands, so it is kept (lib/ownBacklog.ts) and the next attempt starts from it |
 *
 * Why, on the owner's chain (18,250 moves, 140 MB, 2026-11-29), over a phone
 * link: pages cut at a deadline while the relay kept sending downloaded on,
 * unread, ahead of the next page, whose first-event wait then ran out behind
 * them; every retry asked every relay for its newest 500 again (about 4 MB
 * apiece), and several relays sent whole pages at once. A simulation of it
 * (catchUpTiming.sim.test.ts) never finished a day's stretch at 2 Mbit/s.
 */
export interface ChainPageOptions {
  /** Each relay's checked answer, as it lands, the first question's included. */
  onAnswers?: (answers: RelayAnswer[]) => void
  /**
   * Each relay's checked answer to a page (`until`), before onAnswers: never
   * the first question's, which holds the newest moves. The answer may be
   * changed in place (selfSync.ts compacts the canonical relay's pages).
   */
  onPageAnswers?: (answers: RelayAnswer[]) => void
  /** When this attempt stops asking for more pages (ms since the epoch); a hole left then is a hole. */
  deadline?: number
  maxPages?: number
  /**
   * Called once, when the first answer left a hole and the pages begin: the
   * stretch is longer than one answer. What it returns is waited for (at most
   * PAGING_WAIT_MS) before the first page is asked: the count, queued on the
   * canonical relay's socket ahead of the pages (selfSync.ts startCount).
   */
  onPaging?: () => void | Promise<void>
  /**
   * The first question asks every relay for its head alone (HEAD_LIMIT), the
   * canonical relay too: a retry, or a stretch whose pages are kept already,
   * where the newest page is in hand and asking for it again is the cost
   * that fed the loop above.
   */
  headOnly?: boolean
  /** Read newest first, several pages at once, and say what is in hand as it lands (fetchNewestFirst): SPECTATE. */
  newestFirst?: NewestFirst
}

/** A chain read newest first (fetchNewestFirst). */
export interface NewestFirst {
  /**
   * Called each time more of the chain has landed. `read()` is every event so far, each one's id and signature checked;
   * whether they link up, fork or stop is for the whole chain to say, once the fetch resolves.
   */
  onRead: (read: () => NostrEvent[]) => void
  /** Nobody wants the rest: the questions out are ended, none is asked after, and the fetch rejects. */
  stop?: AbortSignal
}

/** How long a catch-up page has to connect (relay.ts maxWait); once asked, only silence ends it (CHAIN_SILENT). */
export const CHAIN_PAGE_MS = 6000
/**
 * A catch-up page is never cut off while its own moves keep arriving: it ends
 * as no answer after 8 s with no frame at all on the socket, or 15 s with
 * none of its own moves while other traffic flows (a REQ the relay dropped:
 * review of #1008, a minute of that cost too much). It also ends once the
 * relay has sent more than the page asked for (relay.ts UNTIL_SILENT_SLACK),
 * and PAGE_GRACE_MS after the attempt's deadline (ChainPageOptions).
 */
export const CHAIN_SILENT: UntilSilent = { silenceMs: 8_000, stallMs: 15_000 }
/** The first question of a catch-up, and a missing event by id: small answers, the same rule, a shorter stall. */
export const FIRST_SILENT: UntilSilent = { silenceMs: 6_000, stallMs: 10_000 }
/** The longest the first page waits for what onPaging returned (the count queued ahead of it). */
export const PAGING_WAIT_MS = 1_000
/** A question still out at the attempt's deadline is ended this long after it, with what it brought (kept, and checked). */
export const PAGE_GRACE_MS = 10_000
/**
 * How many moves a relay is asked for when only its head is wanted. Not 1:
 * the head and its previous move can share a second (nextCreatedAt allows
 * it), and a relay orders within a second as it likes, so one slot could
 * hold the previous move, and a catch-up end "whole" one short of the head
 * (review of #1008). When the newest second of an answer holds several
 * moves, that whole second is asked for as well (firstQuestion), and the
 * head is always the chain's links' head, never the newest by order.
 */
export const HEAD_LIMIT = 10
/** The most pages one catch-up attempt asks; the deadline usually ends one first. */
export const CATCH_UP_MAX_PAGES = 400

/** A catch-up page's size to start with: about 1.2 MB of the owner's moves (8 KB each). */
export const CATCH_UP_PAGE = 150
export const CATCH_UP_PAGE_MIN = 100
export const CATCH_UP_PAGE_MAX = 400
/** What a page is sized to take on the link measured, so a slow link gets small pages and a fast one fewer round trips. */
export const CATCH_UP_PAGE_TARGET_MS = 3_000
/** A page that took less than this says nothing of the link (a relay on this machine, a test). */
const PAGE_MEASURE_FROM_MS = 250

/** The page size now: fitted after each page to the moves per second it came at (catchUpPageSize). */
let pageSize = CATCH_UP_PAGE

/** The size of the next catch-up page. */
export function catchUpPageSize(): number {
  return pageSize
}

/** A page of `n` events took `ms`: the next is sized to take about CATCH_UP_PAGE_TARGET_MS at that rate. A full page only, or a short one: a page cut short by the end of the chain says little. */
export function notePageTime(n: number, ms: number, asked: number): void {
  if (ms < PAGE_MEASURE_FROM_MS || n < Math.min(asked, CATCH_UP_PAGE_MIN)) return
  const fitted = Math.round((n / ms) * CATCH_UP_PAGE_TARGET_MS)
  pageSize = Math.max(CATCH_UP_PAGE_MIN, Math.min(CATCH_UP_PAGE_MAX, fitted))
}

/** For tests: back to the starting size. */
export function resetPageSize(): void {
  pageSize = CATCH_UP_PAGE
}

/**
 * The relays a catch-up pages from after the first question: the canonical
 * relay and every relay known to hold this chain (chainHolders), or that
 * sent some of it just now, among those that answered the first question
 * (`first`). Never the read-only old relay. The canonical relay alone when
 * none is left.
 */
export function pageRelays(pubkey: string, first: RelayAnswer[] | undefined): string[] {
  const canonical = normalizeURL(CYBERSPACE_RELAY)
  const want = new Set<string>([canonical, ...[...chainHolders(pubkey)].map((u) => normalizeURL(u))])
  if (first) for (const a of first) if (a.events.length > 0) want.add(normalizeURL(a.url))
  let out = [...want].filter((u) => !isReadFallbackRelay(u))
  if (first) {
    const answered = new Set(first.filter((a) => a.outcome === 'answered').map((a) => normalizeURL(a.url)))
    out = out.filter((u) => answered.has(u))
  }
  return out.length > 0 ? out : [canonical]
}

/**
 * The one relay a catch-up asks its pages of: the canonical relay, unless it
 * did not answer the first question (`first`), and then one other relay
 * that did and sent some of this chain (never the read-only old relay).
 * Several relays sending the same pages at once over a phone link only
 * divided it; a hole the canonical relay leaves is asked by id of every
 * holder instead (pageRelays).
 */
export function pageSource(pubkey: string, first: RelayAnswer[] | undefined): string {
  const canonical = normalizeURL(CYBERSPACE_RELAY)
  if (!first || first.some((a) => normalizeURL(a.url) === canonical && a.outcome === 'answered')) return canonical
  const holders = pageRelays(pubkey, first).filter((u) => u !== canonical)
  const sent = holders.find((u) => first.some((a) => normalizeURL(a.url) === u && a.events.length > 0))
  return sent ?? holders[0] ?? canonical
}


/**
 * A chain fetch that could not fill a hole: some event of the chain is on no
 * relay asked, or finding it took more than MAX_CHAIN_PAGES questions. A
 * chain with a hole resolves to its stretch before the hole, which is a
 * wrong head, so the caller is told so rather than handed that head.
 */
export class ChainGapError extends Error {
  constructor(readonly events: NostrEvent[]) {
    super(PARTIAL_CHAIN_REASON)
  }
}

/**
 * One relay's answers to two questions, as one answer: the events of both,
 * and an outcome that is only `answered` when both were answered. A relay
 * that answered the spawns but not the chain has not said what the chain is.
 */
export function combineAnswers(first: RelayAnswer[], second: RelayAnswer[]): RelayAnswer[] {
  const byUrl = new Map(second.map((a) => [a.url, a]))
  const out = first.map((a): RelayAnswer => {
    const b = byUrl.get(a.url)
    byUrl.delete(a.url)
    if (!b) return a
    const events = mergeEvents(a.events, b.events)
    if (a.outcome !== 'answered') return { ...a, events }
    return { ...b, events }
  })
  return [...out, ...byUrl.values()]
}

/** Every answered relay marked as not having said what the chain is (PARTIAL_CHAIN_REASON). */
export function markPartial(answers: RelayAnswer[]): RelayAnswer[] {
  return answers.map((a): RelayAnswer => (a.outcome === 'answered' ? { url: a.url, outcome: 'unreachable', reason: PARTIAL_CHAIN_REASON, events: a.events } : a))
}

/**
 * The fetch every chain read shares, over any way of asking: the spawns,
 * then the newest spawn's chain by genesis, then, while the chain has a hole
 * (events.ts chainGap), the page ending at the hole nearest the head, or the
 * missing event by id when that page brought nothing new (one second holding
 * more events than a relay returns at once). With the genesis already known
 * (your own chain, a chain being followed) the chain and the spawns are asked
 * at once, and the chain is asked again only if a newer spawn turned up.
 * `have` is what the caller already holds, which fills holes without asking:
 * your own chain's events, so a look before a commit asks only for what is
 * newer. It never decides which chain is asked for: that is the relays'
 * newest spawn alone. Resolves to what was gathered and whether a hole is
 * left.
 */
async function gatherChain<T>(
  askAny: (f: Filter) => Promise<T>,
  eventsOf: (t: T) => NostrEvent[],
  combine: (a: T, b: T) => T,
  pubkey: string,
  knownSpawnId: string | undefined,
  have: NostrEvent[],
  byAuthor: (t: T, pubkey: string) => T,
  since?: number,
  askBoth?: (fs: Filter[]) => Promise<T>,
  paging?: { ask: (f: Filter) => Promise<T>; deadline?: number; maxPages?: number; onPaging?: () => void | Promise<void> },
): Promise<{ got: T; whole: boolean }> {
  // Whatever a relay sends back, only the identity's own events are kept:
  // the filter asks for that author, but a relay that ignores it must not be
  // able to put another key's events, a newer spawn above all, into this
  // chain (review of #227).
  const ask = async (f: Filter): Promise<T> => byAuthor(await askAny(f), pubkey)
  let got: T
  let spawnId: string | null
  if (knownSpawnId) {
    // With the chain mostly in hand (`have`), only what is newer is asked
    // for; a hole left below it is filled by the loop further down.
    const chainAsk = since !== undefined ? { ...chainFilter(pubkey, knownSpawnId), since } : chainFilter(pubkey, knownSpawnId)
    // `askBoth`: the two in one REQ to each relay, which answers both or
    // neither (a head confirmation, before every signature: half the REQs
    // to every relay at every step of a walk, owner's diag of 2026-11-21).
    if (askBoth) {
      got = byAuthor(await askBoth([spawnsFilter(pubkey), chainAsk]), pubkey)
      // A relay may cap the whole REQ rather than each filter (the canonical
      // relay's nostrdb keeps the newest 500 of the union), and the spawns are
      // the oldest, so they are what a long run of new moves pushes out. Moves
      // back with no spawn among them: the spawns are asked on their own, as
      // before, so the newest spawn is known and the hole below the moves is
      // filled. Nothing back at all asks nothing more, so a relay that is down
      // costs no second wait.
      const back = eventsOf(got)
      if (back.length > 0 && newestSpawnId(back, pubkey) === null) got = combine(got, await ask(spawnsFilter(pubkey)))
    } else {
      const [spawns, chain] = await Promise.all([ask(spawnsFilter(pubkey)), ask(chainAsk)])
      got = combine(spawns, chain)
    }
    // The relays' newest spawn, from what the relays hold and nothing else.
    // A chain held on this device has a newer spawn than any on the relays
    // (it was signed before they could answer), and choosing from it here
    // would never ask for the relay chain at all: the held-chain prompt
    // would show that chain as a bare spawn and offer to replace it.
    spawnId = newestSpawnId(eventsOf(got), pubkey)
    if (spawnId && spawnId !== knownSpawnId) got = combine(got, await ask(chainFilter(pubkey, spawnId)))
  } else {
    got = await ask(spawnsFilter(pubkey))
    spawnId = newestSpawnId(eventsOf(got), pubkey)
    if (!spawnId) return { got, whole: true }
    got = combine(got, await ask(chainFilter(pubkey, spawnId)))
  }
  if (!spawnId) return { got, whole: true }
  const genesis = spawnId
  // `have` read once (ChainGapIndex), a slice at a time with a frame drawn
  // between (lib/hopStage.ts frameBudget), not whole after every answer inside
  // the relay frame that brought it.
  const index = new ChainGapIndex(genesis)
  const pause = frameBudget(8, () => yieldTask('chainGap'))
  for (let i = 0; i < have.length; i += HAVE_SLICE) {
    await pause()
    index.add(have.slice(i, i + HAVE_SLICE))
  }
  const hole = (): ReturnType<typeof chainGap> => index.gap(eventsOf(got))
  // The pages after the first answer: a catch-up's own way of asking when given (ChainPageOptions).
  const page = paging ? async (f: Filter): Promise<T> => byAuthor(await paging.ask(f), pubkey) : ask
  const maxPages = paging?.maxPages ?? MAX_CHAIN_PAGES
  // The `until` of the page asked last: the same page again would bring the same answer, so the missing event is asked by id at once.
  let lastUntil: number | undefined
  for (let asked = 0; asked < maxPages; asked++) {
    const gap = hole()
    if (!gap) return { got, whole: true }
    if (paging?.deadline !== undefined && Date.now() >= paging.deadline) break
    if (asked === 0) await within(paging?.onPaging?.(), PAGING_WAIT_MS)
    const before = eventsOf(got).length
    if (gap.until !== lastUntil) {
      lastUntil = gap.until
      got = combine(got, await page(chainFilter(pubkey, genesis, gap.until)))
      if (eventsOf(got).length > before) continue
    }
    asked++
    got = combine(got, await page({ kinds: [KIND], authors: [pubkey], ids: [gap.missingId] }))
    if (eventsOf(got).length === before) break
  }
  return { got, whole: hole() === null }
}

/** A chain is read from every configured relay, even one that hung: it may hold a newer move (relay.ts skipHung). */
// Each relay's answer its own (perRelay): the self-check decides which relays hold the chain from them.
const CHAIN_READ = { evenHung: true, perRelay: true }

/**
 * Everything the relays have for one pubkey's current chain, raw: every
 * spawn it has signed, and every event of the chain the newest one starts.
 * `knownSpawnId` saves a round trip when the caller already holds a chain,
 * and `have` (its events) lets it ask only for what it does not hold; with
 * `since` as well, the chain is asked only for events from that second on,
 * and anything missing below them is filled from `have` or asked for by the
 * hole loop. Only events `pubkey` signed are returned.
 * Rejects with ChainGapError when a hole could not be filled.
 */
export async function fetchChainEvents(pubkey: string, knownSpawnId?: string, have: NostrEvent[] = [], since?: number, opts: ChainPageOptions = {}): Promise<NostrEvent[]> {
  if (opts.newestFirst) return fetchNewestFirst(pubkey, opts.newestFirst)
  // Only your own catch-up (it gives a deadline) asks as a catch-up
  // (catchUpAsker); every other read of a chain (a neighbor's, a spectated
  // one, a tracked one, compareUnpublished) asks plain pages, link-sized
  // (plainPageAsk), from the relays that hold it, up to PLAIN_MAX_PAGES.
  if (opts.deadline !== undefined) {
    const ask = catchUpAsker(pubkey, { ...opts, maxPages: opts.maxPages ?? CATCH_UP_MAX_PAGES })
    const { got, whole } = await gatherChain(async (f) => mergeAnswers(await ask(f, CHAIN_CHECK_MS, CHAIN_READ)), (e) => e, mergeEvents, pubkey, knownSpawnId, have, ownEvents, since,
      undefined, { ask: async (f) => mergeAnswers(await ask(f, CHAIN_PAGE_MS, CHAIN_READ)), deadline: opts.deadline, maxPages: opts.maxPages ?? CATCH_UP_MAX_PAGES })
    if (!whole) throw new ChainGapError(got)
    return got
  }
  // Link-sized pages (plainPageAsk), and pages enough that a chain as long as the relay's cap allowed before still fits.
  // The pages ask only the relays that sent some of this chain (review of #1291): more, smaller pages must not each
  // wait for a relay that holds none of it, or one that hung (CHAIN_READ asks even those).
  const holders = new Set<string>()
  const read = (only?: string[]) => (f: Filter): Promise<NostrEvent[]> => query(f, {
    ...CHAIN_READ, offThread: true, ...(only ? { only } : {}),
    onAnswers: (answers) => { for (const a of answers) if (a.events.length > 0) holders.add(a.url); opts.onAnswers?.(answers) },
  })
  const ask = plainPageAsk(read())
  const pageAsk = plainPageAsk((f) => read(holders.size > 0 ? [...holders] : undefined)(f))
  const { got, whole } = await gatherChain(ask, (e) => e, mergeEvents, pubkey, knownSpawnId, have, ownEvents, since,
    undefined, { ask: pageAsk, maxPages: PLAIN_MAX_PAGES })
  if (!whole) throw new ChainGapError(got)
  return got
}

/** The canonical relay's first page in within this: the link carries SIDE_LANES at once. */
const FAST_FIRST_MS = 2_000
/** A page still sending is not cut off (relay.ts `stream`): several share the link. */
const STRETCH_STREAM = { quietMs: 8_000, capMs: 60_000 }
/** How far before the newest move in hand the last look starts (neighborChains.ts SINCE_MARGIN_S, for the same reason). */
const LAST_LOOK_MARGIN_S = 10 * 60

/**
 * A whole chain nobody here holds yet, newest first (SPECTATE; owner, 2026-12-19: a chain of 8,347 actions took about
 * 45 s before any of its history showed). Two steps:
 *
 * 1. Every read relay is asked on its own, at once: its spawns, then its copy of the newest spawn's chain, all of it
 *    (chainStretches.ts). No relay waits for another, so the canonical one's newest moves are in hand in about a
 *    second, whatever a dead relay does. It is asked on up to SIDE_LANES sockets of their own, fewer on a slow link;
 *    any other relay a page at a time, as before. A newer spawn heard from any of them starts them all on its chain.
 * 2. The read every other chain gets (gatherChain), with all of that as what is already in hand: the relays that
 *    answered are asked for their spawns and newest moves once more, and every hole the links show is asked for.
 *
 * So what it resolves to is held to the same rules as before, by the same code: a hole nobody could fill rejects with
 * ChainGapError. A fork shows no hole, so one that a single relay holds is only found by reading that relay's copy to its
 * start: a relay that sent some of this chain and then stopped answering is asked again for what it left, and if it
 * still does not answer the chain is not known whole, which rejects the same way (PARTIAL_CHAIN_REASON).
 */
async function fetchNewestFirst(pubkey: string, { onRead, stop }: NewestFirst): Promise<NostrEvent[]> {
  const canonical = normalizeURL(CYBERSPACE_RELAY)
  const relays = [...new Set(readRelaySet().map((u) => normalizeURL(u)))]
  const got = new Map<string, NostrEvent>()
  const answered = new Set<string>()
  const holders = new Set<string>()
  let genesis: NostrEvent | null = null
  /** The spawn each relay's chain was read for last. */
  const readFor = new Map<string, string>()
  /** The relays holding some of the chain of the spawn they were last read for that did not send all of it. */
  const cutShort = new Set<string>()
  /** The newest spawn each relay named. */
  const holdsSpawn = new Map<string, string>()
  const stopped = (): boolean => stop?.aborted === true
  const say = (): void => onRead(() => [...got.values()])
  const read = { ...CHAIN_READ, offThread: true, stream: STRETCH_STREAM, ...(stop ? { stop } : {}) }

  const ask = async (url: string, f: Filter, lane?: number): Promise<RelayAnswer> => {
    const [a] = await queryEach(f, undefined, { ...read, only: [url], ...(lane !== undefined ? { lane } : {}) })
    const own: RelayAnswer = a ? { ...a, events: ownEvents(a.events, pubkey) } : { url, outcome: 'unreachable', reason: 'not asked', events: [] }
    if (own.outcome === 'answered') answered.add(url)
    if (own.events.length > 0) holders.add(url)
    return own
  }
  const take = (events: NostrEvent[]): void => {
    for (const e of events) if (!got.has(e.id)) got.set(e.id, e)
  }
  const copyOf = async (url: string): Promise<void> => {
    const spawn = genesis
    if (!spawn) return
    readFor.set(url, spawn.id)
    cutShort.delete(url)
    // On side sockets where the relay's reads are open to anyone: the first page on the app's own, which is open already,
    // and everything on it once a side socket failed, so one read never opens more than SIDE_LANES connections.
    let wide = url === canonical
    let first = true
    let sent = holdsSpawn.get(url) === spawn.id
    const reader = stretchReader({
      ask: async (f, lane) => {
        const side = wide && !first ? lane : undefined
        first = false
        const a = await ask(url, f, side)
        if (side !== undefined && a.outcome !== 'answered') wide = false
        if (a.events.length > 0) sent = true
        return a
      },
      base: chainFilter(pubkey, spawn.id),
      spawnAt: spawn.created_at,
      isFirst: (e) => actionLink(e)?.previousId === spawn.id,
      page: Math.min(catchUpPageSize(), CATCH_UP_PAGE),
      lanes: (ms) => (wide && ms !== null && ms <= FAST_FIRST_MS ? SIDE_LANES : 1),
      maxPages: PLAIN_MAX_PAGES,
      stopped: () => stopped() || genesis?.id !== spawn.id,
      onEvents: (events) => { take(events); if (!stopped() && genesis?.id === spawn.id) say() },
    })
    const wanted = (): boolean => !stopped() && genesis?.id === spawn.id
    let whole = await reader.read()
    // It has some of this chain: on from where it stopped, once more.
    if (!whole && sent && wanted()) whole = await reader.read()
    if (!whole && sent && wanted()) cutShort.add(url)
  }

  await Promise.all(relays.map(async (url) => {
    const spawns = await ask(url, spawnsFilter(pubkey))
    take(spawns.events)
    const named = newestSpawn(spawns.events, pubkey)
    if (named) holdsSpawn.set(url, named.id)
    const before = genesis
    genesis = newestSpawn([...(genesis ? [genesis] : []), ...spawns.events], pubkey)
    // Another chain than the one being shown: said now, for it may have no move to say it with.
    if (before && genesis && genesis.id !== before.id && !stopped()) say()
    do await copyOf(url)
    while (genesis && readFor.get(url) !== genesis.id && !stopped())
  }))
  // Read in full for a spawn that turned out not to be the newest, or not at all, since no relay had named one yet.
  for (;;) {
    const now = genesis as NostrEvent | null
    const stale = now && !stopped() ? relays.filter((u) => readFor.get(u) !== now.id) : []
    if (stale.length === 0) break
    await Promise.all(stale.map((u) => copyOf(u)))
  }
  if (stopped()) throw new Error('no longer wanted')
  const spawn = genesis as NostrEvent | null
  if (!spawn) return [...got.values()]

  // The last look, with everything read as what is in hand: as strict as any other chain read, being the same one.
  const have = [...got.values()]
  const latest = Math.floor(Date.now() / 1000) + LAST_LOOK_MARGIN_S
  let newest = spawn.created_at
  for (const e of have) if (e.created_at > newest && e.created_at <= latest) newest = e.created_at
  const only = (urls: Set<string>): { only?: string[] } => (urls.size > 0 ? { only: [...urls] } : {})
  const plain = (of: Set<string>) => plainPageAsk((f) => query(f, { ...CHAIN_READ, offThread: true, ...(stop ? { stop } : {}), ...only(of) }))
  const { got: rest } = await gatherChain(plain(answered), (e) => e, mergeEvents, pubkey, spawn.id, have, ownEvents, newest - LAST_LOOK_MARGIN_S,
    undefined, { ask: plain(holders), maxPages: PLAIN_MAX_PAGES })
  if (stopped()) throw new Error('no longer wanted')
  const all = mergeEvents(have, rest)
  const chainSpawn = newestSpawnId(all, pubkey)
  if (chainSpawn && (cutShort.size > 0 || chainGap(all, chainSpawn))) throw new ChainGapError(all)
  return all
}

/**
 * The most pages a plain chain read asks (fetchChainEvents with no deadline): MAX_CHAIN_PAGES pages of the relay's
 * cap (500) before, so the same reach at the smallest link-sized page (CATCH_UP_PAGE_MIN).
 */
export const PLAIN_MAX_PAGES = Math.ceil((MAX_CHAIN_PAGES * 500) / CATCH_UP_PAGE_MIN)

/**
 * A plain chain read (another player's chain: a neighbor's, a spectated or tracked one; and the comparison of your
 * own chain with one unpublished, selfSync.ts compareUnpublished) in link-sized pages (owner's relay trouble, 2026-12-09). It asked with no limit, so every relay sent
 * its cap, 500 moves (about 4 MB), and the relay answers one socket in order: a move's OK, the move check and
 * comments waited behind the whole page, timed out, and read as a dead socket. Now each question asks for
 * catchUpPageSize moves (your own catch-up's page, fitted to the link it measured; 150 at most), so what is urgent
 * waits behind one small page. A chain is whole by its links (events.ts chainGap), not by a page's size: the hole
 * loop asks the next, older page, so a smaller page only means more of them. A read of missing events by id is left
 * as it was.
 */
export function plainPageAsk<T>(ask: (f: Filter) => Promise<T>): (f: Filter) => Promise<T> {
  // At most CATCH_UP_PAGE: the size is fitted to your own catch-up's pages from the canonical relay alone, and a plain
  // read asks every relay holding the chain at once over the same link (review of #1291).
  return (f) => ask(f.ids ? f : { ...f, limit: Math.min(catchUpPageSize(), CATCH_UP_PAGE) })
}

/** `p` (when there is one), or PAGING_WAIT_MS, whichever ends first. Never rejects. */
async function within(p: void | Promise<void>, ms: number): Promise<void> {
  if (!p) return
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([p.catch(() => {}), new Promise<void>((r) => { timer = setTimeout(r, ms) })])
  clearTimeout(timer)
}

/**
 * The first question of a catch-up: the spawns from every read relay as
 * ever, and the chain from the canonical relay as its newest page
 * (catchUpPageSize, or its head alone with `headOnly`) and from every other
 * read relay as its head alone. Each relay's head still says whether it
 * holds something newer, and what the canonical relay lacks is asked by id
 * (pageRelays); none of them sends a whole page over the phone's link.
 */
async function firstQuestion(f: Filter, maxWait: number, read: ReadOptions, headOnly: boolean): Promise<RelayAnswer[]> {
  if (f['#e'] === undefined) return queryEach(f, maxWait, read)
  const canonical = normalizeURL(CYBERSPACE_RELAY)
  const relays = [...new Set((read.only ?? readRelaySet()).map((u) => normalizeURL(u)))]
  const others = relays.filter((u) => u !== canonical)
  const asks: Array<Promise<RelayAnswer[]>> = []
  const canonicalLimit = headOnly ? HEAD_LIMIT : catchUpPageSize()
  if (relays.includes(canonical)) asks.push(queryEach({ ...f, limit: canonicalLimit }, maxWait, { ...read, only: [canonical] }))
  if (others.length > 0) asks.push(queryEach({ ...f, limit: HEAD_LIMIT }, maxWait, { ...read, only: others }))
  const answers = (await Promise.all(asks)).flat()
  return wholeNewestSecond(f, answers, (url) => (url === canonical ? canonicalLimit : HEAD_LIMIT), maxWait, read)
}

/**
 * The newest second of each relay's answer, asked for whole where the answer
 * may not hold all of it: a head ask (HEAD_LIMIT) whose newest second has
 * several moves, or any answer that is all one second and as long as it was
 * asked to be. Merged into that relay's answer, so the head the chain's links
 * give is the true one (HEAD_LIMIT). One question per second in question.
 */
export async function wholeNewestSecond(f: Filter, answers: RelayAnswer[], limitOf: (url: string) => number, maxWait: number, read: ReadOptions): Promise<RelayAnswer[]> {
  const bySecond = new Map<number, string[]>()
  for (const a of answers) {
    if (a.events.length === 0) continue
    let newest = -Infinity
    for (const e of a.events) if (e.created_at > newest) newest = e.created_at
    const atNewest = a.events.filter((e) => e.created_at === newest).length
    const limit = limitOf(normalizeURL(a.url))
    const unsure = limit <= HEAD_LIMIT ? atNewest >= 2 : atNewest === a.events.length && a.events.length >= limit
    if (!unsure) continue
    bySecond.set(newest, [...(bySecond.get(newest) ?? []), normalizeURL(a.url)])
  }
  if (bySecond.size === 0) return answers
  const { limit: _limit, ...rest } = f
  const more = (await Promise.all([...bySecond].map(([second, urls]) => queryEach({ ...rest, since: second, until: second }, maxWait, { ...read, only: urls })))).flat()
  return combineAnswers(answers, more)
}

/**
 * Your own chain's questions, as a catch-up asks them (ChainPageOptions, the
 * table above). The first question (no `until`, no `ids`) as firstQuestion
 * says; a page (`until`) of pageSource alone, catchUpPageSize events, its
 * time noted to size the next (notePageTime); a missing event (`ids`) of
 * every relay that holds the chain and answered (pageRelays). Every question
 * is given as long as its relay's socket is receiving (FIRST_SILENT,
 * CHAIN_SILENT), and checked in the worker; past the attempt's deadline no
 * new page is asked, and the hole left is a hole. Every answer goes to
 * `onAnswers` as it lands.
 */
function catchUpAsker(pubkey: string, opts: ChainPageOptions): (f: Filter, maxWait: number, read: ReadOptions) => Promise<RelayAnswer[]> {
  let first: RelayAnswer[] | undefined
  let paging = false
  // A holder that filled a hole the page source left: the rest of the attempt's pages come from it (filledBy).
  let source: string | undefined
  // Every question still out PAGE_GRACE_MS after the attempt's deadline is ended there (relay.ts UntilSilent endAt).
  const endAt = opts.deadline === undefined ? undefined : opts.deadline + PAGE_GRACE_MS
  const silent = (u: UntilSilent): UntilSilent => (endAt === undefined ? u : { ...u, endAt })
  return async (f, maxWait, read) => {
    if (f.until === undefined && !f.ids) {
      const answers = await firstQuestion(f, maxWait, { ...read, offThread: true, untilSilent: silent(FIRST_SILENT), onAnswers: opts.onAnswers }, !!opts.headOnly)
      first = first ? combineAnswers(first, answers) : answers
      return answers
    }
    if (opts.deadline !== undefined && Date.now() >= opts.deadline) return []
    if (!paging) { paging = true; await within(opts.onPaging?.(), PAGING_WAIT_MS) }
    const read2: ReadOptions = { perRelay: true, offThread: true, onAnswers: (answers) => { opts.onPageAnswers?.(answers); opts.onAnswers?.(answers) } }
    const from = source ?? pageSource(pubkey, first)
    if (f.ids) {
      const answers = await queryEach(f, CHAIN_PAGE_MS, { ...read2, untilSilent: silent(FIRST_SILENT), only: pageRelays(pubkey, first) })
      source = filledBy(answers, from) ?? source
      return answers
    }
    const size = catchUpPageSize()
    const started = Date.now()
    const answers = await queryEach({ ...f, limit: size }, CHAIN_PAGE_MS, { ...read2, untilSilent: silent(CHAIN_SILENT), only: [from] })
    const a = answers[0]
    if (a?.outcome === 'answered') notePageTime(a.events.length, Date.now() - started, size)
    return answers
  }
}

/**
 * The relay that sent a missing move the page source `from` did not: it holds
 * what the page source lacks, so it is asked the attempt's next pages (a
 * page source that lost a stretch would otherwise cost two round trips a
 * move). Undefined when the page source sent it too, or nobody did.
 */
export function filledBy(answers: RelayAnswer[], from: string): string | undefined {
  const own = answers.find((a) => normalizeURL(a.url) === from)
  if (own && own.events.length > 0) return undefined
  const other = answers.find((a) => normalizeURL(a.url) !== from && a.events.length > 0 && !isReadFallbackRelay(a.url))
  return other ? normalizeURL(other.url) : undefined
}

/** How long the own-chain check waits for each relay's real answer, per question. */
export const CHAIN_CHECK_MS = 6000
/** How long a relay may take to challenge, before an empty answer is believed. */
const LATE_CHALLENGE_MS = 1000

/**
 * The same question, with each relay's answer kept: answered, refused or
 * unreachable (relayOutcome.ts), and every answer marked unreachable when the
 * chain came back with a hole (markPartial). The self-check decides from these whether
 * this identity has a chain, has none, or cannot be told (chainHold.ts).
 */
export async function askChainEvents(pubkey: string, knownSpawnId?: string, have: NostrEvent[] = [], opts: ChainPageOptions = {}): Promise<RelayAnswer[]> {
  // Every question below asked as a catch-up asks it (catchUpAsker), under the
  // name of the read it stands in for.
  const queryEach = catchUpAsker(pubkey, opts)
  // With a deadline (the self-check's catch-up), the pages are bounded by it
  // and CATCH_UP_MAX_PAGES, as fetchChainEvents bounds them, not by the 60
  // questions of an ordinary read: a fresh device taking in a 20,000-move chain
  // in pages of 150 to 400 ran out of questions short of the spawn, the check
  // said "only part of this chain", and with no stretch kept for a fresh
  // device nothing asked again (2026-11-30, measured: 61 pages, 28 of them 150).
  const paging = opts.deadline === undefined ? undefined : { ask: (f: Filter) => queryEach(f, CHAIN_PAGE_MS, CHAIN_READ), deadline: opts.deadline, maxPages: opts.maxPages ?? CATCH_UP_MAX_PAGES }
  const read = (): ReturnType<typeof gatherChain<RelayAnswer[]>> => gatherChain((f) => queryEach(f, CHAIN_CHECK_MS, CHAIN_READ), mergeAnswers, combineAnswers, pubkey, knownSpawnId, have,
    (answers, author) => answers.map((a) => ({ ...a, events: ownEvents(a.events, author) })), undefined, undefined, paging)
  let { got, whole } = await read()
  // "No chain" signs a spawn, so an empty answer from a canonical relay that gates reads, and is not signed in, looks once more: one that challenges late has challenged by now.
  if (mergeAnswers(got).length === 0 && !got.some((a) => a.outcome === 'refused' && a.reason === AUTH_STALLED) && signInOwed(CYBERSPACE_RELAY)) {
    await new Promise((r) => setTimeout(r, LATE_CHALLENGE_MS))
    ;({ got, whole } = await read())
  }
  // Every relay that sent back one of the chain's events holds it, and a
  // move's confirmation waits for it from now on (chainHolders.ts).
  noteHoldersFrom(pubkey, got)
  noteCanonicalAnswers(got)
  // A hole left in the chain is not an answer to "what is this chain": the
  // self-check reads it as unknown, so a first move holds rather than
  // continuing from a head that is not the head (chainHold.ts).
  return whole ? got : markPartial(got)
}

/** How long confirming a head waits for the relays, per question. */
export const HEAD_CONFIRM_MS = 2500

/**
 * Your own chain from the canonical relay and every configured relay, asked
 * together (arkinox's ruling of 2026-10-08, option B), or null when none of
 * them truly answered. Every event any relay sent comes back, so a newer
 * move any of them holds is folded in by the caller and refuses the move it
 * was confirming. A relay that answered (EOSE) with nothing newer is what
 * makes the silence mean "nothing newer":
 *
 * | Canonical relay | Other configured relays | Result |
 * |---|---|---|
 * | answered | every chain-holding relay answered, or HEAD_CONFIRM_MS passed since the requests went out | the events (pass, unless they move the head) |
 * | no answer by the deadline | at least one answered holding `anchorId`, not the read-only former canonical relay | the events (degraded pass) |
 * | no answer | none answered holding `anchorId`, none sent a newer move | null (refuse) |
 * | any | one sent a newer move | the events, which the caller adopts and refuses on |
 *
 * A relay other than the canonical one counts toward a degraded pass only
 * when its answer holds `anchorId`, the event `since` was taken from, which
 * every relay that really holds this chain returns (verification of #236,
 * finding 1). A write-only relay, one that answers a reader it has not
 * authenticated with nothing, or one that never stored this chain answers
 * EOSE with nothing; counting that as "nothing newer" passed moves on an
 * answer that could never have seen one. With no anchor (nothing of the
 * chain is on the relays yet) any answer counts, as before.
 *
 * Once the canonical relay has answered, every relay that holds this
 * identity's chain (chainHolders.ts: it took one of its events, or sent one
 * back, now or in an earlier session) is waited for until it answers or
 * HEAD_CONFIRM_MS (2.5 s) has passed since the question's requests went
 * out, and no other relay is (arkinox's ruling of 2026-10-08 on the
 * slow-relay grace). A relay of the player's that holds the chain is where
 * another device of theirs publishes, so its newer move is found whenever
 * its round trip fits in those 2.5 s; one that never held the chain is
 * still asked, and a newer move it sends in time still counts, but it never
 * slows a move. A chain-holding relay still silent after 2.5 s does not
 * stop the pass, since the canonical relay answered: a dead one costs a
 * move at most that. With the canonical
 * relay silent, every relay is waited for on its own timers, as before. The
 * relays whose answers held the chain's events are noted as holding it,
 * those that answered after the confirmation settled too, so a relay this
 * device had not yet seen holding the chain is waited for from the next
 * move on. A chain the relays return with a hole is no answer.
 *
 * `since` asks the chain only for events from that second on (inclusive):
 * the caller passes the created_at of the newest event the relays already
 * hold, so a long chain on a slow link is not downloaded again for every
 * move; anything older is in `have`, and a hole is still asked for. An event
 * names an earlier one as previous and is signed after it, so another
 * device's move from that point on carries a created_at at or after it.
 * `reconnect` drops these relays' sockets first, so a socket gone silent, or
 * one whose auth a signer refused, is replaced rather than asked again
 * (relay.ts dropRelays, as publishing does). A socket whose AUTH is still
 * waiting on the signer is kept: dropping it threw the AUTH away and asked
 * the signer a second time, and the second try rides on the first AUTH
 * instead (verification of #236, finding 4).
 * `counted` takes only an answer that counts: never a newer move alone, from a
 * relay whose silence about other moves says nothing.
 */
export async function confirmChainEvents(
  pubkey: string,
  knownSpawnId: string | undefined,
  have: NostrEvent[],
  opts: { since?: number; anchorId?: string; reconnect?: boolean; maxWait?: number; counted?: boolean } = {},
): Promise<NostrEvent[] | null> {
  const canonical = normalizeURL(CYBERSPACE_RELAY)
  const relays = [...new Set([canonical, ...readRelaySet().map((r) => normalizeURL(r))])]
  const holders = chainHolders(pubkey)
  const waitFor = relays.filter((url) => holders.has(url))
  const maxWait = opts.maxWait ?? HEAD_CONFIRM_MS
  // A socket busy behind a long answer through the last attempt is kept (relay.ts dropRelays): dropped, every read on it began again.
  if (opts.reconnect) dropRelays(relays.filter((url) => !authPending(url)), { unlessBusySince: Date.now() - maxWait })
  // One deadline over the whole attempt, armed when the first REQ is
  // actually written rather than when this was called: a main thread busy
  // for seconds in between (a long chain just loaded) used to spend it all
  // before anything had been asked (verification of #236, finding 6). If
  // nothing can be sent at all, a longer backstop still ends the wait. When
  // it passes, every question still out settles with the answers it has.
  const deadline = new AbortController()
  let timer: ReturnType<typeof setTimeout> = setTimeout(() => deadline.abort(), maxWait * 4)
  let armed = false
  const sent = (): void => {
    if (armed) return
    armed = true
    clearTimeout(timer)
    timer = setTimeout(() => deadline.abort(), maxWait * 2 + 100)
  }
  const ask = async (): Promise<NostrEvent[] | null> => {
    const settledAsk = (f: Filter | Filter[]): Promise<RelayAnswer[]> => queryEachSettled(relays, f, maxWait, canonical, waitFor, { onSent: sent, stop: deadline.signal, onLate: (a) => noteHoldersFrom(pubkey, [a]) })
    const { got, whole } = await gatherChain(settledAsk, mergeAnswers, combineAnswers, pubkey, knownSpawnId, have,
      (answers, author) => answers.map((a) => ({ ...a, events: ownEvents(a.events, author) })), opts.since, settledAsk)
    noteHoldersFrom(pubkey, got)
    noteCanonicalAnswers(got)
    if (!whole) return null
    const merged = mergeAnswers(got)
    if (got.some((a) => a.url === canonical && a.outcome === 'answered')) return merged
    const holdsChain = (a: RelayAnswer): boolean => opts.anchorId === undefined || a.events.some((e) => e.id === opts.anchorId)
    // Never the read-only former canonical relay: no move of this version
    // reaches it, so holding an older anchor says nothing of what came since.
    if (got.some((a) => a.url !== canonical && !isReadFallbackRelay(a.url) && a.outcome === 'answered' && holdsChain(a))) return merged
    // No answer counts, but a newer move any relay sent still refuses the
    // move: handed back, the caller adopts it and the head moves.
    return !opts.counted && extendsChain(merged, have) ? merged : null
  }
  try {
    return await ask().catch(() => null)
  } finally {
    clearTimeout(timer)
  }
}

/** Whether `events` hold a move past `have`: an action naming one of its events as previous, or a newer spawn. */
function extendsChain(events: NostrEvent[], have: NostrEvent[]): boolean {
  const ids = new Set(have.map((e) => e.id))
  const spawnAt = newestSpawn(have)?.created_at ?? -Infinity
  return events.some((e) => {
    if (ids.has(e.id)) return false
    const link = actionLink(e)
    if (link) return ids.has(link.previousId)
    return e.tags.some((t) => t[0] === 'A' && t[1] === 'spawn') && e.created_at > spawnAt
  })
}

/** The same, assembled. */
export async function fetchChain(pubkey: string): Promise<ActionEvent[]> {
  return buildChain(await fetchChainEvents(pubkey), pubkey)
}

/** Only the events `pubkey` signed. */
export function ownEvents(events: NostrEvent[], pubkey: string): NostrEvent[] {
  return events.every((e) => e.pubkey === pubkey) ? events : events.filter((e) => e.pubkey === pubkey)
}

/** New placing actions from anyone, from `since` on. */
export function watchRecent(since: number, onEvent: (ev: NostrEvent) => void): () => void {
  return subscribe({ kinds: [KIND], '#A': PLACING_ACTIONS, since }, onEvent)
}

/**
 * Every new action from one author, from `since` on, whatever it is called:
 * a chain grows by actions this client does not recognize and by a game's
 * moves as well as by its own (§8.9, §8.11). No `#A` filter, so the v1 flood
 * is kept out the other way: an old client of the same identity running at
 * this moment would send its new events here, and buildChain drops them,
 * because they name a v1 genesis. Only events from `since` on arrive, so
 * the ten thousand old drifts never do.
 */
export function watchAuthor(pubkey: string, since: number, onEvent: (ev: NostrEvent) => void, onEose?: () => void): () => void {
  return subscribe({ kinds: [KIND], authors: [pubkey], since }, onEvent, onEose)
}

/**
 * Your own new actions as the relays take them, whatever their created_at:
 * no `since`, and `limit: HEAD_LIMIT`, so a (re)subscription costs a few stored events (the head and any move in its second)
 * and every event the relay stores from then on is delivered. A `since`
 * would drop the moves another device of yours signed while LOCAL or
 * offline and publishes now (owner's tablet, 2026-11-21: 458 moves, signed
 * hours before the phone went LIVE, never reached the open tablet).
 */
export function watchOwnChain(pubkey: string, onEvent: (ev: NostrEvent) => void, onEose?: () => void): () => void {
  return subscribe({ kinds: [KIND], authors: [pubkey], limit: HEAD_LIMIT }, onEvent, onEose)
}

/**
 * One identity's newest placing action, alone: one stored event per relay, and the REQ closed on its answer. What
 * presence asks to confirm someone quiet (store/usePresence.ts confirmEach), and what SPECTATE asks to show
 * someone where they stand before their chain is in (lib/spectator.ts).
 */
export function newestActionFilter(pubkey: string): Filter {
  return { kinds: [KIND], authors: [pubkey], '#A': PLACING_ACTIONS, limit: 1 }
}

/**
 * `pubkey`'s newest placing action, from every read relay at once (newestActionFilter), or null when no relay
 * holds one or none answered. Its signature is checked as any read's is; its place on the chain is not.
 */
export async function askNewestAction(pubkey: string): Promise<ActionEvent | null> {
  const answers = await queryEach(newestActionFilter(pubkey))
  const newest = answers.flatMap((a) => a.events).filter((e) => e.pubkey === pubkey).sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))[0]
  return newest ? parseAction(newest) : null
}

/** Accepts an npub, an nprofile (its relay hints dropped) or 64-char hex; returns hex, or null when it is none of them. */
export function parsePubkey(input: string): string | null {
  const v = input.trim()
  if (/^[0-9a-f]{64}$/i.test(v)) return v.toLowerCase()
  if (!/^(npub|nprofile)1/i.test(v)) return null
  try {
    const decoded = nip19.decode(v.toLowerCase())
    if (decoded.type === 'npub') return decoded.data
    if (decoded.type === 'nprofile') return decoded.data.pubkey
    return null
  } catch {
    return null
  }
}
