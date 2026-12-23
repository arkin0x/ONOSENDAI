/**
 * shipsAndVoidsiren.test.ts: a ship and a lent Voidsiren on one hotbar. Each keeps its own slot; a ship won meanwhile
 * takes a free one, never the Voidsiren's; sitting down closes a Voidsiren being played, and the keys are the ship's; and what
 * is kept of the bar is the bar with the ships where they were and no Voidsiren.
 */

import 'fake-indexeddb/auto'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => {
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...(await orig<typeof import('../../lib/relay')>()), ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
// Nothing is drawn here: the Voidsiren's shape is ready at once, and the canvas it is drawn in is empty.
vi.mock('../../scene/heldStage', async (orig) => ({ ...(await orig<object>()), HeldView: () => null }))
vi.mock('../../lib/voidsiren/loadModel', () => ({ loadVoidsiren: async () => ({}) }))

import { mount, settled, type Mounted } from '../../test/elementRoot'
import { SAILFIN, SKIFF } from '../../lib/ships/shipDef'
import { setShipReleasedForTest } from '../../lib/ships/released'
import { emptyInventory, openTerrainDb, placeable, readOwner, withShip, writeInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { emptiedSlot, isTool, movedSlot, ownsTool } from '../../lib/terrain/hotbarSlots'
import { VOIDSIREN_ID, VOIDSIREN_NAME, setVoidsirenLent, withVoidsiren, withoutVoidsiren } from '../../lib/voidsiren/item'
import { slotName } from '../../terrain/SlotName'
import { tapSlot } from '../../terrain/Hotbar'
import { terrainKeys } from '../../terrain/TerrainView'
import { terrainInput } from '../../terrain/terrainInput'
import HeldVoidsiren from '../../terrain/voidsiren/HeldVoidsiren'
import { useCyberspace } from '../useCyberspace'
import { pickUpHand, setTerrainSession, shipInHand, syncTerrain, terrainSession, useTerrain, type TerrainSession } from '../useTerrain'
import { canSit, exitShip, useShip } from '../useShip'
import { useWalk } from '../useWalk'
import { raiseVoidsiren, useVoidsiren, voidsirenPlaying } from '../useVoidsiren'

const ME = 'c'.repeat(64)
const T = () => useTerrain.getState()
const bar = (hotbar: number[], extra: Partial<Inventory> = {}): Inventory => ({ ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], ...extra })
/** Eight kinds of block with three of each, and the Sailfin made, in the last slot. */
const BLOCKS = [1, 2, 3, 4, 5, 6, 7, 8]
const COUNTS = Object.fromEntries(BLOCKS.map((id) => [id, 3]))
const full = (): Inventory => bar([...BLOCKS, SAILFIN.itemId], { counts: { ...COUNTS }, ships: { sailfin: 'made' } })
/** Every slot a tool or a ship, so the Voidsiren has only the last one to stand over: the Sailfin's. */
const tools = (): Inventory => bar([1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, SAILFIN.itemId], { compiler: 'made', ships: { sailfin: 'made' } })

let db: IDBDatabase | null = null
/** What a device reads back of the inventory it wrote. */
async function reloaded(inv: Inventory): Promise<Inventory> {
  db ??= await openTerrainDb()
  await writeInventory(db, ME, inv)
  return (await readOwner(db, ME)).inventory
}

beforeEach(() => {
  setShipReleasedForTest('sailfin', true)
  setShipReleasedForTest('skiff', true)
  setVoidsirenLent(true)
})
afterEach(() => {
  exitShip()
  setVoidsirenLent(false)
  setShipReleasedForTest()
  setTerrainSession(null)
  useVoidsiren.setState({ playing: false, ready: false })
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  vi.unstubAllGlobals()
})

describe('a ship and the Voidsiren on one bar', () => {
  it('each has its own slot, its own name, and is a tool that is yours; neither is placed or picked up into', () => {
    const inv = withVoidsiren(withShip(bar([5], { counts: { 5: 4 } }), SAILFIN))
    expect(inv.hotbar.slice(0, 4)).toEqual([5, SAILFIN.itemId, VOIDSIREN_ID, 0])
    expect(slotName(inv, 1)).toBe('Sailfin')
    expect(slotName(inv, 2)).toBe(VOIDSIREN_NAME)
    for (const slot of [1, 2]) {
      expect(isTool(inv.hotbar[slot])).toBe(true)
      expect(ownsTool(inv, inv.hotbar[slot])).toBe(true)
      expect(placeable({ ...inv, slot })).toBeNull()
      expect(pickUpHand(inv, inv.hotbar[slot])).toBe(false)
    }
    expect(shipInHand({ ...inv, slot: 1 })).toBe(SAILFIN)
    expect(shipInHand({ ...inv, slot: 2 })).toBeNull()
  })
  it('with every slot taken it stands over a block, never over the ship', () => {
    const inv = withVoidsiren(full())
    expect(inv.hotbar[8]).toBe(SAILFIN.itemId)
    expect(inv.hotbar[7]).toBe(VOIDSIREN_ID)
  })
  it('over a ship, when nothing but tools is on the bar: put away, the ship is back in its slot, yours', () => {
    const inv = withVoidsiren(tools())
    expect(inv.hotbar[8]).toBe(VOIDSIREN_ID)
    const back = emptiedSlot(inv, 8)
    expect(back.hotbar[8]).toBe(SAILFIN.itemId)
    expect(ownsTool(back, back.hotbar[8])).toBe(true)
  })
  it('the two change places, and both are still there', () => {
    const inv = movedSlot(withVoidsiren(withShip(bar([5], { counts: { 5: 4 } }), SAILFIN)), 2, 1)
    expect(inv.hotbar.slice(0, 3)).toEqual([5, VOIDSIREN_ID, SAILFIN.itemId])
    expect(withoutVoidsiren(inv).hotbar.slice(0, 3)).toEqual([5, 0, SAILFIN.itemId])
  })
})

describe('a ship won while the Voidsiren is on the bar', () => {
  const field = (inventory: Inventory): void => {
    setTerrainSession({ owner: ME, plane: 0, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { x: 0n, y: 0n, z: 0n } } } as unknown as TerrainSession)
    useTerrain.setState({ active: true, inventory })
  }
  it('takes the next free slot; the Voidsiren stays in its own', () => {
    field(withVoidsiren(bar([5], { counts: { 5: 4 } })))
    T().gainShip(SAILFIN, 'build-1')
    expect(T().inventory.hotbar.slice(0, 4)).toEqual([5, VOIDSIREN_ID, SAILFIN.itemId, 0])
    expect(withoutVoidsiren(T().inventory).hotbar.slice(0, 4)).toEqual([5, 0, SAILFIN.itemId, 0])
  })
  it('with the bar full it is yours and waits in the bag; nothing is pushed off, the Voidsiren neither', () => {
    const before = withVoidsiren(full())
    field(before)
    T().gainShip(SKIFF, 'build-2')
    expect(T().inventory.hotbar).toEqual(before.hotbar)
    expect(T().inventory.ships).toMatchObject({ sailfin: 'made', skiff: 'made' })
    expect(withoutVoidsiren(T().inventory).hotbar).toEqual(full().hotbar)
  })
  it('a second of the ship it stands over: one slot of it when the bar is kept, never two', () => {
    field(withVoidsiren(tools()))
    T().gainShip(SAILFIN, 'build-3')
    const kept = withoutVoidsiren(T().inventory)
    expect(kept.hotbar.filter((id) => id === SAILFIN.itemId)).toHaveLength(1)
  })
})

describe('sitting down while the Voidsiren is played', () => {
  type Listener = (e: unknown) => void
  let hand: Mounted | null = null, stop: (() => void) | null = null
  const heard = new Map<string, Listener>()
  const press = (code: string): void => {
    heard.get('keydown')?.({ code, key: code, target: { tagName: 'CANVAS', closest: () => null }, repeat: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault() {}, stopImmediatePropagation() {}, stopPropagation() {} })
  }
  function Hand() {
    const shown = useTerrain((s) => s.inventory.hotbar[s.inventory.slot] === VOIDSIREN_ID)
    return createElement(HeldVoidsiren, { shown, covered: false })
  }

  beforeEach(async () => {
    vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {}, querySelector: () => null, pointerLockElement: null, exitPointerLock() {}, hidden: false, documentElement: { setAttribute() {}, removeAttribute() {} } })
    // No layout here: the box it is drawn in has no size.
    vi.stubGlobal('getComputedStyle', (el: { querySelector?: unknown }) => { el.querySelector = () => null; return { width: '0px', height: '0px' } })
    useTerrain.setState({ active: true, sheet: false })
    await useCyberspace.getState().respawn()
    useCyberspace.getState().cancel()
    useWalk.getState().setGravity(false)
    useWalk.getState().enter()
    expect(canSit()).toBe(true)
    // The player's own field is read first; then the bar is as these tests want it.
    await syncTerrain()
    await terrainSession?.ready
    useTerrain.setState({ inventory: { ...withVoidsiren(withShip(bar([5], { counts: { 5: 4 } }), SAILFIN)), slot: 2 } })
    stop = terrainKeys({ addEventListener: (t: string, f: Listener) => { if (!heard.has(t)) heard.set(t, f) }, removeEventListener() {} } as unknown as EventTarget)
    hand = await mount(createElement(Hand))
    await settled()
  })
  afterEach(async () => { await hand?.unmount(); hand = null; stop?.(); stop = null; heard.clear(); useWalk.getState().exit() })

  it('the tap on the ship\'s slot sits you in it and the Voidsiren is down; E is the ship\'s, and it does not come up', async () => {
    press('KeyE')
    expect(voidsirenPlaying()).toBe(true)
    tapSlot(1)
    expect(useShip.getState().seated?.id).toBe('sailfin')
    await settled()
    expect(voidsirenPlaying()).toBe(false)
    terrainInput.action = null
    press('KeyE')
    raiseVoidsiren(true)
    expect(voidsirenPlaying()).toBe(false)
    expect(terrainInput.action).toBeNull()
  })
  it('its own slot chosen from the seat: out of the ship, and it opens; closed it stays in the hand, and its slot opens it again', async () => {
    tapSlot(1)
    expect(useShip.getState().seated?.id).toBe('sailfin')
    await settled()
    tapSlot(2)
    expect(useShip.getState().seated).toBeNull()
    await settled()
    expect(voidsirenPlaying()).toBe(true)
    raiseVoidsiren(false)
    await settled()
    expect(T().inventory.slot).toBe(2)
    tapSlot(2)
    expect(voidsirenPlaying()).toBe(true)
  })
  it('only picked, as the wheel does, it is in the hand and shut; so it is from a VIEW, and by a key held down', async () => {
    raiseVoidsiren(false)
    for (const pick of [() => T().selectSlot(2), () => tapSlot(2, true), () => tapSlot(2, false, true)]) {
      T().selectSlot(0); await settled()
      pick(); await settled()
      expect(T().inventory.slot).toBe(2)
      expect(voidsirenPlaying()).toBe(false)
    }
  })
})

describe('the bar kept and read again', () => {
  it('the ship is in its slot and there is no Voidsiren; lent again, it is back beside the ship', async () => {
    const inv = withVoidsiren(withShip(bar([5], { counts: { 5: 4 } }), SAILFIN)), back = await reloaded(inv)
    expect(back.hotbar).toEqual(withoutVoidsiren(inv).hotbar)
    expect(back.hotbar[1]).toBe(SAILFIN.itemId)
    expect(back.ships).toEqual({ sailfin: 'made' })
    expect(JSON.stringify(back)).not.toMatch(/1010|covered/)
    expect(withVoidsiren(back).hotbar).toEqual(inv.hotbar)
  })
  it('a ship it stands over is read back in its own slot', async () => {
    const back = await reloaded(withVoidsiren(tools()))
    expect(back.hotbar[8]).toBe(SAILFIN.itemId)
    expect(back.ships).toEqual({ sailfin: 'made' })
  })
  it('a ship won while it was there is read back where it was put', async () => {
    const back = await reloaded(withShip(withVoidsiren(bar([5], { counts: { 5: 4 } })), SKIFF))
    expect(back.hotbar.slice(0, 4)).toEqual([5, 0, SKIFF.itemId, 0])
  })
})
