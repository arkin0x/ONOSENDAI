/**
 * catchUpThrottled.test.ts - your own chain caught up over a slow phone link,
 * through the real relay.ts, chains.ts and nostr-tools pool, against relays
 * that send in order over one throttled link (throttledLink.ts), on a fake
 * clock. Real keys and signatures, and moves of about 8 KB each, as the
 * owner's are (2026-11-29: 18,250 moves, 140 MB).
 *
 * What would go wrong silently, all of it seen on the owner's phone:
 * - a page cut off by a deadline while it is still arriving, which then
 *   downloads anyway, unread, ahead of the next page, whose own wait runs
 *   out behind it (a self-feeding loop: minutes for a day's moves);
 * - every retry asking every relay for its newest 500 again;
 * - several relays sending the same pages at once over the one link;
 * - a hole the canonical relay leaves filled by asking other relays for
 *   whole pages rather than for the missing moves.
 *
 * | Case | Link | Expect |
 * |---|---|---|
 * | 600 moves behind | 2 Mbit/s | whole in one attempt; no page abandoned; pages from the canonical relay alone, never more than CATCH_UP_PAGE_MAX; no relay asked for a newest page past CATCH_UP_PAGE |
 * | the same, the attempt's deadline passing early | 2 Mbit/s | the retry asks each relay for its head alone, and goes on from what was kept |
 * | the canonical relay lacks three moves | 10 Mbit/s | they are asked by id of the relays that hold the chain; every page still from the canonical relay alone |
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.unmock('../relay')

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
    removeItem: (k: string) => { m.delete(k) },
    clear: () => { m.clear() },
  }
})

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { abandoned, installLink, newestPageAsks, type Link } from './throttledLink'
import { buildChain, chainGap, chainHead, hopTemplate, spawnTemplate, type NostrEvent } from '../events'
import { useRelays } from '../../store/useRelays'
import { CATCH_UP_PAGE, CATCH_UP_PAGE_MAX, CHAIN_SILENT, ChainGapError, HEAD_LIMIT, PAGE_GRACE_MS, fetchChainEvents, resetPageSize } from '../chains'
import { UNTIL_SILENT_SLACK } from '../relay'
import { dropRelays } from '../relay'

vi.setConfig({ testTimeout: 120_000 })

const CANON = 'wss://relay.onosendai.tech/'
const PUB1 = 'wss://pub1.example/'
const PUB2 = 'wss://pub2.example/'
const OLD = 'wss://cyberspace.nostr1.com/'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
let spawn: NostrEvent
let chain: NostrEvent[]

/** A spawn and `n` hops after it, a few a second as WALK makes them, each carrying an 8 KB proof as the owner's do. */
function signChain(n: number): { spawn: NostrEvent; chain: NostrEvent[] } {
  const sign = (t: Parameters<typeof finalizeEvent>[0]): NostrEvent => JSON.parse(JSON.stringify(finalizeEvent(t, sk))) as NostrEvent
  const s = sign(spawnTemplate(pk, 1_000))
  const out: NostrEvent[] = [s]
  for (let i = 1; i <= n; i++) {
    const t = hopTemplate({ createdAt: 2_000 + Math.floor(i / 3), genesisId: s.id, previousId: out[out.length - 1].id, prevCoordHex: pk, to: { x: BigInt(i), y: 1n, z: 1n }, plane: 0, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: 'ab'.repeat(4_000) } as never)
    out.push(sign(t))
  }
  return { spawn: s, chain: out }
}

beforeAll(() => { ({ spawn, chain } = signChain(900)) })

let link: Link
beforeEach(() => {
  resetPageSize()
  dropRelays([CANON, PUB1, PUB2, OLD])
  vi.useFakeTimers()
  useRelays.getState().reset()
  useRelays.getState().add(PUB1)
  useRelays.getState().add(PUB2)
})
afterEach(() => { vi.useRealTimers() })

/** Run the clock until `p` settles (or `capMs` of fake time), and say how it settled and when. */
async function drive<T>(p: Promise<T>, capMs = 30 * 60_000): Promise<{ value?: T; error?: unknown; ms: number }> {
  const t0 = Date.now()
  const out: { value?: T; error?: unknown; done: boolean } = { done: false }
  void p.then((value) => { out.value = value; out.done = true }, (error) => { out.error = error; out.done = true })
  while (!out.done && Date.now() - t0 < capMs) await vi.advanceTimersByTimeAsync(100)
  return { value: out.value, error: out.error, ms: Date.now() - t0 }
}

/** Pages: `until` without `since` (a head's whole second, since = until, is no page). */
const pagesOf = (l: Link): Link['log'] => l.log.filter((e) => e.type === 'REQ' && (e.filters ?? []).some((f) => f.until !== undefined && f.since === undefined))
const idAsks = (l: Link): Link['log'] => l.log.filter((e) => e.type === 'REQ' && (e.filters ?? []).some((f) => Array.isArray(f.ids) && f['#e'] === undefined && f.limit !== 0))

describe('catching up 600 moves at 2 Mbit/s', () => {
  it('lands whole in one attempt: no page abandoned, pages from the canonical relay alone, nobody sends a whole newest page', async () => {
    link = installLink({ bytesPerSec: 2e6 / 8, latencyMs: 80 })
    for (const url of [CANON, PUB1, PUB2]) link.relays.set(url, { events: chain })
    const have = chain.slice(0, chain.length - 600)
    const kept = new Map<string, NostrEvent>()
    const r = await drive(fetchChainEvents(pk, spawn.id, have, have[have.length - 1].created_at, {
      deadline: Date.now() + 10 * 60_000,
      onAnswers: (as) => { for (const a of as) for (const e of a.events) kept.set(e.id, e) },
    }))
    expect(r.error).toBeUndefined()
    expect(chainGap([...have, ...r.value!], spawn.id)).toBeNull()
    expect(r.value!.some((e) => e.id === chain[chain.length - 1].id)).toBe(true)
    // Not one page closed while it was still arriving.
    expect(abandoned(link.log)).toEqual([])
    // Every page from the canonical relay, and never more than a page's worth.
    const pages = pagesOf(link)
    expect(pages.length).toBeGreaterThanOrEqual(2)
    for (const p of pages) {
      expect(p.url).toBe(CANON)
      expect(p.filters![0].limit).toBeLessThanOrEqual(CATCH_UP_PAGE_MAX)
    }
    // The first question: the canonical relay its newest page, every other relay its head alone.
    expect(newestPageAsks(link.log, CATCH_UP_PAGE)).toEqual([])
    for (const q of newestPageAsks(link.log, HEAD_LIMIT)) expect(q.url).toBe(CANON)
    // About the stretch's bytes on the link, not several relays' worth (600 moves at about 8 KB).
    expect(link.bytes).toBeLessThan(600 * 8_300 * 1.4)
    // 600 moves at about 8 KB is about 20 s of a 2 Mbit/s link; well inside a minute.
    expect(r.ms).toBeLessThan(60_000)
  })

  it('the attempt\'s deadline passing early: the retry asks each relay for its head alone and goes on from what was kept', async () => {
    link = installLink({ bytesPerSec: 2e6 / 8, latencyMs: 80 })
    for (const url of [CANON, PUB1, PUB2]) link.relays.set(url, { events: chain })
    const have = chain.slice(0, chain.length - 600)
    const since = have[have.length - 1].created_at
    const kept = new Map<string, NostrEvent>()
    const onAnswers = (as: Array<{ events: NostrEvent[] }>): void => { for (const a of as) for (const e of a.events) kept.set(e.id, e) }
    // An attempt whose deadline passes after about two pages.
    const first = await drive(fetchChainEvents(pk, spawn.id, have, since, { deadline: Date.now() + 8_000, onAnswers }))
    expect(first.error).toBeInstanceOf(ChainGapError)
    expect(abandoned(link.log)).toEqual([])
    const keptAfterFirst = kept.size
    expect(keptAfterFirst).toBeGreaterThan(CATCH_UP_PAGE)
    const mark = link.log.length
    const second = await drive(fetchChainEvents(pk, spawn.id, [...have, ...kept.values()], since, { deadline: Date.now() + 10 * 60_000, onAnswers, headOnly: true }))
    expect(second.error).toBeUndefined()
    expect(chainGap([...have, ...kept.values()], spawn.id)).toBeNull()
    const retryLog = link.log.slice(mark)
    // No relay is asked for more than its head: never the newest page again.
    expect(newestPageAsks(retryLog, HEAD_LIMIT)).toEqual([])
    // Only what is still missing is paged: the kept stretch is never asked for again.
    const retryPages = pagesOf({ ...link, log: retryLog })
    const sentInRetry = retryPages.reduce((n, p) => n + (p.sent ?? 0), 0)
    expect(sentInRetry).toBeLessThanOrEqual(600 - keptAfterFirst + retryPages.length * 3 + CATCH_UP_PAGE_MAX)
    expect(abandoned(link.log)).toEqual([])
  })
})

describe('a hole the canonical relay leaves', () => {
  it('is asked by id of the relays that hold the chain, and the holder that filled it pages the rest of the attempt', async () => {
    link = installLink({ bytesPerSec: 10e6 / 8, latencyMs: 80 })
    const lost = new Set([chain.length - 250, chain.length - 249, chain.length - 248].map((i) => chain[i].id))
    link.relays.set(CANON, { events: chain.filter((e) => !lost.has(e.id)) })
    link.relays.set(PUB1, { events: chain })
    link.relays.set(PUB2, { events: chain })
    const have = chain.slice(0, chain.length - 500)
    const r = await drive(fetchChainEvents(pk, spawn.id, have, have[have.length - 1].created_at, { deadline: Date.now() + 10 * 60_000 }))
    expect(r.error).toBeUndefined()
    expect(chainGap([...have, ...r.value!], spawn.id)).toBeNull()
    for (const id of lost) expect(r.value!.some((e) => e.id === id)).toBe(true)
    // The missing move, by id: of the holders as well as the canonical relay, one move a question.
    const asks = idAsks(link)
    expect(asks.length).toBeGreaterThanOrEqual(1)
    expect(new Set(asks.map((a) => a.url))).toEqual(new Set([CANON, PUB1, PUB2]))
    for (const a of asks) expect((a.filters![0].ids as string[]).length).toBe(1)
    // Pages from the canonical relay until the hole; from the holder that filled it after (no crawl of two round trips a move).
    const firstAsk = asks[0].at
    const pages = pagesOf(link)
    for (const p of pages.filter((p) => p.at < firstAsk)) expect(p.url).toBe(CANON)
    const later = pages.filter((p) => p.at > firstAsk)
    expect(later.length).toBeGreaterThan(0)
    for (const p of later) expect([PUB1, PUB2]).toContain(p.url)
    expect(new Set(asks.map((a) => a.at)).size).toBeLessThanOrEqual(2)
    expect(abandoned(link.log)).toEqual([])
  })
})

/** A move after `prev` in the same second, signed, whose id sorts below `prev`'s: a relay ordering a second by id puts `prev` first. */
function sameSecondAfter(prev: NostrEvent): NostrEvent {
  for (let x = 1; ; x++) {
    const t = hopTemplate({ createdAt: prev.created_at, genesisId: spawn.id, previousId: prev.id, prevCoordHex: pk, to: { x: BigInt(10_000 + x), y: 1n, z: 1n }, plane: 0, proofHash: '0'.repeat(64), mn: '0'.repeat(16), mp: 'ab'.repeat(4_000) } as never)
    const e = JSON.parse(JSON.stringify(finalizeEvent(t, sk))) as NostrEvent
    if (e.id < prev.id) return e
  }
}

describe('the head and its previous move in the same second (review of #1008)', () => {
  it('a retry with the canonical relay down still lands on the true head, not its previous move', async () => {
    link = installLink({ bytesPerSec: 10e6 / 8, latencyMs: 80 })
    const parent = chain[chain.length - 1]
    const head = sameSecondAfter(parent)
    const all = [...chain, head]
    link.relays.set(CANON, { events: all, silent: true })
    link.relays.set(PUB1, { events: all })
    link.relays.set(PUB2, { events: all })
    // An earlier attempt kept the newest 200 up to the previous move; the head was published since.
    const have = chain.slice(0, chain.length - 400)
    const kept = chain.slice(chain.length - 200)
    const r = await drive(fetchChainEvents(pk, spawn.id, [...have, ...kept], have[have.length - 1].created_at, { deadline: Date.now() + 10 * 60_000, headOnly: true }))
    expect(r.error).toBeUndefined()
    const got = [...have, ...kept, ...r.value!]
    expect(r.value!.some((e) => e.id === head.id)).toBe(true)
    expect(chainHead(buildChain(got, pk))?.id).toBe(head.id)
    // Its second was asked for whole, of the relays whose head asks held several moves of it.
    expect(link.log.some((l) => l.type === 'REQ' && (l.filters ?? []).some((f) => f.since === head.created_at && f.until === head.created_at))).toBe(true)
  })
})

describe('a page that would never end (review of #1008)', () => {
  it('a relay trickling its own moves forever, never an EOSE: the page ends at the attempt\'s deadline and grace, keeping what came', async () => {
    link = installLink({ bytesPerSec: 10e6 / 8, latencyMs: 80 })
    link.relays.set(CANON, { events: chain, pageTrickle: { everyMs: 3_000 } })
    link.relays.set(PUB1, { events: chain })
    link.relays.set(PUB2, { events: chain })
    const have = chain.slice(0, chain.length - 600)
    const kept = new Map<string, NostrEvent>()
    const deadline = Date.now() + 30_000
    const r = await drive(fetchChainEvents(pk, spawn.id, have, have[have.length - 1].created_at, { deadline, onAnswers: (as) => { for (const a of as) for (const e of a.events) kept.set(e.id, e) } }), 5 * 60_000)
    // Settled (so the catch-up's `catching` resets and its retry follows): a hole, at the deadline and grace.
    expect(r.error).toBeInstanceOf(ChainGapError)
    expect(r.ms).toBeLessThanOrEqual(30_000 + PAGE_GRACE_MS + 2_000)
    // What trickled in is kept, real moves only.
    const ids = new Set(chain.map((e) => e.id))
    expect(kept.size).toBeGreaterThan(CATCH_UP_PAGE)
    for (const id of kept.keys()) expect(ids.has(id)).toBe(true)
  })

  it('a relay flooding forged moves cannot hold a page: it ends past the page\'s limit, none is kept, and the holder that fills the hole pages the rest', async () => {
    link = installLink({ bytesPerSec: 10e6 / 8, latencyMs: 80 })
    // The canonical relay holds only its newest 150, and answers every page with forgeries.
    link.relays.set(CANON, { events: [spawn, ...chain.slice(-150)], pageTrickle: { everyMs: 20, forged: true } })
    link.relays.set(PUB1, { events: chain })
    link.relays.set(PUB2, { events: chain })
    const have = chain.slice(0, chain.length - 600)
    const r = await drive(fetchChainEvents(pk, spawn.id, have, have[have.length - 1].created_at, { deadline: Date.now() + 10 * 60_000 }))
    expect(r.error).toBeUndefined()
    expect(chainGap([...have, ...r.value!], spawn.id)).toBeNull()
    const real = new Set(chain.map((e) => e.id))
    for (const e of r.value!) expect(real.has(e.id) || e.id === spawn.id).toBe(true)
    // The flooded page ended once it had more than it asked for, in about the time those took.
    const flooded = pagesOf(link).filter((p) => p.url === CANON)
    expect(flooded).toHaveLength(1)
    const closed = link.log.find((l) => l.type === 'CLOSE' && l.url === CANON && l.sub === flooded[0].sub && l.at >= flooded[0].at)!
    expect(closed.at - flooded[0].at).toBeLessThan(((CATCH_UP_PAGE + UNTIL_SILENT_SLACK + 1) * 20) + 2_000)
    // Every page after the hole was filled came from a holder that filled it.
    const after = pagesOf(link).filter((p) => p.at > flooded[0].at)
    expect(after.length).toBeGreaterThan(0)
    for (const p of after) expect([PUB1, PUB2]).toContain(p.url)
  })

  it('a page the relay never answers on a busy socket ends after CHAIN_SILENT.stallMs of nothing of its own, not a minute', async () => {
    link = installLink({ bytesPerSec: 10e6 / 8, latencyMs: 80 })
    link.relays.set(CANON, { events: chain, pageTrickle: { everyMs: 1_000, none: true }, chatterMs: 500 })
    link.relays.set(PUB1, { events: chain })
    link.relays.set(PUB2, { events: chain })
    const have = chain.slice(0, chain.length - 600)
    void fetchChainEvents(pk, spawn.id, have, have[have.length - 1].created_at, { deadline: Date.now() + 10 * 60_000 }).catch(() => {})
    for (let i = 0; i < 300; i++) await vi.advanceTimersByTimeAsync(100)
    const page = pagesOf(link).find((p) => p.url === CANON)!
    const closed = link.log.find((l) => l.type === 'CLOSE' && l.url === CANON && l.sub === page.sub && l.at >= page.at)
    expect(closed).toBeDefined()
    expect(closed!.at - page.at).toBeGreaterThanOrEqual(CHAIN_SILENT.stallMs - 200)
    expect(closed!.at - page.at).toBeLessThan(CHAIN_SILENT.stallMs + 2_000)
  })
})
