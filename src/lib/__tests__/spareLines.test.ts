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
  return c.kind === 'ask' ? `ask after ${names(c.shared)}: ${c.ids.map((x) => x.replace(/0+$/, '')).join(' ')}` : `${c.kind} ${names(c.events)} | ${names(c.aside)}`
}

const c1 = move('c1', 'S', 1)
const a = [move('a1', 'c1', 2), move('a2', 'a1', 3), move('a3', 'a2', 4)]
const b = [move('b1', 'c1', 9)]

describe('two lines past the head of the rows', () => {
  const rows = [spawn, c1]
  const tail = [...a, ...b]
  it.each<[string, Record<string, MoveState>, string]>([
    ['neither sent: the longest', {}, 'line S c1 a1 a2 a3 | b1'],
    ['the short, late one sent', { b1: 'sent' }, 'line S c1 b1 | a1 a2 a3'],
    ['the first of the long one sent', { a1: 'sent' }, 'line S c1 a1 a2 a3 | b1'],
    ['both sent', { a2: 'sent', b1: 'sent' }, 'fork S c1 a1 a2 b1 | a3'],
    ['one sent, nobody knows about the other', { b1: 'sent', a1: 'unknown' }, 'ask after S c1: a1'],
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
    ['sent, the rows not', { b1: 'sent' }, 'line S c1 b1 | a1 a2'],
    ['sent, nobody knows about the rows', { b1: 'sent', a1: 'unknown', a2: 'unknown' }, 'ask after S c1: a1 a2'],
    ['both sent', { b1: 'sent', a1: 'sent' }, 'fork S c1 a1 a2 b1 | '],
    ['nobody knows about it', { b1: 'unknown', a2: 'sent' }, 'ask after S c1: b1'],
    ['the rows were set aside for it', { a1: 'aside', a2: 'aside' }, 'line S c1 b1 | a1 a2'],
  ])('%s', (_, s, want) => { expect(said(rows, b, s)).toBe(want) })
})

it('a move that follows nothing here is apart', () => {
  expect(said([spawn, c1], [move('d1', 'ee', 3), ...b], {})).toBe('line S c1 b1 | d1')
})
