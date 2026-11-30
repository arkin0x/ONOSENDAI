/**
 * chainTally.test.ts: CYBERSPACE STATS counted without reading whole chains
 * (lib/tv/chainTally, cyberspaceStats countByTally). Against a relay that
 * answers REQ (newest first, at most RELAY_CAP an answer) and COUNT, the
 * counts are the full read's (countStats over every event), a chain spawned
 * before any window is ranked with its true count, and no chain is read whole.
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
import { DAY_S, arrivalTimes, bagRecord, dropUnlistedV1Hops, objectRecord, deletionOf, type BagRecord, type Deletion, type ObjectRecord } from '../../countingRules'
import { NO_BROADCAST } from '../../noBroadcast'
import type { RelayAnswer } from '../../relayOutcome'
import { loadCensus } from '../stats'
import { HEAD_MAX, Reader, TAG_EPOCH, TAIL_K, newTallyCache, type Count } from '../chainTally'
import { asOfHour, boardFor, boardKeys, countByTally, countStats, rankRows, type StatsSnapshot } from '../cyberspaceStats'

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
  const sent = { reqs: 0, counts: 0, events: 0, bytes: 0, ids: new Map<string, number>() }
  const ask = async (f: Filter): Promise<RelayAnswer[]> => {
    sent.reqs++
    const out: NostrEvent[] = []
    const limit = Math.min(f.limit ?? RELAY_CAP, RELAY_CAP)
    for (const e of sorted) { if (out.length >= limit) break; if (matchFilter(f, e as never)) out.push(e) }
    sent.events += out.length
    for (const e of out) { sent.bytes += JSON.stringify(e).length; sent.ids.set(e.id, (sent.ids.get(e.id) ?? 0) + 1) }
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

/** The boards from the relay (countByTally), and from every event at once (countStats), for the same hour. */
async function both(events: NostrEvent[], opts: { counts?: boolean; list?: ReadonlySet<string> | null } = {}) {
  const r = relay(events, opts.counts ?? true)
  const census = await loadCensus(r.ask, null, AS_OF)
  const reads = { ...r.sent, ids: new Map(r.sent.ids) }
  const reader = new Reader(r.ask, r.count, undefined, () => 0, noWait)
  const cache = newTallyCache()
  const tally = await countByTally(reader, census, AS_OF, opts.list ?? null, cache)
  const list = opts.list ?? null
  const actions = events.filter((e) => e.kind === 3333)
  const kept = list?.size ? dropUnlistedV1Hops(actions, list) : actions
  const bags = events.map(bagRecord).filter((b): b is BagRecord => b !== null)
  const objects = events.map(objectRecord).filter((o): o is ObjectRecord => o !== null)
  const deletions = events.map(deletionOf).filter((d): d is Deletion => d !== null)
  const full = await countStats({ actions: kept, bags, objects, deletions, arrivals: arrivalTimes(kept), v1Hops: list }, AS_OF, 0)
  return { tally, full, reader, relay: r, census, cache, censusReads: reads }
}

/** The top `n` of a ranking map, as [key, value], ties by key. */
const top = (m: Map<string, number>, n = 25): Array<[string, number]> => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n)

describe('LONGEST CHAIN: a chain spawned before any read window is ranked with its true count', () => {
  it('a 3,000-action chain from a month ago, under 30,000 newer events by others, is first with 3,001; nothing read whole', async () => {
    const old = key()
    const long = walk(old, AS_OF - 30 * DAY_S, 3000, 300)
    // Far more events than the old whole read's 25,000, all newer than the long chain's spawn.
    const busy = Array.from({ length: 12 }, () => key())
    const noise = busy.flatMap((pk, i) => walk(pk, AS_OF - 20 * DAY_S + i * 600, 2500, 30))
    const people = Array.from({ length: 6 }, (_, i) => walk(key(), AS_OF - (i + 1) * DAY_S, 10 + i * 7))
    const events = [...long, ...noise, ...people.flat()]
    const { tally, full, reader, relay: r, censusReads } = await both(events)
    expect(tally.chain.get(old)).toBe(3001)
    expect(top(tally.chain, 6)).toEqual(top(full.chain, 6))
    expect(top(tally.chain)[0]).toEqual([old, 3001])
    // No chain read whole: at most its head and its tail of the long one, and the same for each of the others counted.
    const read = r.sent.events - censusReads.events
    expect(reader.meter.events).toBe(read)
    const ofLong = new Set(long.map((e) => e.id))
    const longRead = [...r.sent.ids].filter(([id]) => ofLong.has(id) && !censusReads.ids.has(id)).length
    expect(longRead).toBeLessThanOrEqual(HEAD_MAX + TAIL_K)
    expect(longRead).toBeLessThan(long.length / 10)
    // Of 45,000 events, a few thousand at most, and the questions bounded.
    expect(read).toBeLessThan(events.length / 10)
    expect(reader.meter.counts).toBeLessThan(400)
  }, 60_000)

  it('the same boards as reading everything: a fork, a gap, a respawner, a newcomer, tagged tutorial moves, bags', async () => {
    const [arkinox, p1, p2, forker, gapper, phoenix, fresh, tutor, tutorOnly, veteran] = Array.from({ length: 10 }, key)
    const forked = walk(forker, AS_OF - 20 * DAY_S, 30)
    const fork = hopEvent({ pubkey: forker, createdAt: AS_OF - 3 * DAY_S, genesisId: forked[0].id, previousId: forked[5].id, c: forked[6].tags.find((t) => t[0] === 'c')![1], to: { x: 1n, y: 2n, z: 3n } })
    const gapped = walk(gapper, AS_OF - 20 * DAY_S, 12)
    const events = [
      ...walk(arkinox, AS_OF - 40 * DAY_S, 400, 3000),
      ...walk(p1, AS_OF - 2 * DAY_S, 9),
      ...walk(p2, AS_OF - 9 * DAY_S, 6),
      ...forked, fork,
      ...gapped.filter((_, i) => i !== 4),
      ...walk(phoenix, AS_OF - 25 * DAY_S, 1), ...walk(phoenix, AS_OF - 15 * DAY_S, 2), ...walk(phoenix, AS_OF - 5 * DAY_S, 1),
      ...walk(fresh, AS_OF - DAY_S, 0),
      // A tutorial of 60 tagged moves first, then 200 untagged: the 61 tagged never count.
      ...walk(tutor, AS_OF - 10 * DAY_S, 260, 600, (i) => i <= 60),
      // Spawned before the tutorial existed (TAG_EPOCH), met it 380 moves on: its 11 tagged moves never count either.
      ...walk(veteran, AS_OF - 40 * DAY_S, 430, 8000, (i) => i >= 380 && i <= 390),
      // Only tagged moves this fortnight: on no board.
      ...walk(tutorOnly, AS_OF - 3 * DAY_S, 20, 600, () => true),
      // Signed after AS OF: not counted.
      ...walk(key(), AS_OF + 60, 50),
      { id: nextId(), pubkey: p1, created_at: AS_OF - DAY_S, kind: 33330, tags: [['d', 'x'], ['encrypted', 'y']], content: '', sig: '' },
    ]
    const { tally, full } = await both(events)
    expect(top(tally.chain)).toEqual(top(full.chain))
    expect(tally.chain.get(tutor)).toBe(200)
    expect(walk(veteran, AS_OF - 40 * DAY_S, 0)[0].created_at).toBeLessThan(TAG_EPOCH)
    expect(tally.chain.get(veteran)).toBe(420)
    expect(tally.chain.get(forker)).toBeUndefined()
    expect(tally.chain.get(gapper)).toBe(4)
    expect(tally.respawns).toEqual(full.respawns)
    expect(tally.respawns.get(phoenix)).toBe(2)
    expect(tally.active).toEqual([...full.active].sort())
    expect(tally.activeBefore).toEqual([...full.activeBefore].sort())
    expect(tally.active).not.toContain(tutorOnly)
    expect(tally.arrivals).toEqual(full.arrivals)
    expect(tally.bags).toEqual(full.bags)
    expect(tally.missing).toBeUndefined()
  }, 60_000)

  it('a fork among the newest moves of a long chain counts nothing; a gap there cuts what follows it', async () => {
    const [forker, gapper] = [key(), key()]
    const forked = walk(forker, AS_OF - 30 * DAY_S, 1000, 600)
    const fork = hopEvent({ pubkey: forker, createdAt: forked[998].created_at + 1, genesisId: forked[0].id, previousId: forked[997].id, c: forked[998].tags.find((t) => t[0] === 'c')![1], to: { x: 1n, y: 2n, z: 3n } })
    const gapped = walk(gapper, AS_OF - 30 * DAY_S, 1000, 600).filter((_, i) => i !== 990)
    const { tally, full } = await both([...forked, fork, ...gapped])
    expect(full.chain.get(forker)).toBeUndefined()
    expect(tally.chain.get(forker)).toBeUndefined()
    expect(full.chain.get(gapper)).toBe(990)
    expect(tally.chain.get(gapper)).toBe(990)
  }, 60_000)

  it('a stop in a chain\'s first moves is counted exactly, however long the chain went on (the 2026-09 breaks)', async () => {
    const pk = key()
    const chain = walk(pk, AS_OF - 60 * DAY_S, 800, 600)
    // The eleventh claims to start somewhere it was not: the chain breaks there, and the 790 after it count nothing.
    const broken = chain.map((e, i) => (i === 11 ? { ...e, tags: e.tags.map((t) => (t[0] === 'c' ? ['c', positionHex({ x: 1n, y: 1n, z: 1n }, 0)] : t)) } : e))
    const { tally, full, relay: r } = await both(broken)
    expect(full.chain.get(pk)).toBe(11)
    expect(tally.chain.get(pk)).toBe(11)
    expect(r.sent.events).toBeLessThan(200)
  }, 60_000)

  it('counted again an hour on, an unchanged chain reads nothing but its count', async () => {
    const pk = key()
    const events = [...walk(pk, AS_OF - 30 * DAY_S, 2000, 600), ...Array.from({ length: 4 }, () => walk(key(), AS_OF - 2 * DAY_S, 5)).flat()]
    const { census, cache, relay: r } = await both(events)
    const before = r.sent.events
    const again = new Reader(r.ask, r.count, undefined, () => 0, noWait)
    const snap = await countByTally(again, census, AS_OF + 3600, null, cache)
    expect(snap.chain.get(pk)).toBe(2001)
    // The probes' newest events only (one each), no head and no tail again.
    expect(r.sent.events - before).toBeLessThanOrEqual(10)
  }, 60_000)
})

describe('no COUNT: LONGEST CHAIN and ACTIVE USERS are left out, never guessed, and nothing is read instead', () => {
  it('a relay without NIP-45', async () => {
    const pk = key()
    const events = [...walk(pk, AS_OF - 30 * DAY_S, 2000, 600), ...walk(key(), AS_OF - 30 * DAY_S, 1), ...walk(key(), AS_OF - 2 * DAY_S, 3)]
    const { tally, relay: r, censusReads } = await both(events, { counts: false })
    expect(tally.missing).toEqual(['longest-chain', 'active-users'])
    expect(boardFor('longest-chain', tally, { isAgent: () => false })).toBeNull()
    expect(boardFor('active-users', tally, { isAgent: () => false })).toBeNull()
    expect(boardFor('new-arrivals', tally, { isAgent: () => false })).not.toBeNull()
    expect(r.sent.events - censusReads.events).toBe(0)
  }, 30_000)
})

describe('privacy: the board\'s rules hold', () => {
  it('a blocked key and an agent are off the ranking; a row is a key and a number, never a place', async () => {
    const keys = Array.from({ length: 6 }, key)
    const events = keys.flatMap((pk, i) => walk(pk, AS_OF - 30 * DAY_S, 100 + i * 50, 600))
    const { tally } = await both(events)
    const [agent, blocked] = [keys[5], keys[4]]
    const rows = rankRows(tally.chain, tally.arrivals, { isAgent: (pk) => pk === agent, hidden: (pk) => pk === blocked })
    expect(rows.map((r) => r.pubkey)).toEqual([keys[3], keys[2], keys[1], keys[0]])
    const board = boardFor('longest-chain', tally as StatsSnapshot, { isAgent: () => false })!
    expect(boardKeys(board)).toHaveLength(5)
    expect(JSON.stringify(board)).not.toMatch(/"(c|C|S|X|Y|Z)"|coord|sector/i)
  }, 30_000)
})
