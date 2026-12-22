/**
 * spareKey.test.ts - the moves no store has yet (lib/spareKey.ts): each write its own record, taken out only once every
 * move in it is safe elsewhere, by its id. A second tab is a second import of the module. The store's side, with a
 * database under it: store/__tests__/spareKeyTabs.test.ts.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const room = vi.hoisted(() => ({ left: Infinity }))
const m = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { if (m.delete(k)) room.left++ },
    setItem: (k: string, v: string) => {
      if (!m.has(k)) { if (room.left < 1) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); room.left-- }
      m.set(k, v)
    },
  }
  return m
})
import type { NostrEvent } from '../events'

const pk = 'b'.repeat(64)
const other = 'c'.repeat(64)
const id = (name: string): string => name.padEnd(64, '0')
const SPAWN = id('5')
/** A hop that follows `prev`; `at` is its second. */
const move = (name: string, prev: string, at = 1): NostrEvent => ({
  id: id(name), pubkey: pk, created_at: at, kind: 3333, content: '', sig: '',
  tags: [['A', 'hop'], ['e', SPAWN, '', 'genesis'], ['e', prev.padEnd(64, '0'), '', 'previous']],
}) as NostrEvent
const names = (events: NostrEvent[]): string[] => events.map((e) => e.id.replace(/0+$/, ''))
const every = (): boolean => true
const only = (...list: string[]) => (x: string): boolean => list.some((n) => id(n) === x)

async function tab(): Promise<typeof import('../spareKey')> {
  vi.resetModules()
  return import('../spareKey')
}
beforeEach(() => { m.clear(); room.left = Infinity })

describe('the records', () => {
  it('two tabs keep a move each, and both are there; nothing one writes replaces the other\'s', async () => {
    const [a, b] = [await tab(), await tab()]
    expect(a.keepSpare(pk, [move('a1', '5')], every)).toBe(true)
    expect(b.keepSpare(pk, [move('b1', '5', 2)], every)).toBe(true)
    expect(a.keepSpare(pk, [move('a1', '5'), move('a2', 'a1', 3)], every)).toBe(true)
    expect(names(a.readSpare(pk)).sort()).toEqual(['a1', 'a2', 'b1'])
  })

  it('a move is written once, however often it is kept, and again if its record is gone', async () => {
    const a = await tab()
    for (let i = 0; i < 3; i++) a.keepSpare(pk, [move('a1', '5')], every)
    expect(m.size).toBe(1)
    m.clear()
    a.keepSpare(pk, [move('a1', '5')], every)
    expect(names(a.readSpare(pk))).toEqual(['a1'])
  })

  it('a save clears this tab\'s own that are safe, by id, and no other tab\'s, safe or not', async () => {
    const [a, b] = [await tab(), await tab()]
    a.keepSpare(pk, [move('a1', '5')], every)
    a.keepSpare(pk, [move('a1', '5'), move('a2', 'a1')], every)
    b.keepSpare(pk, [move('b1', '5')], every)
    a.clearWritten(pk, only('a1', 'b1'))
    expect(names(a.readSpare(pk)).sort()).toEqual(['a2', 'b1'])
  })

  it('each move goes by itself, whichever were written together', async () => {
    const a = await tab()
    a.keepSpare(pk, [move('a1', '5'), move('a2', 'a1')], every)
    a.clearWritten(pk, only('a1'))
    expect(names(a.readSpare(pk))).toEqual(['a2'])
  })

  it('a whole chain is one record, and goes when all of it is safe, not before', async () => {
    const a = await tab()
    const chain = Array.from({ length: a.ONE_EACH + 1 }, (_, i) => move(`e${i.toString(16)}f`, i ? `e${(i - 1).toString(16)}f` : '5', i))
    a.keepSpare(pk, chain, every)
    expect(m.size).toBe(1)
    a.clearWritten(pk, (x) => x !== chain[3].id)
    expect(a.readSpare(pk)).toEqual(chain)
    a.clearWritten(pk, every)
    expect(m.size).toBe(0)
  })

  it('a load clears what is safe whoever wrote it, and one identity\'s never touches another\'s', async () => {
    const [a, b] = [await tab(), await tab()]
    a.keepSpare(pk, [move('a1', '5')], every)
    b.keepSpare(other, [move('b1', '5')], every)
    const c = await tab()
    c.clearSafe(pk, every)
    expect(c.readSpare(pk)).toEqual([])
    expect(names(c.readSpare(other))).toEqual(['b1'])
  })
})

describe('what another page kept', () => {
  it('is not kept again by a page that read it, and stays though that page saves', async () => {
    const a = await tab()
    a.keepSpare(pk, [move('a1', '5'), move('a2', 'a1')], every)
    for (let load = 0; load < 4; load++) {
      const b = await tab()
      expect(b.keepSpare(pk, b.readSpare(pk), every)).toBe(true)
      expect(m.size).toBe(2)
      b.clearWritten(pk, every)
      expect(m.size).toBe(2)
    }
  })

  it('is kept again once its record is gone', async () => {
    const a = await tab()
    a.keepSpare(pk, [move('a1', '5')], every)
    const b = await tab()
    const got = b.readSpare(pk)
    m.clear()
    b.keepSpare(pk, got, every)
    expect(names(b.readSpare(pk))).toEqual(['a1'])
  })

  it('counts for its own identity only', async () => {
    const a = await tab()
    a.keepSpare(other, [move('a1', '5')], every)
    const b = await tab()
    b.readSpare(other)
    b.keepSpare(pk, [move('a1', '5')], every)
    expect(names(b.readSpare(pk))).toEqual(['a1'])
  })

  it('in the key of the builds before is kept again, as a tab of such a build may empty that', async () => {
    m.set(`onosendai:chain-unsaved:${pk}`, JSON.stringify([move('a1', '5')]))
    const b = await tab()
    b.keepSpare(pk, b.readSpare(pk), every)
    m.delete(`onosendai:chain-unsaved:${pk}`)
    expect(names(b.readSpare(pk))).toEqual(['a1'])
  })
})

describe('the key of the builds before', () => {
  const OLD = `onosendai:chain-unsaved:${pk}`
  it('is read, is never written, and goes only when every move in it is safe', async () => {
    m.set(OLD, JSON.stringify([move('c1', '5'), move('c2', 'c1')]))
    const a = await tab()
    expect(names(a.readSpare(pk))).toEqual(['c1', 'c2'])
    a.keepSpare(pk, [move('c1', '5')], every)
    a.clearWritten(pk, every)
    a.clearSafe(pk, only('c1'))
    expect(names(JSON.parse(m.get(OLD)!) as NostrEvent[])).toEqual(['c1', 'c2'])
    a.clearSafe(pk, only('c1', 'c2'))
    expect(m.has(OLD)).toBe(false)
  })

  it('emptied by a tab of such a build, takes nothing of this one\'s with it', async () => {
    const a = await tab()
    a.keepSpare(pk, [move('a1', '5')], every)
    m.delete(OLD)
    expect(names(a.readSpare(pk))).toEqual(['a1'])
  })

  it('what cannot be read is passed over, and the rest still comes', async () => {
    m.set(OLD, '{ not json')
    m.set(`${OLD}:x.1`, JSON.stringify({ not: 'a list' }))
    const a = await tab()
    a.keepSpare(pk, [move('a1', '5')], every)
    expect(names(a.readSpare(pk))).toEqual(['a1'])
  })
})

describe('no room in localStorage', () => {
  it('says so, and what was kept stays', async () => {
    const a = await tab()
    a.keepSpare(pk, [move('a1', '5')], every)
    room.left = 0
    expect(a.keepSpare(pk, [move('a1', '5'), move('a2', 'a1')], every)).toBe(false)
    expect(names(a.readSpare(pk))).toEqual(['a1'])
  })

  it('makes some of its own records of moves its chain no longer holds, never of another tab\'s', async () => {
    const [a, b] = [await tab(), await tab()]
    a.keepSpare(pk, [move('a1', '5')], every)
    b.keepSpare(pk, [move('b1', '5')], every)
    room.left = 0
    expect(a.keepSpare(pk, [move('a9', '5')], only('a9'))).toBe(true)
    expect(names(a.readSpare(pk)).sort()).toEqual(['a9', 'b1'])
  })
})

describe('room that is not enough', () => {
  it('leaves everything as it was', async () => {
    const a = await tab()
    a.keepSpare(pk, [move('a1', '5')], every)
    room.left = 0
    expect(a.keepSpare(pk, [move('a8', '5'), move('a9', 'a8')], only('a8', 'a9'))).toBe(false)
    expect(names(a.readSpare(pk))).toEqual(['a1'])
  })
})

describe('room for some of a write', () => {
  it('keeps none of it, so what matters more can have the room', async () => {
    const a = await tab()
    room.left = 1
    expect(a.keepSpare(pk, [move('a1', '5'), move('a2', 'a1')], every)).toBe(false)
    expect(m.size).toBe(0)
    expect(a.keepSpare(pk, [move('a2', 'a1')], every)).toBe(true)
  })
})

describe('the order they come back in', () => {
  it('each after the one it follows, whichever record it was in and whatever its second', async () => {
    const a = await tab()
    a.keepSpare(pk, [move('a3', 'a2', 5)], every)
    a.keepSpare(pk, [move('a2', 'a1', 5)], every)
    a.keepSpare(pk, [move('a1', '5', 9)], every)
    expect(names(a.readSpare(pk))).toEqual(['a1', 'a2', 'a3'])
  })

  it('lineFrom: the longest line from the head goes on, and the rest is apart', async () => {
    const { lineFrom } = await tab()
    const x = [move('a1', '5', 1), move('b1', '5', 2), move('b2', 'b1', 3), move('e1', 'dd', 4)]
    const got = lineFrom(SPAWN, x)
    expect([names(got.line), names(got.rest)]).toEqual([['b1', 'b2'], ['a1', 'e1']])
    // As long as each other: the one that began first, whatever order they are given in.
    expect(names(lineFrom(SPAWN, [x[1], x[0]]).line)).toEqual(['a1'])
    expect(lineFrom(id('ff'), x)).toEqual({ line: [], rest: x })
  })
})
