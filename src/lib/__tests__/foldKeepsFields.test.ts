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
