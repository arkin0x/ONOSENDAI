/**
 * presenceScan.test.ts - everyone near you is found, however busy one of
 * them is (arkinox, 2026-12-03: "Sometimes its empty. sometimes an avatar
 * right next to me isnt listed").
 *
 * The neighborhood below is the one measured that day at his position on
 * relay.onosendai.tech, in shape: his own walking filled the 500 newest
 * actions there, and every other person standing in the neighborhood (the
 * nearest idle for hours, the others for days) came only after.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

// The device's store (lib/kvStore.ts) as IndexedDB would hold it.
const kv = vi.hoisted(() => new Map<string, string>())
vi.mock('../kvStore', () => ({
  kvGet: (k: string) => kv.get(k) ?? null,
  kvSet: (k: string, v: string) => { kv.set(k, v) },
  kvMode: () => 'idb',
}))
import type { Filter } from 'nostr-tools/filter'
import type { NostrEvent } from '../events'
import {
  ACTORS_KEY, ACTORS_REREAD_MS, AUTHORS_PER_ASK, FIRST_LIMIT, ROUND_LIMIT, ROUNDS_PER_GROUP, SPAWN_PAGE, SPAWN_PAGES, forgetActors, knownActors, scanNeighborhood,
} from '../presenceScan'
import { fakeRelay, type FakeRelay } from './fakeActionRelay'

const KIND = 3333
const HERE = { X: '25200497907045552', Y: '36003453695486078', Z: '14837699276459992' }
const FAR = { X: '9', Y: '9', Z: '9' }
const around = (v: string): string[] => [-1n, 0n, 1n].map((d) => String(BigInt(v) + d))
const FILTER: Filter = { kinds: [KIND], '#X': around(HERE.X), '#Y': around(HERE.Y), '#Z': around(HERE.Z) }

const pk = (c: string): string => c.repeat(64).slice(0, 64)
const ME = pk('e')
const XOR = pk('d')
const NEAR_A = pk('c')
const NEAR_B = pk('b')
const FARAWAY = pk('f')
const NOW = 1_796_306_133

let n = 0
function action(pubkey: string, createdAt: number, at = HERE, type = 'hop'): NostrEvent {
  n++
  return {
    id: n.toString(16).padStart(64, '0'), pubkey, kind: KIND, created_at: createdAt, content: '', sig: '0'.repeat(128),
    tags: [['A', type], ['X', at.X], ['Y', at.Y], ['Z', at.Z], ['S', `${at.X}-${at.Y}-${at.Z}`]],
  }
}
const run = (pubkey: string, count: number, newest: number, step = 50, at = HERE): NostrEvent[] =>
  Array.from({ length: count }, (_, i) => action(pubkey, newest - i * step, at))

/** The neighborhood of 2026-12-03, and a few spawns: everyone who could be there. */
function measured(): NostrEvent[] {
  return [
    ...run(ME, 1200, NOW - 5_000, 50),
    ...run(XOR, 33, NOW - 32_850, 120),
    ...run(NEAR_A, 363, NOW - 164_000, 60),
    ...run(NEAR_B, 104, NOW - 225_000, 60),
    ...run(FARAWAY, 50, NOW - 100, 10, FAR),
    // Everyone spawns where their key says, far from here.
    ...[ME, XOR, NEAR_A, NEAR_B, FARAWAY, pk('a'), pk('9')].map((p, i) => action(p, NOW - 3_000_000 + i, FAR, 'spawn')),
  ]
}

function scan(relay: FakeRelay, over: Partial<Parameters<typeof scanNeighborhood>[0]> = {}) {
  const seen: NostrEvent[] = []
  const done = scanNeighborhood({
    filter: FILTER, me: ME, skip: new Set(), ask: relay.ask, onEvents: (evs) => seen.push(...evs),
    actors: () => knownActors(relay.ask), ...over,
  })
  return { done, seen }
}

/** Each author's newest action among `events`. */
const newestBy = (events: NostrEvent[]): Map<string, number> => {
  const m = new Map<string, number>()
  for (const e of events) m.set(e.pubkey, Math.max(m.get(e.pubkey) ?? 0, e.created_at))
  return m
}

beforeEach(() => { forgetActors(); kv.clear(); n = 0 })

describe('the bug: one question for the newest 500', () => {
  it('names only you where you walk, though three people stand in the neighborhood', async () => {
    const relay = fakeRelay(measured())
    const [answer] = await relay.ask({ ...FILTER, limit: 500 })
    expect(new Set(answer.events.map((e) => e.pubkey))).toEqual(new Set([ME]))
  })
})

describe('scanNeighborhood', () => {
  it('finds XOR and the two others behind your own run, each at their newest action here', async () => {
    const relay = fakeRelay(measured())
    const { done, seen } = scan(relay)
    const res = await done
    expect(res).toMatchObject({ answered: true, complete: true })
    const newest = newestBy(seen)
    expect([...newest.keys()].sort()).toEqual([ME, XOR, NEAR_A, NEAR_B].sort())
    expect(newest.get(XOR)).toBe(NOW - 32_850)
    expect(newest.get(NEAR_A)).toBe(NOW - 164_000)
    expect(newest.get(NEAR_B)).toBe(NOW - 225_000)
    expect(newest.has(FARAWAY)).toBe(false)
  })

  it('never asks about you or the people already in hand by author, and every filter keeps to three tags', async () => {
    const relay = fakeRelay(measured())
    await scan(relay, { skip: new Set([XOR]) }).done
    const byAuthor = relay.asked.filter((f) => f.authors && !(f['#A'] as string[] | undefined)?.includes('spawn'))
    expect(byAuthor.length).toBeGreaterThan(0)
    for (const f of byAuthor) {
      expect(f.authors).not.toContain(ME)
      expect(f.authors).not.toContain(XOR)
      expect(f.authors!.length).toBeLessThanOrEqual(AUTHORS_PER_ASK)
    }
    for (const f of relay.asked) expect(Object.keys(f).filter((k) => k.startsWith('#')).length).toBeLessThanOrEqual(3)
  })

  it('is one question for a quiet neighborhood: no spawns read, nobody asked about by author', async () => {
    const relay = fakeRelay([...run(XOR, 5, NOW - 100), ...run(NEAR_B, 3, NOW - 900)])
    const { done, seen } = scan(relay)
    expect(await done).toMatchObject({ answered: true, complete: true })
    expect([...newestBy(seen).keys()].sort()).toEqual([XOR, NEAR_B].sort())
    expect(relay.asked).toHaveLength(1)
    expect(relay.asked[0].limit).toBe(FIRST_LIMIT)
  })

  it('a busy neighbor costs a round, not the answer: asked again without the people it named', async () => {
    // Your run fills the first answer; the first neighbor's run fills the first round of the group.
    const relay = fakeRelay([...measured(), ...run(NEAR_A, 400, NOW - 33_000, 1)])
    const { done, seen } = scan(relay)
    expect(await done).toMatchObject({ complete: true })
    expect([...newestBy(seen).keys()].sort()).toEqual([ME, XOR, NEAR_A, NEAR_B].sort())
    const rounds = relay.asked.filter((f) => f.limit === ROUND_LIMIT)
    expect(rounds.length).toBeGreaterThan(1)
    expect(rounds[rounds.length - 1].authors).not.toContain(NEAR_A)
  })

  it('says it did not answer when no relay did, and that it did not finish when the spawns could not be read', async () => {
    const relay = fakeRelay(measured())
    relay.answering = false
    expect(await scan(relay).done).toMatchObject({ answered: false, complete: false })
    relay.answering = true
    expect(await scan(relay, { actors: async () => null }).done).toMatchObject({ answered: true, complete: false })
  })

  it('a catch-up asks only from `since` on, and finds someone who arrived since behind your run', async () => {
    const relay = fakeRelay(measured())
    await scan(relay).done
    relay.events.push(...run(ME, 300, NOW + 400, 1), action(pk('7'), NOW + 50), action(pk('7'), NOW - 3_000_000 + 99, FAR, 'spawn'))
    relay.asked.length = 0
    forgetActors()
    const { done, seen } = scan(relay, { since: NOW, skip: new Set([XOR, NEAR_A, NEAR_B]) })
    expect(await done).toMatchObject({ complete: true })
    expect(newestBy(seen).get(pk('7'))).toBe(NOW + 50)
    for (const f of relay.asked) if (!(f['#A'] as string[] | undefined)?.includes('spawn')) expect(f.since).toBe(NOW)
  })
})

describe('a busy spot', () => {
  it('is not finished while a group is still full after its rounds: the names left come back, and carrying on finds them', async () => {
    // Ten neighbors, each with a run of actions newer than the next one's: every round names exactly one of them.
    const busy = Array.from({ length: ROUNDS_PER_GROUP + 4 }, (_, k) => pk((k + 1).toString(16)).replace(/^./, 'a'))
    const relay = fakeRelay([
      ...run(ME, 300, NOW - 10, 1),
      ...busy.flatMap((p, k) => run(p, ROUND_LIMIT + 5, NOW - 1_000 - k * 1_000, 1)),
      ...run(XOR, 3, NOW - 50_000),
      ...[ME, XOR, ...busy].map((p, i) => action(p, NOW - 3_000_000 + i, FAR, 'spawn')),
    ])
    const { done, seen } = scan(relay)
    const res = await done
    expect(res.complete).toBe(false)
    expect(res.rest.length).toBeGreaterThan(0)
    expect(res.rest).toContain(XOR)
    expect(newestBy(seen).has(XOR)).toBe(false)
    // The next search carries on with only those names: no first question, no spawns.
    relay.asked.length = 0
    const more = scan(relay, { resume: res.rest, skip: new Set(newestBy(seen).keys()) })
    const res2 = await more.done
    expect(res2).toMatchObject({ complete: true, rest: [] })
    expect(newestBy(more.seen).get(XOR)).toBe(NOW - 50_000)
    for (const f of relay.asked) {
      expect(f.authors).toBeDefined()
      for (const a of f.authors!) expect(res.rest).toContain(a)
    }
  })

  it('a quick look is the first question only, never by author', async () => {
    const relay = fakeRelay(measured())
    const { done } = scan(relay, { byAuthor: false })
    expect(await done).toMatchObject({ complete: true })
    expect(relay.asked).toHaveLength(1)
  })
})

describe('an overtaken search', () => {
  it('asks nothing more once nobody wants its answer', async () => {
    const relay = fakeRelay(measured())
    let over = false
    const { done } = scan(relay, { stopped: () => over, onEvents: () => { over = true } })
    expect(await done).toMatchObject({ answered: true, complete: false })
    // Only the first question: no spawns read, nobody asked about by author.
    expect(relay.asked).toHaveLength(1)
  })
})

describe('knownActors', () => {
  it('pages back through every spawn, then only asks for newer ones while fresh', async () => {
    const spawns = Array.from({ length: SPAWN_PAGE * 2 + 7 }, (_, i) => action(i.toString(16).padStart(64, '0'), 1_790_000_000 + i, FAR, 'spawn'))
    const relay = fakeRelay(spawns)
    const got = await knownActors(relay.ask, 0)
    expect(got).toHaveLength(SPAWN_PAGE * 2 + 7)
    expect(relay.asked).toHaveLength(3)
    relay.asked.length = 0
    expect(await knownActors(relay.ask, 1000)).toHaveLength(SPAWN_PAGE * 2 + 7)
    expect(relay.asked).toHaveLength(0)
    // Stale: asks only from the newest spawn held.
    relay.events.push(action(pk('5'), 1_790_002_000, FAR, 'spawn'))
    expect(await knownActors(relay.ask, 60 * 60 * 1000)).toContain(pk('5'))
    expect(relay.asked[0].since).toBe(1_790_000_000 + SPAWN_PAGE * 2 + 6 - 60)
  })

  it('is null when no relay answers and nothing is held', async () => {
    const relay = fakeRelay([])
    relay.answering = false
    expect(await knownActors(relay.ask, 0)).toBeNull()
  })

  it('keeps the keys on the device, so the next visit asks only for the newer spawns', async () => {
    const spawns = Array.from({ length: SPAWN_PAGE + 3 }, (_, i) => action(i.toString(16).padStart(64, '0'), 1_790_000_000 + i, FAR, 'spawn'))
    const relay = fakeRelay(spawns)
    expect(await knownActors(relay.ask, 1_000)).toHaveLength(SPAWN_PAGE + 3)
    expect(kv.has(ACTORS_KEY)).toBe(true)
    // A reload: nothing in memory, the device's copy read.
    forgetActors()
    relay.asked.length = 0
    relay.events.push(action(pk('5'), 1_790_009_000, FAR, 'spawn'))
    const again = await knownActors(relay.ask, 2_000)
    expect(again).toHaveLength(SPAWN_PAGE + 4)
    expect(relay.asked).toHaveLength(1)
    expect(relay.asked[0].since).toBe(1_790_000_000 + SPAWN_PAGE + 2 - 60)
  })

  it('reads every spawn again once what the device keeps is a week old', async () => {
    const relay = fakeRelay([action(pk('5'), 1_790_000_000, FAR, 'spawn')])
    await knownActors(relay.ask, 1_000)
    forgetActors()
    relay.asked.length = 0
    await knownActors(relay.ask, 1_000 + ACTORS_REREAD_MS)
    expect(relay.asked).toHaveLength(1)
    expect(relay.asked[0].since).toBeUndefined()
  })

  it('stops at the page cap, keeps what it read, and carries on from the oldest spawn read: no page read twice', async () => {
    const total = SPAWN_PAGE * SPAWN_PAGES + 7
    const spawns = Array.from({ length: total }, (_, i) => action(i.toString(16).padStart(64, '0'), 1_790_000_000 + i, FAR, 'spawn'))
    const relay = fakeRelay(spawns)
    const first = await knownActors(relay.ask, 1_000)
    expect(relay.asked).toHaveLength(SPAWN_PAGES)
    expect(first!.length).toBeGreaterThan(SPAWN_PAGE * (SPAWN_PAGES - 1))
    expect(first!.length).toBeLessThan(total)
    // Kept, with where it stopped.
    expect(JSON.parse(kv.get(ACTORS_KEY)!).todo).toHaveLength(1)
    const lastUntil = relay.asked[relay.asked.length - 1].until!
    relay.asked.length = 0
    // The next search, still fresh: only the rest, from where the last read stopped.
    expect(await knownActors(relay.ask, 2_000)).toHaveLength(total)
    expect(relay.asked).toHaveLength(1)
    expect(relay.asked[0].until).toBeLessThan(lastUntil)
    expect(relay.asked[0].since).toBeUndefined()
    // Then nothing until it is stale.
    relay.asked.length = 0
    await knownActors(relay.ask, 3_000)
    expect(relay.asked).toHaveLength(0)
    expect(JSON.parse(kv.get(ACTORS_KEY)!).todo).toEqual([])
  })

  it('pages each relay on its own answer: one old spawn on a second relay skips nothing of the first', async () => {
    const main = fakeRelay(Array.from({ length: SPAWN_PAGE * 2 + 40 }, (_, i) => action(i.toString(16).padStart(64, '0'), 1_790_000_000 + i, FAR, 'spawn')))
    const other = fakeRelay([action(pk('7'), 1_787_511_895, FAR, 'spawn')])
    const both = async (f: Filter) => [...await main.ask(f), ...await other.ask(f)]
    const got = await knownActors(both, 1_000)
    expect(got).toHaveLength(SPAWN_PAGE * 2 + 41)
  })

  it('a relay that ignores `until` is not followed: the read still ends, with everything', async () => {
    const main = fakeRelay(Array.from({ length: SPAWN_PAGE * 2 + 40 }, (_, i) => action(i.toString(16).padStart(64, '0'), 1_790_000_000 + i, FAR, 'spawn')))
    const deaf = fakeRelay(Array.from({ length: SPAWN_PAGE + 100 }, (_, i) => action(('f' + i.toString(16)).padStart(64, '0'), 1_790_000_000 + i * 3, FAR, 'spawn')))
    const both = async (f: Filter) => {
      const { until: _ignored, ...rest } = f
      return [...await main.ask(f), ...await deaf.ask(rest)]
    }
    const got = await knownActors(both, 1_000)
    expect(main.asked.length).toBeLessThan(SPAWN_PAGES)
    expect(got).toEqual(expect.arrayContaining(main.events.map((e) => e.pubkey)))
    expect(JSON.parse(kv.get(ACTORS_KEY)!).todo).toEqual([])
  })
})
