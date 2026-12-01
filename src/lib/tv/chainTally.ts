/**
 * chainTally.ts: CYBERSPACE STATS counted without reading whole chains.
 *
 * Until 2026-11-30 the boards were counted from every v2 movement event the
 * relays would give (tape.ts askAll: at most MAX_PAGES pages of WINDOW_LIMIT,
 * 25,000 events, newest first, for all authors together). The relay then held
 * about 36,000, so every chain whose spawn was older than the newest 25,000
 * (2026-11-21 that day) counted 0 and was off LONGEST CHAIN, the longest of
 * all (20,028 actions, spawned 2026-11-13) among them. Reading everything
 * instead is no answer: a hop is about 8 KB, so that chain alone is about
 * 140 MB, and two weeks of cyberspace about 230 MB.
 *
 * So the numbers are counted, not read (NIP-45 COUNT), and only the edges of
 * a chain are read, where its count can change:
 *
 * | Board | How |
 * |---|---|
 * | LONGEST CHAIN | every chain event names its spawn in its `e` genesis tag (spec 8.4), so COUNT of the key's kind 3333 naming the current spawn, plus the spawn, is the chain's length before the rules. The head (read forward from the spawn, in windows COUNT sizes to HEAD_WINDOW events) and the tail (the newest TAIL_K) are read and judged by the board's own rules: a stop in the head (a break, a fork, a gap, a proof the relay rejects: lib/chainStop countsThrough) ends the count there, exactly; a fork in the tail counts nothing; a gap in the tail cuts what follows it; tagged events seen are not counted (spec §8.13). Who to check is found by branch and bound (longestChains) |
 * | MOST RESPAWNS | each respawn's head, read until its first valid hop (or a stop) and kept for good |
 * | ACTIVE USERS | the keys with any action in the two weeks, by COUNT halving (findActive); then, per key and week, an untagged spawn there (the census's, nothing read), else its newest action there, and when that one is tagged the PROBE_PAGE before it (probe) |
 * | NEW ARRIVALS | the census's first spawns (lib/tv/stats loadCensus), which reads every spawn |
 * | MOST BAGS, MOST OBJECTS | the census, unchanged: bags and objects are addressable and few (hundreds), never near a read's cap |
 *
 * The trade-off (the middle of a long chain is not read): the count is the
 * relay's count, less what the edges show. Plainly, what that misses: any
 * event in the unread middle (past the head, before the newest TAIL_K) that
 * names the spawn is counted, so junk there, a fork there, a gap there, an
 * invalid move there or tagged rows there make the count too high. Nothing
 * on the relay keeps such events out: relay.onosendai.tech does not refuse a
 * bad proof (its region gate is for the speakeasies only), and the board
 * never checked proofs anyway (lib/countingRules: "These rules check no
 * proof"). Why it is rare in practice: ONOSENDAI refuses every move on a
 * stopped chain (structural breaks since 2026-10-07, the relay's proof forms
 * since 2026-11-12, lib/chainStop.ts), so from ONOSENDAI a stop is the newest
 * action of its chain, which the tail reads; tutorial events (the tagged
 * ones) come where a key met the tutorial: first on a new key's chain, and
 * for a key that spawned before it existed, after TAG_EPOCH, so the head
 * reads its validity rows from the spawn, skips to TAG_EPOCH, and reads on
 * until HEAD_RUN untagged rows follow the last tagged one; and the chains
 * from before those rulings, which did go on past a break, broke within
 * their first rows (the 2026-09 proof change), which the head reads. Another
 * client, or a key's owner set on it, can still put junk in the middle; the
 * tests keep a note of it (chainTally.test.ts). The same holds for a veteran
 * who made HEAD_RUN untagged moves since TAG_EPOCH and only then ran the
 * tutorial (the /tutorial route, any time): the head ended after those moves,
 * so the tagged ones after them, in the unread middle, are counted.
 *
 * A head is read once for good only where it ends for good (a stop by the
 * rules, HEAD_MAX, or HEAD_RUN untagged rows and a hop). One that reached
 * the present is kept open and read on, only what is new, when its chain's
 * count grows (review of #1029).
 *
 * ACTIVE USERS checks validity only where a chain's head is read (the
 * leaders' and the respawns'): an untagged action counts unless such a head
 * shows its chain stopped before it. On the whole history, every key with an
 * untagged action in either week also had a valid one. Its cost grows with
 * the keys active in the fortnight: COUNT halving asks about two questions
 * per active key per halving (about 12 each with groups of 64), so about
 * 800 for the 124 active on 2026-11-30, and a busier cyberspace asks more;
 * past COUNT_BUDGET the board is left out that hour, and the log says so.
 *
 * Checked against the full read of relay.onosendai.tech's whole history
 * (36,222 v2 events) as of 2026-11-30 19:00 UTC: LONGEST CHAIN's top 8,
 * MOST RESPAWNS, ACTIVE USERS in both weeks and NEW ARRIVALS the same.
 *
 * The work per count is bounded (Reader): COUNT_BUDGET counts and
 * EVENT_BUDGET events at most, QUESTIONS_PER_MIN questions a minute, a few
 * at a time; what is kept between counts (TallyCache: heads, tails and
 * counts) is not read again. A relay that cannot COUNT is no answer, and is
 * let be for the session (lib/countAcross); with none that can, LONGEST
 * CHAIN and ACTIVE USERS are not shown that hour (StatsSnapshot `missing`),
 * rather than shown wrong, and nothing is downloaded instead. A board that
 * runs out of budget is left out alone, and said in the log.
 *
 * Counts only, as every board: no coordinate, sector or place is read out of
 * any event here, and none is returned.
 */

import type { Filter } from 'nostr-tools'
import { countsThrough } from '../chainStop'
import { ACTION_KIND, actionLink, buildChain, type ActionEvent, type NostrEvent } from '../events'
import { dropUnlistedV1Hops, goesOnToHop, isV2Action, isV2Spawn, shownCount, taggedIds, WEEK_S } from '../countingRules'
import { noBroadcast } from '../noBroadcast'
import { readAnswers, V2_EPOCH, type Ask } from './tape'

/** NIP-45: how many events a filter matches, the most any relay says; null when no relay could say. */
export type Count = (filter: Filter) => Promise<number | null>

/** The most counts, and events read, one count of the boards may spend. */
export const COUNT_BUDGET = 3_000
export const EVENT_BUDGET = 5_000
/**
 * The most questions (counts and reads) a minute, and at a time.
 * relay.onosendai.tech answered "rate-limited: REQ rate limit exceeded" to
 * COUNTs at about 25 a second after a long run (2026-11-30); 300 a minute
 * kept well clear, a first count then taking about seven minutes.
 */
export const QUESTIONS_PER_MIN = 300
export const IN_FLIGHT = 4
/** How long a count no relay answered waits before it is asked again, ms, each time. */
export const COUNT_RETRY_MS = [3_000, 15_000]

/** The most events a chain's head is read to (once, kept), and how many untagged rows after the last tagged one end it. */
export const HEAD_MAX = 400
export const HEAD_RUN = 32
/** The most events one head question asks for; a window is asked for back from its oldest second while full, at most HEAD_WINDOW_PAGES times, else halved. */
export const HEAD_WINDOW = 64
export const HEAD_WINDOW_PAGES = 4
/** The head's first window, s, and its longest. */
export const HEAD_FIRST_SPAN_S = 10 * 60
export const HEAD_MAX_SPAN_S = 14 * 24 * 60 * 60
/** How many of a chain's newest events are read for its tail, and the most read of its oldest second. */
export const TAIL_K = 32
export const TAIL_EDGE_MAX = 64
/** Keys per COUNT question when the keys are first split up. */
export const KEY_GROUP = 64
/**
 * How many keys LONGEST CHAIN finds the true count of: its five rows and
 * room for those a break leaves out. Agents and the blocked known when it
 * counts take no place (countByTally `offBoard`); keys whose profile is not
 * known by the break are left out then, so keysToKnow asks for every one of
 * these, and fifteen spare rows refill theirs.
 */
export const CHAIN_DEPTH = 20
/** How many older events a probe reads when a key's newest action in a week is tagged. */
export const PROBE_PAGE = 32
/** The most COUNTs that size one head window. */
export const WINDOW_COUNTS = 8
/**
 * Before this moment no event carried the no-broadcast tag: a day before the
 * first that did (2026-11-14 05:26 UTC, after #729 added it). A head's rows
 * from before it say nothing about where a tutorial's tagged rows end.
 */
export const TAG_EPOCH = 1_794_528_000

/** A count spent its budget: it stops, and the counts already shown are kept. */
export class BudgetSpent extends Error {
  constructor(what: string) { super(`stats budget spent: ${what}`) }
}

/** No relay could COUNT: the boards that need it are left out (StatsSnapshot missing). */
export class NoCount extends Error {
  constructor() { super('no relay answered a COUNT') }
}

/** What one count of the boards has asked: counts, reads, and events received (every relay's, so the bytes). */
export interface Meter {
  counts: number
  reads: number
  events: number
}

/**
 * What a Reader may spend. A `strict` budget (the ticker's) is checked
 * before a read is sent, not after: the most it can bring, its limit from
 * every relay asked (`relays`, or as many as one read has been asked of),
 * must fit in what is left, or it is not sent. A read with no limit is
 * never sent on a strict budget.
 */
export interface ReaderBudget {
  counts: number
  events: number
  perMin?: number
  strict?: boolean
  /** How many relays a read is expected to reach, for a strict budget: at least as many as one read has been asked of. */
  relays?: number
}

/**
 * Every question a count asks, metered and paced: at most IN_FLIGHT at a
 * time and QUESTIONS_PER_MIN a minute (or the budget's `perMin`: the
 * ticker's, lib/tv/tickerChain, asks far fewer), and past COUNT_BUDGET counts
 * or EVENT_BUDGET events it throws BudgetSpent.
 */
export class Reader {
  readonly meter: Meter = { counts: 0, reads: 0, events: 0 }
  /** The most relays one read was asked of (every answer, a refusal or no socket too): each can send up to its limit. */
  private fanout = 1
  private flying = 0
  private queue: Array<() => void> = []
  private sent: number[] = []

  constructor(
    private ask: Ask,
    private count: Count,
    private budget: ReaderBudget = { counts: COUNT_BUDGET, events: EVENT_BUDGET },
    private clockMs: () => number = () => Date.now(),
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  private async slot(): Promise<void> {
    if (this.flying >= IN_FLIGHT) await new Promise<void>((r) => this.queue.push(r))
    this.flying++
    for (;;) {
      const now = this.clockMs()
      while (this.sent.length && now - this.sent[0] >= 60_000) this.sent.shift()
      if (this.sent.length < (this.budget.perMin ?? QUESTIONS_PER_MIN)) { this.sent.push(now); return }
      await this.sleep(60_000 - (now - this.sent[0]))
    }
  }

  private done(): void {
    this.flying--
    this.queue.shift()?.()
  }

  /** How many events `filter` matches; null when no relay could say. */
  async cnt(filter: Filter): Promise<number | null> {
    if (++this.meter.counts > this.budget.counts) throw new BudgetSpent('counts')
    await this.slot()
    try { return await this.count(filter) } finally { this.done() }
  }

  /** The events `filter` matches, and whether any relay's answer reached the filter's limit (and so may have left some out). */
  async req(filter: Filter): Promise<{ events: NostrEvent[]; full: boolean }> {
    if (this.budget.strict) {
      const most = (filter.limit ?? Infinity) * Math.max(this.fanout, this.budget.relays ?? 1)
      if (this.meter.events + most > this.budget.events) throw new BudgetSpent('events')
    }
    this.meter.reads++
    await this.slot()
    let answers
    try { answers = await this.ask(filter) } finally { this.done() }
    this.fanout = Math.max(this.fanout, answers.length)
    this.meter.events += answers.reduce((n, a) => n + a.events.length, 0)
    if (this.meter.events > this.budget.events) throw new BudgetSpent('events')
    const { events, full } = readAnswers(answers)
    return { events, full: full || (filter.limit !== undefined && answers.some((a) => a.events.length >= filter.limit!)) }
  }

  /** A count that must be known: asked again after COUNT_RETRY_MS, twice, then NoCount (a relay that is only rate-limiting answers by then). */
  async must(filter: Filter): Promise<number> {
    for (let tries = 0; ; tries++) {
      const n = await this.cnt(filter)
      if (n !== null) return n
      if (tries >= COUNT_RETRY_MS.length) throw new NoCount()
      await this.sleep(COUNT_RETRY_MS[tries])
    }
  }
}

/** The spawn an action names as its genesis, or itself for a spawn. */
function chainOf(e: NostrEvent): string | undefined {
  return isV2Spawn(e) ? e.id : actionLink(e)?.genesisId
}

/** The filter of one chain's events: its key's kind 3333 naming the spawn (every chain event does, in its `e` genesis tag). */
function chainFilter(spawn: NostrEvent): Filter {
  return { kinds: [ACTION_KIND], authors: [spawn.pubkey], '#e': [spawn.id] }
}

/**
 * A chain's head: read forward from its spawn in windows of time (each asked
 * whole: one that comes back full is halved), and judged by the board's rules
 * as far as it goes. Resumable, and kept: once `done`, its events are let go.
 */
export interface Head {
  spawn: NostrEvent
  /** The events read so far (empty once done). */
  events: NostrEvent[]
  /** The next window starts here, unix s; and its length. */
  readTo: number
  span: number
  /**
   * Read as far as it ever needs to be: a stop found (not a gap at the
   * present, which a late event can close), HEAD_RUN untagged rows past the
   * last tagged one and a hop, or HEAD_MAX. A head that only reached the
   * present (or every event COUNT knew of) is not done: the chain can go on,
   * a respawn can make its first hop, a tutorial can tag more rows, and the
   * next count reads on from `readTo` (review of #1029).
   */
  done: boolean
  /** Rows on the walk from the spawn, and how many of them count by the rules (countsThrough: a fork counts none). */
  walk: number
  end: number
  /** The count ends inside the head (a break, a rejected proof, a fork, or a gap): `shown` is the chain's count. */
  stopped: boolean
  /** Untagged rows among the first `end` (shownCount), and tagged rows on the walk. */
  shown: number
  tagged: number
  /** The walk's rows, by id; a row counts when it is among the first `end`. Kept only when stopped (a stopped head is short). */
  counted: Set<string> | null
  /** Whether it went on to a valid untagged hop within `end` (goesOnToHop): a respawn that counts. */
  hop: boolean
  /** How many events of the chain the head holds (the walk's and any off it). */
  held: number
  /**
   * The stretch the head skipped, unix s, when it holds one: a chain spawned
   * before TAG_EPOCH is read from its spawn as far as its validity needs, then
   * from TAG_EPOCH on for tagged rows only (none can be signed before it).
   */
  skip: { from: number; to: number } | null
  /** Read far enough for its validity (HEAD_RUN untagged rows on the walk and a hop, no event off it): what is left is the tags. */
  valid?: boolean
}

/** A new head for a spawn, nothing read yet. */
export function newHead(spawn: NostrEvent): Head {
  return { spawn, events: [], readTo: spawn.created_at, span: HEAD_FIRST_SPAN_S, done: false, walk: 1, end: 0, stopped: false, shown: 0, tagged: 0, counted: null, hop: false, held: 0, skip: null }
}

/**
 * Judge a head as far as it is read. `all`: every event of the chain is in
 * hand (read past the moment, or as many as COUNT said), so a walk that ends
 * short of them ends at a gap, and a gap ends the count. `tagsLater`: the
 * chain has events since TAG_EPOCH, so tagged rows may still come (a player
 * who spawned before the tutorial existed met it later on the chain).
 */
export function judgeHead(h: Head, list: ReadonlySet<string> | null, all: boolean, tagsLater = true): void {
  // `all` only says whether a walk short of the events in hand ends at a gap; it never ends the reading.
  const skip = h.skip
  // The rows from the spawn (before any skip), walked by the rules; those read since TAG_EPOCH past a skip, read for their tags only.
  let evs = [h.spawn, ...(skip ? h.events.filter((e) => e.created_at < skip.from) : h.events)]
  const after = skip ? h.events.filter((e) => e.created_at >= skip.to).sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1)) : []
  if (list?.size) evs = dropUnlistedV1Hops(evs, list)
  const chain = buildChain(evs, h.spawn.pubkey)
  const tagged = taggedIds(evs)
  const end = countsThrough(chain, list).end
  const forked = chain[0]?.fork !== undefined
  // Events naming this spawn that the walk did not reach: a gap, or one signed out of order and its predecessor not read yet.
  const off = evs.filter((e) => e.id !== h.spawn.id && actionLink(e)?.genesisId === h.spawn.id).length + 1 - chain.length
  // Untagged rows since the last tagged one: on the walk; and for the tags, while they may come later on the chain, only rows signed since TAG_EPOCH.
  let run = 0
  let tagRun = 0
  for (let i = chain.length - 1; i >= 0 && !tagged.has(chain[i].id); i--) { run++; if (!tagsLater || chain[i].createdAt >= TAG_EPOCH) tagRun++ }
  if (skip) { tagRun = 0; for (let i = after.length - 1; i >= 0 && !noBroadcast(after[i]); i--) tagRun++ }
  h.walk = chain.length
  h.end = end
  h.held = h.events.length
  h.shown = shownCount(chain, end, tagged)
  h.tagged = chain.filter((a) => tagged.has(a.id)).length + after.filter(noBroadcast).length
  h.hop = goesOnToHop(chain, end, tagged)
  // A stop by the rules is for good; a gap with every event in hand ends the count for now only.
  const ruled = forked || end < chain.length
  h.stopped = ruled || (!skip && all && off > 0)
  h.counted = h.stopped ? new Set(chain.slice(0, end).map((a: ActionEvent) => a.id)) : null
  h.valid = off === 0 && run >= HEAD_RUN && h.hop
  h.done = ruled || h.events.length >= HEAD_MAX || (h.valid && tagRun >= HEAD_RUN)
  if (h.done) h.events = []
}

/**
 * Read a head forward, as of `asOf`, until it is done or the moment is
 * reached. `others`: how many events besides the spawn COUNT says the chain
 * has (null when not asked), so a head that holds them all is the whole chain.
 */
export async function readHead(r: Reader, h: Head, asOf: number, list: ReadonlySet<string> | null, others: number | null): Promise<Head> {
  const all = (): boolean => h.readTo > asOf || (others !== null && h.events.length >= others)
  // Whether tagged rows can come at all: none before TAG_EPOCH, so a chain with nothing since has none to look for.
  const later = h.done ? true : h.spawn.created_at >= TAG_EPOCH || (await r.cnt({ ...chainFilter(h.spawn), since: TAG_EPOCH, until: asOf })) !== 0
  if (!h.done) judgeHead(h, list, all(), later)
  while (!h.done && h.readTo <= asOf) {
    const until = await windowEnd(r, h, asOf)
    // The window whole: a full answer is its newest, so the rest is asked for back from the oldest second it reached (that second again, for its ties).
    const got = new Map<string, NostrEvent>()
    let top = until
    let whole = false
    for (let page = 0; page < HEAD_WINDOW_PAGES; page++) {
      const { events, full } = await r.req({ ...chainFilter(h.spawn), since: h.readTo, until: top, limit: HEAD_WINDOW })
      for (const e of events) got.set(e.id, e)
      const oldest = events.length ? Math.min(...events.map((e) => e.created_at)) : top
      if (!full || events.length === 0 || oldest === top) { whole = true; break }
      top = oldest
    }
    // Too busy a window (no COUNT to size it, after a quiet stretch doubled it): asked again over half the time.
    if (!whole && h.span > 1) { h.span = Math.max(1, Math.floor(h.span / 2)); continue }
    const have = new Set(h.events.map((e) => e.id))
    for (const e of got.values()) if (e.pubkey === h.spawn.pubkey && isV2Action(e) && e.id !== h.spawn.id && !have.has(e.id)) { h.events.push(e); have.add(e.id) }
    h.readTo = until + 1
    if (got.size < HEAD_WINDOW / 4) h.span = Math.min(HEAD_MAX_SPAN_S, h.span * 2)
    else if (got.size > HEAD_WINDOW) h.span = Math.max(1, Math.floor(h.span / 2))
    judgeHead(h, list, all(), later)
    // Valid as far as it needs, spawned before any tag: the rest of the way to TAG_EPOCH holds none, so it is skipped.
    if (!h.done && h.valid && later && !h.skip && h.readTo < TAG_EPOCH) {
      h.skip = { from: h.readTo, to: TAG_EPOCH }
      h.readTo = TAG_EPOCH
      h.span = HEAD_FIRST_SPAN_S
      judgeHead(h, list, all(), later)
    }
  }
  return h
}

/**
 * Where a head's next window ends: as far on as holds at most HEAD_WINDOW of
 * the chain's events, found by COUNT (no bytes: a window is then read in one
 * answer, never more than it needs), at most WINDOW_COUNTS questions. With no
 * COUNT, the window is the head's span, as it was.
 */
async function windowEnd(r: Reader, h: Head, asOf: number): Promise<number> {
  const end = (span: number): number => Math.min(asOf, h.readTo + span - 1)
  let span = h.span
  let lo = 0
  let hi = Infinity
  for (let i = 0; i < WINDOW_COUNTS; i++) {
    const n = await r.cnt({ ...chainFilter(h.spawn), since: h.readTo, until: end(span) })
    if (n === null) return end(h.span)
    if (n <= HEAD_WINDOW) {
      lo = span
      if (n >= HEAD_WINDOW / 2 || end(span) >= asOf || span >= HEAD_MAX_SPAN_S) break
    } else {
      hi = span
      if (span === 1) { lo = 1; break }
    }
    const next = hi === Infinity ? Math.min(HEAD_MAX_SPAN_S, span * 2) : Math.floor((lo + hi) / 2)
    if (next <= lo || next >= hi) break
    span = next
  }
  h.span = Math.max(1, lo)
  return end(h.span)
}

/** A chain's newest events (at most TAIL_K), newest first, and the moment they were read as of. */
export interface Tail {
  events: NostrEvent[]
  asOf: number
}

/**
 * The tail as of `asOf`: the newest TAIL_K, only what is new since `prev`
 * asked for, and then the whole of its oldest second. Moves are often signed
 * several to a second (41% of tails, 2026-11-30), so a tail cut by count can
 * hold a move without the one before it in that same second, which would
 * read as a gap (review of #1029).
 */
export async function readTail(r: Reader, spawn: NostrEvent, asOf: number, prev: Tail | null): Promise<Tail> {
  const since = prev && prev.events.length ? prev.events[0].created_at : undefined
  const { events } = await r.req({ ...chainFilter(spawn), until: asOf, limit: TAIL_K, ...(since !== undefined ? { since } : {}) })
  const byId = new Map<string, NostrEvent>()
  const mine = (e: NostrEvent): boolean => e.pubkey === spawn.pubkey && isV2Action(e) && e.id !== spawn.id && e.created_at <= asOf
  for (const e of [...(prev?.events ?? []), ...events]) if (mine(e)) byId.set(e.id, e)
  const newest = [...byId.values()].sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? 1 : -1))
  if (newest.length < TAIL_K) return { events: newest, asOf }
  const edge = newest[TAIL_K - 1].created_at
  const { events: second } = await r.req({ ...chainFilter(spawn), since: edge, until: edge, limit: TAIL_EDGE_MAX })
  for (const e of second) if (mine(e)) byId.set(e.id, e)
  const kept = [...byId.values()].filter((e) => e.created_at >= edge).sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? 1 : -1))
  return { events: kept, asOf }
}

/**
 * What a tail says: `forked` when two of its events name the same previous
 * (a fork ends the whole chain); `cut`, the events the walk from the spawn
 * cannot reach (those after a gap: every run of linked events but those
 * starting in the tail's oldest second, which is read whole, so a run
 * starting there starts at the edge, never at a gap); and the tagged of the
 * rest, by id.
 */
export function judgeTail(events: NostrEvent[]): { forked: boolean; cut: Set<string>; tagged: Set<string> } {
  const ids = new Set(events.map((e) => e.id))
  const children = new Map<string, string[]>()
  const roots: NostrEvent[] = []
  for (const e of events) {
    const prev = actionLink(e)?.previousId
    if (!prev) continue
    children.set(prev, [...(children.get(prev) ?? []), e.id])
    if (!ids.has(prev)) roots.push(e)
  }
  const forked = [...children.values()].some((c) => new Set(c).size > 1)
  const edge = Math.min(...events.map((e) => e.created_at))
  roots.sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1))
  const atEdge = roots.filter((e) => e.created_at === edge)
  const cut = new Set<string>()
  for (const root of roots.filter((e) => !(atEdge.length ? atEdge.includes(e) : e === roots[0]))) {
    const stack = [root.id]
    while (stack.length) {
      const id = stack.pop()!
      if (cut.has(id)) continue
      cut.add(id)
      stack.push(...(children.get(id) ?? []))
    }
  }
  const tagged = new Set(events.filter((e) => noBroadcast(e) && !cut.has(e.id)).map((e) => e.id))
  return { forked, cut, tagged }
}

/** What is kept of one chain between counts: its head for good; its count and value while the count is the same. */
export interface ChainKept {
  head: Head
  tail: Tail | null
  /** COUNT of its events besides the spawn, and the value it gave, as of `asOf`. */
  others: number | null
  value: number | null
  asOf: number
}

/** Everything kept between counts, by spawn id. */
export interface TallyCache {
  chains: Map<string, ChainKept>
  /** Each key's newest action in a week, and what its probe found (probe). */
  probes: Map<string, { newestId: string; untagged: Found | null; from: number }>
}

export function newTallyCache(): TallyCache {
  return { chains: new Map(), probes: new Map() }
}

function kept(cache: TallyCache, spawn: NostrEvent): ChainKept {
  let k = cache.chains.get(spawn.id)
  if (!k) { k = { head: newHead(spawn), tail: null, others: null, value: null, asOf: 0 }; cache.chains.set(spawn.id, k) }
  return k
}

/**
 * LONGEST CHAIN's number for one chain, as of `asOf`: `others` (COUNT of its
 * events besides the spawn), plus the spawn, less what its edges show (the
 * module's header). Read again only when the count changed.
 */
export async function tallyChain(r: Reader, cache: TallyCache, spawn: NostrEvent, asOf: number, list: ReadonlySet<string> | null, others: number): Promise<number> {
  const k = kept(cache, spawn)
  if (k.value !== null && k.others === others) return k.value
  const h = await readHead(r, k.head, asOf, list, others)
  let value: number
  if (h.stopped || (!h.skip && h.held >= others)) {
    value = h.shown
  } else {
    k.tail = await readTail(r, spawn, asOf, k.tail)
    // Only what the head has not read: it holds every event signed before its readTo (each window is read whole).
    const t = judgeTail(k.tail.events.filter((e) => e.created_at >= h.readTo))
    value = t.forked ? 0 : Math.max(h.shown, others + 1 - h.tagged - t.tagged.size - t.cut.size)
  }
  Object.assign(k, { others, value, asOf })
  return value
}

/** A max-heap's worth of candidates, kept simple: the largest bound first. */
interface Candidate { keys: string[]; bound: number; spawn?: NostrEvent; others?: number }

/** Split keys into groups of `size`, in order. */
function groups(keys: string[], size: number): string[][] {
  const out: string[][] = []
  for (let i = 0; i < keys.length; i += size) out.push(keys.slice(i, i + size))
  return out
}

/**
 * LONGEST CHAIN, the true count of the CHAIN_DEPTH longest current chains, by
 * branch and bound: COUNT of a group's v2 movement events is more than any
 * chain of theirs can be, so the group with the largest is split until a key
 * is alone, then its current chain is counted (COUNT naming its spawn),
 * then tallied (tallyChain). It stops when CHAIN_DEPTH keys are tallied and
 * no bound left is above the least of them. `current`: each key's current
 * spawn as of `asOf` (lib/countingRules: the newest).
 */
export async function longestChains(r: Reader, cache: TallyCache, current: Map<string, NostrEvent>, asOf: number, list: ReadonlySet<string> | null, depth = CHAIN_DEPTH): Promise<Map<string, number>> {
  const keys = [...current.keys()].sort()
  const bound = (g: string[]): Promise<number> => r.must({ kinds: [ACTION_KIND], authors: g, since: V2_EPOCH, until: asOf })
  const open: Candidate[] = await Promise.all(groups(keys, KEY_GROUP).map(async (g) => ({ keys: g, bound: await bound(g) })))
  const found = new Map<string, number>()
  const least = (): number => {
    if (found.size < depth) return -1
    return [...found.values()].sort((a, b) => b - a)[depth - 1]
  }
  for (;;) {
    open.sort((a, b) => b.bound - a.bound)
    const c = open.shift()
    if (!c || c.bound <= 0 || c.bound <= least()) break
    if (c.keys.length > 1) {
      const half = c.keys.length >> 1
      const parts = [c.keys.slice(0, half), c.keys.slice(half)]
      const bounds = await Promise.all(parts.map(bound))
      parts.forEach((p, i) => open.push({ keys: p, bound: bounds[i] }))
    } else if (c.others === undefined) {
      const spawn = current.get(c.keys[0])!
      const others = await r.must({ ...chainFilter(spawn), until: asOf })
      open.push({ keys: c.keys, bound: others + 1, spawn, others })
    } else {
      const v = await tallyChain(r, cache, c.spawn!, asOf, list, c.others)
      if (v > 0) found.set(c.keys[0], v)
      else found.set(c.keys[0], 0)
    }
  }
  return new Map([...found].filter(([, v]) => v > 0))
}

/**
 * The keys with any v2 movement event in [since, until], and how many each
 * has, by COUNT halving: a group with none is done in one question.
 */
export async function findActive(r: Reader, keys: string[], since: number, until: number): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const walk = async (g: string[]): Promise<void> => {
    const n = await r.must({ kinds: [ACTION_KIND], authors: g, since, until })
    if (n === 0) return
    if (g.length === 1) { out.set(g[0], n); return }
    const half = g.length >> 1
    await Promise.all([walk(g.slice(0, half)), walk(g.slice(half))])
  }
  await Promise.all(groups([...keys].sort(), KEY_GROUP).map(walk))
  return out
}

/** An untagged action a probe found: its id, when, and the chain it is on (its spawn's id). */
export interface Found {
  id: string
  at: number
  chain: string | undefined
}

/**
 * A key's newest untagged v2 action in (`from`, `to`], or null: its newest
 * action there (one event), and when that one is tagged (spec §8.13: a
 * tutorial's), the PROBE_PAGE before it. A key whose newest action there is
 * the one a tagged probe found last keeps that answer, while it is still in
 * the window.
 */
export async function probe(r: Reader, cache: TallyCache, pk: string, from: number, to: number, slot: string): Promise<Found | null> {
  const f: Filter = { kinds: [ACTION_KIND], authors: [pk], since: from + 1, until: to }
  const newestOf = (evs: NostrEvent[]): NostrEvent | undefined => evs.filter((e) => e.pubkey === pk && isV2Action(e) && e.created_at > from && e.created_at <= to).sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? 1 : -1))[0]
  const first = newestOf((await r.req({ ...f, limit: 1 })).events)
  if (!first) return null
  const found = (e: NostrEvent): Found => ({ id: e.id, at: e.created_at, chain: chainOf(e) })
  if (!noBroadcast(first)) return found(first)
  const key = `${slot}:${pk}`
  const was = cache.probes.get(key)
  if (was && was.newestId === first.id && was.from <= from) {
    cache.probes.set(key, { ...was, from })
    return was.untagged && was.untagged.at > from ? was.untagged : null
  }
  const page = (await r.req({ ...f, until: first.created_at, limit: PROBE_PAGE })).events
  const older = newestOf(page.filter((e) => !noBroadcast(e)))
  const untagged = older ? found(older) : null
  cache.probes.set(key, { newestId: first.id, untagged, from })
  return untagged
}

/** Whether an action counts by what is known of its chain: unless a head read shows the chain stopped before it. */
function validByHead(cache: TallyCache, action: Found): boolean {
  const h = action.chain ? cache.chains.get(action.chain)?.head : undefined
  if (!h || !h.stopped || !h.counted) return true
  return h.counted.has(action.id)
}

/**
 * ACTIVE USERS: the keys with a valid untagged action in the week to `asOf`,
 * and in the week before (activeIn). `spawns`: every key's spawns
 * (spawnsByKey), the census's: an untagged spawn in a week is an action
 * there with nothing to read (a tutorial tags the moves after it, so a probe
 * of the newest would not reach it).
 */
export async function activeByTally(r: Reader, cache: TallyCache, spawns: Map<string, NostrEvent[]>, asOf: number): Promise<{ active: string[]; activeBefore: string[] }> {
  const any = await findActive(r, [...spawns.keys()], asOf - 2 * WEEK_S + 1, asOf)
  const active: string[] = []
  const activeBefore: string[] = []
  await Promise.all([...any.keys()].map(async (pk) => {
    for (const [from, to, into, slot] of [[asOf - WEEK_S, asOf, active, 'week'], [asOf - 2 * WEEK_S, asOf - WEEK_S, activeBefore, 'before']] as const) {
      const spawned = (spawns.get(pk) ?? []).filter((e) => e.created_at > from && e.created_at <= to && !noBroadcast(e)).map((e): Found => ({ id: e.id, at: e.created_at, chain: e.id }))
      if (spawned.some((f) => validByHead(cache, f))) { into.push(pk); continue }
      const found = await probe(r, cache, pk, from, to, slot)
      if (found && validByHead(cache, found)) into.push(pk)
    }
  }))
  return { active: active.sort(), activeBefore: activeBefore.sort() }
}

/**
 * MOST RESPAWNS: per key, its spawns after the first (as of `asOf`) whose
 * chain went on to a valid untagged hop (respawnCount), each read from its
 * spawn until it does (readHead) and kept.
 */
export async function respawnsByTally(r: Reader, cache: TallyCache, spawnsByKey: Map<string, NostrEvent[]>, asOf: number, list: ReadonlySet<string> | null): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  await Promise.all([...spawnsByKey].filter(([, s]) => s.length > 1).map(async ([pk, spawns]) => {
    let n = 0
    for (const [i, s] of spawns.entries()) {
      if (i === 0) continue
      const k = kept(cache, s).head
      // A valid hop once seen is for good; a head still short of one reads on, only what is new.
      const h = k.hop && k.end > 0 ? k : await readHead(r, k, asOf, list, null)
      if (h.hop) n++
      // A respawn already followed by another, read to now: its chain was left behind, so a head still open is closed (no COUNTs every hour for it).
      else if (i < spawns.length - 1 && !h.done) { h.done = true; h.events = [] }
    }
    if (n > 0) out.set(pk, n)
  }))
  return out
}

/** The most spawns one page of readSpawns asks for. */
export const SPAWN_PAGE = 500

/**
 * Every v2 spawn as of `asOf`, when the census holds fewer than COUNT says
 * the relays do: the census's paged read ends early when a page is refused
 * (relay.onosendai.tech refuses past its REQ rate limit) and another relay
 * answers it empty, and a missing spawn is a missing key on every board.
 * Spawns are small (about 600 bytes); read again, paged back, merged by id,
 * and checked against the count once more (said in the log if still short).
 */
export async function completeSpawns(r: Reader, have: NostrEvent[], asOf: number): Promise<NostrEvent[]> {
  const f: Filter = { kinds: [ACTION_KIND], '#A': ['spawn'], since: V2_EPOCH }
  const want = await r.cnt({ ...f, until: asOf })
  const byId = new Map(have.map((e) => [e.id, e]))
  const held = (): number => [...byId.values()].filter((e) => e.created_at <= asOf).length
  if (want === null || held() >= want) return have
  for (let tries = 0; tries < 2 && held() < want; tries++) {
    let until = asOf
    for (let page = 0; page < 20; page++) {
      const { events, full } = await r.req({ ...f, until, limit: SPAWN_PAGE })
      for (const e of events) if (isV2Spawn(e)) byId.set(e.id, e)
      if (!full || events.length === 0) break
      const oldest = Math.min(...events.map((e) => e.created_at))
      if (oldest === until) break
      until = oldest
    }
  }
  if (held() < want) console.warn(`CYBERSPACE STATS: ${held()} of ${want} spawns read; keys may be missing this hour`)
  return [...byId.values()]
}

/** Each key's v2 spawns as of `asOf`, oldest first (ties by id), as lib/countingRules spawnsOf orders them. */
export function spawnsByKey(spawns: Iterable<NostrEvent>, asOf: number): Map<string, NostrEvent[]> {
  const out = new Map<string, NostrEvent[]>()
  for (const e of spawns) {
    if (!isV2Spawn(e) || e.created_at > asOf) continue
    out.set(e.pubkey, [...(out.get(e.pubkey) ?? []), e])
  }
  for (const list of out.values()) list.sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return out
}
