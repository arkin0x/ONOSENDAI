import { describe, it, expect, vi } from 'vitest'
import type { NostrEvent } from '../events'
import { formatBytes, mergeLoot, payloadBytes, readPages, regionLabel, summarizeBag, hintBoxLabel, hintSearchExponent } from '../loot'

const pk = (n: number): string => n.toString(16).padStart(64, '0')
const lookup = (n: number): string => (n + 1).toString(16).padStart(64, 'a')

function bag(over: Partial<NostrEvent> & { d?: string; h?: string; cipher?: string } = {}): NostrEvent {
  const { d = lookup(1), h = '5', cipher = 'Zm9v', ...rest } = over
  const tags: string[][] = [['d', d], ['encrypted', 'aes-256-gcm', cipher], ['version', '2']]
  if (h !== '') tags.push(['h', h])
  return { id: 'e1', pubkey: pk(1), created_at: 100, kind: 33330, content: '', sig: '', tags, ...rest }
}

describe('summarizeBag', () => {
  it('reads author, lookup id, height, size and a trimmed riddle', () => {
    const it = summarizeBag(bag({ content: '  where the\n  black sun  sets ', h: '12', cipher: 'Zm9vYmFy' }))
    expect(it).toMatchObject({ bagId: 'e1', author: pk(1), lookupId: lookup(1), height: 12, createdAt: 100, bytes: 6, riddle: 'where the black sun sets' })
    expect(it?.key).toBe(`${pk(1)}:${lookup(1)}`)
  })

  it('reads a missing height as not published, and an empty content as no riddle', () => {
    const it = summarizeBag(bag({ h: '' }))
    expect(it?.height).toBeNull()
    expect(it?.riddle).toBe('')
    expect(regionLabel(null)).toBe('height not published')
  })

  it('names the sector a well-formed sector hint fixes, and ignores sector tags that disagree with it', () => {
    // hint-reference.py hint_tags(london, plane 0, (30, 30, 30)).
    const hint = ['hint', 'c492492492492492492492edf5bee7267451c787d80000000000000000000000', '30', '30', '30']
    const sector = '18014398541305938-18014398549232983-18014398509410999'
    expect(summarizeBag(bag({ tags: [['d', lookup(1)], ['encrypted', 'aes-256-gcm', 'Zm9v'], ['version', '2'], ['h', '12'], hint, ['S', '1-2-3']] }))?.sector).toBe(sector)
    expect(summarizeBag(bag())?.sector).toBeNull()
  })

  it('treats a hint below the bag height as absent', () => {
    const hint = ['hint', 'c492492492492492492492edf5bee7267451c787d80000000000000000000000', '30', '30', '30']
    expect(summarizeBag(bag({ tags: [['d', lookup(1)], ['encrypted', 'aes-256-gcm', 'Zm9v'], ['version', '2'], ['h', '31'], hint] }))?.sector).toBeNull()
  })

  it('rejects other kinds, envelopes without ciphertext, and malformed lookup ids', () => {
    expect(summarizeBag({ ...bag(), kind: 3333 })).toBeNull()
    expect(summarizeBag({ ...bag(), tags: [['d', lookup(1)]] })).toBeNull()
    expect(summarizeBag(bag({ d: 'not-hex' }))).toBeNull()
    expect(summarizeBag(bag({ d: lookup(1).slice(0, 40) }))).toBeNull()
  })
})

describe('payloadBytes', () => {
  it('halves hex and takes three quarters of base64 minus padding', () => {
    expect(payloadBytes('deadbeef')).toBe(4)
    expect(payloadBytes('Zm9v')).toBe(3)
    expect(payloadBytes('Zm8=')).toBe(2)
    expect(payloadBytes('Zg==')).toBe(1)
    expect(payloadBytes('')).toBe(0)
  })
})

describe('mergeLoot', () => {
  const a = summarizeBag(bag({ id: 'a', created_at: 10 }))!
  const b = summarizeBag(bag({ id: 'b', pubkey: pk(2), created_at: 30 }))!
  const aNewer = summarizeBag(bag({ id: 'a2', created_at: 20 }))!

  it('keeps one entry per bag key, newest version winning, newest first', () => {
    const out = mergeLoot([a, b], [aNewer])
    expect(out.map((x) => x.bagId)).toEqual(['b', 'a2'])
  })

  it('never lets an older republish overwrite a newer one', () => {
    const out = mergeLoot([aNewer], [a])
    expect(out.map((x) => x.bagId)).toEqual(['a2'])
  })
})

describe('labels', () => {
  it('names the region as a size, never as a distance from the viewer', () => {
    expect(regionLabel(0)).toBe('single gibson')
    expect(regionLabel(34)).toBe('2 m cube')
    expect(regionLabel(34)).not.toMatch(/within/)
  })

  it('formats bytes below a kilobyte and KB above', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
  })
})

describe('the hint box on a row', () => {
  const hint = ['hint', 'c492492492492492492492edf5bee7267451c787d80000000000000000000000', '30', '30', '30']
  it('is read beside the sector, and sizes the search it asks for', () => {
    const it = summarizeBag(bag({ tags: [['d', lookup(1)], ['encrypted', 'aes-256-gcm', 'Zm9v'], ['version', '2'], ['h', '12'], hint] }))!
    expect(it.hint?.heights).toEqual([30, 30, 30])
    // Three axes, each 30 minus 12: a box of 2^54 candidate regions.
    expect(hintSearchExponent(it.hint!, 12)).toBe(54)
    expect(hintBoxLabel(it.hint!)).toBe('a cube 2^30 gibsons on a side')
    expect(hintBoxLabel({ ...it.hint!, heights: [12, 85, 12] })).toBe('a box of 2^12 by open by 2^12 gibsons')
    expect(hintSearchExponent({ ...it.hint!, heights: [12, 85, 12] }, 12)).toBe(73)
  })
  it('is null when the bag carries no well-formed hint', () => {
    expect(summarizeBag(bag({ content: '', h: '12', cipher: 'Zm9v' }))?.hint).toBeNull()
  })
})

describe('readPages (a list read past one page)', () => {
  const ev = (id: string, at: number) => ({ id, created_at: at }) as never
  // A relay of these events, newest first, `until` inclusive, at most `limit`.
  const relay = (all: Array<{ id: string; created_at: number }>) => vi.fn(async (f: { kinds?: number[]; limit?: number; until?: number }) => ({
    events: all.filter((e) => f.until === undefined || e.created_at <= f.until).sort((a, b) => b.created_at - a.created_at).slice(0, f.limit) as never[],
    trouble: null,
  }))

  it('one short page: complete, one read', async () => {
    const ask = relay([ev('a', 3), ev('b', 2)])
    const r = await readPages(ask, { kinds: [1] }, 5, 4)
    expect(r).toMatchObject({ complete: true, trouble: null })
    expect(r.events).toHaveLength(2)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('pages on from the oldest second, keeping the rest of that second', async () => {
    // Two in second 5: a page of 3 ends on the first of them, and the next page starts at 5, so d is not skipped.
    const all = [ev('a', 9), ev('b', 8), ev('c', 5), ev('d', 5), ev('e', 1)]
    const r = await readPages(relay(all), {}, 3, 10)
    expect(r.complete).toBe(true)
    expect(r.events.map((e) => e.id).sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  // Review of #1290: queryChecked merges several relays. One sent a full page, another a short one reaching further
  // back: the next page must start where the full one stopped, or what it holds in between is skipped.
  it('over two relays, one full and one short reaching further back, skips nothing', async () => {
    const a = Array.from({ length: 8 }, (_, i) => ev(`a${i}`, 100 - i))
    const b = [ev('b0', 10)]
    const ask = vi.fn(async (f: { limit?: number; until?: number }) => {
      const one = (all: Array<{ id: string; created_at: number }>) => all.filter((e) => f.until === undefined || e.created_at <= f.until).sort((x, y) => y.created_at - x.created_at).slice(0, f.limit)
      return { events: [...one(a), ...one(b)] as never[], trouble: null }
    })
    const r = await readPages(ask, {}, 5, 10)
    expect(r.complete).toBe(true)
    expect(r.events.map((e) => e.id).sort()).toEqual([...(a as Array<{ id: string }>).map((e) => e.id), 'b0'].sort())
    // The second page starts at the full relay's oldest second, not the short relay's.
    expect(ask.mock.calls[1][0].until).toBe(96)
  })

  it('stopped by trouble, gives the page not answered to go on from', async () => {
    let calls = 0
    const ask = vi.fn(async (f: { limit?: number; until?: number }) => (calls++ === 1 ? { events: [] as never[], trouble: 'auth' as const } : { events: [ev('a', 9), ev('b', 8)].filter((e) => f.until === undefined || (e as unknown as { created_at: number }).created_at <= f.until) as never[], trouble: null }))
    const r = await readPages(ask, {}, 2, 5)
    expect(r).toMatchObject({ trouble: 'auth', complete: false, next: 8, pages: 1 })
  })

  it('a full page in one second steps a second back rather than stopping (what that second holds past a page is missed)', async () => {
    const ask = relay([ev('a', 5), ev('b', 5), ev('c', 5), ev('d', 4), ev('e', 3)])
    const r = await readPages(ask, {}, 2, 10)
    expect(ask.mock.calls.map((c) => c[0].until)).toEqual([undefined, 5, 4, 3])
    expect(r.complete).toBe(true)
    // c, the third in second 5, is the spec's gap: a whole-second cursor cannot reach it.
    expect(r.events.map((e) => e.id).sort()).toEqual(['a', 'b', 'd', 'e'])
  })

  it('a relay that ignores until: stops, not complete, once a full page adds nothing', async () => {
    const ask = vi.fn(async () => ({ events: [ev('a', 9), ev('b', 8)] as never[], trouble: null }))
    const r = await readPages(ask, {}, 2, 10)
    expect(r.complete).toBe(false)
    // The second page ends in the second it started from, so one more a second back; that one adds nothing.
    expect(ask).toHaveBeenCalledTimes(3)
  })

  it('oneEach keeps only the newest per key while paging', async () => {
    const e = (id: string, at: number, pubkey: string) => ({ id, created_at: at, pubkey }) as never
    const all = [e('a2', 9, 'A'), e('b1', 8, 'B'), e('a1', 7, 'A'), e('a0', 6, 'A'), e('c0', 5, 'C')]
    const r = await readPages(relay(all), {}, 2, 10, { oneEach: (x) => x.pubkey })
    expect(r.complete).toBe(true)
    expect(r.events.map((x) => x.id).sort()).toEqual(['a2', 'b1', 'c0'])
  })

  it('alive false stops the read before the next page, not complete', async () => {
    const all = Array.from({ length: 20 }, (_, i) => ev(`e${i}`, 100 - i))
    let pages = 0
    const ask = relay(all)
    const r = await readPages(async (f) => { pages++; return ask(f) }, {}, 5, 10, { alive: () => pages < 2 })
    expect(r).toMatchObject({ complete: false, pages: 2 })
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('stops, not complete, at the last page it may read', async () => {
    const all = Array.from({ length: 20 }, (_, i) => ev(`e${i}`, 100 - i))
    const r = await readPages(relay(all), {}, 5, 2)
    expect(r.complete).toBe(false)
    expect(r.events.length).toBe(9)
  })

  it('a page not answered: its trouble, what came before kept, not complete', async () => {
    let n = 0
    const ask = vi.fn(async () => (n++ === 0 ? { events: [ev('a', 9), ev('b', 8)] as never[], trouble: null } : { events: [], trouble: 'unreachable' as const }))
    const r = await readPages(ask, {}, 2, 5)
    expect(r).toMatchObject({ trouble: 'unreachable', complete: false })
    expect(r.events).toHaveLength(2)
  })
})
