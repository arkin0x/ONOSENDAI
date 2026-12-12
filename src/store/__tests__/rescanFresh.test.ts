/**
 * rescanFresh.test.ts - a hop's own region is asked about again only once its
 * last whole answer is RESCAN_FRESH_MS old (lib/regionAsks.ts), not at every
 * landed step (owner's phone diag at block 101, 2026-12-06: 13 to 61
 * `k33330-#d1` lookups in every 5 s of walking, mostly the same regions).
 *
 * What would go wrong silently: a lookup skipped after an answer that was
 * not whole (a refusal, a relay not heard from, an error), so a bag that is
 * there is never asked for; one person's answer reused for another identity;
 * or a lookup a person asked for (SECRETS) answered from the cache.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

/** What the next lookup answers, and how many were asked. No network: every read is this stand-in. */
const relay = vi.hoisted(() => ({ asked: 0, next: { events: [] as unknown[], trouble: null as null | 'auth' | 'unreachable', whole: true }, fail: false }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
  readRelaySet: () => ['wss://relay.test'],
  queryChecked: vi.fn(async () => {
    relay.asked++
    if (relay.fail) throw new Error('socket closed')
    return relay.next
  }),
}))

import { useShards } from '../useShards'
import { useCyberspace } from '../useCyberspace'
import { forgetRescans, freshRescan, noteRescan, rescansKept, RESCAN_FRESH_MS, RESCAN_KEPT_MAX } from '../../lib/regionAsks'

const L = 'cd'.repeat(32)
const K = 'ef'.repeat(32)
const hop = (lookupId = L, keyHex = K) => useShards.getState().rescan(lookupId, keyHex, { reuseFresh: true })

beforeEach(() => {
  forgetRescans()
  relay.asked = 0
  relay.fail = false
  relay.next = { events: [], trouble: null, whole: true }
  vi.useRealTimers()
})

describe("a hop's own lookups", () => {
  it('asks once while the region is freshly answered, and again once the answer is RESCAN_FRESH_MS old', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000_000)
    expect(await hop()).toBe(0)
    expect(await hop()).toBe(0)
    vi.setSystemTime(1_000_000 + RESCAN_FRESH_MS - 1)
    await hop()
    expect(relay.asked).toBe(1)
    vi.setSystemTime(1_000_000 + RESCAN_FRESH_MS + 1)
    await hop()
    expect(relay.asked).toBe(2)
  })

  it('shares a lookup still running instead of asking a second time', async () => {
    const [a, b] = await Promise.all([hop(), hop()])
    expect([a, b]).toEqual([0, 0])
    expect(relay.asked).toBe(1)
  })

  it('never reuses an answer that was not whole: a refusal, a relay not heard from, an error', async () => {
    relay.next = { events: [], trouble: 'auth', whole: false }
    expect(await hop()).toBe(-1)
    await hop()
    expect(relay.asked).toBe(2)
    // The canonical relay answered, another did not: partial, so asked again.
    relay.next = { events: [], trouble: null, whole: false }
    await hop()
    await hop()
    expect(relay.asked).toBe(4)
    relay.fail = true
    expect(await hop()).toBe(-1)
    relay.fail = false
    relay.next = { events: [], trouble: null, whole: true }
    await hop()
    expect(relay.asked).toBe(6)
    // Whole at last: now it is kept.
    await hop()
    expect(relay.asked).toBe(6)
  })

  it('another identity asks afresh', async () => {
    const before = useCyberspace.getState().identity
    await hop()
    useCyberspace.setState({ identity: { ...before, pubkey: 'ab'.repeat(32) } })
    try {
      await hop()
      expect(relay.asked).toBe(2)
    } finally {
      useCyberspace.setState({ identity: before })
    }
  })

  it('what a person asks for asks the relays every time, and other regions or keys are their own questions', async () => {
    await hop()
    await useShards.getState().rescan(L, K)
    expect(relay.asked).toBe(2)
    await hop('ab'.repeat(32))
    await hop(L, '01'.repeat(32))
    expect(relay.asked).toBe(4)
  })
})

describe('regionAsks rescan cache', () => {
  it('lets a question go when it fails, and a scope change empties it', async () => {
    await expect(noteRescan('s', L, K, Promise.reject(new Error('x')))).rejects.toThrow('x')
    expect(freshRescan('s', L, K, Date.now())).toBeNull()
    await noteRescan('s', L, K, Promise.resolve({ found: 2, whole: true }))
    expect(await freshRescan('s', L, K, Date.now())).toBe(0)
    expect(freshRescan('other', L, K, Date.now())).toBeNull()
    expect(freshRescan('s', L, K, Date.now())).toBeNull()
  })
})

describe('regionAsks rescan cache size', () => {
  it('lets answers past the TTL go as new questions are noted, so a walk that never comes back keeps only the last few minutes', async () => {
    let t = 0
    for (let i = 0; i < 2_000; i++) {
      t = i * 333
      await noteRescan('walk', `r${i}`, K, Promise.resolve({ found: 0, whole: true }), () => t)
    }
    // Three steps a second for RESCAN_FRESH_MS, give or take one.
    expect(rescansKept()).toBeLessThanOrEqual(Math.ceil(RESCAN_FRESH_MS / 333) + 1)
    expect(await freshRescan('walk', 'r1999', K, t)).toBe(0)
    expect(freshRescan('walk', 'r0', K, t)).toBeNull()
  })

  it('never keeps more than RESCAN_KEPT_MAX, the oldest asked going first', async () => {
    for (let i = 0; i < RESCAN_KEPT_MAX + 50; i++) await noteRescan('burst', `r${i}`, K, Promise.resolve({ found: 0, whole: true }), () => 5)
    expect(rescansKept()).toBe(RESCAN_KEPT_MAX)
    expect(freshRescan('burst', 'r0', K, 5)).toBeNull()
    expect(await freshRescan('burst', `r${RESCAN_KEPT_MAX + 49}`, K, 5)).toBe(0)
  })
})
