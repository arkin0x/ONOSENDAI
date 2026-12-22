/**
 * relayLate.test.ts - a relay that runs out of time is listened to a while longer when the read
 * asks for it (relay.ts LateWindow), and what it sends then is used, not dropped (owner item #46,
 * 2026-12-10: the canonical relay sent the Cyber City's bag and its EOSE 10 s after the REQ, past
 * the 8 s limit, and a view that stays put stayed empty until a reload).
 *
 * What would go wrong silently: a late answer dropped as it lands (the bug); a read that now waits
 * past its deadline (nothing may wait longer than before); a late window that never closes its
 * subscription, so a socket keeps a REQ open for good; or a late listener told about a relay that
 * answered in time, so the caller files the same answer twice.
 */
import { describe, expect, it, vi } from 'vitest'

// relay.ts itself, over a fake pool, not the tests' offline relay (src/test/noNetwork.ts).
vi.unmock('../relay')

type Plan = { events: Array<{ at: number; id: string }>; eoseAt: number | null }
const fake = vi.hoisted(() => ({
  plans: new Map<string, Plan>(),
  open: 0,
  closed: 0,
}))
vi.mock('nostr-tools/abstract-pool', () => {
  class FakeRelay {
    url: string
    challenge: string | undefined
    constructor(url: string) { this.url = url }
    subscribe(_filters: unknown, h: { onevent: (e: unknown) => void; oneose: () => void; onclose?: (r: string) => void }): { close: () => void } {
      const plan = fake.plans.get(this.url) ?? { events: [], eoseAt: 0 }
      fake.open++
      const timers = plan.events.map((e) => setTimeout(() => h.onevent({ id: e.id, pubkey: 'p'.repeat(64), kind: 33330, created_at: 1, tags: [['d', 'd']], content: '', sig: '' }), e.at))
      if (plan.eoseAt !== null) timers.push(setTimeout(() => h.oneose(), plan.eoseAt))
      let closed = false
      return { close: () => { if (closed) return; closed = true; fake.open--; fake.closed++; for (const t of timers) clearTimeout(t); h.onclose?.('closed by caller') } }
    }
  }
  const relays = new Map<string, FakeRelay>()
  class AbstractSimplePool {
    async ensureRelay(url: string): Promise<FakeRelay> {
      if (!relays.has(url)) relays.set(url, new FakeRelay(url))
      return relays.get(url) as FakeRelay
    }
    close(): void {}
    publish(): Promise<string>[] { return [] }
  }
  return { AbstractSimplePool }
})
vi.mock('../../store/useCyberspace', () => ({ useCyberspace: { getState: () => ({ signEvent: async (t: unknown) => t }) } }))

import { answersWhole, queryAny, queryEachAt } from '../relay'
import type { RelayAnswer } from '../relayOutcome'

const SLOW = 'ws://slow.relay/'
const QUICK = 'ws://quick.relay/'
const WAIT = 300

function listener(): { got: Array<RelayAnswer | null>; onLate: (a: RelayAnswer | null) => void } {
  const got: Array<RelayAnswer | null> = []
  return { got, onLate: (a) => got.push(a) }
}

describe('a read with a late window', () => {
  it('ends at its deadline as before, then hands over the relay\'s whole answer when its EOSE comes', async () => {
    fake.plans.set(SLOW, { events: [{ at: 50, id: 'early' }, { at: WAIT + 100, id: 'late' }], eoseAt: WAIT + 150 })
    const l = listener()
    const began = Date.now()
    const [answer] = await queryEachAt([SLOW], { kinds: [33330] }, WAIT, { late: { ms: 1_000, onLate: l.onLate } })
    // Not a moment longer than the deadline: the late window waits on its own.
    expect(Date.now() - began).toBeLessThan(WAIT + 120)
    expect(answer.outcome).toBe('unreachable')
    expect(answer.events.map((e) => e.id)).toEqual(['early'])
    await vi.waitFor(() => { expect(l.got).toHaveLength(1) }, { timeout: 2_000 })
    const late = l.got[0]!
    expect(late.outcome).toBe('answered')
    expect(late.events.map((e) => e.id).sort()).toEqual(['early', 'late'])
    // Its subscription closed with the EOSE.
    expect(fake.open).toBe(0)
  })

  it('hands over what came when the window ends without an EOSE, and closes the subscription', async () => {
    fake.plans.set(SLOW, { events: [{ at: WAIT + 50, id: 'trickle' }], eoseAt: null })
    const l = listener()
    await queryEachAt([SLOW], { kinds: [33330] }, WAIT, { late: { ms: 300, onLate: l.onLate } })
    await vi.waitFor(() => { expect(l.got).toHaveLength(1) }, { timeout: 2_000 })
    expect(l.got[0]!.outcome).toBe('unreachable')
    expect(l.got[0]!.events.map((e) => e.id)).toEqual(['trickle'])
    expect(fake.open).toBe(0)
  })

  it('says null when the window ends with nothing new', async () => {
    fake.plans.set(SLOW, { events: [], eoseAt: null })
    const l = listener()
    await queryEachAt([SLOW], { kinds: [33330] }, WAIT, { late: { ms: 200, onLate: l.onLate } })
    await vi.waitFor(() => { expect(l.got).toEqual([null]) }, { timeout: 2_000 })
    expect(fake.open).toBe(0)
  })

  it('never tells the listener about a relay that answered in time', async () => {
    fake.plans.set(QUICK, { events: [{ at: 10, id: 'q' }], eoseAt: 20 })
    const l = listener()
    const [answer] = await queryEachAt([QUICK], { kinds: [33330] }, WAIT, { late: { ms: 200, onLate: l.onLate } })
    expect(answer.outcome).toBe('answered')
    await new Promise((r) => setTimeout(r, 400))
    expect(l.got).toEqual([])
    expect(fake.open).toBe(0)
  })

  it('without a late window, a relay out of time is closed at the deadline and what it sends after is gone, as before', async () => {
    fake.plans.set(SLOW, { events: [{ at: WAIT + 50, id: 'late' }], eoseAt: WAIT + 100 })
    const closedBefore = fake.closed
    const [answer] = await queryEachAt([SLOW], { kinds: [33330] }, WAIT)
    expect(answer.outcome).toBe('unreachable')
    expect(fake.closed).toBe(closedBefore + 1)
    expect(fake.open).toBe(0)
  })
})

describe('queryAny telling its caller each relay\'s answer', () => {
  it('says whether the read was whole, and hands a late answer on', async () => {
    fake.plans.set(SLOW, { events: [{ at: WAIT + 50, id: 'late' }], eoseAt: WAIT + 80 })
    fake.plans.set(QUICK, { events: [], eoseAt: 10 })
    const told: Array<{ urls: string[]; whole: boolean }> = []
    const l = listener()
    const events = await queryAny([SLOW, QUICK], { kinds: [33330] }, WAIT, { onAnswers: (answers, whole) => told.push({ urls: answers.map((a) => a.url).sort(), whole }), late: { ms: 1_000, onLate: l.onLate } })
    expect(events).toEqual([])
    expect(told).toEqual([{ urls: [QUICK, SLOW], whole: false }])
    await vi.waitFor(() => { expect(l.got).toHaveLength(1) }, { timeout: 2_000 })
    expect(l.got[0]!.events.map((e) => e.id)).toEqual(['late'])
  })

  it('a read is whole when the canonical relay answered, whatever another relay did; otherwise only when all answered', () => {
    const canon = 'wss://relay.onosendai.tech/'
    expect(answersWhole([{ url: canon, outcome: 'answered', events: [] }, { url: SLOW, outcome: 'unreachable', reason: 'x', events: [] }])).toBe(true)
    expect(answersWhole([{ url: canon, outcome: 'unreachable', reason: 'x', events: [] }, { url: QUICK, outcome: 'answered', events: [] }])).toBe(false)
    expect(answersWhole([{ url: QUICK, outcome: 'answered', events: [] }])).toBe(true)
    expect(answersWhole([{ url: QUICK, outcome: 'answered', events: [] }, { url: SLOW, outcome: 'refused', reason: 'x', events: [] }])).toBe(false)
  })
})
