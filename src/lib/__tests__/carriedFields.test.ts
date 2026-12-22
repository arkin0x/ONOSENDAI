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

describe('a field this version reads, left in the carrier by an older tab on the same device', () => {
  it('MINING reads it as if it sat beside the others, in the record and in a device\'s entry', () => {
    const flat = { devices: { [DEVICE]: { c: { mined: 4 }, k: { 1: 4 }, u: 1_790_000_000 } }, first: { survey: 1_780_000_000 }, best: { streak: 2 }, days: [[20_000, 20_003]] }
    const carried = { devices: { [DEVICE]: { u: 1_790_000_000, x: { c: { mined: 4 }, x: { k: { 1: 4 } } } } }, x: { first: { survey: 1_780_000_000 }, x: { best: { streak: 2 }, x: { days: [[20_000, 20_003]] } } } }
    expect(mining.validRecord(carried)).toEqual(mining.validRecord(flat))
    expect(mining.validRecord(carried).days).toEqual([[20_000, 20_003]])
    expect(mining.validRecord(carried).x).toBeUndefined()
    // The record's own copy stands over a carried one.
    expect(mining.validRecord({ ...flat, x: { best: { streak: 1 } } }).best).toEqual({ streak: 2 })
  })
  it('the inventory reads it the same way', () => {
    const flat = { devices: { [DEVICE]: { a: { 1: 30, charge: 2 }, s: { 1: 4 }, u: 1_790_000_000 } }, tools: { compiler: 1_780_000_000 } }
    const carried = { devices: { [DEVICE]: { u: 1_790_000_000, x: { a: { 1: 30, charge: 2 }, x: { s: { 1: 4 } } } } }, x: { x: { tools: { compiler: 1_780_000_000 } } } }
    expect(inventory.validRecord(carried)).toEqual(inventory.validRecord(flat))
    expect(inventory.validRecord(carried).tools).toEqual({ compiler: 1_780_000_000 })
  })
  it('however deep the fault put them, and past the cap it is the deepest names that go', () => {
    let deep: Record<string, unknown> = { seasons: [1, 2] }
    for (let i = 0; i < 200; i++) deep = { x: deep }
    expect(mining.validRecord({ ...deep }).x).toEqual({ seasons: [1, 2] })
    const outer = Object.fromEntries(Array.from({ length: 64 }, (_, i) => [`outer${i}`, i]))
    const kept = mining.validRecord({ ...outer, x: { inner: 1 } }).x!
    expect(Object.keys(kept)).toHaveLength(64)
    expect(kept.outer63).toBe(63)
    expect(kept.inner).toBeUndefined()
  })
})

describe('a real case: a ship that was made (branch ships at 12861e684)', () => {
  // The inventory record's text as that branch's own code wrote it (its withDelta, tankName, fuelItem and
  // encodeRecord), not made up here: a device that mined, made the Compiler, then made a ship. The ship is the tool
  // `ship_skiff`; its tank one more tool, `tank_skiff_<12 hex>`; its fuel the item `fuel_skiff` in the device's own
  // added and spent numbers, where spent past added is legal (100 added, 340 spent).
  const WRITTEN = 'VY1LEoMgEETvMmsWw6c0cBkLB4yUJlqibizuHjCpJG5m8fpN9wE7GM7A+T2Qj2AOQORcCCmtbVsi5wqz5XAwChlQb5e7ByMYdJsfmziErssliInB2ZBFUV1TqUq6Za3WtUZEjSmDdZrG84WmxxxGv/wEzFOxD/O3/8OrzFf7HN68URVx4W6kai3/JJ7SCw=='
  const SHIPS_DEVICE = '00112233aabbccdd'
  const OLD_TAB = 'ffeeddccbbaa9988'
  const TANK = 'tank_skiff_46c12d8c4793'
  it('an older tab hands it on unchanged: read, kept over reloads, counted on, merged with its own older copy, written', () => {
    const first = inventory.decodeRecord(WRITTEN)
    expect(first.tools).toEqual({ compiler: 1_797_900_000, ship_skiff: 1_797_900_060, [TANK]: 1_797_900_061 })
    expect(first.devices[SHIPS_DEVICE]).toEqual({ a: { 1: 40, charge: 2, fuel_skiff: 100 }, s: { 1: 26, fuel_skiff: 340 }, u: 1_797_900_090 })
    let rec = first
    for (let reload = 0; reload < 3; reload++) rec = inventory.validRecord(kept(rec))
    rec = inventory.withDelta(rec, OLD_TAB, { add: { 1: 5 }, spend: {}, compiler: false }, 1_797_900_120)
    const own = inventory.withDelta(inventory.emptyRecord(), OLD_TAB, { add: { 1: 3 }, spend: {}, compiler: false }, 1_797_900_100)
    rec = inventory.mergeRecords(inventory.mergeRecords(own, rec), own)
    const back = inventory.decodeRecord(inventory.encodeRecord(inventory.validRecord(kept(rec))))
    expect(back.tools).toEqual(first.tools)
    expect(back.devices[SHIPS_DEVICE]).toEqual(first.devices[SHIPS_DEVICE])
    expect(back.devices[OLD_TAB].a).toEqual({ 1: 5 })
    // Folded with the idle devices by the older tab, the ship and its tank stay and the fuel's numbers are kept as they were.
    const folded = inventory.decodeRecord(inventory.encodeRecord(inventory.foldIdle(back, OLD_TAB, 1_797_900_120 + 400 * 86_400, 0)))
    expect(Object.keys(folded.devices)).toEqual([OLD_TAB])
    expect(folded.tools).toEqual(first.tools)
    expect(folded.retired![OLD_TAB]).toMatchObject({ a: { fuel_skiff: 100 }, s: { fuel_skiff: 340 } })
  })
})

describe('the limit on new names', () => {
  it('never takes a field this version knows, wherever it stands and however many new names there are', () => {
    const many = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`later${i}`, i]))
    const m = mining.validRecord({ ...many, x: { ...many, devices: { [DEVICE]: { ...many, x: { c: { mined: 4 }, k: { 1: 4 }, u: 1_790_000_000 } } }, first: { survey: 1_780_000_000 }, best: { streak: 2 }, days: [[20_000, 20_003]] } })
    expect(m.devices[DEVICE]).toMatchObject({ c: { mined: 4 }, k: { 1: 4 }, u: 1_790_000_000 })
    expect([m.first, m.best, m.days]).toEqual([{ survey: 1_780_000_000 }, { streak: 2 }, [[20_000, 20_003]]])
    expect(Object.keys(m.x!)).toHaveLength(64)
    const i = inventory.validRecord({ ...many, x: { ...many, devices: { [DEVICE]: { ...many, x: { a: { 1: 30 }, s: { 1: 4 }, u: 1_790_000_000 } } }, tools: { compiler: 1_780_000_000 } } })
    expect(i.devices[DEVICE]).toMatchObject({ a: { 1: 30 }, s: { 1: 4 }, u: 1_790_000_000 })
    expect(i.tools).toEqual({ compiler: 1_780_000_000 })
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
