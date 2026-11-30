/**
 * tickerChain.test.ts: the ticker's CHAIN OF n ACTIONS counted, not read
 * (lib/tv/tickerChain). Against a relay that answers REQ (newest first, at
 * most RELAY_CAP an answer) and COUNT: a 20,000-action chain says the board's
 * number while at most its head and tail are read; as of a moment mid-chain
 * it says the full rule's number at that moment; with no COUNT it says
 * nothing and reads nothing; and it keeps to its budget.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../relay', () => ({
  query: vi.fn(async () => { throw new Error('no network in tests') }),
  queryEach: vi.fn(async () => { throw new Error('no network in tests') }),
  publish: vi.fn(async () => { throw new Error('nothing is published') }),
  relaySet: () => [],
}))

import { matchFilter, type Filter } from 'nostr-tools'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { positionHex, spawnTemplate, type NostrEvent } from '../../events'
import { hopEvent, nextId } from '../../__tests__/chainFixtures'
import { DAY_S, chainLength } from '../../countingRules'
import { NO_BROADCAST } from '../../noBroadcast'
import type { RelayAnswer } from '../../relayOutcome'
import { loadCensus } from '../stats'
import { HEAD_MAX, HEAD_WINDOW, Reader, TAIL_EDGE_MAX, TAIL_K, newTallyCache, type Count, type ReaderBudget } from '../chainTally'
import { CHAIN_POINTS_KEPT, SITE_RECOUNT_S, SITE_TICKER_BUDGET, SITE_TICKER_CHAINS_KEPT, TICKER_BUDGET, TICKER_CHAINS_KEPT, answeredAt, askedAt, chainLengthAt, countChainAt, countDue, currentSpawn } from '../tickerChain'
import { asOfHour, countByTally } from '../cyberspaceStats'

const AS_OF = asOfHour(1_795_000_000)
const RELAY_CAP = 500
const key = (): string => getPublicKey(generateSecretKey())

/** A key's spawn at `t` and `n` hops after it, `gap` s apart; `tag(i)` marks the i-th event (0 the spawn) no-broadcast. */
function walk(pk: string, t: number, n: number, gap = 60, tag: (i: number) => boolean = () => false): NostrEvent[] {
  const home = coordToXyz(hexToCoord(pk))
  const at = (dx: number) => ({ x: home.x + BigInt(dx), y: home.y, z: home.z })
  const mark = (e: NostrEvent, i: number): NostrEvent => (tag(i) ? { ...e, tags: [...e.tags, [NO_BROADCAST]] } : e)
  const out = [mark({ ...spawnTemplate(pk, t), id: nextId(), pubkey: pk, sig: '' }, 0)]
  for (let i = 1; i <= n; i++) out.push(mark(hopEvent({ pubkey: pk, createdAt: t + gap * i, genesisId: out[0].id, previousId: out[i - 1].id, c: i === 1 ? pk : positionHex(at(i - 1), home.plane), to: at(i), plane: home.plane }), i))
  return out
}

/** A relay holding `events`: REQ newest first, ties by id, at most RELAY_CAP; COUNT when `counts`. Every event it sends is metered, with its size. */
function relay(events: NostrEvent[], counts = true) {
  const sorted = [...events].sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? 1 : -1))
  const sent = { reqs: 0, counts: 0, events: 0, bytes: 0 }
  const ask = async (f: Filter): Promise<RelayAnswer[]> => {
    sent.reqs++
    const out: NostrEvent[] = []
    const limit = Math.min(f.limit ?? RELAY_CAP, RELAY_CAP)
    for (const e of sorted) { if (out.length >= limit) break; if (matchFilter(f, e as never)) out.push(e) }
    sent.events += out.length
    for (const e of out) sent.bytes += JSON.stringify(e).length
    return [{ url: 'wss://relay.test', outcome: 'answered', events: out }]
  }
  const count: Count = async (f) => {
    sent.counts++
    if (!counts) return null
    return sorted.filter((e) => matchFilter(f, e as never)).length
  }
  return { ask, count, sent }
}

const noWait = (): Promise<void> => Promise.resolve()
/** A reader on a clock that a wait moves on, so the pace never holds a test still. */
const reader = (r: ReturnType<typeof relay>, budget: ReaderBudget = TICKER_BUDGET) => {
  let clock = 0
  return new Reader(r.ask, r.count, budget, () => clock, async (ms) => { clock += ms })
}
const bytesOf = (evs: NostrEvent[]): number => evs.reduce((n, e) => n + JSON.stringify(e).length, 0)

describe('CHAIN OF n ACTIONS for a 20,000-action chain, without reading it', () => {
  it('says LONGEST CHAIN\'s number, reading at most the head and the tail', async () => {
    const owner = key()
    const long = walk(owner, AS_OF - 14 * DAY_S, 20_000, 30)
    const others = [walk(key(), AS_OF - 3 * DAY_S, 40), walk(key(), AS_OF - DAY_S, 12)].flat()
    const r = relay([...long, ...others])
    const census = await loadCensus(r.ask, null, AS_OF)
    const before = { ...r.sent }
    const n = await countChainAt(reader(r), newTallyCache(), owner, AS_OF, { census })
    // The board's number, counted the board's way, and the full rule's over every event.
    const board = await countByTally(new Reader(r.ask, r.count, undefined, () => 0, noWait), census, AS_OF, null, newTallyCache())
    expect(n).toBe(20_001)
    expect(n).toBe(board.chain.get(owner))
    expect(n).toBe(chainLength(long, owner, AS_OF))
    // What the ticker read: a head and a tail of the chain, never the chain.
    const events = r.sent.events - before.events
    const bytes = r.sent.bytes - before.bytes
    expect(events).toBeLessThanOrEqual(HEAD_MAX + TAIL_K + TAIL_EDGE_MAX)
    expect(bytes).toBeLessThan(bytesOf(long) / 40)
    // The old ticker (loadChainHistory) read every event of the key: here about 20,000.
    expect(events).toBeLessThan(long.length / 40)
  }, 60_000)

  it('as of a moment mid-chain, the full rule\'s number then; a later moment reads only what is new; an earlier one is counted again right', async () => {
    const pk = key()
    const long = walk(pk, AS_OF - 10 * DAY_S, 6_000, 60)
    const r = relay(long)
    const cache = newTallyCache()
    const rd = reader(r)
    const mid = long[3_000].created_at + 10
    expect(await countChainAt(rd, cache, pk, mid)).toBe(chainLength(long, pk, mid))
    const first = r.sent.events
    const later = long[3_100].created_at
    expect(await countChainAt(rd, cache, pk, later)).toBe(chainLength(long, pk, later))
    // Only the 100 new moves and the tail's oldest second, not a head or a tail again.
    expect(r.sent.events - first).toBeLessThanOrEqual(100 + TAIL_EDGE_MAX)
    // A new tape that starts earlier: what was read past that moment never counts.
    const early = long[200].created_at
    expect(await countChainAt(rd, cache, pk, early)).toBe(chainLength(long, pk, early))
    expect(await countChainAt(rd, cache, pk, mid)).toBe(chainLength(long, pk, mid))
  }, 60_000)

  it('the board\'s rules at the edges: tutorial moves, a fork among the newest, a respawn', async () => {
    const [tutor, forker, phoenix] = [key(), key(), key()]
    // 40 tagged tutorial moves first, then 900 untagged.
    const tutored = walk(tutor, AS_OF - 5 * DAY_S, 940, 300, (i) => i <= 40)
    const forked = walk(forker, AS_OF - 6 * DAY_S, 900, 300)
    const fork = hopEvent({ pubkey: forker, createdAt: forked[895].created_at + 1, genesisId: forked[0].id, previousId: forked[894].id, c: forked[895].tags.find((t) => t[0] === 'c')![1], to: { x: 1n, y: 2n, z: 3n } })
    const old = walk(phoenix, AS_OF - 8 * DAY_S, 700, 300)
    const again = walk(phoenix, AS_OF - DAY_S, 5)
    const events = [...tutored, ...forked, fork, ...old, ...again]
    const r = relay(events)
    const census = await loadCensus(r.ask, null, AS_OF)
    const board = await countByTally(new Reader(r.ask, r.count, undefined, () => 0, noWait), census, AS_OF, null, newTallyCache())
    const cache = newTallyCache()
    const rd = reader(r)
    expect(await countChainAt(rd, cache, tutor, AS_OF, { census })).toBe(900)
    expect(board.chain.get(tutor)).toBe(900)
    // A fork counts nothing: no line on the ticker, none on the board.
    expect(await countChainAt(rd, cache, forker, AS_OF, { census })).toBe(0)
    expect(board.chain.get(forker)).toBeUndefined()
    // The current chain is the newest spawn's, found without the census too (one small question).
    expect(await countChainAt(rd, cache, phoenix, AS_OF)).toBe(6)
    expect(board.chain.get(phoenix)).toBe(6)
    expect(await countChainAt(rd, cache, phoenix, again[0].created_at - 1)).toBe(chainLength(events, phoenix, again[0].created_at - 1))
  }, 60_000)
})

describe('a gap among the newest moves, through the ticker', () => {
  it('what follows the gap does not count: the full rule\'s number and the board\'s, the chain not read', async () => {
    const pk = key()
    const long = walk(pk, AS_OF - 6 * DAY_S, 3_000, 60)
    // One move gone, five from the end: the four after it are cut off the chain.
    const events = long.filter((_, i) => i !== long.length - 5)
    const r = relay(events)
    const census = await loadCensus(r.ask, null, AS_OF)
    const before = r.sent.events
    const n = await countChainAt(reader(r), newTallyCache(), pk, AS_OF, { census })
    const board = await countByTally(new Reader(r.ask, r.count, undefined, () => 0, noWait), census, AS_OF, null, newTallyCache())
    expect(n).toBe(chainLength(events, pk, AS_OF))
    expect(n).toBe(long.length - 5)
    expect(n).toBe(board.chain.get(pk))
    expect(r.sent.events - before).toBeLessThan(events.length / 10)
  }, 60_000)
})

describe('no COUNT, no number', () => {
  it('a relay that cannot COUNT: null, so no line, and nothing of the chain is read', async () => {
    const pk = key()
    const long = walk(pk, AS_OF - 10 * DAY_S, 3_000, 60)
    const r = relay(long, false)
    const census = await loadCensus(r.ask, null, AS_OF)
    const before = r.sent.events
    expect(await countChainAt(reader(r), newTallyCache(), pk, AS_OF, { census })).toBeNull()
    expect(r.sent.events - before).toBe(0)
    // Asked, then given up on: three tries (lib/tv/chainTally must), never a download.
    expect(r.sent.counts).toBe(3)
    // The ticker shows no line for it.
    expect(chainLengthAt({ pubkey: pk, points: [{ at: AS_OF, n: null }] }, AS_OF)).toBe(0)
  })

  it('without the census, only the spawn is asked for (a few hundred bytes)', async () => {
    const pk = key()
    const r = relay(walk(pk, AS_OF - 10 * DAY_S, 3_000, 60), false)
    expect(await countChainAt(reader(r), newTallyCache(), pk, AS_OF)).toBeNull()
    expect(r.sent.events).toBe(1)
    expect(r.sent.bytes).toBeLessThan(2_000)
  })

  it('no spawn on the relays: 0, no line', async () => {
    const r = relay(walk(key(), AS_OF - DAY_S, 3))
    expect(await countChainAt(reader(r), newTallyCache(), key(), AS_OF)).toBe(0)
  })
})

describe('the budget and pacing', () => {
  it('a spent budget is no number, never a throw, and stops asking', async () => {
    const pk = key()
    const r = relay(walk(pk, AS_OF - 10 * DAY_S, 3_000, 60))
    const census = await loadCensus(r.ask, null, AS_OF)
    const rd = reader(r, { counts: 1, events: 50 })
    expect(await countChainAt(rd, newTallyCache(), pk, AS_OF, { census })).toBeNull()
    expect(rd.meter.counts).toBeLessThanOrEqual(2)
    expect(rd.meter.events).toBeLessThanOrEqual(50 + 64)
  })

  it('a count of a long chain keeps well inside the ticker\'s hourly budget, and its pace holds questions back', async () => {
    const pk = key()
    const r = relay(walk(pk, AS_OF - 10 * DAY_S, 5_000, 60))
    const census = await loadCensus(r.ask, null, AS_OF)
    let clock = 0
    const slept: number[] = []
    const rd = new Reader(r.ask, r.count, { ...TICKER_BUDGET, perMin: 3 }, () => clock, async (ms) => { slept.push(ms); clock += ms })
    expect(await countChainAt(rd, newTallyCache(), pk, AS_OF, { census })).toBe(5_001)
    expect(rd.meter.counts).toBeLessThan(TICKER_BUDGET.counts / 20)
    expect(rd.meter.events).toBeLessThan(TICKER_BUDGET.events / 2)
    // More than three questions, three a minute: it waited.
    expect(slept.length).toBeGreaterThan(0)
  })

  it('keeps at most TICKER_CHAINS_KEPT chains', async () => {
    const keys = Array.from({ length: TICKER_CHAINS_KEPT + 4 }, key)
    const r = relay(keys.flatMap((pk, i) => walk(pk, AS_OF - DAY_S + i, 3)))
    const cache = newTallyCache()
    const rd = reader(r, { counts: 10_000, events: 10_000 })
    for (const pk of keys) expect(await countChainAt(rd, cache, pk, AS_OF)).toBe(4)
    expect(cache.chains.size).toBe(TICKER_CHAINS_KEPT)
  })
})

describe('a strict budget, and the site\'s', () => {
  it('a read that could bring more than is left is never sent; what was read never passes the budget', async () => {
    const pk = key()
    const long = walk(pk, AS_OF - 10 * DAY_S, 3_000, 60)
    const r = relay(long)
    const census = await loadCensus(r.ask, null, AS_OF)
    const reqs = r.sent.reqs
    const before = r.sent.events
    // Room for one head window, not two.
    const rd = reader(r, { counts: 100, events: HEAD_WINDOW + 10, strict: true, relays: 1 })
    expect(await countChainAt(rd, newTallyCache(), pk, AS_OF, { census })).toBeNull()
    expect(rd.meter.events).toBeLessThanOrEqual(HEAD_WINDOW + 10)
    expect(r.sent.events - before).toBe(rd.meter.events)
    // Two relays to answer: a window could bring twice its limit, so not even the first is sent.
    const rd2 = reader(r, { counts: 100, events: HEAD_WINDOW + 10, strict: true, relays: 2 })
    const reqs2 = r.sent.reqs
    expect(await countChainAt(rd2, newTallyCache(), pk, AS_OF, { census })).toBeNull()
    expect(rd2.meter.events).toBe(0)
    expect(r.sent.reqs).toBe(reqs2)
    expect(r.sent.reqs).toBeGreaterThan(reqs)
  })

  it('the ticker\'s budgets are strict; the site\'s is smaller, and keeps fewer chains', async () => {
    expect(TICKER_BUDGET.strict && SITE_TICKER_BUDGET.strict).toBe(true)
    expect(SITE_TICKER_BUDGET.counts).toBeLessThan(TICKER_BUDGET.counts)
    expect(SITE_TICKER_BUDGET.events).toBeLessThan(TICKER_BUDGET.events)
    const keys = Array.from({ length: SITE_TICKER_CHAINS_KEPT + 3 }, key)
    const r = relay(keys.flatMap((pk, i) => walk(pk, AS_OF - DAY_S + i, 3)))
    const cache = newTallyCache()
    const rd = reader(r, { ...SITE_TICKER_BUDGET, counts: 10_000, events: 10_000 })
    for (const pk of keys) expect(await countChainAt(rd, cache, pk, AS_OF, { keep: SITE_TICKER_CHAINS_KEPT })).toBe(4)
    expect(cache.chains.size).toBe(SITE_TICKER_CHAINS_KEPT)
    // A long chain's first count fits in the site's hour, with room for more.
    const pk = key()
    const r2 = relay(walk(pk, AS_OF - 10 * DAY_S, 5_000, 60))
    const census = await loadCensus(r2.ask, null, AS_OF)
    const site = reader(r2, SITE_TICKER_BUDGET)
    expect(await countChainAt(site, newTallyCache(), pk, AS_OF, { census, keep: SITE_TICKER_CHAINS_KEPT })).toBe(5_001)
    expect(site.meter.events).toBeLessThan(SITE_TICKER_BUDGET.events / 2)
  })
})

describe('when a count is asked, and the moments kept', () => {
  it('the stream box counts every new moment; the site only once the tape moved SITE_RECOUNT_S on', () => {
    const pts = [{ at: 1_000, n: 7 }]
    expect(countDue(pts, 1_000, false)).toBe(false)
    expect(countDue(pts, 1_060, false)).toBe(true)
    expect(countDue(pts, 1_060, true)).toBe(false)
    expect(countDue(pts, 1_000 + SITE_RECOUNT_S, true)).toBe(true)
    // A count from later on tape (a tape that started later) never stops one now.
    expect(countDue(pts, 900, true)).toBe(true)
  })

  it('a count asked earlier on tape lets every later moment go; an answer for a moment let go is dropped', () => {
    const pts = [{ at: 100, n: 5 }, { at: 200, n: 9 }, { at: 300, n: 12 }]
    const next = askedAt(pts, 150)
    expect(next).toEqual([{ at: 100, n: 5 }, { at: 150, n: null }])
    expect(answeredAt(next, 150, 6)).toEqual([{ at: 100, n: 5 }, { at: 150, n: 6 }])
    expect(answeredAt(next, 300, 12)).toBe(next)
    expect(askedAt(Array.from({ length: 20 }, (_, i) => ({ at: i, n: i })), 100)).toHaveLength(CHAIN_POINTS_KEPT)
  })
})

describe('one cache with the stats', () => {
  it('a head the stats read for good, before the moment, is taken as it is: not read again', async () => {
    const pk = key()
    const long = walk(pk, AS_OF - 10 * DAY_S, 4_000, 60)
    const r = relay(long)
    const census = await loadCensus(r.ask, null, AS_OF)
    const stats = newTallyCache()
    await countByTally(new Reader(r.ask, r.count, undefined, () => 0, noWait), census, AS_OF, null, stats)
    const head = stats.chains.get(long[0].id)!.head
    expect(head.done).toBe(true)
    const own = await (async () => {
      const r2 = relay(long)
      await countChainAt(reader(r2), newTallyCache(), pk, AS_OF, { census })
      return r2.sent.events
    })()
    const before = r.sent.events
    const cache = newTallyCache()
    expect(await countChainAt(reader(r), cache, pk, AS_OF, { census, shared: stats })).toBe(4_001)
    expect(cache.chains.get(long[0].id)!.head).toBe(head)
    expect(r.sent.events - before).toBeLessThan(own)
  }, 60_000)

  it('the current spawn comes from the census when it was read past the moment, with nothing asked', async () => {
    const pk = key()
    const chain = walk(pk, AS_OF - DAY_S, 3)
    const r = relay(chain)
    const census = await loadCensus(r.ask, null, AS_OF)
    const before = r.sent.reqs
    expect((await currentSpawn(reader(r), pk, AS_OF, census))?.id).toBe(chain[0].id)
    expect(r.sent.reqs).toBe(before)
  })
})

describe('chainLengthAt', () => {
  it('the newest point at or before the moment; nothing while it is counted; nothing before the first', () => {
    const c = { pubkey: 'k', points: [{ at: 100, n: 5 }, { at: 200, n: 9 }, { at: 300, n: null }] }
    expect(chainLengthAt(c, 50)).toBe(0)
    expect(chainLengthAt(c, 150)).toBe(5)
    expect(chainLengthAt(c, 250)).toBe(9)
    expect(chainLengthAt(c, 350)).toBe(0)
    expect(chainLengthAt(undefined, 350)).toBe(0)
  })
})
