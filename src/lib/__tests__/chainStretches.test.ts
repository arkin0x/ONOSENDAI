/**
 * chainStretches.test.ts - one relay's copy of a chain read newest first, several questions at once, against a relay
 * stand-in. What would go wrong silently: a window that came back full, cut off or not at all counted as read, so a
 * stretch (or a fork in it) is missed; a read that never ends; the newest moves arriving last.
 */

import { describe, expect, it } from 'vitest'
import type { Filter } from 'nostr-tools/filter'
import { FAIL_PAUSE_MS, FIRST_STRETCH, stretchReader, type StretchRead } from '../chainStretches'
import type { NostrEvent } from '../events'
import type { RelayAnswer } from '../relayOutcome'

const ev = (i: number, at: number): NostrEvent => ({ id: i.toString(16).padStart(64, '0'), pubkey: 'a'.repeat(64), created_at: at, kind: 3333, tags: [], content: '', sig: '' })

/** A chain of `n` with bursts and long silences, as a player's is; the same one every time. */
function uneven(n: number): NostrEvent[] {
  const out: NostrEvent[] = []
  let at = 1_000
  let seed = 7
  const next = (): number => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647
  for (let i = 0; i < n; i++) {
    const r = next()
    at += r < 0.01 ? 400_000 : r < 0.1 ? 600 : r < 0.5 ? 2 : r < 0.6 ? 0 : 1
    out.push(ev(i, at))
  }
  return out
}

interface Relay { events: NostrEvent[]; cap?: number; fault?: (n: number, f: Filter) => 'cut' | 'silent' | null }

function reader(r: Relay, over: Partial<StretchRead> = {}): { run: () => Promise<boolean>; got: Map<string, NostrEvent>; asked: Filter[]; most: () => number; order: NostrEvent[][]; pauses: number[] } {
  const got = new Map<string, NostrEvent>()
  const asked: Filter[] = []
  const order: NostrEvent[][] = []
  const pauses: number[] = []
  let out = 0
  let most = 0
  const lanes = new Set<number>()
  const ask = async (f: Filter, lane: number): Promise<RelayAnswer> => {
    expect(lanes.has(lane), 'one question at a time on a socket').toBe(false)
    lanes.add(lane)
    asked.push(f)
    most = Math.max(most, ++out)
    const n = asked.length
    // Answers land out of order, as from several sockets.
    for (let i = 0; i < (n * 7) % 5; i++) await Promise.resolve()
    out--
    lanes.delete(lane)
    const hit = r.events.filter((e) => e.created_at >= (f.since ?? 0) && e.created_at <= (f.until ?? Infinity))
      .sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? 1 : -1)).slice(0, Math.min(f.limit!, r.cap ?? 500))
    const fault = r.fault?.(n, f) ?? null
    if (fault === 'silent') return { url: 'wss://r/', outcome: 'unreachable', reason: 'no answer in time', events: [] }
    if (fault === 'cut') return { url: 'wss://r/', outcome: 'unreachable', reason: 'no answer in time', events: hit.slice(0, Math.ceil(hit.length / 3)) }
    return { url: 'wss://r/', outcome: 'answered', events: hit }
  }
  const s = stretchReader({
    ask, base: { kinds: [3333] }, spawnAt: r.events[0]?.created_at ?? 0, isFirst: (e) => e.id === r.events[0]?.id, page: 150,
    lanes: (ms) => (ms === null ? 1 : 4), maxPages: 1_000, stopped: () => false,
    onEvents: (es) => { order.push(es); for (const e of es) got.set(e.id, e) },
    later: (then, ms) => { pauses.push(ms); setTimeout(then, 0) }, ...over,
  })
  return { run: s.read, got, asked, most: () => most, order, pauses }
}

describe('a chain read newest first', () => {
  it('brings every move, four questions at once, in little more than a page each', async () => {
    const events = uneven(12_000)
    const r = reader({ events })
    expect(await r.run()).toBe(true)
    expect(r.got.size).toBe(12_000)
    expect(r.most()).toBe(4)
    // One page after another it would be 81: windows cost a few more questions, not many.
    expect(r.asked.length).toBeLessThan(12_000 / 150 * 2.2)
    const sent = r.order.reduce((n, es) => n + es.length, 0)
    expect(sent).toBeLessThan(12_000 * 1.25)
  })

  it('the newest moves come first, from a small page of their own', async () => {
    const events = uneven(3_000)
    const r = reader({ events })
    await r.run()
    expect(r.asked[0]).toEqual({ kinds: [3333], limit: FIRST_STRETCH })
    expect(r.order[0].map((e) => e.id)).toContain(events[events.length - 1].id)
    // What is in hand reaches back from the head without a hole, and further with every few answers: a window that
    // came back full is asked for its rest before anything older is.
    const back = (answers: number): number => {
      const early = new Set(r.order.slice(0, answers).flat().map((e) => e.id))
      let n = 0
      while (early.has(events[events.length - 1 - n]?.id)) n++
      return n
    }
    expect(back(1)).toBe(FIRST_STRETCH)
    expect(back(6)).toBeGreaterThan(150)
    expect(back(20)).toBeGreaterThan(1_500)
  })

  it('a short chain, an empty one, and one question at a time', async () => {
    const short = reader({ events: uneven(10) })
    expect(await short.run()).toBe(true)
    expect(short.got.size).toBe(10)
    expect(short.asked).toHaveLength(1)
    const none = reader({ events: [] })
    expect(await none.run()).toBe(true)
    expect(none.asked).toHaveLength(1)
    const one = reader({ events: uneven(2_000) }, { lanes: () => 1 })
    expect(await one.run()).toBe(true)
    expect(one.got.size).toBe(2_000)
    expect(one.most()).toBe(1)
  })

  it('a relay that sends fewer than it is asked for is still read to the start, at any length', async () => {
    for (const n of [51, 151, 400, 1_500]) for (const cap of [20, 49, 50, 51, 70, 100, 149, 150]) {
      const events = uneven(n)
      const r = reader({ events, cap })
      expect(await r.run(), `${n} moves, cap ${cap}`).toBe(true)
      expect(r.got.size, `${n} moves, cap ${cap}`).toBe(n)
    }
  })

  it('given up on half way, it goes on from there when asked again, after a pause, and asks for nothing twice', async () => {
    const events = uneven(3_000)
    let down = true
    const r = reader({ events, fault: (n) => (down && n > 12 ? 'silent' : null) })
    expect(await r.run()).toBe(false)
    const had = r.got.size
    expect(had).toBeGreaterThan(500)
    expect(had).toBeLessThan(3_000)
    const before = r.asked.length
    down = false
    r.pauses.length = 0
    const sent = r.order.reduce((n, es) => n + es.length, 0)
    expect(await r.run()).toBe(true)
    expect(r.pauses).toEqual([3 * FAIL_PAUSE_MS])
    expect(r.got.size).toBe(3_000)
    expect(r.asked.length).toBeGreaterThan(before)
    expect(r.order.reduce((n, es) => n + es.length, 0) - sent).toBeLessThan((3_000 - had) * 1.3)
  })

  it('a second holding more than a page is asked for whole', async () => {
    const events = [...Array.from({ length: 100 }, (_, i) => ev(i, 1_000 + i)), ...Array.from({ length: 400 }, (_, i) => ev(200 + i, 5_000)), ...Array.from({ length: 100 }, (_, i) => ev(900 + i, 6_000 + i))]
    const r = reader({ events })
    expect(await r.run()).toBe(true)
    expect(r.got.size).toBe(600)
  })

  it('answers cut off or never given are asked again, and a relay that stops answering ends the read as not whole', async () => {
    const events = uneven(3_000)
    const flaky = reader({ events, fault: (n) => (n % 5 === 0 ? 'cut' : n % 7 === 0 ? 'silent' : null) })
    expect(await flaky.run()).toBe(true)
    expect(flaky.got.size).toBe(3_000)
    const gone = reader({ events, fault: (n) => (n > 10 ? 'silent' : null) })
    expect(await gone.run()).toBe(false)
    expect(gone.asked.length).toBeLessThan(20)
    // One pause for the questions that were out together; one at a time, a longer pause each time.
    expect(gone.pauses).toEqual([FAIL_PAUSE_MS])
    const single = reader({ events, fault: (k) => (k > 10 ? 'silent' : null) }, { lanes: () => 1 })
    expect(await single.run()).toBe(false)
    expect(single.asked).toHaveLength(13)
    expect(single.pauses).toEqual([FAIL_PAUSE_MS, 2 * FAIL_PAUSE_MS])
    const never = reader({ events, fault: () => 'silent' })
    expect(await never.run()).toBe(false)
    expect(never.asked).toHaveLength(1)
  })

  it('stops asking when nobody wants the rest, and at its page budget', async () => {
    const events = uneven(3_000)
    let stop = false
    const r = reader({ events }, { stopped: () => stop, onEvents: () => { stop = true } })
    expect(await r.run()).toBe(false)
    expect(r.asked).toHaveLength(1)
    const few = reader({ events }, { maxPages: 6 })
    expect(await few.run()).toBe(false)
    expect(few.asked).toHaveLength(6)
  })
})
