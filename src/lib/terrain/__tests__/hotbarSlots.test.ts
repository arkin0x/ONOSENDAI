/**
 * The hotbar takes anything (lib/terrain/hotbarSlots.ts): typed slots beside
 * the old list of numbers, kept under a key of their own, the old row read as
 * blocks and tools and never rewritten into another shape.
 */
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import {
  COMPILER_ID, QUARRY_ID, carriedInto, emptyInventory, keptInventory, META, openTerrainDb, readOwner, slotsFromNewer, slotsKey, withCharges, withCompiler, withoutCompiler, writeInventory, type Inventory,
} from '../terrainDb'
import { carriedHeld, emptiedSlot, freeSlot, heldAt, heldInHand, keptTools, movedSlot, ownsTool, slotOf, equipTarget, tapTarget, tidyHeld, withHeld, withSlotId, type HeldEntry } from '../hotbarSlots'
import { inventoryFrom } from '../../inventoryRecord'
import { request } from '../../idb'

const shard: HeldEntry = { kind: 'shard', id: 'design-1', name: 'Lantern' }
const key: HeldEntry = { kind: 'item', id: 'item-9', name: 'Brass key' }
const seed: HeldEntry = { kind: 'seed', id: 'Fern' }

function inv(hotbar: number[], extra: Partial<Inventory> = {}): Inventory {
  return { ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], ...extra }
}

describe('typed slots', () => {
  it('TO SLOT puts a shard in the chosen slot and chooses it; one slot per thing', () => {
    const a = withHeld(inv([5, 7]), shard, 3)
    expect(heldAt(a, 3)).toEqual(shard)
    expect(a.slot).toBe(3)
    expect(a.hotbar).toEqual([5, 7, 0, 0, 0, 0, 0, 0, 0])
    const b = withHeld(a, shard, 5)
    expect(heldAt(b, 3)).toBeNull()
    expect(heldAt(b, 5)).toEqual(shard)
  })

  it('a block in the receiving slot leaves the bar; its blocks stay in the bag', () => {
    const a = withHeld(inv([5, 7], { counts: { 5: 3, 7: 1 } }), key, 1)
    expect(a.hotbar[1]).toBe(0)
    expect(a.counts[7]).toBe(1)
    expect(heldInHand(a)).toEqual(key)
  })

  it('slots 1 and 2 take anything (owner, 2026-12-05): TO SLOT, EMPTY SLOT and MOVE on the tools\' slots, the tools staying yours', () => {
    const tools = withCharges(withCompiler(inv([5]), 'made'), 4)
    expect(tools.hotbar.slice(0, 3)).toEqual([COMPILER_ID, QUARRY_ID, 5])
    // A shard over the Compiler: the Compiler leaves the bar and stays yours.
    const a = withHeld(tools, shard, 0)
    expect(heldAt(a, 0)).toEqual(shard)
    expect(a.hotbar[0]).toBe(0)
    expect(a.compiler).toBe('made')
    // A key over the charges: they leave the bar, their count kept.
    const b = withHeld(a, key, 1)
    expect(heldAt(b, 1)).toEqual(key)
    expect(b.hotbar.includes(QUARRY_ID)).toBe(false)
    expect(b.charges).toBe(4)
    // EMPTY SLOT on a tool's slot; MOVE a tool anywhere.
    const c = emptiedSlot(tools, 0)
    expect(c.hotbar[0]).toBe(0)
    expect(c.compiler).toBe('made')
    const d = movedSlot(tools, 1, 4)
    expect(d.hotbar[4]).toBe(QUARRY_ID)
    expect(d.hotbar[1]).toBe(0)
    expect(d.charges).toBe(4)
  })

  it('EMPTY SLOT clears a typed slot or a block slot', () => {
    const a = withHeld(inv([5]), seed, 2)
    const b = emptiedSlot(a, 2)
    expect(heldAt(b, 2)).toBeNull()
    expect(emptiedSlot(b, 0).hotbar[0]).toBe(0)
  })

  it('MOVE swaps two slots, typed or not, and the chosen slot follows', () => {
    const a = withHeld(inv([5, 7]), shard, 4)
    const b = movedSlot(a, 4, 0)
    expect(heldAt(b, 0)).toEqual(shard)
    expect(b.hotbar[4]).toBe(5)
    expect(b.slot).toBe(0)
  })

  it('carriedInto skips typed slots: a block picked up takes the first slot holding nothing', () => {
    const a = withHeld(inv([5]), shard, 1)
    const b = carriedInto({ ...a, slot: 0 }, 9, 2)
    expect(b.hotbar[1]).toBe(0)
    expect(b.hotbar[2]).toBe(9)
    expect(heldAt(b, 1)).toEqual(shard)
  })

  it('carriedInto with a typed slot chosen keeps it chosen', () => {
    const a = withHeld(inv([5]), shard, 1)
    expect(carriedInto(a, 9).slot).toBe(1)
  })

  it('carriedHeld fills from the left, and chooses it when the chosen slot is empty', () => {
    const a = carriedHeld(inv([5], { slot: 4 }), key)
    expect(slotOf(a, key)).toBe(1)
    expect(a.slot).toBe(1)
    expect(carriedHeld(a, key)).toBe(a)
    const full = inv([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(carriedHeld(full, key)).toBe(full)
    expect(freeSlot(full)).toBe(-1)
  })

  it('the Compiler keeps slot 1 and its charges the slot after: typed slots shift along with the blocks', () => {
    const a = withHeld(withHeld(inv([5, 6]), shard, 2), key, 8)
    const b = withCompiler(a, 'made')
    expect(b.hotbar.slice(0, 4)).toEqual([COMPILER_ID, 5, 6, 0])
    expect(heldAt(b, 3)).toEqual(shard)
    // The last slot's thing is pushed off the bar, as the ninth block would be.
    expect(slotOf(b, key)).toBe(-1)
    const c = withCharges(b, 7)
    expect(c.hotbar.slice(0, 5)).toEqual([COMPILER_ID, QUARRY_ID, 5, 6, 0])
    expect(heldAt(c, 4)).toEqual(shard)
    const d = withoutCompiler(c)
    expect(d.hotbar.slice(0, 4)).toEqual([QUARRY_ID, 5, 6, 0])
    expect(heldAt(d, 3)).toEqual(shard)
  })

  it('the synced inventory places a newly held kind in the first slot holding nothing', () => {
    const a = withHeld(inv([]), shard, 0)
    const out = inventoryFrom(a, { devices: { '0123456789abcdef': { a: { 9: 3 }, s: {}, u: 1 } }, tools: {} })
    expect(heldAt(out, 0)).toEqual(shard)
    expect(out.hotbar.slice(0, 2)).toEqual([0, 9])
    expect(out.counts[9]).toBe(3)
  })
})

describe('reading what was kept', () => {
  it('an old row alone reads as blocks and tools, with no typed slots', () => {
    const k = keptInventory({ counts: { 5: 2 }, hotbar: [5, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 }, undefined)
    expect(k.hotbar[0]).toBe(5)
    expect(k.held).toBeUndefined()
  })

  it('a block an older build put in a typed slot wins it', () => {
    const k = keptInventory({ counts: { 5: 2 }, hotbar: [5, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 }, { v: 1, slots: [shard, key] })
    expect(heldAt(k, 0)).toBeNull()
    expect(heldAt(k, 1)).toEqual(key)
  })

  it('tidies what it reads: unknown kinds, duplicates and junk are dropped', () => {
    const t = tidyHeld({ v: 1, slots: [shard, { kind: 'nope', id: 'x' }, shard, { kind: 'item', id: '' }, 7, key] })
    expect(t?.[0]).toEqual(shard)
    expect(t?.slice(1, 5)).toEqual([null, null, null, null])
    expect(t?.[5]).toEqual(key)
    expect(tidyHeld(null)).toBeNull()
    expect(tidyHeld({ slots: 'x' })).toBeNull()
  })

  it('a slots row of another version (a later build\'s, or none given) reads as no typed slots', () => {
    expect(tidyHeld({ v: 2, slots: [shard] })).toBeNull()
    expect(tidyHeld({ slots: [shard] })).toBeNull()
    const k = keptInventory({ counts: { 5: 2 }, hotbar: [5, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 }, { v: 2, slots: [null, shard] })
    expect(k.hotbar[0]).toBe(5)
    expect(k.held).toBeUndefined()
  })

  it('a later build\'s slots row is never written over; the old row still is', async () => {
    const db = await openTerrainDb()
    const me = 'c'.repeat(64)
    const later = { v: 2, slots: [{ kind: 'shard', id: 'x', future: true }] }
    await request(db.transaction(META, 'readwrite').objectStore(META).put({ key: slotsKey(me), value: later }))
    const back = await readOwner(db, me)
    expect(back.inventory.held).toBeUndefined()
    expect(slotsFromNewer(me)).toBe(true)
    await writeInventory(db, me, withHeld(inv([5], { counts: { 5: 1 } }), shard, 2))
    const slots = await request(db.transaction(META, 'readonly').objectStore(META).get(slotsKey(me))) as { value: unknown }
    expect(slots.value).toEqual(later)
    const row = await request(db.transaction(META, 'readonly').objectStore(META).get(`${me}|inventory`)) as { value: Record<string, unknown> }
    expect(row.value.hotbar).toEqual([5, 0, 0, 0, 0, 0, 0, 0, 0])
    db.close()
  })

  it('persists per identity under a new key; the old row keeps its shape and is never given the typed list', async () => {
    const db = await openTerrainDb()
    const me = 'a'.repeat(64)
    const other = 'b'.repeat(64)
    const mine = withHeld(inv([5], { counts: { 5: 4 } }), shard, 3)
    await writeInventory(db, me, mine)
    await writeInventory(db, other, inv([7], { counts: { 7: 1 } }))
    const row = await request(db.transaction(META, 'readonly').objectStore(META).get(`${me}|inventory`)) as { value: Record<string, unknown> }
    expect(row.value.held).toBeUndefined()
    expect(row.value.hotbar).toEqual([5, 0, 0, 0, 0, 0, 0, 0, 0])
    const slots = await request(db.transaction(META, 'readonly').objectStore(META).get(slotsKey(me))) as { value: unknown }
    expect(slots.value).toEqual({ v: 1, slots: [null, null, null, shard, null, null, null, null, null] })
    const back = await readOwner(db, me)
    expect(heldAt(back.inventory, 3)).toEqual(shard)
    expect(back.inventory.counts[5]).toBe(4)
    // The other identity's bar is its own, untouched.
    const theirs = await readOwner(db, other)
    expect(theirs.inventory.held).toBeUndefined()
    expect(theirs.inventory.hotbar[0]).toBe(7)
    db.close()
  })
})

describe('slots 1 and 2 take anything (owner, 2026-12-05: "we should be able to put anything in hotbar slot 1 and 2")', () => {
  const OLD_ROW = { counts: { 5: 2, 7: 3, 9: 1 }, hotbar: [COMPILER_ID, QUARRY_ID, 5, 7, 0, 0, 0, 0, 9], slot: 2, compiler: 'made', charges: 4 }

  it('a bar saved by an older build (the Compiler pinned in slot 1, the charges in 2) reads exactly as it was: nothing moved, nothing lost', () => {
    const k = keptInventory(OLD_ROW, { v: 1, slots: [null, null, null, null, shard, key, null, null, null] })
    expect(k.hotbar).toEqual([COMPILER_ID, QUARRY_ID, 5, 7, 0, 0, 0, 0, 9])
    expect(k.slot).toBe(2)
    expect(k.compiler).toBe('made')
    expect(k.charges).toBe(4)
    expect(k.counts).toEqual({ 5: 2, 7: 3, 9: 1 })
    expect(heldAt(k, 4)).toEqual(shard)
    expect(heldAt(k, 5)).toEqual(key)
  })

  it('round trip through the terrain database: an old pinned row, then the tools moved and one emptied, each read back as saved', async () => {
    const db = await openTerrainDb()
    const me = 'd'.repeat(64)
    await request(db.transaction(META, 'readwrite').objectStore(META).put({ key: `${me}|inventory`, value: OLD_ROW }))
    const first = (await readOwner(db, me)).inventory
    expect(first.hotbar).toEqual(OLD_ROW.hotbar)
    // Move the Compiler to slot 7, a shard into slot 1, the charges taken off the bar.
    const moved = emptiedSlot(withHeld(movedSlot(first, 0, 6), shard, 0), 1)
    expect(moved.hotbar).toEqual([0, 0, 5, 7, 0, 0, COMPILER_ID, 0, 9])
    await writeInventory(db, me, moved)
    const back = (await readOwner(db, me)).inventory
    expect(back.hotbar).toEqual([0, 0, 5, 7, 0, 0, COMPILER_ID, 0, 9])
    expect(heldAt(back, 0)).toEqual(shard)
    // Off the bar, still yours: the flag and the count are kept.
    expect(back.compiler).toBe('made')
    expect(back.charges).toBe(4)
    // The old row keeps its shape: numbers only, the typed list under its own key.
    const row = await request(db.transaction(META, 'readonly').objectStore(META).get(`${me}|inventory`)) as { value: Record<string, unknown> }
    expect(row.value.hotbar).toEqual([0, 0, 5, 7, 0, 0, COMPILER_ID, 0, 9])
    expect(row.value.held).toBeUndefined()
    db.close()
  })

  it('reading keeps each tool you own where it was saved, the first of each only; a tool you do not own, or junk, is no tool', () => {
    expect(keptTools([5, COMPILER_ID, 0, QUARRY_ID, COMPILER_ID, QUARRY_ID, 300, -1, 'x'], { compiler: true, charges: true })).toEqual([5, COMPILER_ID, 0, QUARRY_ID, 0, 0, 0, 0, 0])
    expect(keptTools([COMPILER_ID, QUARRY_ID, 5], { compiler: false, charges: false })).toEqual([0, 0, 5, 0, 0, 0, 0, 0, 0])
    expect(ownsTool({ compiler: 'granted' }, COMPILER_ID)).toBe(true)
    expect(ownsTool({}, COMPILER_ID)).toBe(false)
    expect(ownsTool({ charges: 0 }, QUARRY_ID)).toBe(true)
    expect(ownsTool({}, QUARRY_ID)).toBe(false)
  })

  it('a block or a tool you own goes into any slot; it leaves its old slot, what the slot held leaves the bar, nothing lost', () => {
    const a = keptInventory(OLD_ROW, undefined)
    const b = withSlotId(a, 7, 0)
    expect(b.hotbar).toEqual([7, QUARRY_ID, 5, 0, 0, 0, 0, 0, 9])
    expect(b.slot).toBe(0)
    expect(b.counts).toEqual(a.counts)
    expect(b.compiler).toBe('made')
    const c = withSlotId(b, COMPILER_ID, 4)
    expect(c.hotbar).toEqual([7, QUARRY_ID, 5, 0, COMPILER_ID, 0, 0, 0, 9])
    const d = withSlotId(withHeld(c, shard, 5), QUARRY_ID, 5)
    expect(d.hotbar).toEqual([7, 0, 5, 0, COMPILER_ID, QUARRY_ID, 0, 0, 9])
    expect(slotOf(d, shard)).toBe(-1)
    // A tool you do not own, or no kind at all: unchanged.
    expect(withSlotId(inv([5]), COMPILER_ID, 2)).toEqual(inv([5]))
    const e = inv([5])
    expect(withSlotId(e, 0, 2)).toBe(e)
    expect(withSlotId(e, 7, 9)).toBe(e)
  })

  it('made again, or compiled again, the tools only change their flag or count: a tool taken off the bar stays off', () => {
    const off = emptiedSlot(emptiedSlot(keptInventory(OLD_ROW, undefined), 0), 1)
    expect(off.hotbar.slice(0, 2)).toEqual([0, 0])
    const granted = withCompiler({ ...off, compiler: 'granted' }, 'made')
    expect(granted.compiler).toBe('made')
    expect(granted.hotbar).toEqual(off.hotbar)
    expect(withCompiler(off, 'granted')).toBe(off)
    const more = withCharges(off, 11)
    expect(more.charges).toBe(11)
    expect(more.hotbar).toEqual(off.hotbar)
    // Moved elsewhere: left there.
    const moved = movedSlot(keptInventory(OLD_ROW, undefined), 1, 7)
    expect(withCharges(moved, 2).hotbar).toEqual(moved.hotbar)
  })

  it('the first time they join, a full bar shifts and the last slot that is not a tool is pushed off; a tool never is', () => {
    const full = inv([1, 2, 3, 4, 5, 6, 7, 8, QUARRY_ID], { charges: 3 })
    const a = withCompiler(full, 'made')
    expect(a.hotbar).toEqual([COMPILER_ID, 1, 2, 3, 4, 5, 6, 7, QUARRY_ID])
    // Their blocks stay in the bag.
    expect(a.counts).toEqual(full.counts)
    const b = withCharges(inv([COMPILER_ID, 1, 2, 3, 4, 5, 6, 7, 8], { compiler: 'made' }), 7)
    expect(b.hotbar).toEqual([COMPILER_ID, QUARRY_ID, 1, 2, 3, 4, 5, 6, 7])
    expect(b.charges).toBe(7)
  })
})

describe('where a RESOURCES tile\'s tap sends it (tapTarget; review of #1157)', () => {
  const T = (hotbar: number[], slot: number, held?: Array<HeldEntry | null>) => ({ ...inv(hotbar, { slot }), ...(held ? { held } : {}) })
  it('a slot asked for: that slot, whatever it holds', () => {
    expect(tapTarget(T([COMPILER_ID, QUARRY_ID, 5], 2), QUARRY_ID, 0)).toEqual({ at: 0, select: false })
    expect(tapTarget(T([COMPILER_ID, 5], 1), 7, 0)).toEqual({ at: 0, select: false })
  })
  it('a tool on the bar: its slot chosen, nothing moves', () => {
    expect(tapTarget(T([COMPILER_ID, QUARRY_ID, 5], 2), QUARRY_ID, null)).toEqual({ at: 1, select: true })
    expect(tapTarget(T([5, 0, COMPILER_ID], 0), COMPILER_ID, null)).toEqual({ at: 2, select: true })
  })
  it('a tool off the bar: the chosen slot when empty, else the first empty (a typed slot is not empty), else the chosen', () => {
    expect(tapTarget(T([COMPILER_ID, 0, 5], 1), QUARRY_ID, null)).toEqual({ at: 1, select: false })
    expect(tapTarget(T([COMPILER_ID, 0, 5], 0, [null, shard, null, null, null, null, null, null, null]), QUARRY_ID, null)).toEqual({ at: 3, select: false })
    expect(tapTarget(T([1, 2, 3, 4, 5, 6, 7, 8, 9], 3), COMPILER_ID, null)).toEqual({ at: 3, select: false })
  })
  it('a block with a tool chosen: its own slot when on the bar, else the first empty, else the chosen', () => {
    expect(tapTarget(T([COMPILER_ID, 5, 7], 0), 7, null)).toEqual({ at: 2, select: true })
    expect(tapTarget(T([COMPILER_ID, 5], 0), 7, null)).toEqual({ at: 2, select: false })
    expect(tapTarget(T([COMPILER_ID, 1, 2, 3, 4, 5, 6, 8, 9], 0), 7, null)).toEqual({ at: 0, select: false })
  })
  it('any other block: the chosen slot, as always', () => {
    expect(tapTarget(T([5, 0], 0), 7, null)).toEqual({ at: 0, select: false })
    expect(tapTarget(T([5, 7], 0), 7, null)).toEqual({ at: 0, select: false })
  })
})

describe('where EQUIP from the bag sends a thing with no slot dropped on (equipTarget; review of #1157)', () => {
  const T = (hotbar: number[], slot: number, held?: Array<HeldEntry | null>) => ({ ...inv(hotbar, { slot }), ...(held ? { held } : {}) })
  it('a slot asked for: that one, a tool\'s too', () => {
    expect(equipTarget(T([COMPILER_ID, 5], 1), shard, 0)).toBe(0)
  })
  it('the chosen slot when no tool is in it, as before', () => {
    expect(equipTarget(T([5, 0], 0), shard, null)).toBe(0)
    expect(equipTarget(T([5, 0], 1), shard, null)).toBe(1)
  })
  it('a tool chosen (the Compiler just made): its own slot when on the bar, else the first empty, else the chosen', () => {
    expect(equipTarget(T([COMPILER_ID, 5], 0), shard, null)).toBe(2)
    expect(equipTarget(T([COMPILER_ID, QUARRY_ID, 5], 1, [null, null, null, shard, null, null, null, null, null]), shard, null)).toBe(3)
    expect(equipTarget(T([COMPILER_ID, 1, 2, 3, 4, 5, 6, 7, 8], 0), shard, null)).toBe(0)
  })
})
