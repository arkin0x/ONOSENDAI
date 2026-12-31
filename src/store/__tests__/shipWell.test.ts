/**
 * shipWell.test.ts - a seated ship beside a gravity well (store/walkFluid.ts wellFrame, store/wellPull.ts).
 *
 * Wells pull ships everywhere since 2.67.0 (store/shipWells.ts; that pull: shipWellsPull.test.ts). With it switched off
 * (a preview's `?shipwells=0`), as here, so a seat's own rules are seen alone:
 * - past a 32-core core a ship flies the very path it flies with no well in the room, frame for frame;
 * - seated, nothing says you are pulled (no hold, so no streaks; no well told to the chip, none warned of), even with
 *   the GRAVITY switch left on; the moment you are out and on foot, the well takes hold and the chip is told.
 *
 * Getting out inside a well's field (owner, 2026-12-25): gravity comes back by itself, though it was off when you sat
 * down, so the well has you. Outside every field it is given back as it was; and switched off in the seat, it stays off.
 */
import '../../test/steadySpawn'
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

const posted: Array<{ id: number; mode: string; from: { x: bigint; y: bigint; z: bigint }; to: { x: bigint; y: bigint; z: bigint } }> = []
vi.mock('../../lib/workers', () => ({
  postProof: vi.fn((req: (typeof posted)[number]) => { posted.push(req) }),
  cancelProof: vi.fn(),
  setProofHandler: vi.fn(),
}))
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
// A ship is granted only on a preview host: this is one.
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => true }))

import { newShard, type ShardModel } from 'sno-core/shards'
import { withConstrain } from '../../lib/walkConstrain'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { useTerrain } from '../useTerrain'
import { useToast } from '../useToast'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { fluidState, resetFluid, tickFluid } from '../walkFluid'
import { tickFall } from '../useWalk'
import { useFluidWalk } from '../fluidSwitch'
import { addWalkInputCloser } from '../walkInput'
import { walkFacing } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { SKIFF } from '../../lib/ships/shipDef'
import { allStop, enterShip, exitShip, holdBurn, setThrottle, shipGravityHolds, tickShip, useShip } from '../useShip'
import { resetDownPresses } from '../downGravity'
import { wellHold } from '../wellHold'
import { loadGravity } from '../walkGravity'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems
const walkCrossesOriginal = useCyberspace.getState().walkCrosses
const atHeadOriginal = useCyberspace.getState().atHead
const identityOriginal = useCyberspace.getState().identity

type V3 = [number, number, number]
function rel(start: Position, p: Position = useCyberspace.getState().cursor): V3 {
  return [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]
}

/** A closed box from `lo` to `hi`, in gibsons from the shard's origin (as walkFluid.test.ts builds them). */
function box(lo: V3, hi: V3): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) vertices.push({ p: [x, y, z], c: [1, 1, 1] })
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([a, b, c], [a, c, d])
  return withConstrain({ ...newShard('Floor'), mode: 'solid', vertices, faces }, 'all')
}
/** A wide floor under the start. */
function floor(start: Position): void {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const shard = box([-200, -1, -200], [200, 0, 200])
  const items: WorldItem[] = [{ key: 'floor', type: 'shard', at: { x: start.x, y: start.y - 1n, z: start.z }, plane, height: 84, mine: false, shard }]
  useShards.setState({ worldItems: () => items })
}

let clock = 1_000_000
function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
  tickShip(clock)
}
function frames(ms: number, each = 16): void {
  for (let t = 0; t < ms; t += each) frame(each)
}

let shiftHeld = false
const isShift = (code: string): boolean => code === 'ShiftLeft' || code === 'ShiftRight'
const key = (code: string) => ({ code, ctrlKey: false, shiftKey: shiftHeld || isShift(code), altKey: false, metaKey: false, preventDefault: () => {} })
function down(code: string): void { if (isShift(code)) shiftHeld = true; walkKeyDown(key(code)) }
function up(code: string): void { if (isShift(code)) shiftHeld = false; walkKeyUp(code, shiftHeld) }

/** Facing `deg` degrees right of -Z, `pitch` degrees up. */
function face(deg: number, pitch = 0): void {
  const r = (deg * Math.PI) / 180, p = (pitch * Math.PI) / 180
  walkFacing.forward = { x: Math.sin(r) * Math.cos(p), y: Math.sin(p), z: -Math.cos(r) * Math.cos(p) }
  walkFacing.right = { x: Math.cos(r), y: 0, z: Math.sin(r) }
  walkFacing.valid = true
}

let start: Position
let closeInput = false
addWalkInputCloser(() => closeInput)

function walk(gravity = false): void {
  useWalk.getState().setGravity(gravity)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
}

beforeEach(async () => {
  posted.length = 0
  shiftHeld = false
  closeInput = false
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased()
  exitShip()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: worldItemsOriginal })
  useWorkshop.setState({ open: false })
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useToast.setState({ toast: null })
  clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion(), walkCrosses: walkCrossesOriginal, atHead: atHeadOriginal, identity: identityOriginal })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid()
  resetWalkClock()
  resetDownPresses()
  face(0)
})

afterEach(() => {
  resetWalkClock()
  walkKeysReleased()
  exitShip()
  useWalk.getState().exit()
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useFluidWalk.setState({ on: false })
  walkFacing.valid = false
  resetFluid()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

import { sameRoom } from '../../lib/gravityWell/wellRules'
import { wellField, resetWellHold } from '../wellHold'
import { useWellPull } from '../wellPull'
import { HORNET, SAILFIN, type ShipKind } from '../../lib/ships/shipDef'

import { setShipWellsForTest } from '../shipWells'

beforeEach(() => { setShipWellsForTest(false) })
afterEach(() => { wellField.clear(); resetWellHold(); setShipWellsForTest(true) })

/** One well of `cores`, `o` gibsons from the start, in your plane, applied at once. */
function well(o: V3, cores: number): void {
  const at = { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }
  expect(sameRoom(at, start)).toBe(true)
  wellField.set([{ key: 'w', at, plane: useCyberspace.getState().plane as 0 | 1, cores, strength: 1 }], clock, true)
}

/** Where you are, gibsons from the start, with the part of a gibson. */
function where(): V3 {
  const r = rel(start), f = fluidState().frac
  return [r[0] + f.x, r[1] + f.y, r[2] + f.z]
}

/** In WALK, in TERRAIN, seated in `kind`. */
async function seatedIn(kind: ShipKind): Promise<void> {
  const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, kind, 'granted')
  useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: 0 } })
  walk(false)
  await wallsBuilt()
  expect(enterShip(kind)).toBe(true)
}

/** One flight: up to speed, past where the core is, a turn toward it, a climb, the afterburner, all stop. Every frame's place. */
function flight(): V3[] {
  const path: V3[] = []
  const fly = (ms: number): void => { for (let t = 0; t < ms; t += 16) { frame(16); path.push(where()) } }
  setThrottle(2)
  fly(1500)
  face(25, 10)
  fly(1500)
  down('Space')
  fly(600)
  up('Space')
  face(-40, -15)
  holdBurn(true)
  fly(1200)
  holdBurn(false)
  down('KeyD')
  fly(500)
  up('KeyD')
  allStop()
  fly(1500)
  return path
}

describe('a seated ship beside a gravity well, the pull on ships switched off', () => {
  for (const kind of [SKIFF, SAILFIN]) {
    it(`${kind.name} flies past a 32-core core exactly as with no well there, frame for frame`, async () => {
      await seatedIn(kind)
      const plain = flight()
      exitShip()
      useWalk.getState().exit()
      await useCyberspace.getState().respawn()
      useCyberspace.getState().cancel()
      resetFluid()
      resetWalkClock()
      face(0)
      await seatedIn(kind)
      // Its core (32 gibsons across the middle) beside the way, its field (1024) over the whole flight.
      well([40, 0, -30], 32)
      const beside = flight()
      expect(plain.length).toBeGreaterThan(400)
      expect(Math.hypot(...plain[plain.length - 1])).toBeGreaterThan(20)
      expect(beside).toEqual(plain)
      expect(wellHold.active).toBe(false)
    })
  }

  it('seated in its field nothing says you are pulled, with the GRAVITY switch on too; on foot again, it does at once', async () => {
    floor(start)
    await seatedIn(SAILFIN)
    well([0, 14, 0], 1)
    let said = 0
    const stop = useWellPull.subscribe((s) => { if (s.wells.size || s.warned.size) said++ })
    frames(1000)
    // The switch, pressed in the seat, is kept for getting out: the wells still hold nothing.
    useWalk.getState().setGravity(true)
    frames(1000)
    setThrottle(1)
    frames(500)
    allStop()
    frames(1000)
    expect(wellHold.active).toBe(false)
    expect(said).toBe(0)
    expect([...useWellPull.getState().wells]).toEqual([])
    // Even if gravity itself were on in the seat, the hold is not taken.
    useWalk.setState({ gravity: true })
    frames(300)
    expect(wellHold.active).toBe(false)
    expect(said).toBe(0)
    useWalk.setState({ gravity: false })
    stop()
    exitShip()
    expect(useWalk.getState().gravity).toBe(true)
    frames(1000)
    expect(wellHold.active).toBe(true)
    expect([...useWellPull.getState().wells]).toEqual(['w'])
    expect(useWellPull.getState().warned.size).toBe(1)
    // And back in the seat it is let go again.
    useTerrain.getState().selectSlot(0)
    expect(enterShip(SAILFIN)).toBe(true)
    frames(100)
    expect(wellHold.active).toBe(false)
    expect(useWellPull.getState().warned.size).toBe(0)
  })

  it('sitting down the moment the warning lights: it is out at once, with no linger', async () => {
    floor(start)
    const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, SAILFIN, 'granted')
    useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: 0 } })
    walk(true)
    await wallsBuilt()
    well([0, 14, 0], 1)
    for (let t = 0; t < 3000 && useWellPull.getState().warned.size === 0; t += 16) frame(16)
    expect(useWellPull.getState().warned.size).toBe(1)
    expect(enterShip(SAILFIN)).toBe(true)
    expect([useWellPull.getState().wells.size, useWellPull.getState().warned.size]).toEqual([0, 0])
    let said = 0
    const stop = useWellPull.subscribe((s) => { if (s.wells.size || s.warned.size) said++ })
    frames(1000)
    stop()
    expect(said).toBe(0)
    expect(wellHold.active).toBe(false)
  })
})

describe('getting out of a ship inside a gravity well\'s field: gravity comes back by itself', () => {
  /** Gravity comes back a moment after you are out, never in the same breath (store/useShip.ts gravityOwed). */
  const breath = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve() }

  it('off when you sat down, out in the field: gravity is on, kept, said once, and the well takes hold', async () => {
    floor(start)
    await seatedIn(SAILFIN)
    expect(useWalk.getState().gravity).toBe(false)
    well([0, 14, 0], 1)
    frames(500)
    useToast.setState({ toast: null })
    exitShip()
    await breath()
    expect(useWalk.getState().gravity).toBe(true)
    expect(loadGravity()).toBe(true)
    expect(useToast.getState().toast).toMatchObject({ label: 'GRAVITY', meta: 'ON' })
    frames(1000)
    expect(wellHold.active).toBe(true)
    expect([...useWellPull.getState().wells]).toEqual(['w'])
  })

  it('flown into a field from outside it: the same', async () => {
    floor(start)
    await seatedIn(SAILFIN)
    // A one-core well's field is 32 gibsons: out of reach at first.
    well([0, 14, -60], 1)
    frames(300)
    setThrottle(2)
    for (let t = 0; t < 20000 && rel(start)[2] > -55; t += 16) frame(16)
    allStop()
    frames(1500)
    expect(rel(start)[2]).toBeLessThan(-40)
    exitShip()
    await breath()
    expect(useWalk.getState().gravity).toBe(true)
    frames(1000)
    expect(wellHold.active).toBe(true)
  })

  it('out where no well reaches: gravity is given back as it was, off', async () => {
    floor(start)
    await seatedIn(SAILFIN)
    well([0, 14, -200], 1)
    frames(500)
    useToast.setState({ toast: null })
    exitShip()
    await breath()
    expect(useWalk.getState().gravity).toBe(false)
    expect(loadGravity()).toBe(false)
    expect(useToast.getState().toast).toBeNull()
    frames(500)
    expect(wellHold.active).toBe(false)
  })

  it('switched off in the seat: your own choice stands, in the field too', async () => {
    floor(start)
    await seatedIn(SAILFIN)
    well([0, 14, 0], 1)
    useWalk.getState().setGravity(true)
    useWalk.getState().setGravity(false)
    frames(300)
    exitShip()
    await breath()
    expect(useWalk.getState().gravity).toBe(false)
    frames(500)
    expect(wellHold.active).toBe(false)
  })

  it('on when you sat down: on again as ever, with nothing said', async () => {
    floor(start)
    const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, SAILFIN, 'granted')
    useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: 0 } })
    walk(true)
    await wallsBuilt()
    expect(enterShip(SAILFIN)).toBe(true)
    well([0, 14, 0], 1)
    frames(300)
    useToast.setState({ toast: null })
    exitShip()
    await breath()
    expect(useWalk.getState().gravity).toBe(true)
    expect(useToast.getState().toast).toBeNull()
  })

  it('the walk paused for the chain as you get out (wells hold nobody then): gravity comes back when the walk is fluid again', async () => {
    floor(start)
    await seatedIn(SAILFIN)
    well([0, 14, 0], 1)
    frames(500)
    useFluidWalk.setState({ paused: true, resumedAt: 0 })
    useToast.setState({ toast: null })
    exitShip()
    await breath()
    // Nothing could hold you yet, so nothing is switched and nothing is said.
    expect(useWalk.getState().gravity).toBe(false)
    expect(useToast.getState().toast).toBeNull()
    // The pause ends (you are nowhere near 21 events ahead here: the next frame ends it).
    frames(300)
    await breath()
    expect(useFluidWalk.getState().paused).toBe(false)
    expect(useWalk.getState().gravity).toBe(true)
    expect(loadGravity()).toBe(true)
    frames(1000)
    expect(wellHold.active).toBe(true)
  })

  it('paused as you get out, and then you walked out of the field, or switched gravity yourself: nothing comes back later', async () => {
    floor(start)
    await seatedIn(SAILFIN)
    well([0, 14, 0], 1)
    frames(300)
    useFluidWalk.setState({ paused: true, resumedAt: 0 })
    exitShip()
    await breath()
    // Your own switch, on and off again, before the pause ends.
    useWalk.getState().setGravity(true)
    useWalk.getState().setGravity(false)
    frames(500)
    expect(useFluidWalk.getState().paused).toBe(false)
    expect(useWalk.getState().gravity).toBe(false)
  })

  it('paused as you get out, and you left WALK before the pause ended: nothing comes back when you walk again', async () => {
    floor(start)
    await seatedIn(SAILFIN)
    well([0, 14, 0], 1)
    frames(300)
    useFluidWalk.setState({ paused: true, resumedAt: 0 })
    useToast.setState({ toast: null })
    exitShip()
    await breath()
    useWalk.getState().exit()
    useWalk.getState().enter()
    useCyberspace.setState({ screenAxes: AXES })
    // Walking again, still in the field, with the pause over.
    await breath()
    frames(500)
    await breath()
    expect(useFluidWalk.getState().paused).toBe(false)
    expect(useWalk.getState().gravity).toBe(false)
    expect(loadGravity()).toBe(false)
    expect(useToast.getState().toast).toBeNull()
  })

  it('paused as you get out, and another identity took over before the pause ended: nothing comes back for them', async () => {
    floor(start)
    await seatedIn(SAILFIN)
    well([0, 14, 0], 1)
    frames(300)
    useFluidWalk.setState({ paused: true, resumedAt: 0 })
    useToast.setState({ toast: null })
    exitShip()
    await breath()
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: 'c3'.repeat(32) } })
    await breath()
    frames(500)
    await breath()
    expect(useFluidWalk.getState().paused).toBe(false)
    expect(useWalk.getState().gravity).toBe(false)
    expect(useToast.getState().toast).toBeNull()
  })

  it('fluid WALK switched off by you (wells never hold you on foot then): gravity is given back as it was', async () => {
    floor(start)
    await seatedIn(SAILFIN)
    well([0, 14, 0], 1)
    frames(300)
    useFluidWalk.setState({ on: false, paused: false, resumedAt: 0 })
    exitShip()
    await breath()
    expect(useWalk.getState().gravity).toBe(false)
    frames(500)
    expect(useWalk.getState().gravity).toBe(false)
  })

  it('gravity held off by the tutorial before you sat down: getting out in a field leaves it held', async () => {
    floor(start)
    await seatedIn(SAILFIN)
    well([0, 14, 0], 1)
    frames(300)
    shipGravityHolds.held = () => true
    try {
      exitShip()
      await breath()
    await breath()
      expect(useWalk.getState().gravity).toBe(false)
      expect(loadGravity()).toBe(false)
    } finally { shipGravityHolds.held = null }
  })

  /** Seated in the Sailfin with the Skiff on the bar too; gives the Skiff's slot. */
  async function twoShips(): Promise<number> {
    const one = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, SAILFIN, 'granted')
    const inv = withShip(one, SKIFF, 'granted')
    const slot = inv.hotbar.indexOf(SAILFIN.itemId)
    useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot } })
    walk(false)
    await wallsBuilt()
    expect(enterShip(SAILFIN)).toBe(true)
    return inv.hotbar.indexOf(SKIFF.itemId)
  }
  const pick = (slot: number): void => useTerrain.setState({ inventory: { ...useTerrain.getState().inventory, slot } })

  it('from one ship straight into another inside a field: nothing comes back between the two seats, and it does when you get out', async () => {
    floor(start)
    const skiff = await twoShips()
    well([0, 14, 0], 1)
    frames(300)
    useToast.setState({ toast: null })
    pick(skiff)
    expect(enterShip(SKIFF)).toBe(true)
    expect(useWalk.getState().gravity).toBe(false)
    expect(loadGravity()).toBe(false)
    expect(useToast.getState().toast).toBeNull()
    frames(300)
    exitShip()
    await breath()
    expect(useWalk.getState().gravity).toBe(true)
  })

  it('switched off in the first seat, then straight into another ship: your choice still stands when you get out', async () => {
    floor(start)
    const skiff = await twoShips()
    well([0, 14, 0], 1)
    useWalk.getState().setGravity(true)
    useWalk.getState().setGravity(false)
    pick(skiff)
    expect(enterShip(SKIFF)).toBe(true)
    frames(300)
    exitShip()
    await breath()
    expect(useWalk.getState().gravity).toBe(false)
  })
})

describe('gravity on as you sit down beside a well: on foot again, you fall', () => {
  /** In WALK under gravity, in TERRAIN, `place` set up first, then seated in the Sailfin. */
  async function seatedUnderGravity(place: () => void): Promise<void> {
    const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, SAILFIN, 'granted')
    useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: 0 } })
    place()
    walk(true)
    await wallsBuilt()
    frames(1500)
    expect(enterShip(SAILFIN)).toBe(true)
    expect(useWalk.getState().gravity).toBe(false)
  }
  const breath = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve() }
  const moved = (a: V3, b: V3): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])

  it('held by the well when you sat, out in its field: gravity is on and the well has you again', async () => {
    await seatedUnderGravity(() => well([0, -12, 0], 2))
    setThrottle(1)
    frames(600)
    allStop()
    frames(1500)
    exitShip()
    await breath()
    expect(useWalk.getState().gravity).toBe(true)
    const p0 = where()
    frames(1500)
    expect(wellHold.active).toBe(true)
    expect(moved(p0, where())).toBeGreaterThan(1)
  })

  it('flown out of its field over a floor far below: gravity is on and you fall to it', async () => {
    await seatedUnderGravity(() => { well([0, -12, 0], 1); const plane = useCyberspace.getState().plane as WorldItem['plane']; const items: WorldItem[] = [{ key: 'floor', type: 'shard', at: { x: start.x, y: start.y - 120n, z: start.z }, plane, height: 84, mine: false, shard: box([-400, -1, -400], [400, 0, 400]) }]; useShards.setState({ worldItems: () => items }) })
    setThrottle(2)
    for (let t = 0; t < 30000 && rel(start)[2] > -80; t += 16) frame(16)
    allStop()
    frames(1500)
    exitShip()
    await breath()
    await wallsBuilt()
    expect(useWalk.getState().gravity).toBe(true)
    const p0 = where()
    frames(2000)
    expect(where()[1]).toBeLessThan(p0[1] - 5)
  })
})

describe('a ground vehicle in a gravity well (the Cyber Hornet, slice 2): wells do pull it', () => {
  it('the well holds it as it holds a walker, and it rides there at its own speed, still seated', async () => {
    floor(start)
    await seatedIn(HORNET)
    well([0, 24, 0], 8)
    frames(3000)
    expect(wellHold.active).toBe(true)
    // Round the core at its first stage: the way it rides, frame by frame, never more than 32 g/s goes, and well on its way.
    setThrottle(HORNET.steps.indexOf(32))
    frames(1000)
    let path = 0, was = where()
    for (let t = 0; t < 2000; t += 16) {
      frames(16)
      const now = where()
      path += Math.hypot(...now.map((v, i) => v - was[i]))
      was = now
    }
    expect(path).toBeGreaterThan(32 * 2 * 0.4)
    expect(path).toBeLessThan(32 * 2 * 1.2)
    expect(wellHold.active).toBe(true)
    expect(useShip.getState().seated?.id).toBe('hornet')
    expect(useWalk.getState().gravity).toBe(true)
  })

  it('with the ships\' pull switched on (as everywhere since 2.67.0): still held as a walker, never the ships\' pull, never slung past its speed', async () => {
    setShipWellsForTest(true)
    floor(start)
    await seatedIn(HORNET)
    well([0, 24, 0], 8)
    frames(3000)
    expect(wellHold.active).toBe(true)
    setThrottle(HORNET.steps.indexOf(32))
    frames(1000)
    let path = 0, was = where()
    for (let t = 0; t < 2000; t += 16) {
      frames(16)
      expect(wellHold.ship).toBe(false)
      const now = where()
      path += Math.hypot(...now.map((v, i) => v - was[i]))
      was = now
    }
    expect(path).toBeGreaterThan(32 * 2 * 0.4)
    expect(path).toBeLessThan(32 * 2 * 1.2)
    expect(wellHold.active).toBe(true)
    expect(useShip.getState().seated?.id).toBe('hornet')
  })
})
