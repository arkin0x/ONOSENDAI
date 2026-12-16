/**
 * lootSync.test.ts - the bag lists keep every bag on the device and ask the
 * relay only for what changed (owner, 2026-12-09: bags "should also be stored
 * locally in a durable indexeddb so we arent constantly fetching them").
 *
 * Every visit read every bag in full again (325 bags, 5.7 MB), and on a slow
 * link again at every retry. Now, once the canonical relay has answered a
 * whole read for a relay set, a backfill asks for the bags signed since that
 * answer, less a day for stragglers (owner), and for the deletions of bags
 * since then, which take their rows down. A whole read comes again when the
 * player is idle and the socket owes nothing, at most hourly, for an old bag
 * made live late (owner), and regardless once a day.
 */

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const g = globalThis as { localStorage?: unknown }
  if (typeof g.localStorage === 'undefined') {
    const mem = new Map<string, string>()
    g.localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, String(v)) },
      removeItem: (k: string) => { mem.delete(k) },
      clear: () => { mem.clear() },
    }
  }
})

type Ev = { id: string; kind: number; pubkey: string; created_at: number; d?: string; tags: string[][] }
/** What the relay holds: bags (kind 33330) and deletions (kind 5). */
const held: { bags: Ev[]; deletions: Ev[] } = { bags: [], deletions: [] }
/** Every filter asked, in order. */
const asked: Array<Record<string, unknown>> = []
let owes = 0
/** The next bag reads fail as unreachable while set. */
let failBags = false
/** The next page past the first (a read with `until`) fails as unreachable, once. */
let failNextPage = false

vi.mock('../../lib/relay', () => ({
  CYBERSPACE_RELAY: 'wss://relay.onosendai.tech/',
  query: vi.fn(async () => []),
  queryChecked: vi.fn(async (f: Record<string, unknown>) => {
    asked.push(f)
    const kinds = (f.kinds as number[]) ?? []
    const since = typeof f.since === 'number' ? f.since : -Infinity
    const until = typeof f.until === 'number' ? f.until : Infinity
    const limit = typeof f.limit === 'number' ? f.limit : Infinity
    const from = kinds.includes(5) ? held.deletions : held.bags
    if (failBags && !kinds.includes(5)) return { events: [], trouble: 'unreachable' }
    if (failNextPage && !kinds.includes(5) && typeof f.until === 'number') { failNextPage = false; return { events: [], trouble: 'unreachable' } }
    // As a relay answers: newest first, `since` and `until` inclusive, at most `limit`.
    return { events: from.filter((e) => e.created_at >= since && e.created_at <= until).sort((a, b) => b.created_at - a.created_at).slice(0, limit), trouble: null }
  }),
  subscribe: vi.fn(() => () => {}),
  onCanonicalSignIn: vi.fn(() => () => {}),
  onResume: vi.fn(() => () => {}),
  unansweredFor: vi.fn(() => owes),
}))

vi.mock('../../lib/loot', async () => {
  const actual = await vi.importActual<typeof import('../../lib/loot')>('../../lib/loot')
  return { ...actual, summarizeBag: (ev: Ev) => ({ key: `${ev.pubkey}:${ev.d}`, bagId: ev.id, author: ev.pubkey, lookupId: ev.d, createdAt: ev.created_at, bytes: 10, sector: null } as never) }
})

import { deletedKeys, ensureLoot, keptMarks, lootIdleCheck, LOOT_BACKFILL, LOOT_MAX_PAGES, LOOT_IDLE_AFTER_MS, LOOT_IDLE_FULL_EVERY_MS, LOOT_SINCE_MARGIN_S, LOOT_SYNC_KEY, refreshLoot, useLootStore } from '../useLoot'
import { HIDDEN_KIND } from '../../lib/hidden'
import { readCached, WRITE_DELAY_MS } from '../../lib/deviceCache'

// Input listeners (watchIdle) need a window, which the node test environment lacks. Made after the imports:
// fake-indexeddb installs itself on `window` when there is one, and the device cache reads the global.
if (typeof (globalThis as { window?: unknown }).window === 'undefined') (globalThis as { window?: unknown }).window = new EventTarget()

const bag = (id: string, pubkey: string, d: string, at: number): Ev => ({ id, kind: HIDDEN_KIND, pubkey, created_at: at, d, tags: [['d', d]] })
const deletion = (id: string, pubkey: string, d: string, at: number): Ev => ({ id, kind: 5, pubkey, created_at: at, tags: [['a', `${HIDDEN_KIND}:${pubkey}:${d}`], ['k', String(HIDDEN_KIND)]] })
const keys = (): string[] => useLootStore.getState().items.map((it) => it.key).sort()
const bagReads = (): Array<Record<string, unknown>> => asked.filter((f) => !((f.kinds as number[]) ?? []).includes(5) && !('#S' in f))

let n = 0
beforeEach(() => {
  held.bags.length = 0
  held.deletions.length = 0
  asked.length = 0
  owes = 0
  failBags = false
  failNextPage = false
  n++
  useLootStore.setState({ items: [], status: 'loading', source: '', trouble: null, sector: null })
})

/** A first visit to a fresh relay set: the whole read, answered. */
async function firstVisit(pages = 1): Promise<string> {
  const source = `wss://sync${n}`
  ensureLoot([source])
  await vi.waitFor(() => { expect(useLootStore.getState().status).toBe('ready') })
  await vi.waitFor(() => { expect(bagReads().length).toBe(pages) })
  return source
}

describe('the bag list asks only for what changed', () => {
  it('reads every bag once, then only the bags and deletions since that answer, less a day', async () => {
    const now = Math.floor(Date.now() / 1000)
    held.bags.push(bag('b1', 'alice', 'a1', now - 10 * 86400))
    await firstVisit()
    expect(bagReads()[0]).toEqual({ kinds: [HIDDEN_KIND], limit: 500 })
    expect(keys()).toEqual(['alice:a1'])

    held.bags.push(bag('b2', 'bob', 'b1', now))
    refreshLoot()
    await vi.waitFor(() => { expect(keys()).toEqual(['alice:a1', 'bob:b1']) })
    const second = bagReads()[1]
    expect(second.kinds).toEqual([HIDDEN_KIND])
    expect(second.since).toBeLessThanOrEqual(now - LOOT_SINCE_MARGIN_S + 5)
    expect(second.since).toBeGreaterThanOrEqual(now - LOOT_SINCE_MARGIN_S - 5)
    const dels = asked.find((f) => ((f.kinds as number[]) ?? []).includes(5))
    expect(dels).toMatchObject({ kinds: [5], '#k': [String(HIDDEN_KIND)], since: second.since })
    // The old bag outside the window stays listed: only a whole read drops what it did not bring.
    expect(keys()).toContain('alice:a1')
  })

  it('takes down a bag its own author deleted, and nothing else', async () => {
    const now = Math.floor(Date.now() / 1000)
    held.bags.push(bag('b1', 'alice', 'a1', now - 100), bag('b2', 'bob', 'b1', now - 100), bag('b3', 'carol', 'c1', now - 10))
    await firstVisit()
    expect(keys()).toEqual(['alice:a1', 'bob:b1', 'carol:c1'])
    held.deletions.push(
      deletion('d1', 'alice', 'a1', now - 50), // alice takes her bag down
      deletion('d2', 'mallory', 'b1', now - 50), // not bob: says nothing of his bag
      deletion('d3', 'carol', 'c1', now - 60), // older than carol's bag as it stands now
    )
    refreshLoot()
    await vi.waitFor(() => { expect(keys()).toEqual(['bob:b1', 'carol:c1']) })
  })

  it('keeps when it was last answered on the device, so a reload asks only for what changed', async () => {
    const source = await firstVisit()
    await new Promise((r) => setTimeout(r, WRITE_DELAY_MS + 50))
    await vi.waitFor(async () => {
      const kept = (await readCached(LOOT_SYNC_KEY)) as Record<string, { answeredAt: number; fullAt: number }> | undefined
      expect(kept?.[source]?.fullAt).toBeGreaterThan(0)
    })
  })

  // Owner, 2026-12-10: page past 500. What changed filling a page reads the next, older page, not every bag again.
  it('pages on when what changed fills a whole page, and reads every bag again only past the last page', async () => {
    const now = Math.floor(Date.now() / 1000)
    await firstVisit()
    for (let i = 0; i < 700; i++) held.bags.push(bag(`m${i}`, 'busy', `d${i}`, now - i))
    refreshLoot()
    await vi.waitFor(() => { expect(bagReads().length).toBe(3) })
    expect(bagReads()[1].since).toBeDefined()
    expect(bagReads()[2]).toMatchObject({ since: bagReads()[1].since, until: now - (LOOT_BACKFILL - 1), limit: LOOT_BACKFILL })
    await vi.waitFor(() => { expect(keys().filter((k) => k.startsWith('busy:'))).toHaveLength(700) })
    // No whole read after it: the pages came to an end.
    await new Promise((r) => setTimeout(r, 50))
    expect(bagReads()).toHaveLength(3)
  })

  it('reads every bag again when what changed fills every page it may read', async () => {
    const now = Math.floor(Date.now() / 1000)
    await firstVisit()
    for (let i = 0; i < LOOT_BACKFILL * LOOT_MAX_PAGES + 1; i++) held.bags.push(bag(`m${i}`, 'busy', `d${i}`, now - Math.floor(i / 2)))
    refreshLoot()
    await vi.waitFor(() => { expect(bagReads().length).toBeGreaterThanOrEqual(1 + LOOT_MAX_PAGES + 1) })
    expect(bagReads()[LOOT_MAX_PAGES].since).toBeDefined()
    expect(bagReads()[LOOT_MAX_PAGES + 1].since).toBeUndefined()
  })
})

describe('a whole read while idle (an old bag made live late)', () => {
  it('comes once the player is idle and the socket owes nothing, not before an hour', async () => {
    await firstVisit()
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const before = bagReads().length
      // An hour on, but the player just touched the screen: no whole read.
      vi.setSystemTime(Date.now() + LOOT_IDLE_FULL_EVERY_MS)
      window.dispatchEvent(new Event('pointerdown'))
      lootIdleCheck()
      expect(bagReads().length).toBe(before)
      // Idle now, but the socket owes an answer: still none.
      vi.setSystemTime(Date.now() + LOOT_IDLE_AFTER_MS)
      owes = 3_000
      lootIdleCheck()
      expect(bagReads().length).toBe(before)
      // Idle and quiet: the whole read, every bag, no since.
      owes = 0
      lootIdleCheck()
    } finally {
      vi.useRealTimers()
    }
    await vi.waitFor(() => { expect(bagReads().length).toBe(2) })
    expect(bagReads()[1].since).toBeUndefined()
  })
})

describe('a whole read while idle, held in check', () => {
  it('is tried at most hourly, answered or not, and one that fails leaves the list and its trouble alone', async () => {
    const now = Math.floor(Date.now() / 1000)
    held.bags.push(bag('b1', 'alice', 'a1', now - 100))
    await firstVisit()
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // Hours past the earlier idle read's try (module state, as on a real page).
      vi.setSystemTime(Date.now() + 4 * LOOT_IDLE_FULL_EVERY_MS)
      failBags = true
      lootIdleCheck()
    } finally {
      vi.useRealTimers()
    }
    await vi.waitFor(() => { expect(bagReads().length).toBe(2) })
    await new Promise((r) => setTimeout(r, 20))
    // Failed: the rows stay, no "Could not reach".
    expect(keys()).toEqual(['alice:a1'])
    expect(useLootStore.getState().trouble).toBe(null)
    // And not again within the hour, though the mark is still old.
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + 4 * LOOT_IDLE_FULL_EVERY_MS + 5 * 60_000)
      lootIdleCheck()
    } finally {
      vi.useRealTimers()
    }
    await new Promise((r) => setTimeout(r, 20))
    expect(bagReads().length).toBe(2)
  })

  it('never counts a tab out of sight as a player at rest', async () => {
    await firstVisit()
    const g = globalThis as { document?: unknown }
    const had = g.document
    g.document = { visibilityState: 'hidden' }
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + 10 * LOOT_IDLE_FULL_EVERY_MS)
      lootIdleCheck()
    } finally {
      vi.useRealTimers()
      g.document = had
    }
    await new Promise((r) => setTimeout(r, 20))
    expect(bagReads().length).toBe(1)
  })
})

describe('the kept marks', () => {
  it('ignores a mark dated ahead of this clock (written while it ran fast)', () => {
    const now = Date.now()
    const kept = keptMarks({
      ok: { answeredAt: Math.floor(now / 1000) - 60, fullAt: now - 60_000 },
      ahead: { answeredAt: Math.floor(now / 1000) + 86400, fullAt: now + 86_400_000 },
      junk: { answeredAt: 'x' },
    })
    expect(Object.keys(kept)).toEqual(['ok'])
  })
})

describe('a whole read past one page (owner, 2026-12-10: "just do the later step now")', () => {
  it('reads the next, older page until one comes back short: every bag, and a whole answer', async () => {
    const now = Math.floor(Date.now() / 1000)
    // Signed two days ago: past the margin, so the read of what changed after it brings none of them again.
    const then = now - 2 * 86_400
    for (let i = 0; i < 1200; i++) held.bags.push(bag(`m${i}`, 'many', `d${i}`, then - i))
    await firstVisit(3)
    expect(keys()).toHaveLength(1200)
    // Three pages, each from the second the one before ended on (that bag again, kept once): 500, 499 new, then the rest.
    expect(bagReads().map((f) => f.until)).toEqual([undefined, then - 499, then - 998])
    // A whole answer: the next read asks only what changed.
    refreshLoot()
    await vi.waitFor(() => { expect(bagReads().length).toBe(4) })
    expect(bagReads()[3].since).toBeDefined()
  })

  it('cut short at its last page, is not taken for a whole answer, and drops nothing: the next read is whole again', async () => {
    const now = Math.floor(Date.now() / 1000)
    for (let i = 0; i < LOOT_BACKFILL * LOOT_MAX_PAGES + 10; i++) held.bags.push(bag(`m${i}`, 'many', `d${i}`, now - 100 - i))
    await firstVisit(LOOT_MAX_PAGES)
    // Every page but the first repeats the bag at its boundary second.
    expect(keys()).toHaveLength(LOOT_BACKFILL * LOOT_MAX_PAGES - (LOOT_MAX_PAGES - 1))
    refreshLoot()
    await vi.waitFor(() => { expect(bagReads().length).toBe(LOOT_MAX_PAGES * 2) })
    expect(bagReads()[LOOT_MAX_PAGES].since).toBeUndefined()
  })
})

describe('deletedKeys', () => {
  it('names a bag only by a deletion of its own author, signed at or after it', () => {
    const items = [{ key: 'alice:a1', createdAt: 10 }, { key: 'bob:b1', createdAt: 10 }] as never
    expect([...deletedKeys([deletion('d', 'alice', 'a1', 10)] as never, items)]).toEqual(['alice:a1'])
    expect([...deletedKeys([deletion('d', 'alice', 'a1', 9)] as never, items)]).toEqual([])
    expect([...deletedKeys([deletion('d', 'eve', 'b1', 20)] as never, items)]).toEqual([])
  })
})

describe('what a whole read drops (paged)', () => {
  /** An idle whole read now, the clock moved on past any earlier try (module state, as on a real page). */
  let hours = 50
  const idleWholeRead = (): void => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      hours += 50
      vi.setSystemTime(Date.now() + hours * LOOT_IDLE_FULL_EVERY_MS)
      lootIdleCheck()
    } finally {
      vi.useRealTimers()
    }
  }

  it('complete over every page: a bag the relay no longer has goes', async () => {
    const then = Math.floor(Date.now() / 1000) - 2 * 86_400
    for (let i = 0; i < 1200; i++) held.bags.push(bag(`m${i}`, 'many', `d${i}`, then - i))
    held.bags.push(bag('g', 'alice', 'gone', then - 5_000))
    await firstVisit(3)
    expect(keys()).toContain('alice:gone')
    held.bags.pop()
    idleWholeRead()
    await vi.waitFor(() => { expect(bagReads().length).toBe(6) })
    await vi.waitFor(() => { expect(keys()).not.toContain('alice:gone') })
    expect(keys()).toHaveLength(1200)
  })

  it('cut short at its last page: nothing goes', async () => {
    const then = Math.floor(Date.now() / 1000) - 2 * 86_400
    held.bags.push(bag('g', 'alice', 'gone', then - 50_000))
    await firstVisit()
    held.bags.pop()
    for (let i = 0; i < LOOT_BACKFILL * LOOT_MAX_PAGES + 10; i++) held.bags.push(bag(`m${i}`, 'many', `d${i}`, then - i))
    idleWholeRead()
    await vi.waitFor(() => { expect(bagReads().length).toBe(1 + LOOT_MAX_PAGES) })
    await vi.waitFor(() => { expect(keys().length).toBeGreaterThan(LOOT_BACKFILL * (LOOT_MAX_PAGES - 1)) })
    expect(keys()).toContain('alice:gone')
  })
})

describe('a whole read stopped by trouble partway (review of #1290)', () => {
  it('goes on from the page not answered when asked again, not from the newest page, and ends whole', async () => {
    const then = Math.floor(Date.now() / 1000) - 2 * 86_400
    for (let i = 0; i < 1200; i++) held.bags.push(bag(`m${i}`, 'many', `d${i}`, then - i))
    failNextPage = true
    ensureLoot([`wss://sync${n}`])
    await vi.waitFor(() => { expect(bagReads().length).toBe(2) })
    await vi.waitFor(() => { expect(useLootStore.getState().trouble).toBe('unreachable') })
    // The first page's rows are kept.
    expect(keys()).toHaveLength(500)
    refreshLoot()
    // Asked again: the failed page, then the rest; the newest page is not read again.
    await vi.waitFor(() => { expect(keys()).toHaveLength(1200) })
    expect(bagReads()[2].until).toBe(bagReads()[1].until)
    expect(bagReads().slice(1).every((f) => typeof f.until === 'number')).toBe(true)
    expect(useLootStore.getState().trouble).toBe(null)
    // Whole: the next read asks only what changed.
    const before = bagReads().length
    refreshLoot()
    await vi.waitFor(() => { expect(bagReads().length).toBe(before + 1) })
    expect(bagReads()[before].since).toBeDefined()
  })
})

describe('a resumed whole read, held in place', () => {
  it('failing again on its first page keeps its place: the next try still goes on from it', async () => {
    const then = Math.floor(Date.now() / 1000) - 2 * 86_400
    for (let i = 0; i < 1200; i++) held.bags.push(bag(`m${i}`, 'many', `d${i}`, then - i))
    failNextPage = true
    ensureLoot([`wss://sync${n}`])
    await vi.waitFor(() => { expect(bagReads().length).toBe(2) })
    await vi.waitFor(() => { expect(useLootStore.getState().trouble).toBe('unreachable') })
    const stoppedAt = bagReads()[1].until
    failNextPage = true
    refreshLoot()
    await vi.waitFor(() => { expect(bagReads().length).toBe(3) })
    await new Promise((r) => setTimeout(r, 20))
    refreshLoot()
    await vi.waitFor(() => { expect(keys()).toHaveLength(1200) })
    expect(bagReads().slice(1).map((f) => f.until)).toEqual([stoppedAt, stoppedAt, stoppedAt, expect.any(Number)])
  })

  it('complete, keeps a bag signed since it began (the live feed\'s), and drops one the relay no longer has', async () => {
    const now = Math.floor(Date.now() / 1000)
    held.bags.push(bag('g', 'alice', 'gone', now - 5 * 86_400))
    await firstVisit()
    held.bags.pop()
    // A bag the live feed brought, signed after the read below begins, that the relay's answer does not hold.
    useLootStore.setState((s) => ({ items: [...s.items, { key: 'bob:live', bagId: 'l', author: 'bob', lookupId: 'live', createdAt: now + 3_600, bytes: 10, sector: null } as never] }))
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + 500 * LOOT_IDLE_FULL_EVERY_MS)
      lootIdleCheck()
    } finally {
      vi.useRealTimers()
    }
    await vi.waitFor(() => { expect(keys()).not.toContain('alice:gone') })
    expect(keys()).toContain('bob:live')
  })
})
