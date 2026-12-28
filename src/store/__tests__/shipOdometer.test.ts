/**
 * shipOdometer.test.ts - TRIP and ODO in flight (store/shipOdometer.ts, store/useShip.ts): TRIP starts again each time
 * you sit down; ODO adds up, is kept in the synced record for a ship you made (on this device for a granted one), and
 * survives a reload and a closing page; a teleport or a hyperspace leap counts nothing. Nothing is sent anywhere: the
 * relay is the offline one and sync is off.
 */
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
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => true }))

import { odoOf } from '../../lib/ships/odometer'
import { setShipReleasedForTest } from '../../lib/ships/released'
import { SAILFIN, SHIP_KINDS, SKIFF, type ShipKind } from '../../lib/ships/shipDef'
import { canonicalQuaternion, type ViewAxes } from '../../lib/space'
import { resetWalkClock } from '../../lib/stallDt'
import { kvGet } from '../../lib/kvStore'
import { emptyInventory, withShip, type Inventory } from '../../lib/terrain/terrainDb'
import { walkFacing } from '../../lib/walkEye'
import { walkKeysReleased } from '../../hooks/useKeyboard'
import { useFluidWalk } from '../fluidSwitch'
import { inventoryRecordFor, inventorySettled, loadedInventory, onInventoryMerged, resetInventorySync, setInventoryDeps, syncedInventory } from '../inventorySync'
import { resetShipFuelForTest } from '../shipFuel'
import { SAVE_EVERY_S, closingForTest, resetShipOdometerForTest, shipOdometer } from '../shipOdometer'
import { useCyberspace } from '../useCyberspace'
import { enterShip, exitShip, setThrottle, tickShip } from '../useShip'
import { useTerrain } from '../useTerrain'
import { useWalk, tickFall } from '../useWalk'
import { fluidState, resetFluid, tickFluid } from '../walkFluid'
import { clearWalls, wallsBuilt } from '../walkWalls'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const ME = 'e'.repeat(64)
const identityOriginal = useCyberspace.getState().identity
let clock = 1_000_000
function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock); tickFall(clock); tickShip(clock)
}
function frames(ms: number, each = 16): void { for (let t = 0; t < ms; t += each) frame(each) }
const settle = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); await inventorySettled(ME); for (let i = 0; i < 6; i++) await Promise.resolve() }
const kept = (kind = SAILFIN): number => odoOf(inventoryRecordFor(ME), kind.id)
/** Where fluid WALK holds the walker, gibsons from `o`, at zoom 0 (the axis is far too long for a plain number). */
const where = (o: { x: bigint; y: bigint; z: bigint }): [number, number, number] => {
  const st = fluidState(), a = st.anchor!
  return [Number(a.x - o.x) + st.frac.x, Number(a.y - o.y) + st.frac.y, Number(a.z - o.z) + st.frac.z]
}
let store = new Map<string, string>()

onInventoryMerged((owner) => { useTerrain.setState({ inventory: syncedInventory(owner, useTerrain.getState().inventory) }) })
/** A device's inventory record just read (as after a reload), and TERRAIN open on it. */
function load(inv: Inventory): void {
  resetInventorySync()
  setInventoryDeps({ self: () => ME, live: () => false, prefs: null, storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v) }, removeItem: (k) => { store.delete(k) } } })
  useTerrain.setState({ active: true, sheet: false, inventory: loadedInventory(ME, inv) ?? inv })
}

async function seated(kind: ShipKind = SAILFIN, how: 'made' | 'granted' = 'made'): Promise<void> {
  const inv = withShip({ ...emptyInventory(), hotbar: [0, 0, 0, 0, 0, 0, 0, 0, 0] }, kind, how)
  load({ ...inv, slot: inv.hotbar.indexOf(kind.itemId) })
  await settle()
  useWalk.getState().setGravity(false)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame()
  await wallsBuilt()
  expect(enterShip(kind)).toBe(true)
  await settle()
}

beforeEach(async () => {
  for (const id of SHIP_KINDS.map((k) => k.id)) setShipReleasedForTest(id)
  store = new Map(); localStorage.clear()
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased(); exitShip(); useWalk.getState().exit(); clearWalls()
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion(), identity: identityOriginal })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: ME } })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid(); resetWalkClock(); resetShipFuelForTest(); resetShipOdometerForTest()
  walkFacing.forward = { x: 0, y: 0, z: -1 }; walkFacing.right = { x: 1, y: 0, z: 0 }; walkFacing.valid = true
})
afterEach(async () => {
  setShipReleasedForTest()
  walkKeysReleased(); exitShip(); useWalk.getState().exit()
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useCyberspace.setState({ identity: identityOriginal })
  useFluidWalk.setState({ on: false }); walkFacing.valid = false
  await settle()
  resetInventorySync(); setInventoryDeps(null); resetFluid(); resetWalkClock()
  vi.useRealTimers(); vi.restoreAllMocks()
})

describe('TRIP', () => {
  it('is the path really flown, and starts again at 0 each time you get in', async () => {
    await seated()
    expect(shipOdometer).toMatchObject({ on: true, kind: 'sailfin', trip: 0 })
    const o = { ...fluidState().anchor! }
    const from = where(o)
    setThrottle(1)
    frames(3000)
    setThrottle(0)
    frames(1500)
    const to = where(o)
    const straight = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
    // Flown straight ahead: the trip is the straight line between where it started and where it stopped.
    expect(straight).toBeGreaterThan(25)
    expect(shipOdometer.trip).toBeCloseTo(straight, 0)
    exitShip()
    expect(shipOdometer.on).toBe(false)
    expect(enterShip(SAILFIN)).toBe(true)
    expect(shipOdometer.trip).toBe(0)
    setThrottle(1)
    frames(1000)
    expect(shipOdometer.trip).toBeGreaterThan(5)
    expect(shipOdometer.trip).toBeLessThan(straight)
  })

  it('sitting still counts nothing, however long', async () => {
    await seated()
    frames(20_000, 100)
    expect([shipOdometer.trip, shipOdometer.odo, kept()]).toEqual([0, 0, 0])
  })

  it('a teleport or a hyperspace leap while seated counts nothing; the flight either side does', async () => {
    await seated()
    setThrottle(1)
    frames(2000)
    const before = shipOdometer.trip
    const c = useCyberspace.getState().cursor
    // Moved at once, as a respawn, a teleport or a hyperspace jump moves you: 5000 gibsons, then across the axis.
    useCyberspace.setState({ cursor: { ...c, x: c.x + 5000n } })
    frames(200)
    const c2 = useCyberspace.getState().cursor
    useCyberspace.setState({ cursor: { ...c2, y: c2.y + (1n << 80n) } })
    frames(200)
    expect(shipOdometer.trip - before).toBeLessThan(10)
    const mid = shipOdometer.trip
    setThrottle(1)
    frames(2000)
    expect(shipOdometer.trip - mid).toBeGreaterThan(10)
  })
})

describe('ODO', () => {
  it('adds up across seats, kept in the synced record for a ship you made, and is there after a reload', async () => {
    await seated()
    setThrottle(1)
    frames(3000)
    setThrottle(0)
    frames(1500)
    const first = shipOdometer.trip
    exitShip()
    await settle()
    expect(kept()).toBe(Math.floor(first))
    expect(enterShip(SAILFIN)).toBe(true)
    expect(shipOdometer.odo).toBe(Math.floor(first))
    setThrottle(1)
    frames(2000)
    const second = shipOdometer.trip
    exitShip()
    await settle()
    expect(kept()).toBeGreaterThanOrEqual(Math.floor(first + second) - 1)
    expect(kept()).toBeLessThanOrEqual(Math.floor(first + second))
    const total = kept()
    // A reload: everything in memory gone, the record read back from the store.
    resetShipOdometerForTest()
    load(withShip({ ...emptyInventory(), hotbar: [0, 0, 0, 0, 0, 0, 0, 0, 0] }, SAILFIN, 'made'))
    await settle()
    expect(kept()).toBe(total)
    // Each kind keeps its own.
    expect(kept(SKIFF)).toBe(0)
  })

  it('a long flight is kept every SAVE_EVERY_S of it, while still seated', async () => {
    await seated()
    setThrottle(1)
    frames((SAVE_EVERY_S + 1) * 1000)
    await settle()
    expect(kept()).toBeGreaterThan(SAVE_EVERY_S * 10)
    expect(shipOdometer.odo).toBe(Math.floor(shipOdometer.trip))
  })

  it('a granted ship keeps its odometer on this device and never touches the record', async () => {
    await seated(SKIFF, 'granted')
    setThrottle(1)
    frames(2000)
    exitShip()
    await settle()
    expect(kept(SKIFF)).toBe(0)
    expect(Number(kvGet(`onosendai:ship-odo-test:${ME}:skiff`))).toBe(Math.floor(shipOdometer.trip))
  })

  it('a page closing mid-flight notes what was not kept yet, and it is added the next time you sit in', async () => {
    await seated()
    setThrottle(1)
    frames(3000)
    const flown = Math.floor(shipOdometer.trip)
    expect(kept()).toBe(0)
    closingForTest()
    const notes = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k?.startsWith(`onosendai:ship-odo-owed:${ME}:sailfin:`))
    expect(notes.map((k) => Number(localStorage.getItem(k!)))).toEqual([flown])
    // The page is gone: nothing in memory, the seat never saved.
    resetShipOdometerForTest()
    exitShip()
    await settle()
    expect(kept()).toBe(0)
    expect(enterShip(SAILFIN)).toBe(true)
    await settle()
    expect(kept()).toBe(flown)
    expect(shipOdometer.odo).toBe(flown)
    // Once only.
    exitShip(); await settle()
    expect(enterShip(SAILFIN)).toBe(true); await settle()
    expect(kept()).toBe(flown)
  })
})
