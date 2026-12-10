/**
 * readRetry.test.ts - the schedule a read that was not whole is asked again on, and how a late
 * answer takes its relay's place (owner item #46, 2026-12-10).
 *
 * What would go wrong silently: a schedule that floods a slow relay, or one that gives up while
 * the view stays put; a late window that overlaps the next try, so one slow answer is downloaded
 * twice; and a late answer that drops what the relay had sent in time, or the other relays' answers.
 */
import { describe, expect, it } from 'vitest'
import { LAST_LATE_MS, READ_RETRY_MS, READ_RETRY_SLOW_MS, inPlaceOf, lateWindowFor, retryDelay, withLate } from '../readRetry'
import type { RelayAnswer } from '../relayOutcome'
import type { NostrEvent } from '../events'

const ev = (id: string): NostrEvent => ({ id, pubkey: 'p'.repeat(64), kind: 33330, created_at: 1, tags: [], content: '', sig: '' })

describe('the retry schedule', () => {
  it('three more tries in about 30 s, counting each try\'s own 8 s wait, then slow ones at 1, 2 and 5 minutes, then none', () => {
    expect([1, 2, 3].map(retryDelay)).toEqual([...READ_RETRY_MS])
    // The first try and three more, each waiting up to 8 s for its answer.
    const fourthStarts = 8_000 * 3 + READ_RETRY_MS.reduce((a, b) => a + b, 0)
    expect(fourthStarts).toBeGreaterThanOrEqual(25_000)
    expect(fourthStarts).toBeLessThanOrEqual(55_000)
    // The third try starts within about 30 s of the first.
    expect(8_000 * 2 + READ_RETRY_MS[0] + READ_RETRY_MS[1]).toBeLessThanOrEqual(30_000)
    expect([4, 5, 6].map(retryDelay)).toEqual([60_000, 120_000, 300_000])
    expect([4, 5, 6].map(retryDelay)).toEqual([...READ_RETRY_SLOW_MS])
    // Then no more until the view moves: a relay that is down is not asked every minute for good.
    expect(retryDelay(7)).toBeNull()
    expect(retryDelay(40)).toBeNull()
  })

  it('never asks faster than one try every few seconds: far inside the relay\'s 20 REQs a second', () => {
    for (let n = 1; n <= 6; n++) expect(retryDelay(n)).toBeGreaterThanOrEqual(4_000)
    expect(retryDelay(0)).toBe(0)
  })

  it('a try listens for its late answer until the next try would start, and no longer', () => {
    for (let n = 0; n < 6; n++) expect(lateWindowFor(n)).toBe(retryDelay(n + 1))
    // The last try has no next one: it listens a bounded while.
    expect(lateWindowFor(6)).toBe(LAST_LATE_MS)
  })
})

describe('a late answer in its relay\'s place', () => {
  const canon = 'wss://relay.onosendai.tech/'
  const other = 'wss://cyberspace.nostr1.com/'

  it('keeps every event either brought, takes the late outcome, and leaves the other relays alone', () => {
    const inTime: RelayAnswer[] = [
      { url: canon, outcome: 'unreachable', reason: 'no answer in time', events: [ev('a')] },
      { url: other, outcome: 'answered', events: [ev('x')] },
    ]
    const merged = withLate(inTime, { url: canon, outcome: 'answered', events: [ev('a'), ev('b')] })
    expect(merged).toHaveLength(2)
    expect(merged[0].outcome).toBe('answered')
    expect(merged[0].events.map((e) => e.id).sort()).toEqual(['a', 'b'])
    expect(merged[1]).toBe(inTime[1])
  })

  it('keeps an event the relay sent in time that its late answer does not repeat', () => {
    const merged = withLate([{ url: canon, outcome: 'unreachable', reason: 'no answer in time', events: [ev('a')] }], { url: canon, outcome: 'unreachable', reason: 'no answer in time', events: [ev('b')] })
    expect(merged[0].events.map((e) => e.id).sort()).toEqual(['a', 'b'])
  })

  it('with a relay there twice (a shared question), stands in for its answer that was not whole, and no other', () => {
    const whole: RelayAnswer = { url: canon, outcome: 'answered', events: [ev('w')] }
    const merged = withLate([whole, { url: canon, outcome: 'unreachable', reason: 'no answer in time', events: [] }], { url: canon, outcome: 'answered', events: [ev('l')] })
    expect(merged[0]).toBe(whole)
    expect(merged[1].outcome).toBe('answered')
    expect(merged[1].events.map((e) => e.id)).toEqual(['l'])
  })

  it('adds a relay the answers did not have', () => {
    expect(withLate([], { url: canon, outcome: 'answered', events: [] })).toEqual([{ url: canon, outcome: 'answered', events: [] }])
  })
})

describe('a retry\'s answer in place of its relay\'s', () => {
  const canon = 'wss://relay.onosendai.tech/'
  const other = 'wss://cyberspace.nostr1.com/'
  it('stands for every answer that relay gave before, keeps their events, and leaves the other relays\' answers', () => {
    const otherAnswer: RelayAnswer = { url: other, outcome: 'answered', events: [ev('x')] }
    const out = inPlaceOf([
      { url: canon, outcome: 'unreachable', reason: 'no answer in time', events: [ev('a')] },
      otherAnswer,
      { url: canon, outcome: 'unreachable', reason: 'no answer in time', events: [] },
    ], { url: canon, outcome: 'answered', events: [ev('b'), ev('a')] })
    expect(out).toHaveLength(2)
    expect(out[0]).toBe(otherAnswer)
    expect(out[1].outcome).toBe('answered')
    expect(out[1].events.map((e) => e.id).sort()).toEqual(['a', 'b'])
  })
})
