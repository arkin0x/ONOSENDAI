/**
 * newestOnRelays.test.ts: the newest event the relays hold, read from the
 * head back and kept as the chain grows (lib/newestOnRelays.ts), and the ids
 * in hand kept the same way (lib/chainOrphans.ts idsOf). Both used to read
 * the whole chain at every WALK step, inside the event database's answers
 * (owner's phone diag, 2026-12-06: about 60 ms an answer at block 101).
 *
 * What would go wrong silently: an answer that differs from the forward
 * pass (the wrong anchor for a head look, so a look that asks from the wrong
 * second or names an event the relay never had), or an id said to be in
 * hand that is not, or the reverse.
 */
import { describe, expect, it } from 'vitest'
import { newestEventOnRelays, newestEventOnRelaysForward } from '../newestOnRelays'
import { GROWN_IDS_MAX, idsOf } from '../chainOrphans'
import type { NostrEvent } from '../events'

let serial = 0
const ev = (createdAt: number): NostrEvent => ({ id: (++serial).toString(16).padStart(64, '0'), pubkey: 'a'.repeat(64), created_at: createdAt, kind: 3333, tags: [['A', 'hop']], content: '', sig: 'f'.repeat(128) })

/** A small deterministic generator, so every run walks the same chains. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 }
}

describe('newestEventOnRelays', () => {
  it('matches the forward pass through a walk: steps in one second, sends out of order, a fold that replaces the chain, created_at that runs backwards', () => {
    const r = rng(7)
    let events: NostrEvent[] = []
    let published: Record<string, string> = {}
    let t = 1_000
    for (let step = 0; step < 2_000; step++) {
      const x = r()
      if (x < 0.5) {
        // Several steps a second, as a WALK makes them; now and then a clock that went back.
        if (r() < 0.4) t++
        const e = ev(r() < 0.03 ? t - Math.floor(r() * 50) : t)
        events = [...events, e]
        published = { ...published, [e.id]: 'queued' }
      } else if (x < 0.8 && events.length > 0) {
        // A relay takes one, not always the oldest unsent; rarely one fails after all.
        const e = events[Math.floor(r() * events.length)]
        published = { ...published, [e.id]: r() < 0.05 ? 'failed' : 'ok' }
      } else if (x < 0.85) {
        events = events.filter((_, i) => i % 11 !== 3)
      } else if (x < 0.9) {
        events = events.slice()
      }
      expect(newestEventOnRelays(events, published)?.id).toBe(newestEventOnRelaysForward(events, published)?.id)
    }
  })

  it('keeps the first of several in the newest second, as the forward pass does', () => {
    const a = ev(5), b = ev(9), c = ev(9), d = ev(9), e = ev(3)
    const events = [a, b, c, d, e]
    const published = { [a.id]: 'ok', [c.id]: 'ok', [d.id]: 'ok', [e.id]: 'ok' }
    expect(newestEventOnRelays(events, published)).toBe(c)
    expect(newestEventOnRelaysForward(events, published)).toBe(c)
  })

  it('nothing on the relays is nothing, and a created_at that is not a number reads the whole chain the old way', () => {
    const a = ev(5), b = ev(6)
    expect(newestEventOnRelays([a, b], {})).toBeUndefined()
    const odd = { ...ev(7), created_at: Number.NaN }
    const events = [a, odd, b]
    const published = { [a.id]: 'ok', [odd.id]: 'ok', [b.id]: 'ok' }
    expect(newestEventOnRelays(events, published)).toBe(newestEventOnRelaysForward(events, published))
  })
})

describe('idsOf', () => {
  it('holds exactly the ids of each chain as it grows one event at a time, past the point where it is built again', () => {
    let events: NostrEvent[] = [ev(1)]
    const all: NostrEvent[][] = [events]
    for (let i = 0; i < GROWN_IDS_MAX * 2 + 10; i++) {
      // Now and then the same event twice (a chain read with a repeat): still one id.
      const next = i % 97 === 5 ? events[events.length - 1] : ev(i + 2)
      events = [...events, next]
      all.push(events)
      const ids = idsOf(events)
      expect(ids.has(next.id)).toBe(true)
      expect(ids.size).toBe(new Set(events.map((e) => e.id)).size)
    }
    // An earlier chain still says only its own ids, though later ones grew from it.
    const early = all[10]
    const ids = idsOf(early)
    expect(ids.size).toBe(new Set(early.map((e) => e.id)).size)
    expect(ids.has(all[11][11].id)).toBe(false)
    expect([...ids].sort()).toEqual([...new Set(early.map((e) => e.id))].sort())
    // A chain that is not a growth of the last (a fold) is read whole.
    const folded = events.filter((_, i) => i % 3 !== 0)
    const fids = idsOf(folded)
    expect(fids.size).toBe(new Set(folded.map((e) => e.id)).size)
    expect(fids.has(events[0].id)).toBe(false)
    const grownIds = idsOf(events)
    let listed = 0
    grownIds.forEach(() => { listed++ })
    expect(listed).toBe(grownIds.size)
  })
})

describe('commitFor, from the events committed last', () => {
  it('keeps exactly what the id by id comparison keeps, for a grown chain and for any other', async () => {
    const { commitFor } = await import('../chainStore')
    const base = Array.from({ length: 50 }, (_, i) => ev(2_000 + i))
    const w = (events: NostrEvent[]) => ({ events, isPublished: () => false, nip01Of: () => 0 as const, held: false, stats: {}, savedAt: 1 })
    const grown = [...base, ev(3_000), ev(3_001)]
    const forked = [...base.slice(0, 30), ev(3_002)]
    for (const events of [grown, forked, base.slice(0, 10), base]) {
      const plain = commitFor('pk', { committed: base.map((e) => e.id), acked: new Set() }, w(events))
      const fast = commitFor('pk', { committed: base.map((e) => e.id), acked: new Set(), committedFrom: base }, w(events))
      expect(fast.keep).toBe(plain.keep)
      expect(fast.rows.map((r) => r.event.id)).toEqual(plain.rows.map((r) => r.event.id))
    }
    // A record of the events that no longer matches what is committed (a read replaced it) is not trusted.
    const stale = commitFor('pk', { committed: base.slice(0, 5).map((e) => e.id), acked: new Set(), committedFrom: base }, w(grown))
    expect(stale.keep).toBe(5)
  })
})
