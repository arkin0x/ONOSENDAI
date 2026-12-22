/** message.test.ts - what a reader takes, what it leaves out and what it refuses (the draft DECK §2), and that what is written always fits. */
import { describe, expect, it } from 'vitest'
import { readLive, roomBase, sealedEventBytes, toRoom, writeLive, type LiveMessage, type Note } from '../message'
import { EVENT_MAX_BYTES } from '../tuning'

const GOOD: LiveMessage = { v: 1, t: 1_798_000_000_123, g: 1_000, w: 1_000, p: 1, m: [[0, 32_768, 20_480, 40_960, 0], [260, 32_806, 20_480, 40_960, 0], [1_000, 32_860, 20_480, 41_036, 0]], l: [[0, 127, 0, 0], [700, 0, 0, 127]], h: [[0, 'tool:compiler']] }
const read = (change: object): LiveMessage | null => readLive(JSON.stringify({ ...GOOD, ...change }))
const without = (k: string): string => { const o: Record<string, unknown> = { ...GOOD }; delete o[k]; return JSON.stringify(o) }

describe('readLive', () => {
  it('reads what is written, whole', () => {
    const full: LiveMessage = { ...GOOD, u: [127, 0, 0], j: 2, s: ['skiff', 3, 100, '#7de8ff'], n: [[10, 69, 100, 240, [[40, -200]]], [500, 72, 90]], k: { kind: 23336 }, q: 1, x: 1 }
    expect(readLive(writeLive(full).text)).toEqual(full)
  })

  it.each(['v', 't', 'g', 'w', 'p', 'm'])('is nothing without %s', (k) => { expect(readLive(without(k))).toBeNull() })

  it.each([
    ['another version', { v: 2 }], ['a time that is not whole', { t: 1.5 }], ['a stretch too long', { g: 5_001 }], ['a promise too short', { w: 999 }], ['a promise too long', { w: 15_001 }], ['a third plane', { p: 2 }],
    ['no points', { m: [] }], ['nine points', { m: Array.from({ length: 9 }, (_, i) => [i * 125, 0, 0, 0, 0]) }], ['a first point late', { m: [[1, 0, 0, 0, 0], [1_000, 0, 0, 0, 0]] }],
    ['a last point before the end', { m: [[0, 0, 0, 0, 0], [900, 0, 0, 0, 0]] }], ['points out of order', { m: [[0, 0, 0, 0, 0], [500, 0, 0, 0, 0], [400, 0, 0, 0, 0], [1_000, 0, 0, 0, 0]] }],
    ['a place outside the room', { m: [[0, 65_536, 0, 0, 0], [1_000, 0, 0, 0, 0]] }], ['a place below it', { m: [[0, -1, 0, 0, 0], [1_000, 0, 0, 0, 0]] }],
  ])('is nothing with %s', (_n, change) => { expect(read(change)).toBeNull() })

  it('is nothing when it is not an object at all', () => { for (const t of ['', 'null', '[]', '7', '{', '"x"']) expect(readLive(t)).toBeNull() })

  it.each([['l', [[0, 0, 0, 0]]], ['l', [[0, 200, 0, 0]]], ['u', [0, 0, 0]], ['h', [[0, 7]]], ['h', [[0, 'x'.repeat(49)]]], ['s', ['skiff']], ['n', [[0, 200, 100]]], ['j', 3], ['q', 'yes'], ['k', 'voucher']])('leaves out a broken %s alone', (k, v) => {
    const got = read({ [k]: v })
    const want: Record<string, unknown> = { ...GOOD }
    delete want[k]
    expect(got).toEqual(want)
  })

  it('35: passes by what it does not know, and reads the rest', () => {
    expect(read({ zz: 1, wave: { a: [] } })).toEqual(GOOD)
    expect(read({ h: [[0, 'charm:moon']] })?.h).toEqual([[0, '']])
    expect(read({ m: [[0, 1, 1, 1, 9], [1_000, 2, 1, 1, 9]] })?.m[0][4]).toBe(9)
    expect(read({ s: ['ghostship', 1, 0, 'red'] })?.s).toEqual(['ghostship', 1, 0])
  })
})

describe('writeLive', () => {
  const voucher = { id: 'a'.repeat(64), pubkey: 'b'.repeat(64), created_at: 1_798_000_000, kind: 23_336, tags: [['session', 'c'.repeat(64)], ['expiration', '1798086400']], content: 'ONOSENDAI: share live movement until tomorrow', sig: 'd'.repeat(128) }
  const points = Array.from({ length: 8 }, (_, i): [number, number, number, number, number] => [i === 7 ? 1_000 : i * 140, 60_000 + i, 60_000, 60_000, 1])
  const looks = Array.from({ length: 8 }, (_, i): [number, number, number, number] => [i * 140, -127, -100, 127 - i])
  const notes = (bends: number): Note[] => Array.from({ length: 32 }, (_, i): Note => [i * 31, 100, 127, 1_000, Array.from({ length: bends }, (_x, b): [number, number] => [100 + b, -1_200])])

  it('fits the fullest message of the design whole', () => {
    const w = writeLive({ ...GOOD, m: points, l: looks, k: voucher, n: notes(1) })
    expect(w.voucherOwed).toBe(false)
    expect(sealedEventBytes(w.text.length)).toBeLessThanOrEqual(EVENT_MAX_BYTES)
    expect(readLive(w.text)?.n?.[0][4]).toBeDefined()
  })

  it('too big, it gives up bends and then the voucher, never a note', () => {
    const bent = writeLive({ ...GOOD, m: points, l: looks, k: voucher, n: notes(8) })
    expect(sealedEventBytes(bent.text.length)).toBeLessThanOrEqual(EVENT_MAX_BYTES)
    expect(readLive(bent.text)?.n?.length).toBe(32)
    expect(readLive(bent.text)?.n?.[0][4]).toBeUndefined()
    const heavy = writeLive({ ...GOOD, m: points, l: looks, k: { ...voucher, content: 'x'.repeat(2_400) }, n: notes(1) })
    expect(heavy.voucherOwed).toBe(true)
    expect(readLive(heavy.text)?.n?.length).toBe(32)
    expect(readLive(heavy.text)?.k).toBeUndefined()
  })
})

describe('places', () => {
  it('are sixteenths from the room\'s corner, held inside it', () => {
    const p = { x: (1n << 70n) + 4_095n, y: 5n, z: 8_192n }
    const base = roomBase(p)
    expect(base).toEqual({ x: 1n << 70n, y: 0n, z: 8_192n })
    expect(toRoom(0.5, p.x, base.x)).toBe(4_095 * 16 + 8)
    expect(toRoom(1, p.x, base.x)).toBe(65_535)
    expect(toRoom(-0.01, p.z, base.z)).toBe(0)
  })
})
