/**
 * swarmInventory.test.ts - the swarm pod and its missiles in the inventory
 * (DESIGN-2026-12-16 §1.1): the pod a tool flag on the bar after the
 * Compiler's and the charges', the missiles a count shown on its slot; both
 * synced (the pod as the `swarm_pod` tool, the missiles as the `missile`
 * item), a preview's granted pod and test missiles never; and an older build,
 * which knows neither, carries both through untouched.
 */

import { describe, expect, it, vi } from 'vitest'

// A preview host (lib/blueprint/devGrant.ts): a test has no location, which reads as production.
vi.mock('../blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../blueprint/devGrant')>()), previewHost: () => true }))
import {
  COMPILER_ID, POD_ID, QUARRY_ID, emptyInventory, isPod, missilesHeld, ownsPod, placeable, spentMissile, tidyInventory, withCharges, withCompiler, withMissiles, withPod,
} from '../terrain/terrainDb'
import { MISSILE, SWARM_POD, decodeRecord, deltaOf, emptyRecord, encodeRecord, heldAfter, inventoryFrom, mergeRecords, withDelta } from '../inventoryRecord'

describe('the pod on the bar', () => {
  it('joins after the Compiler and the charges, once; the chosen slot stays chosen', () => {
    let inv = withCharges(withCompiler({ counts: { 5: 2 }, hotbar: [5, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 }, 'made'), 7)
    inv = withPod(inv, 'made')
    expect(inv.hotbar.slice(0, 4)).toEqual([COMPILER_ID, QUARRY_ID, POD_ID, 5])
    expect(inv.hotbar[inv.slot]).toBe(5)
    expect(withPod(inv, 'made')).toBe(inv)
    expect(inv.hotbar.filter(isPod)).toHaveLength(1)
    expect(ownsPod(inv)).toBe(true)
    // It places nothing.
    expect(placeable({ ...inv, slot: 2 })).toBeNull()
  })

  it('the missiles are a count: 10 a compile, 1 a launch, test missiles spent first, none below 0', () => {
    let inv = withMissiles(withPod(emptyInventory(), 'made'), 10)
    expect(missilesHeld(inv)).toBe(10)
    inv = { ...inv, testMissiles: 2 }
    expect(missilesHeld(inv)).toBe(12)
    inv = spentMissile(inv)
    expect([inv.testMissiles, inv.missiles]).toEqual([1, 10])
    inv = spentMissile(spentMissile(inv))
    expect([inv.testMissiles ?? 0, inv.missiles]).toEqual([0, 9])
    let none = withMissiles(emptyInventory(), 0)
    none = spentMissile(none)
    expect(none.missiles).toBe(0)
  })

  it('is kept on the device as it was through tidy', () => {
    const inv = withMissiles(withPod(withCompiler(emptyInventory(), 'made'), 'made'), 30)
    expect(tidyInventory(JSON.parse(JSON.stringify(inv)))).toEqual(inv)
    expect(tidyInventory({ ...inv, missiles: -3 }).missiles).toBeUndefined()
  })
})

describe('synced (lib/inventoryRecord.ts)', () => {
  it('a pod made is the swarm_pod tool; missiles gained and spent are the missile item; a preview\'s grant and test missiles never', () => {
    const before = emptyInventory()
    const made = withMissiles(withPod(before, 'made'), 10)
    const d = deltaOf(before, made)
    expect(d.pod).toBe(true)
    expect(d.add[MISSILE]).toBe(10)
    const granted = { ...withPod(before, 'granted'), testMissiles: 300 }
    const g = deltaOf(before, granted)
    expect(g.pod).toBeUndefined()
    expect(g.add[MISSILE]).toBeUndefined()
    const spent = deltaOf(made, spentMissile(made))
    expect(spent.spend[MISSILE]).toBe(1)
    let r = withDelta(emptyRecord(), 'aaaaaaaaaaaaaaaa', d, 1000)
    r = withDelta(r, 'aaaaaaaaaaaaaaaa', spent, 1001)
    expect(r.tools[SWARM_POD]).toBe(1000)
    // Another device reads it: the pod on its bar, nine missiles on its slot.
    const other = inventoryFrom(emptyInventory(), r)
    expect(other.pod).toBe('made')
    expect(other.hotbar).toContain(POD_ID)
    expect(other.missiles).toBe(9)
    expect(heldAfter(spentMissile(made), r, spent).missiles).toBe(9)
  })

  it('an older build, which knows neither, keeps both through a read, a merge and a write', () => {
    const d = deltaOf(emptyInventory(), withMissiles(withPod(emptyInventory(), 'made'), 10))
    const r = withDelta(emptyRecord(), 'aaaaaaaaaaaaaaaa', d, 1000)
    const back = decodeRecord(encodeRecord(r))
    expect(back.tools[SWARM_POD]).toBe(1000)
    expect(back.devices.aaaaaaaaaaaaaaaa.a[MISSILE]).toBe(10)
    const merged = mergeRecords(back, withDelta(emptyRecord(), 'bbbbbbbbbbbbbbbb', { add: { 5: 3 }, spend: {}, compiler: false }, 1002))
    const again = decodeRecord(encodeRecord(merged))
    expect(again.tools[SWARM_POD]).toBe(1000)
    expect(again.devices.aaaaaaaaaaaaaaaa.a[MISSILE]).toBe(10)
  })

  it('an older build reads the pod\'s slot as empty and leaves the pod in the inventory (tidy keeps what it knows)', () => {
    const inv = withMissiles(withPod(emptyInventory(), 'made'), 10)
    const old = { ...inv, hotbar: inv.hotbar.map((id) => (id === POD_ID ? 0 : id)) }
    const t = tidyInventory(JSON.parse(JSON.stringify(old)))
    expect(t.pod).toBe('made')
    expect(t.missiles).toBe(10)
  })
})
