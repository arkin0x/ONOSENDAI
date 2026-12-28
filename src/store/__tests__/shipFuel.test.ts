/**
 * shipFuel.test.ts - flying on a tank (store/shipFuel.ts, store/useShip.ts):
 * what a flight burns, what an empty tank does, refuelling from the seat, and
 * what a reload, a sleeping tab and a closing page do to it. The ship is a
 * made-up kind that runs on a Glowcore; the Skiff never burns.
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

import { shipDrive } from '../../lib/ships/drive'
import { shipFlight } from '../../lib/ships/flight'
import { EMPTY_CRAWL, FUEL_LOW, GLOWCORE, TANK, burnRate, fuelLeft } from '../../lib/ships/fuel'
import { setShipReleasedForTest } from '../../lib/ships/released'
import { SAILFIN, SHIP_KINDS, SKIFF, type ShipKind } from '../../lib/ships/shipDef'
import { len } from '../../lib/fluidWalk'
import { canonicalQuaternion, type ViewAxes } from '../../lib/space'
import { resetWalkClock } from '../../lib/stallDt'
import { carriedInto, emptyInventory, withShip, type Inventory } from '../../lib/terrain/terrainDb'
import { walkFacing } from '../../lib/walkEye'
import { coreIn } from '../../lib/ships/sound/coreIn'
import { walkKeyDown, walkKeysReleased } from '../../hooks/useKeyboard'
import { tapSlot } from '../../terrain/Hotbar'
import { useFluidWalk } from '../fluidSwitch'
import { builtName } from '../../lib/ships/count'
import { applyInventory, inventoryRecordFor, inventorySettled, isDirty, loadedInventory, onInventoryMerged, resetInventorySync, setInventoryDeps, syncedInventory } from '../inventorySync'
import { REFUEL_REST_MS, SAVE_EVERY_S, TEST_CORES, closingForTest, refuel, resetShipFuelForTest, shipFuel, useFuelPlate } from '../shipFuel'
import { useCyberspace } from '../useCyberspace'
import { enterShip, exitShip, holdBurn, pushSide, setThrottle, shipPageAway, tickShip, useShip } from '../useShip'
import { useTerrain } from '../useTerrain'
import { useWalk, tickFall } from '../useWalk'
import { fluidState, resetFluid, tickFluid } from '../walkFluid'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { addWalkInputCloser } from '../walkInput'

const EMBER: ShipKind = { ...SKIFF, id: 'ember', name: 'The Ember', itemId: 1150, cardId: 'game:test-ember', steps: [0, 14, 18, 22], burn: 36, accel: 24, decel: 32, power: 'glowcore' }
;(SHIP_KINDS as ShipKind[]).push(EMBER)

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
const speed = (): number => len(fluidState().v)
const settle = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); await inventorySettled(ME); for (let i = 0; i < 6; i++) await Promise.resolve() }
const kept = (): number => fuelLeft(inventoryRecordFor(ME), 'ember')
const cores = (): number => useTerrain.getState().inventory.counts[GLOWCORE] ?? 0
let closeInput = false
addWalkInputCloser(() => closeInput)
let store = new Map<string, string>()

/** A device's inventory record just read, and TERRAIN open on it. */
function load(inv: Inventory): void {
  resetInventorySync()
  setInventoryDeps({ self: () => ME, live: () => false, prefs: null, storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v) }, removeItem: (k) => { store.delete(k) } } })
  useTerrain.setState({ active: true, sheet: false, inventory: loadedInventory(ME, inv) ?? inv })
}
onInventoryMerged((owner) => { useTerrain.setState({ inventory: syncedInventory(owner, useTerrain.getState().inventory) }) })

async function seated(kind: ShipKind = EMBER, how: 'made' | 'granted' = 'made', glowcores = 2): Promise<void> {
  let inv = withShip({ ...emptyInventory(), hotbar: [0, 0, 0, 0, 0, 0, 0, 0, 0] }, kind, how)
  if (glowcores) inv = carriedInto(inv, GLOWCORE, glowcores)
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
/** The tank with this much left, what this flight has burned and not kept yet counted. */
async function leave(units: number): Promise<void> {
  const flying = Math.max(0, Math.min(kept(), TANK) - Math.round(shipFuel.gauge * TANK))
  await applyInventory(ME, (r) => ({ add: {}, spend: { fuel_ember: fuelLeft(r, 'ember') - units - flying }, compiler: false }))
  frame()
}

beforeEach(async () => {
  // Fuel is a made ship's: every kind here is out (lib/ships/released.ts), as it will be the day its word is turned on.
  for (const id of ['ember', ...SHIP_KINDS.map((k) => k.id)]) setShipReleasedForTest(id)
  store = new Map(); localStorage.clear(); closeInput = false
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased(); exitShip(); useWalk.getState().exit(); clearWalls()
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion(), identity: identityOriginal })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: ME } })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid(); resetWalkClock(); resetShipFuelForTest()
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

describe('what a flight burns', () => {
  it('sitting still costs nothing, for as long as you like', async () => {
    await seated()
    frames(20_000, 100)
    expect([shipFuel.gauge, kept()]).toEqual([1, TANK])
  })

  it('a minute on a step burns what the table says, and the afterburner more', async () => {
    await seated()
    setThrottle(1)
    frames(60_000)
    const first = 1 - shipFuel.gauge
    expect(first / burnRate(14)).toBeGreaterThan(0.99)
    expect(first / burnRate(14)).toBeLessThan(1.03)
    holdBurn(true)
    frames(3_000)
    const from = shipFuel.gauge
    frames(30_000)
    expect((from - shipFuel.gauge) / (burnRate(36) / 2)).toBeCloseTo(1, 1)
  })

  it('the thrusters alone burn too, and coasting to a stop does not', async () => {
    await seated()
    pushSide(1)
    frames(10_000)
    expect((1 - shipFuel.gauge) / (burnRate(SKIFF.thrust) / 6)).toBeCloseTo(1, 1)
    setThrottle(3)
    frames(2_000)
    pushSide(0); setThrottle(0)
    frame()
    const at = shipFuel.gauge
    expect(speed()).toBeGreaterThan(10)
    frames(5_000)
    expect(speed()).toBe(0)
    expect(shipFuel.gauge).toBeCloseTo(at, 5)
  })

  it('a tab asleep for an hour burns one frame', async () => {
    await seated()
    setThrottle(3)
    frames(3_000)
    const at = shipFuel.gauge
    clock += 3_600_000
    tickFluid(clock); tickShip(clock)
    expect(at - shipFuel.gauge).toBeLessThanOrEqual(burnRate(22) * 0.25 / 60 + 1e-6)
  })

  it('is kept every ten seconds of flight, never each frame, and when it stops', async () => {
    await seated()
    let writes = 0
    const set = store.set.bind(store)
    // Writes of the fuel: the odometer keeps its own on a clock of its own (store/shipOdometer.ts).
    let spent = ''
    const fuelOf = (v: string): string => JSON.stringify(Object.values((JSON.parse(v) as { rec: { devices: Record<string, { s: Record<string, number> }> } }).rec.devices).map((d) => d.s.fuel_ember ?? 0))
    store.set = (k, v) => { if (k.startsWith('onosendai:inventory:') && fuelOf(v) !== spent) { spent = fuelOf(v); writes++ } return set(k, v) }
    setThrottle(3)
    for (let i = 0; i < 31; i++) { frames(1_000); await settle() }
    expect(writes).toBe(Math.floor(31 / SAVE_EVERY_S))
    setThrottle(0)
    frames(3_000); await settle()
    expect(writes).toBe(Math.floor(31 / SAVE_EVERY_S) + 1)
    expect(kept() / TANK).toBeCloseTo(shipFuel.gauge, 5)
    frames(20_000); await settle()
    expect(writes).toBe(Math.floor(31 / SAVE_EVERY_S) + 1)
  })

  it('the Skiff never burns, and shows nothing', async () => {
    await seated(SKIFF)
    // The odometer is kept as it flies (store/shipOdometer.ts): everything but it stays as it was.
    const noOdo = (t: string): string => t.replace(/,?"odo_[a-z0-9_]+":\d+/g, '').replace(/"real":\d+/g, '"real":_')
    const before = noOdo([...store.values()].join())
    setThrottle(3); holdBurn(true)
    frames(30_000)
    expect(shipFlight).toMatchObject({ fuel: 1, fuelLow: false, fuelEmpty: false, thrustShare: 1 })
    expect(useFuelPlate.getState().on).toBe(false)
    expect(await refuel(clock)).toBe(false)
    shipPageAway(); exitShip(); await settle()
    expect(noOdo([...store.values()].join())).toBe(before)
    expect(cores()).toBe(2)
  })
})

describe('a tank that runs dry', () => {
  it('mid burn: the afterburner goes out and it slows gently to a crawl, still seated, gravity still held off', async () => {
    await seated()
    setThrottle(2); holdBurn(true)
    frames(3_000)
    await leave(3_000)
    expect(shipFlight.fuelLow).toBe(true)
    expect(shipFuel.empty).toBe(false)
    let before = speed()
    for (let i = 0; i < 1000 && !shipFuel.empty; i++) { before = speed(); frame() }
    expect(useShip.getState()).toMatchObject({ seated: EMBER, burn: false, step: 2 })
    expect(shipFlight).toMatchObject({ fuel: 0, fuelLow: true, fuelEmpty: true })
    // Never all at once.
    frames(500)
    expect(speed()).toBeGreaterThan(before - 5)
    frames(8_000)
    expect(speed()).toBeCloseTo(EMPTY_CRAWL, 5)
    expect(shipFlight.thrustShare).toBeCloseTo(EMPTY_CRAWL / 36, 5)
    expect(useWalk.getState().gravity).toBe(false)
    await settle()
    expect(kept()).toBe(0)
  })

  it('crawls at 6 at most every way at once, with no afterburner, and stops when asked', async () => {
    await seated()
    await leave(0)
    setThrottle(3); pushSide(1)
    frames(4_000)
    expect(speed()).toBeCloseTo(EMPTY_CRAWL, 5)
    holdBurn(true)
    expect(useShip.getState().burn).toBe(false)
    pushSide(0); setThrottle(0)
    frames(400)
    expect(speed()).toBe(0)
  })

  it('a Glowcore brings it all back', async () => {
    await seated()
    await leave(0)
    setThrottle(3)
    frames(2_000)
    expect(await refuel(clock)).toBe(true)
    await settle()
    frames(3_000)
    expect(speed()).toBeCloseTo(22, 5)
    expect(shipDrive.cap).toBe(Infinity)
    holdBurn(true)
    expect(useShip.getState().burn).toBe(true)
    expect(cores()).toBe(1)
  })

  it('sitting down in an empty ship crawls from the first frame', async () => {
    await seated()
    await leave(0)
    exitShip(); await settle()
    expect(shipDrive.cap).toBe(Infinity)
    expect(enterShip(EMBER)).toBe(true)
    setThrottle(3)
    frames(3_000)
    expect(speed()).toBeCloseTo(EMPTY_CRAWL, 5)
  })

  it('low is a fifth and under', async () => {
    await seated()
    await leave(TANK * FUEL_LOW + 10)
    expect(shipFuel.low).toBe(false)
    await leave(TANK * FUEL_LOW)
    expect(shipFuel.low).toBe(true)
  })
})

describe('refuelling from the seat', () => {
  it('one Glowcore is one tank more; a second press at once is the same press', async () => {
    await seated()
    await leave(0)
    expect(useFuelPlate.getState()).toMatchObject({ on: true, cores: 2, ready: true })
    const both = await Promise.all([refuel(clock), refuel(clock)])
    expect(both).toEqual([true, false])
    // Room for another, but this is still the same press.
    frame()
    expect(useFuelPlate.getState().ready).toBe(true)
    expect(await refuel(clock)).toBe(false)
    expect([cores(), kept()]).toEqual([1, TANK])
    frames(REFUEL_REST_MS)
    expect(await refuel(clock)).toBe(true)
    expect([cores(), kept()]).toEqual([0, 2 * TANK])
  })

  it('is heard at the press, and told whether the Glowcore went in; a press that does nothing is not heard', async () => {
    await seated()
    await leave(250_000)
    const said: string[] = []
    coreIn.start = () => { said.push('press'); return { seated: () => said.push('in'), failed: () => said.push('not') } }
    try {
      const both = [refuel(clock), refuel(clock)]
      // At the press itself, before anything is stored.
      expect(said).toEqual(['press'])
      await Promise.all(both)
      expect(said).toEqual(['press', 'in'])
      // The same press still, then a tank with no room, then no Glowcores left.
      frame()
      expect(await refuel(clock)).toBe(false)
      frames(REFUEL_REST_MS)
      expect(await refuel(clock)).toBe(false)
      expect(said.length).toBe(2)
      await leave(0)
      // Out of the seat before it is stored: it went in, but there is nobody to hear it seat.
      const late = refuel(clock)
      exitShip()
      expect(await late).toBe(true)
      expect(said.slice(2)).toEqual(['press', 'not'])
      expect(cores()).toBe(0)
    } finally { coreIn.start = null }
  })

  it('never depends on its sound: one that throws at the press, one that breaks when told, and none at all (the browser holding sound back) all leave the Glowcore going in', async () => {
    await seated(EMBER, 'made', 3)
    await leave(250_000)
    const had = cores()
    const sounds: Array<typeof coreIn.start> = [
      () => { throw new Error('the sound would not start') },
      () => ({ seated: () => { throw new Error('broke at the lock') }, failed: () => { throw new Error('broke') } }),
      // A blocked audio context: the ship's sound answers with none (lib/ships/sound/shipSound.ts).
      () => null,
    ]
    try {
      for (const [i, sound] of sounds.entries()) {
        coreIn.start = sound
        await leave(250_000)
        expect(await refuel(clock)).toBe(true)
        expect(cores()).toBe(had - 1 - i)
        // And the next press is not held back by the last one's trouble: the rest between two presses is all there is.
        expect(await refuel(clock)).toBe(false)
        frames(REFUEL_REST_MS)
      }
    } finally { coreIn.start = null }
  })

  it('the last Glowcore gone in another tab at that moment: heard at the press, and told it did not go in', async () => {
    await seated(EMBER, 'made', 1)
    await leave(0)
    const said: string[] = []
    coreIn.start = () => { said.push('press'); return { seated: () => said.push('in'), failed: () => said.push('not') } }
    try {
      expect(useFuelPlate.getState().ready).toBe(true)
      void applyInventory(ME, () => ({ add: {}, spend: { [GLOWCORE]: 1 }, compiler: false }))
      expect(await refuel(clock)).toBe(false)
      expect(said).toEqual(['press', 'not'])
    } finally { coreIn.start = null }
  })

  it('topped up at 0.99 it has 1.99: full on the gauge, the plate dead until it is down to 1, then live', async () => {
    await seated()
    await leave(990_000)
    expect(shipFuel.gauge).toBeCloseTo(0.99, 5)
    expect(await refuel(clock)).toBe(true)
    frame()
    expect([cores(), kept(), shipFlight.fuel]).toEqual([1, 1_990_000, 1])
    expect(useFuelPlate.getState()).toMatchObject({ on: true, cores: 1, ready: false, low: false })
    frames(REFUEL_REST_MS)
    expect(await refuel(clock)).toBe(false)
    // Down through 1 in flight, the plate live from there and the gauge moving.
    await leave(TANK + 3_000)
    setThrottle(3); holdBurn(true)
    let last = 1
    for (let i = 0; i < 600 && !useFuelPlate.getState().ready; i++) { last = shipFuel.gauge; frame() }
    expect(last).toBe(1)
    expect(useFuelPlate.getState().ready).toBe(true)
    expect(shipFuel.gauge).toBeGreaterThan(0.998)
    // Pressed while it burns past the mark: one Glowcore, one whole tank, the burn of the press's own moment kept too.
    const before = shipFuel.gauge * TANK
    const done = refuel(clock)
    frames(200)
    expect(await done).toBe(true)
    await settle(); setThrottle(0); frames(4_000); await settle()
    expect(cores()).toBe(0)
    expect(kept()).toBeLessThan(before + TANK)
    expect(kept()).toBeGreaterThan(before + TANK - 5_000)
  })

  it('R does it, once a press; nothing else does: not its slot, not the Skiff', async () => {
    await seated()
    await leave(250_000)
    const r = (repeat: boolean) => walkKeyDown({ code: 'KeyR', ctrlKey: false, shiftKey: true, altKey: false, metaKey: false, repeat, preventDefault: () => {} })
    expect(r(true)).toBe(true); await settle()
    expect(cores()).toBe(2)
    closeInput = true
    r(false); await settle()
    expect(cores()).toBe(2)
    closeInput = false
    r(false); await settle()
    expect([cores(), kept()]).toEqual([1, 1_250_000])
    // No room for a whole one: the key does nothing either, and is still the ship's.
    frames(REFUEL_REST_MS)
    expect(r(false)).toBe(true); await settle()
    expect([cores(), kept()]).toEqual([1, 1_250_000])
    await leave(250_000)
    tapSlot(useTerrain.getState().inventory.hotbar.indexOf(GLOWCORE))
    await settle()
    expect(useShip.getState().seated).toBeNull()
    expect([cores(), kept()]).toEqual([1, 250_000])
    expect(r(false)).toBe(false)
  })

  it('with no Glowcore the plate is dead', async () => {
    await seated(EMBER, 'made', 0)
    await leave(250_000)
    expect(useFuelPlate.getState()).toMatchObject({ on: true, cores: 0, ready: false })
    expect(await refuel(clock)).toBe(false)
    expect(kept()).toBe(250_000)
  })
})

describe('the ship keeps its fuel', () => {
  it('through getting out, another ship and back', async () => {
    await seated()
    setThrottle(3); frames(20_000)
    const at = shipFuel.gauge
    exitShip(); await settle()
    expect(shipFuel.gauge).toBe(1)
    let inv = withShip(useTerrain.getState().inventory, SKIFF, 'made')
    useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(SKIFF.itemId) } })
    expect(enterShip(SKIFF)).toBe(true)
    setThrottle(3); frames(20_000)
    expect(shipFuel.gauge).toBe(1)
    exitShip()
    inv = useTerrain.getState().inventory
    useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(EMBER.itemId) } })
    expect(enterShip(EMBER)).toBe(true)
    expect(shipFuel.gauge).toBeCloseTo(at, 5)
  })

  it('a page closing mid flight notes what is not kept, and it comes off once', async () => {
    await seated()
    setThrottle(3); frames(5_000)
    const at = shipFuel.gauge
    expect(kept()).toBe(TANK)
    closingForTest()
    // The page is gone: nothing more is stored. The next one sits down again.
    const row = useTerrain.getState().inventory
    exitShip(); resetShipFuelForTest()
    load(row)
    await settle()
    expect(enterShip(EMBER)).toBe(true)
    await settle(); frame()
    expect(shipFuel.gauge).toBeCloseTo(at, 5)
    exitShip()
    expect(enterShip(EMBER)).toBe(true)
    await settle(); frame()
    expect(shipFuel.gauge).toBeCloseTo(at, 5)
  })

  it('another identity taking over leaves the burn with the one who flew', async () => {
    await seated()
    setThrottle(3); frames(5_000)
    const at = shipFuel.gauge
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: 'f'.repeat(64) } })
    expect(useShip.getState().seated).toBeNull()
    await settle()
    expect(kept() / TANK).toBeCloseTo(at, 5)
    expect(fuelLeft(inventoryRecordFor('f'.repeat(64)), 'ember')).toBe(TANK)
  })

  /** One built, as the record keeps it (lib/ships/count.ts). */
  const built = (kind: string, build: string): void => { void applyInventory(ME, () => ({ add: {}, spend: {}, compiler: false, tools: [builtName(kind, build)] })) }
  it('a second one built is another tank under a full gauge, and its prize taken twice is one', async () => {
    await seated()
    built('ember', 'first'); built('ember', 'second'); built('ember', 'second')
    await settle(); frame()
    expect(kept()).toBe(2 * TANK)
    // A third, past two: the ship has two, and the third waits for room.
    built('ember', 'another'); await settle(); frame()
    expect([kept(), shipFuel.gauge, useFuelPlate.getState().ready]).toEqual([3 * TANK, 1, false])
    await leave(1.5 * TANK)
    expect([shipFuel.gauge, useFuelPlate.getState().ready]).toEqual([1, false])
  })
})

describe('a ship a preview granted', () => {
  it('has a tank and Glowcores of its own: your real ones are never touched', async () => {
    await seated(EMBER, 'granted')
    const real = [...store.values()].join()
    setThrottle(3); frames(40_000); await settle()
    const at = shipFuel.gauge
    expect(at).toBeLessThan(1)
    exitShip(); await settle()
    expect(enterShip(EMBER)).toBe(true); await settle(); frame()
    expect(shipFuel.gauge).toBeCloseTo(at, 5)
    expect(useFuelPlate.getState()).toMatchObject({ cores: TEST_CORES, ready: true })
    expect(await refuel(clock)).toBe(true)
    frame()
    expect(shipFuel.gauge).toBe(1)
    expect(useFuelPlate.getState().cores).toBe(TEST_CORES - 1)
    expect(cores()).toBe(2)
    expect([...store.values()].join()).toBe(real)
  })

  it('refuelled and flown with real Glowcores in the bag: the real count, what is kept and what is owed to the relay stay exactly as they were, after a reload too', async () => {
    await seated(EMBER, 'granted', 5)
    const { publishMany } = await import('../../lib/relay')
    const stored = (): string => [...store.entries()].map(([k, v]) => `${k}=${v}`).sort().join('|')
    const before = { cores: cores(), fuel: kept(), stored: stored(), owed: isDirty(ME), sent: vi.mocked(publishMany).mock.calls.length }
    expect(before.cores).toBe(5)
    // Fly it down, refuel, a fast double tap, fly on, refuel again, get out.
    setThrottle(3); holdBurn(true); frames(40_000); await settle()
    expect(shipFuel.gauge).toBeLessThan(1)
    expect(await refuel(clock)).toBe(true)
    frame()
    expect(useFuelPlate.getState().cores).toBe(TEST_CORES - 1)
    await Promise.all([refuel(clock), refuel(clock)])
    frames(REFUEL_REST_MS + 40_000); await settle()
    await refuel(clock)
    frame(); await settle()
    holdBurn(false); exitShip(); await settle()
    const after = (): typeof before => ({ cores: cores(), fuel: kept(), stored: stored(), owed: isDirty(ME), sent: vi.mocked(publishMany).mock.calls.length })
    expect(after()).toEqual(before)
    // The page reloaded: the same device, TERRAIN's row as it was kept.
    load(useTerrain.getState().inventory)
    await settle()
    expect(after()).toEqual(before)
  })
})

describe('a Sailfin that is really yours', () => {
  const fuelOf = (): number => fuelLeft(inventoryRecordFor(ME), SAILFIN.id)
  it('each tap takes exactly one of your Glowcores, a fast double tap one, a tap with no room none, and a reload changes nothing', async () => {
    await seated(SAILFIN, 'made', 4)
    // An empty tank, so there is room for two.
    await applyInventory(ME, (r) => ({ add: {}, spend: { [`fuel_${SAILFIN.id}`]: fuelLeft(r, SAILFIN.id) }, compiler: false }))
    frame()
    expect([cores(), fuelOf()]).toEqual([4, 0])
    // A fast double tap: one press.
    expect(await Promise.all([refuel(clock), refuel(clock)])).toEqual([true, false])
    frame()
    expect(await refuel(clock)).toBe(false)
    expect([cores(), fuelOf()]).toEqual([3, TANK])
    frames(REFUEL_REST_MS)
    expect(await refuel(clock)).toBe(true)
    expect([cores(), fuelOf()]).toEqual([2, 2 * TANK])
    // It holds two: a third finds no room, and costs nothing.
    frames(REFUEL_REST_MS)
    expect(await Promise.all([refuel(clock), refuel(clock)])).toEqual([false, false])
    expect([cores(), fuelOf()]).toEqual([2, 2 * TANK])
    exitShip(); await settle()
    // The page reloaded: the same device, TERRAIN's row as it was kept.
    load(useTerrain.getState().inventory)
    await settle()
    expect([cores(), fuelOf()]).toEqual([2, 2 * TANK])
  })
})
