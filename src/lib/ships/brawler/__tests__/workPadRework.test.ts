/**
 * workPadRework.test.ts - the Brawler's WORK PAD as the owner asked for it after flying slice 2 (2026-12-29;
 * store/workPadStore.ts, lib/ships/workPad.ts): set down anywhere there is room; the area it holds; where you are stood
 * on it; room for a ship called to you; the blocks it holds, kept in your bag and synced as its layout; the ship that
 * cannot fly while it is out. Nothing here sends anything.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { layoutAt, layoutBlocks, layoutCount, layoutWith, padBox, padCell, padLocal, padReader, padRoom, padSpot, shipRoom, validLayout, withPadBlocks, padWall, PAD_MAX_BLOCKS, SPOT_BACK, type PadLayout } from '../../workPad'
import { MAX_RECORD_CHARS, PADS, deltaOf, emptyDelta, emptyRecord, inventoryFrom, mergeRecords, newerPads, onePadCopy, padsHeld, planRecord, withDelta, type InventoryRecord } from '../../../inventoryRecord'
import { emptyInventory, tidyInventory } from '../../../terrain/terrainDb'
import { shipDrive, resetShipDrive } from '../../drive'

const down = { axis: 'y' as const, dir: -1 as const }
const none = (): boolean => false

afterEach(() => { resetShipDrive(); padWall.item = null; padWall.field = null; padWall.block = null; padWall.floor = null })

describe('the WORK PAD sets down anywhere there is room', () => {
  const p = padBox([0, 10, 0], down, 16)
  it('over air: nothing under it matters', () => {
    expect(padRoom(p, none)).toBe(true)
    // A block under the floor, or in the floor's own layer: still room.
    expect(padRoom(p, (_x, y) => y <= 9)).toBe(true)
  })
  it('no room with a block in the ship\'s layer or the two over it, anywhere across it', () => {
    expect(padRoom(p, (x, y, z) => x === 7 && y === 10 && z === 7)).toBe(false)
    expect(padRoom(p, (x, y, z) => x === -8 && y === 12 && z === -8)).toBe(false)
    expect(padRoom(p, (_x, y) => y === 13)).toBe(true)
    // Just off its side: room.
    expect(padRoom(p, (x, y) => x === 8 && y === 10)).toBe(true)
  })
  it('no room where a block it holds would stand in one already there', () => {
    const l = layoutWith(null, 3, 5, 4, 12, 1)
    const at = padCell(p, 3, 5, 4)
    expect(padRoom(p, (x, y, z) => x === at[0] && y === at[1] && z === at[2], l)).toBe(false)
    expect(padRoom(p, (x, y, z) => x === at[0] && y === at[1] && z === at[2])).toBe(true)
  })
})

describe('its area is the floor and the 16 layers over it', () => {
  const p = padBox([0, 10, 0], down, 16)
  it('the ship\'s own layer is h 0; jumping on it is not leaving', () => {
    expect(padLocal(p, 0, 10, 0)).toEqual([8, 0, 8])
    expect(padLocal(p, -8, 25, 7)).toEqual([0, 15, 15])
    expect(padLocal(p, 0, 26, 0)).toBeNull()
    expect(padLocal(p, 0, 9, 0)).toBeNull()
    expect(padLocal(p, 8, 10, 0)).toBeNull()
  })
  it('padCell is padLocal\'s way back, under any down', () => {
    for (const d of [down, { axis: 'y' as const, dir: 1 as const }, { axis: 'x' as const, dir: -1 as const }, { axis: 'z' as const, dir: 1 as const }]) {
      const q = padBox([5, -3, 2], d, 16)
      const c = padCell(q, 2, 7, 11)
      expect(padLocal(q, ...c)).toEqual([2, 7, 11])
    }
  })
})

describe('where you are stood on it', () => {
  const ship = [0, 10, 0]
  const p = padBox(ship, down, 16)
  it('behind the ship along its level heading, in its layer', () => {
    expect(padSpot(p, ship, [0, 0, -1], () => true)).toEqual([0, 10, SPOT_BACK])
    // Pointing up a slope, the level part of its heading is what counts.
    expect(padSpot(p, ship, [0.9, 0.4, 0], () => true)).toEqual([-SPOT_BACK, 10, 0])
  })
  it('the nearest gibson with room to stand when that one is taken, never the ship\'s own', () => {
    const taken = (x: number, _y: number, z: number): boolean => !(x === 0 && z === SPOT_BACK)
    const at = padSpot(p, ship, [0, 0, -1], taken)
    expect(at).not.toEqual([0, 10, SPOT_BACK])
    expect(Math.max(Math.abs(at[0]), Math.abs(at[2] - SPOT_BACK))).toBe(1)
    expect(at).not.toEqual(ship)
  })
})

describe('a ship called to you needs room round you', () => {
  it('room: its box free; no room: any block in it', () => {
    expect(shipRoom([0, 0, 0], down, none)).toBe(true)
    expect(shipRoom([0, 0, 0], down, (x, y, z) => x === 2 && y === 2 && z === -2)).toBe(false)
    expect(shipRoom([0, 0, 0], down, (_x, y) => y === -1)).toBe(true)
    expect(shipRoom([0, 0, 0], down, (x) => x === 3)).toBe(true)
  })
})

describe('the blocks it holds: its layout', () => {
  it('set, read, taken away, stamped', () => {
    let l = layoutWith(null, 1, 0, 2, 7, 10)
    l = layoutWith(l, 4, 1, 4, 9, 11)
    expect(layoutAt(l, 1, 0, 2)).toBe(7)
    expect(layoutCount(l)).toBe(2)
    l = layoutWith(l, 1, 0, 2, 0, 12)
    expect(layoutAt(l, 1, 0, 2)).toBe(0)
    expect(l.t).toBe(12)
    expect([...layoutBlocks(l)]).toEqual([[4, 1, 4, 9]])
  })
  it('read from anywhere: malformed blocks dropped, one block a cell', () => {
    expect(validLayout({ t: 5, b: [1, 2, 3, 4, 99, 0, 0, 4, 1, 2, 3, 6, 0, 0, 0, 300] })).toEqual({ t: 5, b: [1, 2, 3, 4] })
    expect(validLayout({ t: -1, b: [] })).toBeNull()
    expect(validLayout('x')).toBeNull()
  })
  it('come back in the same arrangement wherever it is set down next', () => {
    const l = layoutWith(layoutWith(null, 0, 0, 0, 5, 1), 15, 2, 15, 6, 2)
    for (const at of [[0, 10, 0], [100, -40, 7]]) {
      const p = padBox(at, down, 16)
      const read = padReader(p, l)
      const a = padCell(p, 0, 0, 0), b = padCell(p, 15, 2, 15)
      expect(read(...a)).toBe(5)
      expect(read(...b)).toBe(6)
      expect(b[0] - a[0]).toBe(15)
      expect(b[1] - a[1]).toBe(2)
    }
  })
  it('are read with the field\'s own by SMASH and the cursor, only in the field they were worked out for', () => {
    const p = padBox([0, 10, 0], down, 16)
    const field = { world: { blockCs: (_x: number, y: number): number => (y === 0 ? 1 : 0) } }
    padWall.field = field
    padWall.block = padReader(p, layoutWith(null, 8, 0, 8, 9, 1))
    const read = withPadBlocks(field)
    expect(read(0, 10, 0)).toBe(9)
    expect(read(0, 0, 0)).toBe(1)
    expect(withPadBlocks({ world: field.world })(0, 10, 0)).toBe(0)
  })
})

describe('the layout is kept in your bag, with the ship, and syncs', () => {
  it('a change is in the bag\'s delta, and an unchanged one is not', () => {
    const a = emptyInventory()
    const l = layoutWith(null, 1, 1, 1, 4, 100)
    const b = { ...a, pads: { brawler: l } }
    const d = deltaOf(a, b)
    expect(d.pads).toEqual({ brawler: l })
    expect(emptyDelta(deltaOf(b, b))).toBe(true)
  })
  it('two devices: the later layout wins, whichever merges first', () => {
    const one = layoutWith(null, 1, 1, 1, 4, 100)
    const two = layoutWith(null, 2, 2, 2, 5, 200)
    const r1 = withDelta(emptyRecord(), 'dev-a', { add: {}, spend: {}, compiler: false, pads: { brawler: one } }, 1)
    const r2 = withDelta(emptyRecord(), 'dev-b', { add: {}, spend: {}, compiler: false, pads: { brawler: two } }, 2)
    expect(padsHeld(mergeRecords(r1, r2)).brawler).toEqual(two)
    expect(padsHeld(mergeRecords(r2, r1)).brawler).toEqual(two)
    expect(newerPads({ brawler: two }, { brawler: one }).brawler).toEqual(two)
    // Read into the bag.
    expect(inventoryFrom(emptyInventory(), mergeRecords(r1, r2)).pads?.brawler).toEqual(two)
  })
  // Review of 2026-12-29, finding 4: one copy of a layout in the record, and a full pad never pushes it past its cap.
  /** A full pad (PAD_MAX_BLOCKS), its blocks spread over the cube and its kinds mixed, as a worst case for the deflate. */
  const fullPad = (t: number, seed: number): PadLayout => {
    let l: PadLayout | null = null
    let r = seed >>> 0 || 1
    const next = (n: number): number => { r ^= r << 13; r ^= r >>> 17; r ^= r << 5; return (r >>> 0) % n }
    while (layoutCount(l) < PAD_MAX_BLOCKS) l = layoutWith(l, next(16), next(16), next(16), 1 + next(255), t)
    return l!
  }
  const onlyPads = (id: string, l: PadLayout, at: number): InventoryRecord => withDelta(emptyRecord(), id, { add: { 1: 40, 2: 30 }, spend: {}, compiler: false, pads: { brawler: l } }, at)
  const copies = (r: InventoryRecord): string[] => Object.entries(r.devices).filter(([, d]) => d.x?.[PADS] !== undefined).map(([id]) => id)

  it('a newer layout written drops that pad from every other device\'s entry', () => {
    const old = layoutWith(null, 1, 1, 1, 4, 100)
    const now = layoutWith(null, 2, 2, 2, 5, 200)
    const r = mergeRecords(onlyPads('dev-a', old, 1), onlyPads('dev-b', old, 1))
    const written = withDelta(r, 'dev-c', { add: {}, spend: {}, compiler: false, pads: { brawler: now } }, 3)
    expect(copies(written)).toEqual(['dev-c'])
    expect(padsHeld(written).brawler).toEqual(now)
    // The other devices' numbers are untouched.
    expect(written.devices['dev-a'].a).toEqual({ 1: 40, 2: 30 })
  })
  it('a stale copy read back from the relay is dropped again on merge, whichever way round', () => {
    const old = layoutWith(null, 1, 1, 1, 4, 100)
    const now = layoutWith(null, 2, 2, 2, 5, 200)
    const relay = mergeRecords(onlyPads('dev-a', old, 1), onlyPads('dev-b', now, 2))
    const here = onlyPads('dev-a', old, 1)
    for (const m of [mergeRecords(here, relay), mergeRecords(relay, here)]) {
      expect(copies(m)).toEqual(['dev-b'])
      expect(padsHeld(m).brawler).toEqual(now)
    }
    // Already one copy: the same record back.
    const one = mergeRecords(here, relay)
    expect(onePadCopy(one)).toBe(one)
  })
  it('a full pad and several devices stay under MAX_RECORD_CHARS', () => {
    let r = emptyRecord()
    for (let i = 0; i < 6; i++) r = mergeRecords(r, onlyPads(`dev-${i}`, fullPad(100 + i, 7919 * (i + 1)), i + 1))
    expect(copies(r)).toEqual(['dev-5'])
    const { text } = planRecord(r, 'dev-5', 10)
    expect(text.length).toBeLessThan(MAX_RECORD_CHARS)
    // A full pad alone is a few thousand characters, so there is room for everything else the record holds.
    expect(text.length).toBeLessThan(MAX_RECORD_CHARS / 4)
    // Even a record from before this rule, with a full copy in every device, is written with one.
    const raw: InventoryRecord = { ...r, devices: { ...r.devices } }
    for (let i = 0; i < 6; i++) raw.devices[`dev-${i}`] = { ...raw.devices[`dev-${i}`], x: { [PADS]: { brawler: fullPad(100 + i, 7919 * (i + 1)) } } }
    const planned = planRecord(raw, 'dev-5', 10)
    expect(copies(planned.rec)).toEqual(['dev-5'])
    expect(planned.text.length).toBeLessThan(MAX_RECORD_CHARS)
  })

  it('kept on this device as the bag is, malformed layouts dropped', () => {
    const l = layoutWith(null, 1, 1, 1, 4, 100)
    const t = tidyInventory({ ...emptyInventory(), pads: { brawler: l, bad: { t: 'x' } } })
    expect(t.pads).toEqual({ brawler: l })
  })
})

describe('the ship cannot fly while its pad is out', () => {
  it('frozen in the drive until stowed; reset with the seat', () => {
    shipDrive.frozen = true
    expect(shipDrive.frozen).toBe(true)
    resetShipDrive()
    expect(shipDrive.frozen).toBe(false)
  })
})
