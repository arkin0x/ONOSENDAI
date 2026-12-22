/**
 * count.test.ts - how many ships are yours (lib/ships/count.ts), worked out from what happened to each and never kept as
 * a number: whatever device, whatever order the records meet in, and with an app in between that knows nothing of it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deltaOf, emptyRecord, inventoryFrom, mergeRecords, roomForTools, validRecord, withDelta, type InventoryRecord } from '../../inventoryRecord'
import { emptyInventory, ownsShip, shipsHeld, tidyInventory, withBuiltShip, withShip, type Inventory } from '../../terrain/terrainDb'
import { SAME_BUILD_S, builtName, isShipName, shipNamesOf, shipsBuilt, shipsOf } from '../count'
import { TANK, fuelLeft } from '../fuel'
import { setShipReleasedForTest } from '../released'
import { SHIP_KINDS, shipToolName, type ShipKind } from '../shipDef'

const A = 'aaaaaaaaaaaaaaaa', B = 'bbbbbbbbbbbbbbbb', T = 1_800_000_000
const NAME = /^[a-z][a-z0-9_]{0,31}$/

/** A device: its own record and bag. */
interface Device { id: string; rec: InventoryRecord; inv: Inventory }
const device = (id: string, rec = emptyRecord()): Device => ({ id, rec, inv: inventoryFrom(emptyInventory(), rec) })
/** A ship's prize taken there, `at` seconds. */
function take(d: Device, kind: ShipKind, build: string, at: number): void {
  const next = withBuiltShip(d.inv, kind, build, at)
  // Stored a second later than it was dated, as a slow device does.
  d.rec = withDelta(d.rec, d.id, deltaOf(d.inv, next), at + 1)
  d.inv = next
}
/** Both read what the other wrote. */
function meet(a: Device, b: Device): void {
  const ab = mergeRecords(a.rec, b.rec), ba = mergeRecords(b.rec, a.rec)
  expect(ab.tools).toEqual(ba.tools)
  a.rec = validRecord(JSON.parse(JSON.stringify({ v: 1, ...ab }))); b.rec = ba
  a.inv = inventoryFrom(a.inv, a.rec); b.inv = inventoryFrom(b.inv, b.rec)
}

beforeEach(() => { for (const k of SHIP_KINDS) setShipReleasedForTest(k.id) })
afterEach(() => { setShipReleasedForTest() })

describe.each(SHIP_KINDS.map((k) => [k.name, k] as const))('%s', (_, kind) => {
  const has = (d: Device): number => shipsHeld(d.inv, kind.id)

  it('none, one, two; the same prize taken again is no other ship', () => {
    const a = device(A)
    expect(has(a)).toBe(0)
    take(a, kind, 'one', T)
    expect(has(a)).toBe(1)
    take(a, kind, 'one', T + 5)
    expect(has(a)).toBe(1)
    take(a, kind, 'two', T + 5)
    expect(has(a)).toBe(2)
    expect(shipsOf(a.rec.tools, kind.id)).toBe(2)
    // One kind on the bar, once; and nothing of the other kind.
    expect(a.inv.hotbar.filter((id) => id === kind.itemId)).toHaveLength(1)
    for (const k of SHIP_KINDS) if (k !== kind) expect(has({ ...a, inv: { ...a.inv } }) && shipsHeld(a.inv, k.id)).toBe(0)
  })

  it('two devices that each built one without the other have two, on both, however often they meet', () => {
    const a = device(A), b = device(B)
    take(a, kind, 'mine', T); take(b, kind, 'other', T + 900)
    for (let i = 0; i < 3; i++) { meet(a, b); expect([has(a), has(b)]).toEqual([2, 2]) }
  })

  it('a prize seen by two devices is one ship, whichever took it first', () => {
    const a = device(A), b = device(B)
    take(a, kind, 'same', T); take(b, kind, 'same', T + 500)
    meet(a, b)
    expect([has(a), has(b)]).toEqual([1, 1])
  })

  it('a device whose clock is far behind changes nothing', () => {
    const a = device(A), b = device(B)
    take(a, kind, 'mine', T); take(b, kind, 'other', T - 90_000)
    meet(a, b)
    expect([has(a), has(b)]).toEqual([2, 2])
  })

  it('built by a version that wrote no name for it: one, and the next one makes two', () => {
    const old = { ...emptyRecord(), tools: { [shipToolName(kind)]: T } }
    const a = device(A, old)
    expect(has(a)).toBe(1)
    take(a, kind, 'next', T + 86_400)
    expect([has(a), shipsOf(a.rec.tools, kind.id)]).toEqual([2, 2])
    // Another device, still with the old record, sees the same.
    const b = device(B, old)
    meet(a, b)
    expect([has(a), has(b)]).toEqual([2, 2])
  })

  it('a bag kept by such a version, before the record is read: one, and the next one makes two', () => {
    const inv = withShip(emptyInventory(), kind, 'made')
    expect(shipsHeld(inv, kind.id)).toBe(1)
    expect(shipsHeld(withBuiltShip(inv, kind, 'next', T), kind.id)).toBe(2)
  })

  it('a version that wrote the two names a moment apart built one ship, not two', () => {
    for (const late of [0, 1, SAME_BUILD_S]) {
      expect(shipsOf({ [shipToolName(kind)]: T, [builtName(kind.id, 'x')]: T + late }, kind.id)).toBe(1)
      expect(shipsOf({ [shipToolName(kind)]: T, [builtName(kind.id, 'x')]: T + late, [builtName(kind.id, 'y')]: T + 5000 }, kind.id)).toBe(2)
    }
  })

  it('an app that knows nothing of the count hands it on, and what it writes meanwhile is kept', () => {
    const a = device(A)
    take(a, kind, 'one', T); take(a, kind, 'two', T + 100)
    // It reads the record, keeps every tool it has no name for, mines a block, writes it all again; its bag has no names.
    let theirs = validRecord(JSON.parse(JSON.stringify({ v: 1, ...a.rec })))
    theirs = withDelta(theirs, B, { add: { 1: 5 }, spend: {}, compiler: false }, T + 200)
    const { shipNames: _n, ...bag } = inventoryFrom(emptyInventory(), theirs)
    void _n
    const back = inventoryFrom(bag, theirs)
    expect([shipsHeld(back, kind.id), shipsOf(theirs.tools, kind.id)]).toEqual([2, 2])
    // Its row alone, read here before the record is: the ship is yours, and never less than one.
    expect(shipsHeld(bag, kind.id)).toBe(1)
  })

  it('a granted one is lent: not counted, and nothing of it is recorded', () => {
    const inv = withShip(emptyInventory(), kind, 'granted')
    expect(shipsHeld(inv, kind.id)).toBe(0)
    const d = deltaOf(emptyInventory(), inv)
    expect([d.tools, d.shipNames]).toEqual([undefined, undefined])
  })

  it('left, taken back and taken from somebody are counted already, though nothing writes them yet', () => {
    const name = (what: string, x: string): string => builtName(kind.id, x).replace(/^tank/, what)
    const tools: Record<string, number> = { [shipToolName(kind)]: T, [builtName(kind.id, 'one')]: T, [builtName(kind.id, 'two')]: T + 9 }
    tools[name('left', 'a')] = T + 100
    expect(shipsOf(tools, kind.id)).toBe(1)
    tools[name('back', 'a')] = T + 200
    expect(shipsOf(tools, kind.id)).toBe(2)
    tools[name('taken', 'b')] = T + 300
    expect(shipsOf(tools, kind.id)).toBe(3)
    // Two devices left the same two and one more: never below none, and never more built.
    for (const x of ['c', 'd', 'e', 'f']) tools[name('left', x)] = T + 400
    expect([shipsOf(tools, kind.id), shipsBuilt(tools, kind.id)]).toEqual([0, 2])
    // With none left it is on no bar and cannot be flown; with one it can.
    const bag = (names: Record<string, number>): Inventory => ({ ...withShip(emptyInventory(), kind, 'made'), shipNames: names })
    const { [builtName(kind.id, 'two')]: _two, ...one } = tools
    void _two
    expect(ownsShip(bag(tools), kind.id)).toBe(false)
    expect(tidyInventory(bag(tools)).hotbar).not.toContain(kind.itemId)
    expect(ownsShip(bag(Object.fromEntries(Object.entries(one).filter(([k]) => !k.startsWith('left_')))), kind.id)).toBe(true)
    // Kept as they are by the record and by the bag.
    const rec = validRecord(JSON.parse(JSON.stringify({ v: 1, devices: {}, tools })))
    expect(rec.tools).toEqual(tools)
    expect(shipNamesOf(rec.tools)).toEqual(tools)
    for (const n of Object.keys(tools)) expect([NAME.test(n), isShipName(n)]).toEqual([true, true])
  })

  it('each one built brings one tank, once', () => {
    const a = device(A)
    take(a, kind, 'one', T)
    expect(fuelLeft(a.rec, kind.id)).toBe(TANK)
    take(a, kind, 'two', T + 5); take(a, kind, 'two', T + 6)
    expect(fuelLeft(a.rec, kind.id)).toBe(2 * TANK)
  })
})

describe('a record nearly full of names', () => {
  it('says so before a reader would drop one', () => {
    const full = (n: number): InventoryRecord => ({ ...emptyRecord(), tools: Object.fromEntries(Array.from({ length: n }, (_, i) => [`t_${i}`, T])) })
    expect([roomForTools(full(0)), roomForTools(full(504)), roomForTools(full(505))]).toEqual([true, true, false])
    // The last one let in, and a first ship's two names, all come back.
    const kept = validRecord(JSON.parse(JSON.stringify({ v: 1, ...full(504 + 2) })))
    expect(Object.keys(kept.tools)).toHaveLength(506)
  })
})
