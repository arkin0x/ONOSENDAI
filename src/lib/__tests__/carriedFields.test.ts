/**
 * carriedFields.test.ts - fields from newer versions are passed on unchanged, by the MINING record and the inventory
 * record alike (lib/miningRecord.ts extrasOf, CARRIED FIELDS; lib/inventoryRecord.ts reads them with the same
 * function). The device keeps a record as it is in memory, with those fields under `x`; read back, they must be the
 * same fields, at every reload. Before, each reload put them one level deeper, and so they went to the relay.
 */

import { describe, expect, it } from 'vitest'
import * as mining from '../miningRecord'
import * as inventory from '../inventoryRecord'

const DEVICE = '00112233aabbccdd'
/** As the device keeps it and reads it back (store/miningStats.ts, store/inventorySync.ts): JSON of the record in memory. */
const kept = <T>(rec: T): unknown => JSON.parse(JSON.stringify(rec))
const newer = { seasons: [1, 2], ship: { hull: 'aurora', parts: { core: 7 } }, note: 'kept', level: 3, on: true, none: null }
const newerDevice = { charge: 'full', slots: [{ id: 1 }, { id: 2 }] }

/** A record of each kind as a newer version wrote it, as it arrives from the relay. */
const fromRelay = {
  mining: (): mining.MiningRecord => mining.decodeRecord(mining.encodeRecord({
    ...mining.emptyRecord(), devices: { [DEVICE]: { c: { mined: 4, quarries: 7 }, k: { 1: 4 }, u: 1_790_000_000, x: newerDevice } }, first: { survey: 1_780_000_000, quarry: 1_789_000_000 }, best: { streak: 2, depth: 40 }, x: newer,
  })),
  inventory: (): inventory.InventoryRecord => inventory.decodeRecord(inventory.encodeRecord({
    ...inventory.emptyRecord(), devices: { [DEVICE]: { a: { 1: 30, charge: 2, starmap: 1 }, s: { 1: 4 }, u: 1_790_000_000, x: newerDevice } }, tools: { compiler: 1_780_000_000, sextant: 1_789_000_000 }, x: newer,
  })),
}

describe.each([
  ['MINING', fromRelay.mining as () => unknown, mining.validRecord as (o: unknown) => unknown, (r: unknown) => mining.encodeRecord(r as mining.MiningRecord), (t: string) => mining.decodeRecord(t) as unknown],
  ['inventory', fromRelay.inventory as () => unknown, inventory.validRecord as (o: unknown) => unknown, (r: unknown) => inventory.encodeRecord(r as inventory.InventoryRecord), (t: string) => inventory.decodeRecord(t) as unknown],
])('the %s record', (_name, arrive, valid, encode, decode) => {
  type Rec = { x?: unknown; devices: Record<string, { x?: unknown }> }
  it('reads a newer version\'s fields from the relay as they were written', () => {
    const rec = arrive() as Rec
    expect(rec.x).toEqual(newer)
    expect(rec.devices[DEVICE].x).toEqual(newerDevice)
  })
  it('kept on the device and read back, any number of reloads: the same record, and the same text for the relay', () => {
    const first = arrive()
    const text = encode(first)
    let rec = first
    for (let reload = 0; reload < 5; reload++) {
      rec = valid(kept(rec))
      expect(rec).toEqual(first)
      expect(encode(rec)).toBe(text)
    }
    expect(decode(encode(rec))).toEqual(first)
  })
  it('a record already wrapped a few times by the earlier fault unwraps again, nothing lost', () => {
    const first = arrive() as Rec
    // As the earlier reader left it: each reload one level deeper, at the top and in the device's entry.
    const wrap = (x: unknown, times: number): unknown => (times === 0 ? x : { x: wrap(x, times - 1) })
    for (const times of [1, 2, 3, 7]) {
      const wrapped = kept(first) as Rec
      wrapped.x = wrap(first.x, times)
      wrapped.devices[DEVICE].x = wrap(first.devices[DEVICE].x, times)
      expect(valid(wrapped)).toEqual(first)
      expect(encode(valid(wrapped))).toBe(encode(first))
    }
    // The same when the wrapped copy had already gone to the relay and comes back from it.
    const sent = kept(first) as Rec
    sent.x = { x: { x: first.x } }
    expect(decode(encode(sent))).toEqual(first)
  })
  it('a field read later stands over an older copy of it left deeper by the fault', () => {
    const first = arrive() as Rec
    const mixed = kept(first) as Rec
    mixed.x = { ...(first.x as object), level: 4, x: { level: 3, lost: 'no' } }
    expect((valid(mixed) as Rec).x).toEqual({ ...(first.x as object), level: 4, lost: 'no' })
  })
  it('a record with nothing from a newer version has no carrier at all', () => {
    const plain = valid({ devices: { [DEVICE]: { u: 1_780_000_000 } } }) as Rec
    expect(plain.x).toBeUndefined()
    expect(plain.devices[DEVICE].x).toBeUndefined()
    expect((valid(kept(plain)) as Rec).x).toBeUndefined()
  })
})

describe('what else of a newer version these records keep', () => {
  it('MINING: counters, firsts and bests it does not know, across a reload', () => {
    const rec = mining.validRecord(kept(fromRelay.mining()))
    expect(rec.devices[DEVICE].c).toEqual({ mined: 4, quarries: 7 })
    expect(rec.first).toEqual({ survey: 1_780_000_000, quarry: 1_789_000_000 })
    expect(rec.best).toEqual({ streak: 2, depth: 40 })
  })
  it('inventory: items and tools it does not know, across a reload and a merge with an older copy', () => {
    const rec = inventory.validRecord(kept(fromRelay.inventory()))
    expect(rec.devices[DEVICE].a).toEqual({ 1: 30, charge: 2, starmap: 1 })
    expect(rec.tools).toEqual({ compiler: 1_780_000_000, sextant: 1_789_000_000 })
    const older = inventory.validRecord({ devices: { [DEVICE]: { a: { 1: 10 }, s: {}, u: 1_780_000_000 } }, tools: { compiler: 1_780_000_000 } })
    for (const merged of [inventory.mergeRecords(older, rec), inventory.mergeRecords(rec, older)]) {
      expect(merged.devices[DEVICE].a).toEqual({ 1: 30, charge: 2, starmap: 1 })
      expect(merged.tools).toEqual({ compiler: 1_780_000_000, sextant: 1_789_000_000 })
      expect(merged.x).toEqual(newer)
      expect(merged.devices[DEVICE].x).toEqual(newerDevice)
    }
  })
})
