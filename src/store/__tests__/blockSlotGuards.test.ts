/**
 * blockSlotGuards.test.ts - a block into a hotbar slot (useTerrain assignSlot, the BAG's RESOURCES tap) has TO SLOT's
 * guards (useTerrain toSlot): not before the saved hotbar is read, and not while a later ONOSENDAI's typed slots are
 * kept, each refused with the same words TO SLOT says and nothing changed. With the field read and this build's own
 * slots, a block goes in as before. A later build's slots are set up the real way: its row written to the terrain
 * database and read back (lib/terrain/terrainDb.ts readOwner). No network.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HOTBAR_LOADING, HOTBAR_NEWER, setTerrainSession, useTerrain, type TerrainSession } from '../useTerrain'
import { COMPILER_ID, META, emptyInventory, openTerrainDb, readOwner, slotsFromNewer, slotsKey, type Inventory } from '../../lib/terrain/terrainDb'
import { heldAt, withHeld, type HeldEntry } from '../../lib/terrain/hotbarSlots'
import { request } from '../../lib/idb'

const SHARD: HeldEntry = { kind: 'shard', id: 'lamp', name: 'Lantern' }
const bar = (hotbar: number[], extra: Partial<Inventory> = {}): Inventory => ({ ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], counts: { 5: 3, 7: 2 }, ...extra })
const session = (owner: string, kept: 'memory' | 'loading'): TerrainSession => ({ owner, plane: 0, kept, db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { x: 0n, y: 0n, z: 0n } } } as unknown as TerrainSession)
const T = () => useTerrain.getState()

beforeEach(() => {
  useTerrain.setState({ message: null, inventory: withHeld(bar([5], { slot: 0 }), SHARD, 3) })
})
afterEach(() => {
  setTerrainSession(null)
  useTerrain.setState({ message: null, inventory: emptyInventory() })
})

describe('a block into a slot', () => {
  it('goes in with the field read and this build\'s own slots, the slot chosen, as before', () => {
    setTerrainSession(session('a'.repeat(64), 'memory'))
    T().assignSlot(7, 4)
    expect(T().inventory.hotbar[4]).toBe(7)
    expect(T().inventory.slot).toBe(4)
    // Over a typed slot: the block takes it, the typed thing leaves the bar (it stays where it is kept).
    T().assignSlot(7, 3)
    expect(T().inventory.hotbar[3]).toBe(7)
    expect(heldAt(T().inventory, 3)).toBeNull()
  })

  it('is refused before the saved hotbar is read, with TO SLOT\'s words, nothing changed', () => {
    setTerrainSession(session('a'.repeat(64), 'loading'))
    const before = T().inventory
    T().assignSlot(7, 4)
    expect(T().inventory).toBe(before)
    expect(T().message).toBe(HOTBAR_LOADING)
    // TO SLOT says the same.
    useTerrain.setState({ message: null })
    expect(T().toSlot(SHARD, 4)).toBe(false)
    expect(T().message).toBe(HOTBAR_LOADING)
  })

  it('is refused while a later ONOSENDAI\'s typed slots are kept, with TO SLOT\'s words, nothing changed (its typed slot stays)', async () => {
    const me = 'b'.repeat(64)
    const db = await openTerrainDb()
    await request(db.transaction(META, 'readwrite').objectStore(META).put({ key: slotsKey(me), value: { v: 2, slots: [{ kind: 'shard', id: 'x', future: true }] } }))
    await readOwner(db, me)
    db.close()
    expect(slotsFromNewer(me)).toBe(true)
    setTerrainSession(session(me, 'memory'))
    const before = T().inventory
    T().assignSlot(7, 3)
    expect(T().inventory).toBe(before)
    expect(heldAt(T().inventory, 3)).toEqual(SHARD)
    expect(T().message).toBe(HOTBAR_NEWER)
    useTerrain.setState({ message: null })
    expect(T().toSlot(SHARD, 4)).toBe(false)
    expect(T().message).toBe(HOTBAR_NEWER)
  })

  it('goes into the Compiler\'s slot too (owner, 2026-12-05: anything in slots 1 and 2); the Compiler stays yours, off the bar', () => {
    setTerrainSession(session('a'.repeat(64), 'memory'))
    useTerrain.setState({ inventory: bar([COMPILER_ID, 5], { compiler: 'made', slot: 1 } as Partial<Inventory>) })
    T().assignSlot(7, 0)
    expect(T().inventory.hotbar[0]).toBe(7)
    expect(T().inventory.hotbar.includes(COMPILER_ID)).toBe(false)
    expect(T().inventory.compiler).toBe('made')
    expect(T().message).toBeNull()
    // And back, into any slot: the Compiler by its id, as the bag's tile sends it.
    T().assignSlot(COMPILER_ID, 6)
    expect(T().inventory.hotbar[6]).toBe(COMPILER_ID)
    expect(T().inventory.slot).toBe(6)
  })

  it('never puts a tool you do not own on the bar', () => {
    setTerrainSession(session('a'.repeat(64), 'memory'))
    useTerrain.setState({ inventory: bar([5]) })
    T().assignSlot(COMPILER_ID, 2)
    expect(T().inventory.hotbar[2]).toBe(0)
  })
})
