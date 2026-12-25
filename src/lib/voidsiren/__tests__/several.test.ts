/**
 * Several Voidsirens (owner, 2026-12-25: like ships, a player can have several). Each one built is one more, each with a
 * name of its own in the synced record, counted as ships are (lib/ships/count.ts).
 */
import { describe, expect, it } from 'vitest'
import { emptyInventory, voidsirensHeld, withBuiltVoidsiren, withOwnVoidsiren } from '../../terrain/terrainDb'
import { deltaOf, emptyRecord, inventoryFrom, mergeRecords, withDelta } from '../../inventoryRecord'
import { VOIDSIREN_ID } from '../item'

const T = 1_800_000_000

describe('several Voidsirens', () => {
  it('none, then one, then two: each build is one more, and the same build again is no other', () => {
    let inv = emptyInventory()
    expect(voidsirensHeld(inv)).toBe(0)
    inv = withBuiltVoidsiren(inv, 'row-a', T)
    expect([inv.voidsiren, voidsirensHeld(inv)]).toEqual(['made', 1])
    inv = withBuiltVoidsiren(inv, 'row-b', T + 500)
    expect(voidsirensHeld(inv)).toBe(2)
    expect(withBuiltVoidsiren(inv, 'row-b', T + 900)).toBe(inv)
    inv = withBuiltVoidsiren(inv, 'row-c', T + 1000)
    expect(voidsirensHeld(inv)).toBe(3)
    // One entry on the bar, however many.
    expect(inv.hotbar.filter((id) => id === VOIDSIREN_ID)).toHaveLength(1)
  })

  it('one made before builds had names is one, and the next build makes two', () => {
    const old = withOwnVoidsiren(emptyInventory())
    expect(voidsirensHeld(old)).toBe(1)
    expect(voidsirensHeld(withBuiltVoidsiren(old, 'row-b', T))).toBe(2)
  })

  it('the record carries each one: another device counts the same, and two devices that each built one have two', () => {
    const one = withBuiltVoidsiren(emptyInventory(), 'row-a', T), two = withBuiltVoidsiren(one, 'row-b', T + 500)
    let r = withDelta(emptyRecord(), 'a'.repeat(16), deltaOf(emptyInventory(), one), T)
    r = withDelta(r, 'a'.repeat(16), deltaOf(one, two), T + 500)
    expect(voidsirensHeld(inventoryFrom(emptyInventory(), r))).toBe(2)
    const other = withDelta(emptyRecord(), 'b'.repeat(16), deltaOf(emptyInventory(), withBuiltVoidsiren(emptyInventory(), 'row-z', T + 700)), T + 700)
    for (const merged of [mergeRecords(r, other), mergeRecords(other, r)]) expect(voidsirensHeld(inventoryFrom(emptyInventory(), merged))).toBe(3)
  })

  it('a record from before builds had names: one, on every device', () => {
    const r = withDelta(emptyRecord(), 'a'.repeat(16), { add: {}, spend: {}, compiler: false, tools: ['voidsiren'] }, T)
    expect(voidsirensHeld(inventoryFrom(emptyInventory(), r))).toBe(1)
  })
})
