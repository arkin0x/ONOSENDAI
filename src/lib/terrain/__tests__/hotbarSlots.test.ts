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
import { carriedHeld, emptiedSlot, freeSlot, heldAt, heldInHand, movedSlot, slotOf, tidyHeld, withHeld, type HeldEntry } from '../hotbarSlots'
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
