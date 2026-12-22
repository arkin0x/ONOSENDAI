/**
 * foldKeepsFields.test.ts - a folded device's own fields from a newer version are kept (lib/inventoryRecord.ts
 * foldIdle, FOLDED FIELDS). Folding sums a device's numbers into the folder's entry and drops the device; what a newer
 * version had put in that device's entry beside its numbers went with it.
 *
 * The rule when two folded devices carry the same field with different values: the device that wrote last wins, and
 * nothing is ever added up, because this version does not know what the field means.
 */

import { describe, expect, it } from 'vitest'
import {
  decodeRecord, emptyRecord, encodeRecord, foldIdle, mergeRecords, totalsOf, validRecord, type InventoryRecord,
} from '../inventoryRecord'

const FOLDER = 'aaaaaaaaaaaaaaaa'
const A = '1111111111111111'
const B = '2222222222222222'
const C = '3333333333333333'
const NOW = 1_800_000_000
const DAY = 86_400
/** Idle long enough to fold: last changed `days` ago. */
const ago = (days: number): number => NOW - days * DAY
const rec = (devices: InventoryRecord['devices']): InventoryRecord => ({ ...emptyRecord(), devices: { [FOLDER]: { a: { 1: 1 }, s: {}, u: NOW }, ...devices } })
/** Fold every idle device, whatever the record's size. */
const fold = (r: InventoryRecord, most = Infinity): InventoryRecord => foldIdle(r, FOLDER, NOW, 0, most)
const overTheRelay = (r: InventoryRecord): InventoryRecord => decodeRecord(encodeRecord(r))

describe('folding idle devices', () => {
  it('keeps a folded device\'s own fields from a newer version, through the relay and a reload', () => {
    const r = rec({ [A]: { a: { 1: 30 }, s: { 1: 4 }, u: ago(40), x: { hangar: { bays: 3 }, paint: 'violet' } } })
    const folded = fold(r)
    expect(Object.keys(folded.devices)).toEqual([FOLDER])
    expect(totalsOf(folded)).toEqual(totalsOf(r))
    expect(folded.folded?.x).toEqual({ hangar: { bays: 3 }, paint: 'violet' })
    const back = overTheRelay(folded)
    expect(back.folded?.x).toEqual({ hangar: { bays: 3 }, paint: 'violet' })
    expect(validRecord(JSON.parse(JSON.stringify(back)))).toEqual(back)
    expect(encodeRecord(validRecord(JSON.parse(JSON.stringify(back))))).toBe(encodeRecord(back))
  })
  it('two folded devices with the same field: the one that wrote last wins, whichever is folded first, and nothing is added up', () => {
    const older = { a: { 1: 1 }, s: {}, u: ago(60), x: { fuel: 5, hull: 'old', only_a: true } }
    const newer = { a: { 1: 1 }, s: {}, u: ago(40), x: { fuel: 7, hull: 'new', only_b: [1] } }
    const want = { fuel: 7, hull: 'new', only_a: true, only_b: [1] }
    for (const [first, second] of [[A, B], [B, A]]) {
      // Both in one fold.
      expect(fold(rec({ [first]: older, [second]: newer })).folded?.x).toEqual(want)
      expect(fold(rec({ [first]: newer, [second]: older })).folded?.x).toEqual(want)
    }
    // One fold after another, the later-written device folded first.
    const one = fold(rec({ [A]: newer }))
    const two = fold({ ...one, devices: { ...one.devices, [B]: older } })
    expect(two.folded?.x).toEqual(want)
    // Numbers that look like counts are not counts to this version: 5 and 7 are never 12.
    expect(two.folded?.x.fuel).toBe(7)
  })
  it('two copies of the record merge to the same fields either way round, and a copy merged twice changes nothing', () => {
    const one = fold(rec({ [A]: { a: { 1: 1 }, s: {}, u: ago(60), x: { fuel: 5, hull: 'old' } } }))
    const other = fold(rec({ [B]: { a: { 1: 1 }, s: {}, u: ago(40), x: { fuel: 7, deck: 2 } } }))
    const ab = mergeRecords(one, other)
    const ba = mergeRecords(other, one)
    expect(ab.folded?.x).toEqual({ fuel: 7, hull: 'old', deck: 2 })
    expect(ba.folded).toEqual(ab.folded)
    expect(mergeRecords(ab, one).folded).toEqual(ab.folded)
    expect(mergeRecords(ab, ab).folded).toEqual(ab.folded)
    // Written in the same second with different values: one of them, the same one either way round.
    const tieA = fold(rec({ [A]: { a: { 1: 1 }, s: {}, u: ago(50), x: { fuel: 5 } } }))
    const tieB = fold(rec({ [B]: { a: { 1: 1 }, s: {}, u: ago(50), x: { fuel: 7 } } }))
    expect(mergeRecords(tieA, tieB).folded).toEqual(mergeRecords(tieB, tieA).folded)
    expect([5, 7]).toContain(mergeRecords(tieA, tieB).folded?.x.fuel)
  })
  it('a device with no such fields leaves the record as it was folded before, and a device not folded keeps its own', () => {
    const r = rec({ [A]: { a: { 1: 30 }, s: {}, u: ago(40) }, [C]: { a: { 1: 2 }, s: {}, u: ago(1), x: { hangar: 1 } } })
    const folded = fold(r)
    expect(folded.folded).toBeUndefined()
    expect(folded.devices[C].x).toEqual({ hangar: 1 })
    expect(JSON.parse(JSON.stringify(overTheRelay(folded))).folded).toBeUndefined()
  })
  it('an older version hands the kept fields on unchanged: to it they are one more field it does not read', () => {
    const folded = overTheRelay(fold(rec({ [A]: { a: { 1: 30 }, s: {}, u: ago(40), x: { hangar: { bays: 3 } } } })))
    // As a version before this one holds it: under its carrier, the field itself untouched.
    const asOlder = { ...folded, folded: undefined, x: { folded: JSON.parse(JSON.stringify(folded.folded)) } } as unknown as InventoryRecord
    expect(overTheRelay(asOlder).folded).toEqual(folded.folded)
  })
})

describe('a version without the field: the reader of v2 73a1ece84', () => {
  // The record below, folded by this version, then read, counted on (5 more of block 1 on a device of its own),
  // merged with its own older copy and written by the code of 73a1ece84 itself: these two texts are what it wrote,
  // the second after two reloads on that version, whose own fault put what it carried two levels deep.
  const OLD_WROTE = 'bZFbjoMwDEX34u98TCivsJlRyKNEQ0tFmKojxN7HcdOSoPoDlJtc+9hewU6jNhq6FR7howY5nw10DQM1XW5uNDN0nIEf3O3b/zhr8dh+xWCwTNPog9GbxyKvS3q7MZDhikMnhMDTIK9niflW6OUfuk6oXZz3WAV9ZMAEOwRvRF2VJRVKaBpRtrwmNcNK9IiVSoiSHl8sqbazvAtvyHSnCWhzd8pQr/IQpMVOeegivMLf72Ea1hqjtVJ9L6UQbZv6qo+2mgDeQ86GUBQFETKYzeLm5xI/oTlNZn6IvHfMlkU2hH2RpwpXEddTROSglxvGPw=='
  const OLD_WROTE_AFTER_RELOADS = 'bVHdzsIgDH2XXnPxMffHXuYLg+KI05kxjcb47hZEB4u9gPTAaU9PH3CDLh5mGjXqb6oGOe8RuoaBmo5nO+IMHWfgBnv+dwdrDKXtXwwGyzSNzhMd3hZ5WtLXJwPpnzh0QgjKBnnaS6r3gF7eibUj7Gidoy7ECwQqsIrgjairsgyNEjWNKFteBzSTleBRVgqRlDT9aEmxVcu38ZOCwTV4oPFqFYZp5SYCFmflfg7/i67Lxg9jELVWqu+lFKJtU171k1aThMTmzIaiKIJGBjMudn6v8Zc0qwOZbyKfnqplkdmwrnJX0TLigooo2eOlt+oF'
  // Two idle devices whose own later fields are named like things the app counts: an item, a tool, the entry's own
  // `a`, the record's own `tools`.
  const before: InventoryRecord = {
    ...emptyRecord(), tools: { compiler: NOW - 90 * DAY },
    devices: {
      [FOLDER]: { a: { 1: 10 }, s: {}, u: NOW },
      [A]: { a: { 1: 30, charge: 2 }, s: { 1: 4 }, u: ago(60), x: { charge: 5, compiler: 1, ship_skiff: NOW, tools: { sextant: NOW }, a: { 1: 999 }, hangar: { bays: 3 } } },
      [B]: { a: { 1: 5 }, s: {}, u: ago(40), x: { charge: 7, missile: 100 } },
    },
  }
  const folded = foldIdle(before, FOLDER, NOW, 0)
  it('nothing in the kept fields is ever counted as items or tools, whatever they are named', () => {
    expect(folded.folded?.x).toEqual({ charge: 7, compiler: 1, ship_skiff: NOW, tools: { sextant: NOW }, a: { 1: 999 }, hangar: { bays: 3 }, missile: 100 })
    expect(totalsOf(folded)).toEqual({ 1: 41, charge: 2 })
    expect(totalsOf(folded)).toEqual(totalsOf(before))
    expect(folded.tools).toEqual({ compiler: NOW - 90 * DAY })
    const back = overTheRelay(folded)
    expect(totalsOf(back)).toEqual({ 1: 41, charge: 2 })
    expect(back.tools).toEqual({ compiler: NOW - 90 * DAY })
  })
  it('carries the field through a write unchanged, and counted none of it', () => {
    for (const text of [OLD_WROTE, OLD_WROTE_AFTER_RELOADS]) {
      const back = decodeRecord(text)
      expect(back.folded).toEqual(folded.folded)
      // Its own 5 blocks, and nothing else: no item, no tool from the kept fields.
      expect(totalsOf(back)).toEqual({ 1: 46, charge: 2 })
      expect(back.tools).toEqual({ compiler: NOW - 90 * DAY })
      expect(back.x).toBeUndefined()
    }
  })
})
