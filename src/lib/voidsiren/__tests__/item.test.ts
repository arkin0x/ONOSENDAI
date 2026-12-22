import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { emptyInventory, META, openTerrainDb, placeable, writeInventory, type Inventory } from '../../terrain/terrainDb'
import { emptiedSlot, freeSlot, movedSlot, ownsTool, withHeld, withSlotId, type HeldEntry } from '../../terrain/hotbarSlots'
import { syncedInventory } from '../../../store/inventorySync'
import { request } from '../../idb'
import { VOIDSIREN_ID, setVoidsirenLent, withVoidsiren, withoutVoidsiren } from '../item'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../../store/useTerrain'

const lantern: HeldEntry = { kind: 'shard', id: 'design-1', name: 'Lantern' }
const inv = (hotbar: number[], extra: Partial<Inventory> = {}): Inventory => ({ ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], ...extra })
const FULL = [1000, 1, 2, 3, 4, 5, 6, 7, 8], SOME = Object.fromEntries(FULL.map((id) => [id, 3]))
let n = 0
/** All a device keeps of an inventory, as text. */
async function written(i: Inventory): Promise<string> {
  const db = await openTerrainDb(), owner = `owner-${n++}`
  await writeInventory(db, owner, i)
  const all = await request(db.transaction(META).objectStore(META).getAll()) as { key: string; value: unknown }[], rows = all.filter((r) => r.key.startsWith(`${owner}|`)).map((r) => [r.key.slice(owner.length), r.value])
  db.close()
  expect(rows.length).toBeGreaterThan(0)
  return JSON.stringify(rows)
}

describe('a lent Voidsiren', () => {
  beforeEach(() => setVoidsirenLent(true))
  afterEach(() => setVoidsirenLent(false))

  it('without the address: the bar is the very one it was', () => {
    setVoidsirenLent(false)
    const a = inv([5])
    expect(withVoidsiren(a)).toBe(a)
    expect(ownsTool(a, VOIDSIREN_ID)).toBe(false)
  })
  it('takes the first empty slot, never one a typed thing is in, and only once', () => {
    const a = withVoidsiren(inv([5, 0, 0], { held: [null, lantern, null, null, null, null, null, null, null] }))
    expect(a.hotbar.indexOf(VOIDSIREN_ID)).toBe(2)
    expect(withVoidsiren(a)).toBe(a)
  })
  it('a full bar: over a block that has run out, else over the last that is no tool', () => {
    expect(withVoidsiren(inv(FULL, { counts: { ...SOME, 3: 0 } })).hotbar.indexOf(VOIDSIREN_ID)).toBe(3)
    expect(withVoidsiren(inv(FULL, { counts: SOME })).hotbar.indexOf(VOIDSIREN_ID)).toBe(8)
  })
  it('is never written: what its slot held is', async () => {
    const a = inv(FULL, { counts: SOME }), b = withVoidsiren(a)
    expect(b.hotbar).toContain(VOIDSIREN_ID)
    expect(await written(b)).toBe(await written(a))
    const c = inv([1, 2, 3, 4, 5, 6, 7, 0, 1000], { counts: SOME, held: [null, null, null, null, null, null, null, lantern, null] })
    const over = withVoidsiren(c, 7)
    expect(over.hotbar[7]).toBe(VOIDSIREN_ID)
    expect(over.held?.[7]).toBeNull()
    expect(await written(over)).toBe(await written(c))
  })
  it('moved to another slot: nothing it stood over is lost, and still none of it is written', async () => {
    const m = movedSlot(withVoidsiren(inv(FULL, { counts: SOME })), 8, 2), kept = withoutVoidsiren(m)
    expect(m.hotbar[2]).toBe(VOIDSIREN_ID)
    expect([...kept.hotbar].sort()).toEqual([...FULL].sort())
    expect(await written(m)).not.toMatch(/1010|covered/)
  })
  it('its slot emptied: what it stood over is back', () => {
    const a = inv(FULL, { counts: SOME }), e = emptiedSlot(withVoidsiren(a), 8)
    expect(e.hotbar).toEqual(FULL)
    expect(e.covered).toBeUndefined()
  })
  it('something put in its slot takes the slot; nothing of it is left', async () => {
    const a = withVoidsiren(inv(FULL, { counts: SOME }))
    expect(withoutVoidsiren(withSlotId(a, 42, 8)).hotbar[8]).toBe(42)
    expect(await written(withHeld(a, lantern, 8))).not.toMatch(/1010|covered/)
  })
  it('what it stood over, put elsewhere since, is not on the bar twice', () => {
    const a = withSlotId(withVoidsiren(inv(FULL, { counts: SOME })), 8, 1)
    expect(withoutVoidsiren(a).hotbar.filter((id) => id === 8)).toHaveLength(1)
  })
  it('is played, never placed, and its slot is not a free one', () => {
    const a = withVoidsiren(inv([5])), held = { ...a, slot: 1 }
    expect(placeable(held)).toBeNull()
    expect(freeSlot(held)).not.toBe(1)
  })
  describe('on the bar of a field that is read', () => {
    const me = 'c'.repeat(64), T = () => useTerrain.getState()
    beforeEach(() => setTerrainSession({ owner: me, plane: 0, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { x: 0n, y: 0n, z: 0n } } } as unknown as TerrainSession))
    afterEach(() => { setTerrainSession(null); useTerrain.setState({ inventory: emptyInventory() }) })
    const over = (): Inventory => withVoidsiren(inv([1, 2, 3, 4, 5, 6, 7, 0, 1000], { counts: SOME, compiler: 'made', held: [null, null, null, null, null, null, null, lantern, null] }), 7)

    it('what it stands over, deleted where it was kept, does not come back with its slot; undone, it does', () => {
      useTerrain.setState({ inventory: over() })
      expect(T().forgetHeld(lantern, me)).toBe(7)
      expect(withoutVoidsiren(T().inventory).held?.some(Boolean)).toBe(false)
      expect(T().putBackHeld(lantern, 7, me)).toBe(true)
      expect(T().inventory.hotbar[7]).toBe(VOIDSIREN_ID)
      expect(withoutVoidsiren(T().inventory).held?.[7]).toEqual(lantern)
      T().forgetHeld(lantern, me)
      T().emptySlot(7)
      expect(T().inventory.hotbar[7]).toBe(0)
      expect(T().inventory.held?.[7] ?? null).toBeNull()
    })
    it('something else deleted leaves what it stands over', () => {
      const a = over()
      useTerrain.setState({ inventory: a })
      expect(T().forgetHeld({ kind: 'shard', id: 'another' }, me)).toBe(-1)
      expect(T().inventory).toBe(a)
    })
    it('put away by hand, it stays away however often the field is made again; moved, it does not count as put away', () => {
      useTerrain.setState({ inventory: over() })
      T().moveSlot(7, 3)
      expect(T().inventory.hotbar[3]).toBe(VOIDSIREN_ID)
      expect(withVoidsiren(inv([5])).hotbar).toContain(VOIDSIREN_ID)
      T().emptySlot(3)
      expect(T().inventory.hotbar).not.toContain(VOIDSIREN_ID)
      expect(withVoidsiren(inv([5])).hotbar).not.toContain(VOIDSIREN_ID)
    })
  })
  it('totals from your other devices leave it where it is', () => {
    const a = withVoidsiren(inv([5], { counts: { 5: 2 } }))
    expect(syncedInventory('nobody', a).hotbar.indexOf(VOIDSIREN_ID)).toBe(a.hotbar.indexOf(VOIDSIREN_ID))
  })
})
