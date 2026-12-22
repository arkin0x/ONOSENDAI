/**
 * relayLateChecked.test.ts - an event a relay sends in a read's late window (relay.ts LateWindow,
 * owner item #46) is checked exactly like one sent in time, on both paths:
 * - on receipt (no offThread): the late window listens on the same subscription, so every event
 *   still passes the pool's verifyEvent before askOne sees it;
 * - offThread (checks deferred to the asker): the late answer goes through sigCheck's answerChecks
 *   `kept` (relay.ts checkedLate) before the listener is told.
 *
 * What would go wrong silently: a forged object or bag taken because it came late, the one
 * moment the read was not waiting for it.
 */
import { describe, expect, it, vi } from 'vitest'

vi.unmock('../relay')

type Plan = { events: Array<{ at: number; id: string }>; eoseAt: number | null }
const fake = vi.hoisted(() => ({
  plans: new Map<string, Plan>(),
  /** Ids the pool's verifyEvent checked on receipt. */
  onReceipt: [] as string[],
  /** Ids the asker's checks (answerChecks) were given. */
  byAsker: [] as string[],
}))

// The deferral as verifiedSigs.ts has it, with a "signature check" that fails every forged id.
vi.mock('../verifiedSigs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../verifiedSigs')>()
  let later: string | null = null
  const valid = (id: string): boolean => !id.startsWith('forged')
  return {
    ...real,
    deferCheck: (id: string): false => { later = id; queueMicrotask(() => { later = null }); return false },
    verifyUnlessDeferred: (ev: { id: string }): boolean => {
      if (later !== null && ev.id === later) { later = null; return true }
      fake.onReceipt.push(ev.id)
      return valid(ev.id)
    },
    verifyOnce: (ev: { id: string }): boolean => { fake.onReceipt.push(ev.id); return valid(ev.id) },
  }
})

vi.mock('../sigCheck', async (importOriginal) => {
  const real = await importOriginal<typeof import('../sigCheck')>()
  const keep = <A extends { events: Array<{ id: string }> }>(a: A): A => {
    fake.byAsker.push(...a.events.map((e) => e.id))
    return { ...a, events: a.events.filter((e) => !e.id.startsWith('forged')) }
  }
  return {
    ...real,
    answerChecks: () => ({ onAnswer: () => {}, kept: async <A extends { events: Array<{ id: string }> }>(answers: A[]) => answers.map(keep) }),
  }
})

// nostr-tools' order for each frame: alreadyHaveEvent, then the pool's verifyEvent, then onevent.
vi.mock('nostr-tools/abstract-pool', () => {
  type Verify = (e: unknown) => boolean
  type Handlers = { onevent: (e: unknown) => void; oneose: () => void; onclose?: (r: string) => void; alreadyHaveEvent?: (id: string) => boolean; receivedEvent?: (r: unknown, id: string) => void }
  class FakeRelay {
    url: string
    challenge: string | undefined
    verify: Verify
    constructor(url: string, verify: Verify) { this.url = url; this.verify = verify }
    subscribe(_filters: unknown, h: Handlers): { close: () => void } {
      const plan = fake.plans.get(this.url) ?? { events: [], eoseAt: 0 }
      const frame = (id: string): void => {
        if (h.alreadyHaveEvent?.(id)) { h.receivedEvent?.(this, id); return }
        const e = { id, pubkey: 'p'.repeat(64), kind: 33330, created_at: 1, tags: [['d', 'd']], content: '', sig: '' }
        if (!this.verify(e)) return
        h.onevent(e)
      }
      const timers = plan.events.map((e) => setTimeout(() => frame(e.id), e.at))
      if (plan.eoseAt !== null) timers.push(setTimeout(() => h.oneose(), plan.eoseAt))
      let closed = false
      return { close: () => { if (closed) return; closed = true; for (const t of timers) clearTimeout(t); h.onclose?.('closed by caller') } }
    }
  }
  const relays = new Map<string, FakeRelay>()
  class AbstractSimplePool {
    verifyEvent: Verify
    constructor(opts: { verifyEvent: Verify }) { this.verifyEvent = opts.verifyEvent }
    async ensureRelay(url: string): Promise<FakeRelay> {
      if (!relays.has(url)) relays.set(url, new FakeRelay(url, this.verifyEvent))
      return relays.get(url) as FakeRelay
    }
    close(): void {}
    publish(): Promise<string>[] { return [] }
  }
  return { AbstractSimplePool }
})
vi.mock('../../store/useCyberspace', () => ({ useCyberspace: { getState: () => ({ signEvent: async (t: unknown) => t }) } }))

import { queryAny, queryEachAt } from '../relay'
import type { RelayAnswer } from '../relayOutcome'

const WAIT = 300

function listener(): { got: Array<RelayAnswer | null>; onLate: (a: RelayAnswer | null) => void } {
  const got: Array<RelayAnswer | null> = []
  return { got, onLate: (a) => got.push(a) }
}

describe('an event that comes in the late window is checked like one in time', () => {
  it('on receipt: the pool\'s verifyEvent checks it, and a forged one never reaches the listener', async () => {
    const url = 'ws://late-on-receipt.relay/'
    fake.plans.set(url, { events: [{ at: 50, id: 'early' }, { at: WAIT + 50, id: 'late' }, { at: WAIT + 60, id: 'forged-late' }], eoseAt: WAIT + 100 })
    const l = listener()
    const [answer] = await queryEachAt([url], { kinds: [33330] }, WAIT, { late: { ms: 1_000, onLate: l.onLate } })
    expect(answer.events.map((e) => e.id)).toEqual(['early'])
    await vi.waitFor(() => { expect(l.got).toHaveLength(1) }, { timeout: 2_000 })
    expect(l.got[0]!.events.map((e) => e.id).sort()).toEqual(['early', 'late'])
    expect(fake.onReceipt).toEqual(expect.arrayContaining(['early', 'late', 'forged-late']))
  })

  it('offThread: not checked on receipt, but by the asker\'s checks before the listener is told', async () => {
    const url = 'ws://late-off-thread.relay/'
    fake.plans.set(url, { events: [{ at: 50, id: 'early2' }, { at: WAIT + 50, id: 'late2' }, { at: WAIT + 60, id: 'forged-late2' }], eoseAt: WAIT + 100 })
    const l = listener()
    const events = await queryAny([url], { kinds: [33330] }, WAIT, { offThread: true, late: { ms: 1_000, onLate: l.onLate } })
    expect(events.map((e) => e.id)).toEqual(['early2'])
    await vi.waitFor(() => { expect(l.got).toHaveLength(1) }, { timeout: 2_000 })
    expect(l.got[0]!.events.map((e) => e.id).sort()).toEqual(['early2', 'late2'])
    // Deferred on receipt (the asker checks), and every late event was handed to the asker's checks.
    expect(fake.onReceipt.filter((id) => id.endsWith('2'))).toEqual([])
    expect(fake.byAsker).toEqual(expect.arrayContaining(['late2', 'forged-late2']))
  })
})
