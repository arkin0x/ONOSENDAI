/** spareLines.test.ts - which of two tabs' lines goes on (lib/spareLines.ts). */

import { describe, expect, it } from 'vitest'
import type { NostrEvent } from '../events'
import { chooseLine, type MoveState } from '../spareLines'

const SPAWN = '5'.repeat(64)
const id = (name: string): string => name.padEnd(64, '0')
const move = (name: string, prev: string, at: number): NostrEvent => ({
  id: id(name), pubkey: 'b'.repeat(64), created_at: at, kind: 3333, content: '', sig: '',
  tags: [['A', 'hop'], ['e', SPAWN, '', 'genesis'], ['e', prev === 'S' ? SPAWN : id(prev), '', 'previous']],
}) as NostrEvent
const spawn = { id: SPAWN, pubkey: 'b'.repeat(64), created_at: 0, kind: 3333, content: '', sig: '', tags: [['A', 'spawn']] } as NostrEvent
const names = (es: NostrEvent[]): string => es.map((e) => (e.id === SPAWN ? 'S' : e.id.replace(/0+$/, ''))).join(' ')
const states = (s: Record<string, MoveState>) => (x: string): MoveState => Object.entries(s).find(([n]) => id(n) === x)?.[1] ?? 'unsent'
const said = (chain: NostrEvent[], tail: NostrEvent[], s: Record<string, MoveState>): string => {
  const c = chooseLine(chain, tail, states(s))
  return c.kind === 'ask' ? `ask after ${names(c.shared)}: ${names(c.moves)}` : `${c.kind} ${names(c.events)} | ${names(c.aside)}`
}

const c1 = move('c1', 'S', 1)
const a = [move('a1', 'c1', 2), move('a2', 'a1', 3), move('a3', 'a2', 4)]
const b = [move('b1', 'c1', 9)]

describe('two lines past the head of the rows', () => {
  const rows = [spawn, c1]
  const tail = [...a, ...b]
  it.each<[string, Record<string, MoveState>, string]>([
    ['neither sent: the longest', {}, 'line S c1 a1 a2 a3 | b1'],
    ['the short, late one handed over', { b1: 'handed' }, 'line S c1 b1 | a1 a2 a3'],
    ['the short, late one confirmed', { b1: 'confirmed' }, 'line S c1 b1 | a1 a2 a3'],
    ['the first of the long one handed over', { a1: 'handed' }, 'line S c1 a1 a2 a3 | b1'],
    ['both confirmed: the only fork', { a2: 'confirmed', b1: 'confirmed' }, 'fork S c1 a1 a2 b1 | a3'],
    ['one confirmed, the other handed over with no OK', { a2: 'handed', b1: 'confirmed' }, 'ask after S c1: a2'],
    ['one confirmed, the relays do not have the other', { a2: 'refused', b1: 'confirmed' }, 'line S c1 b1 | a1 a2 a3'],
    ['both handed over, no OK for either', { a1: 'handed', b1: 'handed' }, 'ask after S c1: a1 b1'],
    ['one handed over, the relays say they lack it', { b1: 'refused' }, 'line S c1 b1 | a1 a2 a3'],
    ['both handed over, the relays have neither', { a1: 'refused', b1: 'refused' }, 'line S c1 a1 a2 a3 | b1'],
    ['both handed over, sent once more since the relays were asked', { a1: 'refused', b1: 'handed' }, 'line S c1 b1 | a1 a2 a3'],
    ['one handed over, nobody knows about the other', { b1: 'handed', a1: 'unknown' }, 'ask after S c1: a1 b1'],
    ['nobody knows about the one that would not go on', { b1: 'unknown' }, 'ask after S c1: b1'],
    ['nobody knows about the one that goes on anyway', { a1: 'unknown' }, 'line S c1 a1 a2 a3 | b1'],
    ['the long one was set aside before', { a1: 'aside' }, 'line S c1 b1 | a1 a2 a3'],
    ['set aside further on', { a2: 'aside', b1: 'aside' }, 'line S c1 a1 | a2 a3 b1'],
  ])('%s', (_, s, want) => { expect(said(rows, tail, s)).toBe(want) })
})

describe('a line that leaves the rows before their head', () => {
  const rows = [spawn, c1, ...a.slice(0, 2)]
  it.each<[string, Record<string, MoveState>, string]>([
    ['unsent: the rows stay, whatever is known of them', { a1: 'unknown', a2: 'unknown' }, 'line S c1 a1 a2 | b1'],
    ['handed over, the rows not', { b1: 'handed' }, 'line S c1 b1 | a1 a2'],
    ['confirmed, nobody knows about the rows', { b1: 'confirmed', a1: 'unknown', a2: 'unknown' }, 'ask after S c1: a1 a2'],
    ['handed over with no OK, the rows confirmed', { b1: 'handed', a1: 'confirmed', a2: 'confirmed' }, 'ask after S c1: b1'],
    ['the relays do not have it, the rows confirmed', { b1: 'refused', a1: 'confirmed', a2: 'confirmed' }, 'line S c1 a1 a2 | b1'],
    ['both confirmed', { b1: 'confirmed', a1: 'confirmed' }, 'fork S c1 a1 a2 b1 | '],
    ['nobody knows about it', { b1: 'unknown', a2: 'handed' }, 'ask after S c1: a2 b1'],
    ['the rows were set aside for it', { a1: 'aside', a2: 'aside' }, 'line S c1 b1 | a1 a2'],
  ])('%s', (_, s, want) => { expect(said(rows, b, s)).toBe(want) })
})

/** The table of lib/spareLines.ts, every pair both ways round: what one line of two is known by, and the other. */
describe('every pair of states', () => {
  const all: MoveState[] = ['confirmed', 'handed', 'refused', 'unsent', 'unknown', 'aside']
  const went = (s: MoveState): boolean => s === 'handed' || s === 'unknown'
  const pairs = all.flatMap((x) => all.map((y): [MoveState, MoveState] => [x, y]))
  it.each(pairs)('%s beside %s', (x, y) => {
    for (const [chain, tail] of [[[spawn, c1], [a[0], ...b]], [[spawn, c1, a[0]], b]]) {
      const got = said(chain, tail, { a1: x, b1: y })
      const lines = { a: 'line S c1 a1 | b1', b: 'line S c1 b1 | a1', none: 'line S c1 | a1 b1' }
      if (x === 'confirmed' && y === 'confirmed') expect(got).toBe('fork S c1 a1 b1 | ')
      else expect(got).not.toMatch(/^fork/)
      if (x === 'confirmed' && y === 'confirmed') continue
      if (x === 'aside' || y === 'aside') expect(got).toBe(x === y ? lines.none : x === 'aside' ? lines.b : lines.a)
      else if ((x === 'confirmed' && went(y)) || (y === 'confirmed' && went(x)) || (x === 'handed' && went(y)) || (y === 'handed' && went(x))) expect(got).toMatch(/^ask after S c1: /)
      else if (x === 'confirmed' || x === 'handed') expect(got).toBe(lines.a)
      else if (y === 'confirmed' || y === 'handed') expect(got).toBe(lines.b)
      else if (y === 'unknown') expect(got).toBe(`ask after S c1: ${x === 'unknown' ? 'a1 b1' : 'b1'}`)
      else if (y === 'refused' && x !== 'refused') expect(got).toBe(x === 'unknown' ? 'ask after S c1: a1' : lines.b)
      else expect(got).toBe(lines.a)
    }
  })
})

it('a move that follows nothing here is apart', () => {
  expect(said([spawn, c1], [move('d1', 'ee', 3), ...b], {})).toBe('line S c1 b1 | d1')
})
