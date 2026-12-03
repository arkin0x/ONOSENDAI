/**
 * publishMap.test.ts - the store's `published`, changed one action at a time
 * without copying the rest (owner's frame drops while walking, 2026-12-03),
 * reads exactly as the plain object it was.
 */
import { describe, expect, it } from 'vitest'
import { isStatusMap, statusCount, statusMap, statusReader, withStatus, withStatuses } from '../publishMap'

type S = 'queued' | 'sending' | 'ok' | 'failed'
const hex = (n: number): string => n.toString(16).padStart(64, '0').split('').reverse().join('')

describe('publishMap', () => {
  it('reads as a plain object: index, in, keys, entries, spread, JSON, equality', () => {
    const m = statusMap<S>([['a', 'ok'], [hex(1), 'queued'], [hex(2), 'failed']])
    expect(m.a).toBe('ok')
    expect(m[hex(1)]).toBe('queued')
    expect(m.nope).toBeUndefined()
    expect('a' in m).toBe(true)
    expect('nope' in m).toBe(false)
    expect(Object.keys(m).sort()).toEqual(['a', hex(1), hex(2)].sort())
    expect(Object.fromEntries(Object.entries(m))).toEqual({ a: 'ok', [hex(1)]: 'queued', [hex(2)]: 'failed' })
    expect({ ...m }).toEqual({ a: 'ok', [hex(1)]: 'queued', [hex(2)]: 'failed' })
    expect(JSON.parse(JSON.stringify(m))).toEqual({ a: 'ok', [hex(1)]: 'queued', [hex(2)]: 'failed' })
    expect(m).toEqual({ a: 'ok', [hex(1)]: 'queued', [hex(2)]: 'failed' })
    expect(Object.prototype.hasOwnProperty.call(m, 'a')).toBe(true)
    // What reaches the prototype reads as it did on a plain object.
    expect(typeof m.toString).toBe('function')
    expect(statusCount(m)).toBe(3)
  })

  it('a change makes a new map and leaves the one before exactly as it was', () => {
    const before = statusMap<S>([[hex(1), 'queued'], [hex(2), 'queued']])
    const after = withStatus(before, hex(1), 'ok')
    expect(after).not.toBe(before)
    expect(before[hex(1)]).toBe('queued')
    expect(after[hex(1)]).toBe('ok')
    expect(after[hex(2)]).toBe('queued')
    const added = withStatus(after, hex(3), 'queued')
    expect(Object.keys(after)).toHaveLength(2)
    expect(Object.keys(added)).toHaveLength(3)
    expect(statusCount(added)).toBe(3)
    // Nothing changed: the same map back.
    expect(withStatus(added, hex(3), 'queued')).toBe(added)
    expect(withStatuses(added, [])).toBe(added)
  })

  it('takes several changes at once, the last of an id winning', () => {
    const m = withStatuses(statusMap<S>([['x', 'queued']]), [['x', 'sending'], ['y', 'queued'], ['x', 'ok']])
    expect({ ...m }).toEqual({ x: 'ok', y: 'queued' })
    expect(statusCount(m)).toBe(2)
  })

  it('a plain object (a load, a test) is read once and shared from then on', () => {
    const plain: Record<string, S> = { [hex(7)]: 'ok', b: 'queued' }
    const m = withStatus(plain, 'b', 'ok')
    expect(isStatusMap(plain)).toBe(false)
    expect(isStatusMap(m)).toBe(true)
    expect(plain.b).toBe('queued')
    expect({ ...m }).toEqual({ [hex(7)]: 'ok', b: 'ok' })
  })

  it('cannot be written in place', () => {
    const m = statusMap<S>([['a', 'ok']]) as Record<string, S>
    expect(() => { m.a = 'queued' }).toThrow(TypeError)
    expect(() => { delete m.a }).toThrow(TypeError)
    expect(m.a).toBe('ok')
  })

  it('statusReader answers as indexing does, for a shared map and a plain object', () => {
    const entries = Array.from({ length: 500 }, (_, i) => [i % 3 === 0 ? `k${i}` : hex(i), i % 2 ? 'ok' : 'queued'] as const)
    const m = statusMap<S>(entries)
    const plain = Object.fromEntries(entries) as Record<string, S>
    const read = statusReader(m)
    const readPlain = statusReader(plain)
    for (const [id] of entries) { expect(read(id)).toBe(m[id]); expect(readPlain(id)).toBe(plain[id]) }
    expect(read('missing')).toBeUndefined()
  })

  it('a long chain: one change costs one shard, and 2,000 changes keep every entry right', () => {
    const n = 39_048
    let m = statusMap<S>(Array.from({ length: n }, (_, i) => [hex(i + 1), 'ok'] as const))
    const first = m
    for (let i = 0; i < 2_000; i++) m = withStatus(m, hex(n + i + 1), 'queued')
    for (let i = 0; i < 2_000; i += 2) m = withStatus(m, hex(n + i + 1), 'ok')
    expect(statusCount(m)).toBe(n + 2_000)
    expect(statusCount(first)).toBe(n)
    expect(first[hex(n + 1)]).toBeUndefined()
    expect(m[hex(n + 1)]).toBe('ok')
    expect(m[hex(n + 2)]).toBe('queued')
    expect(m[hex(5)]).toBe('ok')
  })
})
