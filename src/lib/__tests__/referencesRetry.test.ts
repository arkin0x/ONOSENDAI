/**
 * referencesRetry.test.ts - a reference missed by a read that was not whole is asked for again,
 * and what the relay sends after the deadline is kept (owner item #46, 2026-12-10: the Cyber
 * City's 390 objects by reference, in batches of 100).
 *
 * What would go wrong silently: a miss from a relay that ran out of time kept for a minute, so the
 * city showed only its inline pieces until a reload; a retry that asks again for every object, not
 * just the missing ones; and a late answer dropped as it lands.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NostrEvent } from '../events'

type Late = { ms: number; onLate: (a: { url: string; outcome: string; events: NostrEvent[] } | null) => void }
const author = 'ab'.repeat(32)
const obj = (d: string): NostrEvent => ({ id: d.padStart(64, 'f'), kind: 33331, pubkey: author, created_at: 1, tags: [['d', d]], content: '', sig: '' })
const relay = vi.hoisted(() => ({
  /** What the next read answers: the events, and whether it was whole. */
  answer: { events: [] as NostrEvent[], whole: true },
  asked: [] as string[][],
  lates: [] as Late[],
  /** While set, every read waits for it before answering. */
  hold: null as Promise<void> | null,
}))
vi.mock('../relay', () => ({
  queryAny: vi.fn(async (_relays: string[], filter: { '#d'?: string[] }, _wait: number | undefined, opts: { onAnswers?: (a: unknown[], whole: boolean) => void; late?: Late }) => {
    relay.asked.push(filter['#d'] ?? [])
    if (opts.late) relay.lates.push(opts.late)
    if (relay.hold) await relay.hold
    opts.onAnswers?.([], relay.answer.whole)
    return relay.answer.events.filter((e) => (filter['#d'] ?? []).includes(e.tags[0][1]))
  }),
}))
vi.mock('../../store/useRelays', () => ({ readRelays: () => ['wss://relay.onosendai.tech'] }))

import { REFERENCE_BATCH, REFERENCE_CHUNKS_AT_ONCE, REFERENCE_LATE_MS, UNSURE_MISS_MS, forgetReferences, resolveReference, resolveReferenceSure, tallyingResolver } from '../references'
import { READ_RETRY_MS } from '../readRetry'
import { Arrivals } from '../arrivals'

const ref = (d: string): string[] => ['a', `33331:${author}:${d}`, '', '']

// Only the clock is faked: the batching's setTimeout(0) runs as ever.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); relay.asked.length = 0; relay.lates.length = 0; relay.answer = { events: [], whole: true }; relay.hold = null; forgetReferences() })
afterEach(() => { vi.useRealTimers() })
const later = (ms: number): void => { vi.setSystemTime(Date.now() + ms) }

describe('a reference the relays did not answer in time', () => {
  it('for the discovery scan, a miss that is not sure stands only a few seconds: its next try asks again', async () => {
    relay.answer = { events: [], whole: false }
    const tally = { unsure: 0 }
    const resolve = tallyingResolver(tally)
    expect(await resolve(ref('one') as never)).toBeNull()
    expect(tally.unsure).toBe(1)
    relay.answer = { events: [obj('one')], whole: true }
    // At once: the same miss, not a new question (a busy relay is not asked at every look).
    expect(await resolve(ref('one') as never)).toBeNull()
    expect(relay.asked).toHaveLength(1)
    later(UNSURE_MISS_MS)
    expect((await resolve(ref('one') as never))?.id).toBe(obj('one').id)
    expect(relay.asked).toHaveLength(2)
  })

  it('for everyone else (TV, rooms, a rescan, sealed looks), any miss is kept the minute, as before', async () => {
    relay.answer = { events: [], whole: false }
    expect(await resolveReferenceSure(ref('tv'))).toEqual({ event: null, sure: false })
    relay.answer = { events: [obj('tv')], whole: true }
    later(UNSURE_MISS_MS * 3)
    expect(await resolveReference(ref('tv'))).toBeNull()
    expect(relay.asked).toHaveLength(1)
    later(60_000)
    expect((await resolveReference(ref('tv')))?.id).toBe(obj('tv').id)
    expect(relay.asked).toHaveLength(2)
  })

  it('a miss from a whole read is sure and kept for a minute, as before', async () => {
    expect(await resolveReferenceSure(ref('gone'))).toEqual({ event: null, sure: true })
    later(UNSURE_MISS_MS * 2)
    await resolveReference(ref('gone'))
    expect(relay.asked).toHaveLength(1)
  })

  it('the next ask fetches only the ones still missing: what did come is answered from here', async () => {
    relay.answer = { events: [obj('a'), obj('b')], whole: false }
    const resolve = tallyingResolver({ unsure: 0 })
    await Promise.all(['a', 'b', 'c'].map((d) => resolve(ref(d) as never)))
    relay.answer = { events: [obj('c')], whole: true }
    later(UNSURE_MISS_MS)
    const again = await Promise.all(['a', 'b', 'c'].map((d) => resolve(ref(d) as never)))
    expect(again.map((e) => e?.tags[0][1])).toEqual(['a', 'b', 'c'])
    expect(relay.asked).toEqual([['a', 'b', 'c'], ['c']])
  })

  it('what the relay sends after the deadline is kept as it lands, and the next ask finds it without asking', async () => {
    relay.answer = { events: [], whole: false }
    expect(await resolveReference(ref('slow'))).toBeNull()
    expect(relay.lates).toHaveLength(1)
    expect(relay.lates[0].ms).toBe(REFERENCE_LATE_MS)
    // The late window lasts until a scan's next try, not past it.
    expect(REFERENCE_LATE_MS).toBe(READ_RETRY_MS[0])
    relay.lates[0].onLate({ url: 'wss://relay.onosendai.tech/', outcome: 'answered', events: [obj('slow')] })
    expect((await resolveReference(ref('slow')))?.id).toBe(obj('slow').id)
    expect(relay.asked).toHaveLength(1)
  })

  it('a tallying resolver counts the misses that are not sure, and only those', async () => {
    relay.answer = { events: [obj('here')], whole: false }
    const tally = { unsure: 0 }
    const resolve = tallyingResolver(tally)
    const got = await Promise.all([resolve(ref('here') as never), resolve(ref('missing') as never)])
    expect(got.map((e) => e?.tags[0][1] ?? null)).toEqual(['here', null])
    expect(tally.unsure).toBe(1)
    const sure = { unsure: 0 }
    relay.answer = { events: [], whole: true }
    await tallyingResolver(sure)(ref('nowhere') as never)
    expect(sure.unsure).toBe(0)
  })

  it('a city\'s chunks are asked a few at once, so slow relays cost one deadline, not one per chunk', async () => {
    let release!: () => void
    relay.hold = new Promise((r) => { release = r })
    const ds = Array.from({ length: (REFERENCE_CHUNKS_AT_ONCE + 1) * REFERENCE_BATCH }, (_, i) => `c${i}`)
    const all = Promise.all(ds.map((d) => resolveReference(ref(d))))
    await vi.waitFor(() => { expect(relay.asked).toHaveLength(REFERENCE_CHUNKS_AT_ONCE) })
    // No more than that at once: the next waits for a lane.
    await new Promise((r) => setTimeout(r, 20))
    expect(relay.asked).toHaveLength(REFERENCE_CHUNKS_AT_ONCE)
    release()
    await all
    expect(relay.asked).toHaveLength(REFERENCE_CHUNKS_AT_ONCE + 1)
  })
})

describe('a question closed for want of room (lib/arrivals.ts)', () => {
  it('is not known to have come to the newest version of an object: the next to ask, asks the relays', async () => {
    const [older, newer] = [{ ...obj('one'), id: 'a'.repeat(64) }, { ...obj('one'), id: 'b'.repeat(64), created_at: 2 }]
    const arrivals = new Arrivals(10)
    relay.answer = { events: [older], whole: true }
    let answer = (): void => {}
    relay.hold = new Promise((done) => { answer = done })
    const first = resolveReferenceSure(ref('one'), undefined, arrivals)
    // Closed while the first relay's version is all that has landed.
    await vi.waitFor(() => { expect(relay.asked).toHaveLength(1) })
    arrivals.end()
    answer()
    expect(await first).toEqual({ event: older, sure: false, cut: true })
    relay.answer = { events: [older, newer], whole: true }
    expect((await resolveReference(ref('one')))?.id).toBe(newer.id)
    expect(relay.asked).toHaveLength(2)
  })
})

describe('what counts as arrived', () => {
  it('is the largest version of an object, however many relays send however many, and every other event once', () => {
    const a = new Arrivals(100)
    const v = (id: string, n: number): NostrEvent => ({ ...obj('one'), id, tags: [['d', 'one']], content: 'x'.repeat(n) })
    a.count(v('1', 40))
    a.count(v('2', 60))
    a.count(v('3', 50))
    a.count(v('2', 60))
    expect(a.landed).toBe(64)
    a.count({ ...v('4', 20), kind: 1 })
    a.count({ ...v('4', 20), kind: 1 })
    expect(a.landed).toBe(88)
    expect(a.spent).toBe(false)
    a.count({ ...v('5', 20), kind: 1 })
    expect(a.spent).toBe(true)
  })
})
