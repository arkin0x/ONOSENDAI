/**
 * shipFlight.test.ts - flying a ship (store/useShip.ts, lib/ships/drive.ts,
 * store/walkFluid.ts): a ship is WALK with a throttle.
 *
 * - you sit only in a ship you own, in the chosen slot, in TERRAIN, walking, at your head;
 * - a throttle step holds its speed with nothing pressed, along the whole look; the afterburner is the top speed
 *   while held and gives the step back; S at a standstill is back thrust while held; X is all stop;
 * - A and D, Space and C thrust sideways and up and down while cruising, and a double C never switches gravity;
 * - gravity is held off in the seat and given back on getting out, with a switch made meanwhile kept;
 * - a grid line WALK cannot cross is met as a wall before the step: the throttle goes to zero, nothing is walked
 *   past it and put back, and the ship flies away from it again;
 * - every way out of the seat, and everything that only stops the ship;
 * - with no ship, WALK is exactly what it was;
 * - what it publishes at speed: one movement action every 10 s of cruising, never the fluid pause, with a phone's
 *   proof times and a slow remote signer (the measurement the brief asks for).
 */
import { provedFor } from '../fixtures/provedHop'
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
  // One identity every run, a test key used nowhere else: the spawn, and so the grid lines a cruise crosses, are
  // the same each time, so a count that fails fails again.
  m.set('onosendai:nsec', 'nsec1dxfhdhmay574x03m6my4j8scr37a9yvl37hf6pedsgrnga43xaesfpe5yr')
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

import { findLcaHeight } from 'cyberspace-core'
import { Vector3 } from 'three'
import { newShard, type ShardModel } from 'sno-core/shards'
import { withConstrain } from '../../lib/walkConstrain'
import { pressDown } from '../downGravity'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { useTerrain, shipInHand } from '../useTerrain'
import { useToast } from '../useToast'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { fluidState, resetFluid, tickFluid } from '../walkFluid'
import { tickFall } from '../useWalk'
import { fluidOn, useFluidWalk } from '../fluidSwitch'
import { addWalkInputCloser } from '../walkInput'
import { eventsAhead } from '../walkAhead'
import { walkFacing } from '../../lib/walkEye'
import { projectCantorMs, sidestepHashes, useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { ANCHOR_EVERY_MS } from '../../lib/walkAnchor'
import { FLUID_PAUSE_AT, FLUID_RUN_SPEED, FLUID_WALK_SPEED, len } from '../../lib/fluidWalk'
import { canonicalQuaternion, claimScreenAxes, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { SAILFIN, SKIFF } from '../../lib/ships/shipDef'
import { shipDrive } from '../../lib/ships/drive'
import { shipFlight } from '../../lib/ships/flight'
import { allStop, enterShip, exitShip, holdBurn, pushSide, setThrottle, shipOffline, shipPageAway, tickShip, toggleShip, useShip } from '../useShip'
import { resetDownPresses } from '../downGravity'
import { aloft, closeFollow, following, openFollow, steerNow, useFollowView } from '../followView'
import { wellHold } from '../wellHold'
import { letGo, openFreeView, openViewAt, pressView } from '../viewToggle'
import { recall } from '../padMode'
import { resetModes } from '../modeOrder'
import { shipParked } from '../useShip'
import { tapSlot } from '../../terrain/Hotbar'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems
const walkCrossesOriginal = useCyberspace.getState().walkCrosses
const atHeadOriginal = useCyberspace.getState().atHead
const identityOriginal = useCyberspace.getState().identity

type V3 = [number, number, number]
function rel(start: Position, p: Position = useCyberspace.getState().cursor): V3 {
  return [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]
}
function done(req: (typeof posted)[number]) {
  return { type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 }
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
const speed = (): number => len(fluidState().v)

let shiftHeld = false
const isShift = (code: string): boolean => code === 'ShiftLeft' || code === 'ShiftRight'
const key = (code: string) => ({ code, ctrlKey: false, shiftKey: shiftHeld || isShift(code), altKey: false, metaKey: false, preventDefault: () => {} })
function down(code: string): void { if (isShift(code)) shiftHeld = true; walkKeyDown(key(code)) }
function up(code: string): void { if (isShift(code)) shiftHeld = false; walkKeyUp(code, shiftHeld) }
function press(code: string): void { down(code); up(code) }

/**
 * Facing `deg` degrees right of -Z, `pitch` degrees up. Cyberspace is left-handed (lib/space.ts): right = up x forward,
 * so facing -Z the right is -X, and a turn right swings the nose toward -X. A ship that flies takes its attitude from
 * this facing (store/shipAttitude.ts), so a mirrored right would be read as the true one.
 */
function face(deg: number, pitch = 0): void {
  const r = (deg * Math.PI) / 180, p = (pitch * Math.PI) / 180
  walkFacing.forward = { x: -Math.sin(r) * Math.cos(p), y: Math.sin(p), z: -Math.cos(r) * Math.cos(p) }
  walkFacing.right = { x: -Math.cos(r), y: 0, z: Math.sin(r) }
  walkFacing.valid = true
}

let start: Position
let closeInput = false
addWalkInputCloser(() => closeInput)

/** TERRAIN open with the Skiff granted, in slot 1 (index 0), a block in slot 2. */
function terrain(): void {
  const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, SKIFF, 'granted')
  useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: 0 } })
}

function walk(gravity = false): void {
  useWalk.getState().setGravity(gravity)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
}

/** In WALK, in TERRAIN, seated in the Skiff. */
async function seated(gravity = false): Promise<void> {
  terrain()
  if (gravity) floor(start)
  walk(gravity)
  await wallsBuilt()
  expect(enterShip(SKIFF)).toBe(true)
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

describe('sitting down', () => {
  it('only in a ship you own, in the chosen slot, in TERRAIN, walking', async () => {
    terrain()
    // Not walking yet.
    expect(enterShip(SKIFF)).toBe(false)
    walk()
    await wallsBuilt()
    // Another slot chosen: no ship in hand.
    useTerrain.getState().selectSlot(1)
    expect(shipInHand()).toBeNull()
    expect(enterShip(SKIFF)).toBe(false)
    toggleShip()
    expect(useShip.getState().seated).toBeNull()
    // Its slot chosen: a tap sits you down, the next gets you out.
    useTerrain.getState().selectSlot(0)
    toggleShip()
    expect(useShip.getState().seated).toBe(SKIFF)
    expect(shipDrive.seated).toBe(true)
    expect(shipFlight).toMatchObject({ seated: true, kind: 'skiff', step: 0, top: SKIFF.burn })
    toggleShip()
    expect(useShip.getState().seated).toBeNull()
    expect(shipDrive.seated).toBe(false)
    expect(shipFlight.seated).toBe(false)
    // TERRAIN closed: no seat.
    useTerrain.setState({ active: false })
    expect(enterShip(SKIFF)).toBe(false)
  })

  it('a ship you do not own is not sat in, wherever its slot is', async () => {
    useTerrain.setState({ active: true, inventory: { ...emptyInventory(), hotbar: [SKIFF.itemId, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 } })
    walk()
    await wallsBuilt()
    expect(shipInHand()).toBeNull()
    expect(enterShip(SKIFF)).toBe(false)
  })

  it('flies with the Settings switch for fluid WALK off, and leaves the switch as it was', async () => {
    useFluidWalk.setState({ on: false, paused: false })
    await seated()
    expect(fluidOn()).toBe(true)
    press('KeyW')
    frames(1500)
    expect(speed()).toBeCloseTo(SKIFF.steps[1], 6)
    exitShip()
    expect(fluidOn()).toBe(false)
    expect(useFluidWalk.getState().on).toBe(false)
  })
})

describe('the throttle', () => {
  it('each step holds its speed with nothing pressed; W and S step it, and it stays inside its steps', async () => {
    await seated()
    frames(300)
    expect(speed()).toBe(0)
    expect(rel(start)).toEqual([0, 0, 0])
    for (let n = 1; n <= 3; n++) {
      press('KeyW')
      expect(useShip.getState().step).toBe(n)
      frames(1500)
      expect(speed()).toBeCloseTo(SKIFF.steps[n], 6)
      expect(shipFlight.speed).toBeCloseTo(SKIFF.steps[n], 3)
      expect(shipFlight.asked).toBe(SKIFF.steps[n])
    }
    press('KeyW')
    expect(useShip.getState().step).toBe(3)
    // Straight ahead and nowhere else: along -Z.
    const at = rel(start)
    expect(at[0]).toBe(0)
    expect(at[1]).toBe(0)
    expect(at[2]).toBeLessThan(-80)
    press('KeyS')
    expect(useShip.getState().step).toBe(2)
    frames(800)
    expect(speed()).toBeCloseTo(SKIFF.steps[2], 6)
    // A held key's repeats step nothing.
    walkKeyDown({ ...key('KeyS'), repeat: true })
    expect(useShip.getState().step).toBe(2)
  })

  it('stops from its top step in about half a second, within about 8 gibsons', async () => {
    await seated()
    setThrottle(3)
    frames(1500)
    const from = rel(start)[2]
    press('KeyX')
    expect(useShip.getState().step).toBe(0)
    frames(SKIFF.steps[3] / SKIFF.decel * 1000 + 64)
    expect(speed()).toBe(0)
    expect(from - rel(start)[2]).toBeLessThanOrEqual(SKIFF.steps[3] ** 2 / (2 * SKIFF.decel) + 2)
  })

  it('the afterburner is the top speed while Shift is held, and letting go gives the step back', async () => {
    await seated()
    setThrottle(1)
    frames(1000)
    down('ShiftLeft')
    expect(useShip.getState()).toMatchObject({ burn: true, step: 1 })
    frames(2000)
    expect(speed()).toBeCloseTo(SKIFF.burn, 6)
    expect(shipFlight.burn).toBe(1)
    expect(shipFlight.asked).toBe(SKIFF.burn)
    up('ShiftLeft')
    expect(useShip.getState()).toMatchObject({ burn: false, step: 1 })
    frames(1500)
    expect(speed()).toBeCloseTo(SKIFF.steps[1], 6)
    expect(shipFlight.burn).toBe(0)
  })

  it('S at a standstill is back thrust while held, never a step', async () => {
    await seated()
    down('KeyS')
    expect(useShip.getState()).toMatchObject({ reverse: true, step: 0 })
    frames(1000)
    expect(rel(start)[2]).toBeGreaterThan(4)
    expect(speed()).toBeCloseTo(SKIFF.thrust, 6)
    up('KeyS')
    expect(useShip.getState().reverse).toBe(false)
    frames(600)
    expect(speed()).toBe(0)
  })

  it('follows the whole look: nose up climbs, and turning turns the cruise', async () => {
    await seated()
    face(0, 30)
    setThrottle(2)
    frames(3000)
    const at = rel(start)
    expect(at[1]).toBeGreaterThan(20)
    expect(at[2]).toBeLessThan(-40)
    expect(at[1] / -at[2]).toBeCloseTo(Math.tan(Math.PI / 6), 1)
    // Turned left a quarter: facing +X.
    face(-90)
    frames(2000)
    expect(rel(start)[0]).toBeGreaterThan(20)
    expect(fluidState().v.x).toBeCloseTo(SKIFF.steps[2], 3)
  })
})

describe('the thrusters', () => {
  it('A and D slide sideways and Space and C go up and down while the cruise goes on', async () => {
    await seated()
    setThrottle(1)
    frames(1200)
    down('KeyD')
    frames(1000)
    // Facing -Z, the ship's right is -X (left-handed).
    expect(fluidState().v.x).toBeCloseTo(-SKIFF.thrust, 3)
    expect(-fluidState().v.z).toBeCloseTo(SKIFF.steps[1], 3)
    expect(shipFlight.strafe).toBe(1)
    up('KeyD')
    down('Space')
    frames(1000)
    expect(fluidState().v.y).toBeCloseTo(SKIFF.thrust, 3)
    expect(shipFlight.lift).toBe(1)
    up('Space')
    down('KeyC')
    frames(1000)
    expect(fluidState().v.y).toBeCloseTo(-SKIFF.thrust, 3)
    up('KeyC')
    frames(600)
    expect(fluidState().v.y).toBeCloseTo(0, 6)
    expect(fluidState().v.x).toBeCloseTo(0, 6)
    expect(speed()).toBeCloseTo(SKIFF.steps[1], 6)
  })

  it('at a standstill they move the ship alone, at the thrusters\' speed: a hover you can place', async () => {
    await seated()
    down('KeyA')
    frames(800)
    expect(fluidState().v.x).toBeCloseTo(SKIFF.thrust, 3)
    expect(fluidState().v.z).toBeCloseTo(0, 6)
    up('KeyA')
    frames(400)
    expect(speed()).toBe(0)
  })

  it('the throttle\'s side push (a phone\'s thumb) slides as far as it is pushed', async () => {
    await seated()
    pushSide(0.5)
    frames(800)
    expect(fluidState().v.x).toBeCloseTo(-SKIFF.thrust / 2, 3)
    pushSide(0)
    frames(400)
    expect(speed()).toBe(0)
  })

  it('C tapped twice is two taps of the down thruster, never gravity\'s switch', async () => {
    await seated()
    press('KeyC')
    frame(16)
    press('KeyC')
    frames(200)
    expect(useWalk.getState().gravity).toBe(false)
    expect(useToast.getState().toast).toBeNull()
  })
})

describe('tools in the seat', () => {
  it('the drive says seated, which is what drops a press on the scene and hides the block marks (scene/TerrainLayer.tsx)', async () => {
    await seated()
    expect(shipDrive.seated).toBe(true)
    exitShip()
    expect(shipDrive.seated).toBe(false)
  })
})

describe('gravity', () => {
  it('is held off in the seat and given back on getting out', async () => {
    await seated(true)
    expect(useWalk.getState().gravity).toBe(false)
    setThrottle(1)
    face(0, 20)
    frames(1500)
    // It climbs, and nothing falls.
    expect(rel(start)[1]).toBeGreaterThan(2)
    allStop()
    frames(1500)
    const y = rel(start)[1]
    frames(1000)
    expect(rel(start)[1]).toBe(y)
    exitShip()
    expect(useWalk.getState().gravity).toBe(true)
  })

  it('sat in as the first thing pressed on a page opened standing still: getting out in the air falls', async () => {
    terrain()
    floor(start)
    useWalk.getState().setGravity(true)
    useWalk.getState().enter({ noFall: true })
    useCyberspace.setState({ screenAxes: AXES })
    frame(16)
    await wallsBuilt()
    expect(enterShip(SKIFF)).toBe(true)
    setThrottle(1)
    face(0, 20)
    frames(1500)
    allStop()
    frames(1500)
    const up = rel(start)[1]
    expect(up).toBeGreaterThan(2)
    exitShip()
    expect(useWalk.getState().gravity).toBe(true)
    frames(3000)
    expect(rel(start)[1]).toBeLessThan(up - 2)
  })

  it('a switch made in the seat is kept for getting out, and nothing falls meanwhile', async () => {
    floor(start)
    await seated(false)
    press('KeyZ')
    expect(useWalk.getState().gravity).toBe(false)
    expect(useToast.getState().toast).toMatchObject({ label: 'GRAVITY', meta: 'ON WHEN YOU GET OUT' })
    exitShip()
    expect(useWalk.getState().gravity).toBe(true)
    // And the other way: on at the seat, switched off in it, off on getting out.
    expect(enterShip(SKIFF)).toBe(true)
    press('KeyZ')
    exitShip()
    expect(useWalk.getState().gravity).toBe(false)
  })
})

describe('a grid line WALK cannot cross', () => {
  it('is met as a wall before the step: the throttle goes to zero, nothing is put back, and the ship flies away again', async () => {
    await seated()
    // Nothing past 40 gibsons ahead (-Z) can be crossed.
    const wall = start.z - 40n
    useCyberspace.setState({ walkCrosses: (_from, to) => to.z >= wall })
    setThrottle(3)
    let furthest = 0
    for (let t = 0; t < 4000; t += 16) { frame(16); furthest = Math.min(furthest, rel(start)[2]) }
    expect(rel(start)[2]).toBe(-40)
    // Never past it, so never put back.
    expect(furthest).toBe(-40)
    expect(useShip.getState()).toMatchObject({ seated: SKIFF, step: 0, burn: false })
    expect(speed()).toBe(0)
    expect(useToast.getState().toast?.label).toBe('SHIP STOPPED')
    expect(useCyberspace.getState().walking).toBe(true)
    // Pushed into it again: held, with no second toast for a throttle already at zero.
    useToast.setState({ toast: null })
    frames(500)
    expect(useToast.getState().toast).toBeNull()
    // Turned round, it flies away.
    face(180)
    setThrottle(1)
    frames(2000)
    expect(rel(start)[2]).toBeGreaterThan(-30)
  })

  it('asks the walk\'s own planner: a line within WALK\'s hop is crossed, one above every ceiling is not', () => {
    const cs = useCyberspace.getState()
    const a = { x: 5n, y: 5n, z: 5n }
    expect(cs.walkCrosses(a, { ...a, x: 6n })).toBe(true)
    // The tallest line there is, on one axis: no machine sidesteps it.
    const top = { x: (1n << 84n) - 1n, y: 5n, z: 5n }
    const over = { ...top, x: 1n << 84n }
    expect(findLcaHeight(top.x, over.x)).toBeGreaterThan(40)
    expect(cs.walkCrosses(top, over)).toBe(false)
  })
})

describe('the ways out', () => {
  it('another slot chosen, the slot emptied, or the ship no longer yours: out', async () => {
    await seated()
    setThrottle(2)
    useTerrain.getState().selectSlot(1)
    expect(useShip.getState().seated).toBeNull()
    expect(shipDrive.seated).toBe(false)
    expect(shipDrive.cruise).toBe(0)

    useTerrain.getState().selectSlot(0)
    expect(enterShip(SKIFF)).toBe(true)
    useTerrain.getState().emptySlot(0)
    expect(useShip.getState().seated).toBeNull()

    terrain()
    expect(enterShip(SKIFF)).toBe(true)
    const inv = useTerrain.getState().inventory
    useTerrain.setState({ inventory: { ...inv, ships: {} } })
    expect(useShip.getState().seated).toBeNull()
  })

  it('TERRAIN left: out', async () => {
    await seated()
    useTerrain.setState({ active: false })
    expect(useShip.getState().seated).toBeNull()
  })

  it('WALK ended: out', async () => {
    await seated()
    setThrottle(2)
    useWalk.getState().exit()
    expect(useShip.getState().seated).toBeNull()
    expect(shipDrive.seated).toBe(false)
  })

  it('a derez: out', async () => {
    await seated()
    setThrottle(2)
    await useCyberspace.getState().respawn()
    expect(useShip.getState().seated).toBeNull()
  })

  it('a first chain being born under you (a newcomer\'s spawn, signed with their first move) is not a derez: still seated', async () => {
    terrain()
    walk()
    await wallsBuilt()
    const { genesisId, events } = useCyberspace.getState()
    expect(events.length).toBeGreaterThan(0)
    // As a newcomer stands before their first move: no chain yet.
    useCyberspace.setState({ genesisId: '', events: [] })
    expect(enterShip(SKIFF)).toBe(true)
    setThrottle(1)
    useCyberspace.setState({ genesisId, events })
    expect(useShip.getState()).toMatchObject({ seated: SKIFF, step: 1 })
  })

  it('another identity: out', async () => {
    await seated()
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: 'f'.repeat(64) } })
    expect(useShip.getState().seated).toBeNull()
  })

  it('offline: out', async () => {
    await seated()
    setThrottle(2)
    shipOffline()
    expect(useShip.getState().seated).toBeNull()
  })

  it('a view that takes your head away: out', async () => {
    await seated()
    useCyberspace.setState({ atHead: () => false })
    expect(useShip.getState().seated).toBeNull()
  })

  it('the page hidden or the window out of focus: the throttle goes to zero, and the ship slows to rest, still seated', async () => {
    await seated()
    setThrottle(3)
    holdBurn(true)
    frames(1000)
    shipPageAway()
    expect(useShip.getState()).toMatchObject({ seated: SKIFF, step: 0, burn: false })
    frames(1500)
    expect(speed()).toBe(0)
  })

  it('a modal or the menu over WALK: the throttle goes to zero and stays there when it closes', async () => {
    await seated()
    setThrottle(2)
    frames(1000)
    closeInput = true
    frames(1200)
    expect(useShip.getState().step).toBe(0)
    expect(speed()).toBe(0)
    const at = rel(start)
    closeInput = false
    frames(800)
    expect(rel(start)).toEqual(at)
    // And nothing steps the throttle under it.
    closeInput = true
    press('KeyW')
    expect(useShip.getState().step).toBe(0)
  })

  it('the walk stopped (a step that did not land): the throttle goes to zero, still seated', async () => {
    await seated()
    setThrottle(2)
    frames(800)
    useWalk.getState().stop('A step did not land.')
    expect(useShip.getState()).toMatchObject({ seated: SKIFF, step: 0 })
    frames(800)
    expect(speed()).toBe(0)
  })

  it('getting out mid cruise leaves you on foot where you are, slowing as a walk does, with gravity as it was', async () => {
    await seated()
    setThrottle(3)
    frames(1500)
    exitShip()
    expect(shipFlight).toMatchObject({ seated: false, speed: 0, step: 0 })
    frames(3000)
    expect(speed()).toBe(0)
    const at = rel(start)
    frames(500)
    expect(rel(start)).toEqual(at)
    // On foot again: W walks.
    down('KeyW')
    frames(900)
    expect(speed()).toBeCloseTo(FLUID_WALK_SPEED, 6)
    up('KeyW')
  })

  it('the seat is never kept: nothing about it is written to the device', async () => {
    await seated()
    setThrottle(2)
    frames(500)
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
    expect(keys.filter((k) => /ship|seat|throttle/i.test(k))).toEqual([])
  })
})

describe('VIEW (owner, 2026-12-21)', () => {
  beforeEach(() => { resetModes(); useFollowView.setState({ on: false, outside: false }) })
  afterEach(() => { closeFollow(); useCyberspace.getState().clearFocus() })

  it('behind you: seated, at the controls, and the cruise is the same to the gibson as from the seat', async () => {
    const run = async (behind: boolean): Promise<V3> => {
      await seated()
      setThrottle(2)
      if (behind) expect(openFollow()).toBe(true)
      frames(3000)
      const at = rel(start)
      expect(useShip.getState()).toMatchObject({ seated: SKIFF, step: 2 })
      expect(speed()).toBeGreaterThan(1)
      exitShip()
      useWalk.getState().exit()
      return at
    }
    const inside = await run(false)
    await useCyberspace.getState().respawn()
    useCyberspace.getState().cancel()
    start = { ...useCyberspace.getState().position }
    resetFluid()
    expect(await run(true)).toEqual(inside)
  })

  it('the camera lets go of you: the throttle is zero and you stay seated; RECALL is the controls again, at zero', async () => {
    await seated(true)
    setThrottle(3)
    pressView()
    expect(following()).toBe(true)
    frames(500)
    expect(openFreeView()).toBe('view')
    expect(useShip.getState()).toMatchObject({ seated: SKIFF, step: 0 })
    expect(shipParked()).toBe(true)
    recall()
    expect(following()).toBe(true)
    expect(shipParked()).toBe(false)
    expect(useShip.getState()).toMatchObject({ seated: SKIFF, step: 0 })
    expect(useWalk.getState().gravity).toBe(false)
    expect(useWalk.getState().falling).toBe(false)
    setThrottle(1)
    frames(1500)
    expect(speed()).toBeGreaterThan(0.5)
    exitShip()
    expect(useWalk.getState().gravity).toBe(true)
  })

  it("the voice lives as long as the seat: VIEW, a drag, RECALL and GO, round after round, never let go and never started twice (owner's bug, 2026-12-22)", async () => {
    const { registerShipLook, shipLook } = await import('../../lib/ships/flight')
    const real = shipLook(SKIFF.id).sound
    const calls = { enter: 0, exit: 0, dispose: 0, parked: 0, flown: 0 }
    registerShipLook(SKIFF.id, { sound: { enter: () => { calls.enter++ }, exit: () => { calls.exit++ }, dispose: () => { calls.dispose++ }, update: (f) => { if (f.parked) calls.parked++; else calls.flown++ } } })
    try {
      await seated(true)
      expect(calls.enter).toBe(1)
      for (let round = 0; round < 3; round++) {
        setThrottle(2)
        frames(300)
        // VIEW behind you, no drag: still at the controls.
        if (!following()) pressView()
        expect(following()).toBe(true)
        frames(200)
        expect(shipParked()).toBe(false)
        // A drag: the free VIEW. Parked, still seated, and the voice is told so every frame.
        const before = calls.parked
        expect(openFreeView()).toBe('view')
        expect(shipParked()).toBe(true)
        frames(300)
        expect(calls.parked).toBeGreaterThan(before)
        // RECALL: the controls again.
        const flown = calls.flown
        recall()
        expect(shipParked()).toBe(false)
        frames(300)
        expect(calls.flown).toBeGreaterThan(flown)
        // GO: back in the seat's own view.
        if (following()) pressView()
        frames(200)
        expect(useShip.getState().seated).toBe(SKIFF)
        expect(shipParked()).toBe(false)
        expect(calls).toMatchObject({ enter: 1, exit: 0, dispose: 0 })
      }
      // Getting out while parked: out once, nothing else.
      if (!following()) pressView()
      frames(100)
      expect(openFreeView()).toBe('view')
      expect(shipParked()).toBe(true)
      exitShip()
      expect(calls).toMatchObject({ enter: 1, exit: 1, dispose: 0 })
    } finally { registerShipLook(SKIFF.id, { sound: real }) }
  })

  it('a place opened from the seat parks it; its slot from a free VIEW does nothing, another slot gets you out', async () => {
    await seated()
    setThrottle(2)
    const p = useCyberspace.getState().position
    openViewAt({ ...p, x: p.x + 900n }, useCyberspace.getState().plane, 'THERE')
    expect(useShip.getState()).toMatchObject({ seated: SKIFF, step: 0 })
    tapSlot(0, true)
    expect(useShip.getState().seated).toBe(SKIFF)
    tapSlot(1, true)
    expect(useShip.getState().seated).toBeNull()
  })

  it('off the ground beside a gravity well, a drag from behind the ship still parks it: a ship never lands', async () => {
    await seated()
    openFollow()
    wellHold.active = true
    try {
      expect(aloft()).toBe(false)
      expect(letGo()).toBe(true)
      expect(shipParked()).toBe(true)
    } finally { wellHold.active = false; closeFollow() }
  })
  it('from behind you its slot still gets you out', async () => {
    await seated()
    openFollow()
    tapSlot(0, true)
    expect(useShip.getState().seated).toBeNull()
    expect(following()).toBe(true)
  })

  it('parked, somebody watched, a ride or the view ended is out', async () => {
    await seated()
    openFreeView()
    expect(shipParked()).toBe(true)
    useCyberspace.getState().clearFocus()
    expect(useShip.getState().seated).toBeNull()
  })

  it('the throttle pushed sideways always fires the side thrusters, from the seat and from behind, and never turns the ship', async () => {
    await seated()
    pushSide(0.5)
    expect(shipDrive.side).toBeCloseTo(0.5)
    expect(steerNow()).toBe(0)
    // VIEW pressed with the thumb held: it goes on sliding, with no jump.
    openFollow()
    expect(shipDrive.side).toBeCloseTo(0.5)
    expect(steerNow()).toBe(0)
    pushSide(-1)
    expect(shipDrive.side).toBe(-1)
    expect(steerNow()).toBe(0)
    closeFollow()
    expect(shipDrive.side).toBe(-1)
    // Stopped, at throttle zero, it still slides.
    setThrottle(0)
    pushSide(0.25)
    expect(shipDrive.side).toBeCloseTo(0.25)
    pushSide(0)
    expect(shipDrive.side).toBe(0)
  })
})

describe('diving and climbing straight (owner, 2026-12-25)', () => {
  // "When I try to fly straight down or nearly straight down, my sail fin seems to want to lean to the left or the
  // right and I can't get it to just seem level."
  /** In the Sailfin, the look turned `deg` degrees right while pitched `pitch` degrees, over one frame: the turn the ship reads, radians a second. */
  async function turnRead(pitch: number, deg: number): Promise<number> {
    const inv = withShip({ ...emptyInventory(), hotbar: [0, 0, 0, 0, 0, 0, 0, 0, 0] }, SAILFIN, 'granted')
    useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: inv.hotbar.indexOf(SAILFIN.itemId) } })
    walk()
    await wallsBuilt()
    expect(enterShip(SAILFIN)).toBe(true)
    // The screen's axes as the scene claims them from the camera each frame (scene/Scene.tsx ScreenAxes): looking
    // steeply down, the screen's up is a level axis.
    const look = (d: number): void => {
      face(d, pitch)
      const r = new Vector3(walkFacing.right.x, walkFacing.right.y, walkFacing.right.z)
      const o = new Vector3(-walkFacing.forward.x, -walkFacing.forward.y, -walkFacing.forward.z)
      useCyberspace.setState({ screenAxes: claimScreenAxes(r, new Vector3().crossVectors(o, r), o, AXES) })
    }
    look(30)
    frame(16)
    look(30 + deg)
    frame(16)
    return shipFlight.yawRate
  }
  // A turn of the look about up, pitched this near straight, is a spin about the nose: nothing to lean into. Level, a
  // turn is read as ever, and the ship leans into it.
  const level = (deg: number): number => ((deg * Math.PI) / 180) / 0.016

  it('straight down, a turn of the look is no turn to lean into', async () => {
    for (const pitch of [-89.66, -89, -88]) {
      const r = await turnRead(pitch, 2)
      expect(Math.abs(r), `pitch ${pitch}`).toBeLessThan(level(2) * 0.05)
      exitShip()
    }
  })

  it('steeply down, a turn is read as a turn about the ship\'s own up, smoothly, whichever way it heads', async () => {
    for (const pitch of [-50, -70, -85]) {
      const want = level(2) * Math.cos((pitch * Math.PI) / 180)
      for (const from of [0, 40, 44, 46, 90, 135, 200]) {
        const inv = withShip({ ...emptyInventory(), hotbar: [0, 0, 0, 0, 0, 0, 0, 0, 0] }, SAILFIN, 'granted')
        useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: inv.hotbar.indexOf(SAILFIN.itemId) } })
        walk()
        await wallsBuilt()
        expect(enterShip(SAILFIN)).toBe(true)
        const look = (d: number): void => {
          face(d, pitch)
          const r = new Vector3(walkFacing.right.x, walkFacing.right.y, walkFacing.right.z)
          const o = new Vector3(-walkFacing.forward.x, -walkFacing.forward.y, -walkFacing.forward.z)
          useCyberspace.setState({ screenAxes: claimScreenAxes(r, new Vector3().crossVectors(o, r), o, AXES) })
        }
        look(from)
        frame(16)
        look(from + 2)
        frame(16)
        expect(shipFlight.yawRate, `pitch ${pitch} from ${from}`).toBeCloseTo(want, 1)
        // Read about the ship's own axes (store/shipAttitude.ts), a turn of the heading this steep is mostly yaw and part
        // roll; a frame's finite step leaves only a second-order touch of pitch (about 0.02 a second here).
        expect(Math.abs(shipFlight.pitchRate), `pitch ${pitch} from ${from}`).toBeLessThan(0.03)
        exitShip()
      }
    }
  })

  it('straight up, the same', async () => {
    const r = await turnRead(89.66, -2)
    expect(Math.abs(r)).toBeLessThan(level(2) * 0.05)
  })

  it('level, a turn is read whole, so the lean into it is as it was', async () => {
    expect(await turnRead(0, 2)).toBeCloseTo(level(2), 1)
    exitShip()
    expect(await turnRead(0, -2)).toBeCloseTo(-level(2), 1)
  })
})

describe('with no ship, WALK is what it was', () => {
  it('W walks and Shift runs at WALK\'s own speeds, S walks back, and nobody asks about grid lines', async () => {
    terrain()
    const asked = vi.fn(() => false)
    useCyberspace.setState({ walkCrosses: asked })
    walk()
    await wallsBuilt()
    down('KeyW')
    frames(900)
    expect(speed()).toBeCloseTo(FLUID_WALK_SPEED, 6)
    down('ShiftLeft')
    frames(900)
    expect(speed()).toBeCloseTo(FLUID_RUN_SPEED, 6)
    up('ShiftLeft')
    up('KeyW')
    frames(900)
    expect(speed()).toBe(0)
    expect(rel(start)[2]).toBeLessThan(-10)
    const z = rel(start)[2]
    down('KeyS')
    frames(600)
    up('KeyS')
    expect(rel(start)[2]).toBeGreaterThan(z)
    expect(asked).not.toHaveBeenCalled()
    expect(useShip.getState()).toMatchObject({ seated: null, step: 0, burn: false, reverse: false })
    expect(shipDrive.seated).toBe(false)
  })

  it('the same after a ship was flown and left, and the fluid switch still decides', async () => {
    await seated()
    setThrottle(3)
    frames(800)
    exitShip()
    frames(3000)
    down('KeyW')
    frames(900)
    expect(speed()).toBeCloseTo(FLUID_WALK_SPEED, 6)
    up('KeyW')
    frames(600)
    useFluidWalk.setState({ on: false, paused: false })
    expect(fluidOn()).toBe(false)
    const at = rel(start)
    down('KeyW')
    expect(rel(start)[2]).toBe(at[2] - 1)
    up('KeyW')
  })

  it('DOWN pressed twice still switches gravity on foot, and never in the seat', async () => {
    terrain()
    floor(start)
    walk(false)
    await wallsBuilt()
    expect(pressDown(clock)).toBe('step')
    expect(pressDown(clock + 100)).toBe('gravity')
    expect(useWalk.getState().gravity).toBe(true)
    useWalk.getState().setGravity(false)
    resetDownPresses()
    expect(enterShip(SKIFF)).toBe(true)
    expect(pressDown(clock)).toBe('step')
    expect(pressDown(clock + 100)).toBe('step')
    expect(useWalk.getState().gravity).toBe(false)
  })
})

describe('what a cruise publishes (measured)', () => {
  /** A phone's Cantor times by height (lib/__tests__/crossover.test.ts), and its SHA-256 rate. */
  const PHONE = { 14: 300, 15: 700, 16: 1600, 17: 3800 }
  const PHONE_SHA_PER_S = 500_000

  function proofMs(req: (typeof posted)[number]): { ms: number; h: number } {
    const hs = (['x', 'y', 'z'] as const).filter((a) => req.from[a] !== req.to[a]).map((a) => findLcaHeight(req.from[a], req.to[a]))
    const h = Math.max(0, ...hs)
    if (req.mode === 'sidestep') return { ms: (sidestepHashes(h) / PHONE_SHA_PER_S) * 1000, h }
    return { ms: hs.reduce((ms, x) => ms + projectCantorMs(PHONE, x), 0), h }
  }

  /**
   * Cruise `seconds` at `cruise` gibsons a second while `drive` steers, a phone proving each action one after another
   * and every action costing `overheadMs` more (the worker, the landing, and the signer: a bunker's round trip).
   */
  async function cruise(gibsonsPerS: number, seconds: number, overheadMs: number, drive: (ms: number) => void = () => {}) {
    useCalibration.setState({ cantorMsByHeight: PHONE })
    await seated()
    face(0)
    shipDrive.cruise = gibsonsPerS
    const askedAt: number[] = []
    const rows: Array<{ mode: string; span: number; h: number; ms: number }> = []
    let landed = 0, lastLand = clock, most = 0, paused = false
    const t0 = clock, real0 = Date.now()
    const step = async (): Promise<void> => {
      drive(clock - t0)
      // The store's own cruise is not stepped here: the drive is set directly, so any speed can be measured.
      shipDrive.cruise = gibsonsPerS
      frame(16)
      await Promise.resolve(); await Promise.resolve()
      while (askedAt.length < posted.length) {
        const r = posted[askedAt.length]
        const span = Math.max(...(['x', 'y', 'z'] as const).map((a) => Math.abs(Number(r.to[a] - r.from[a]))))
        rows.push({ mode: r.mode, span, ...proofMs(r) })
        askedAt.push(clock)
      }
      if (landed < posted.length && clock >= Math.max(askedAt[landed], lastLand) + overheadMs + rows[landed].ms) {
        await useCyberspace.getState().applyProofMessage(done(posted[landed]))
        landed++
        lastLand = clock
        await vi.waitFor(() => undefined)
      }
    }
    while (clock - t0 < seconds * 1000) {
      await step()
      most = Math.max(most, eventsAhead())
      paused = paused || useFluidWalk.getState().paused
    }
    const realMs = Date.now() - real0
    const went = rel(start)
    const made = landed + eventsAhead()
    // What the cruise made includes actions still waiting behind the signer when it ends: flying on until each has
    // been asked for shows what it is, a hop or a sidestep. Only the first `made` count; what is flown after is not.
    const t1 = clock
    while (rows.length < made && clock - t1 < 60_000) await step()
    expect(rows.length, 'every action made in the cruise was asked for').toBeGreaterThanOrEqual(made)
    return { most, paused, made, rows: rows.slice(0, made), went: Math.hypot(...went), realMs }
  }

  async function again(): Promise<void> {
    walkKeysReleased()
    exitShip()
    useWalk.getState().exit()
    posted.length = 0
    await useCyberspace.getState().respawn()
    useCyberspace.getState().cancel()
    start = { ...useCyberspace.getState().position }
    resetFluid()
  }

  it('an unbroken cruise anchors about every 10 s at every speed, and never comes near the fluid pause, with a phone\'s proofs and a slow remote signer', async () => {
    const lines: string[] = []
    const cases: Array<[string, number, number, (ms: number) => void]> = [
      ['step 3 straight, local signer (300 ms an action)', SKIFF.steps[3], 300, () => {}],
      ['step 3 oblique and climbing, local signer', SKIFF.steps[3], 300, () => face(33, 17)],
      ['step 3 weaving 40 degrees each way every 2 s, local signer', SKIFF.steps[3], 300, (ms) => face(Math.floor(ms / 2000) % 2 ? 40 : -40)],
      ['step 3 straight, slow remote signer (5 s an action)', SKIFF.steps[3], 5000, () => {}],
      ['afterburner straight, local signer', SKIFF.burn, 300, () => {}],
      ['afterburner oblique and climbing, slow remote signer (5 s an action)', SKIFF.burn, 5000, () => face(33, 17)],
      ['afterburner straight, very slow remote signer (9 s an action)', SKIFF.burn, 9000, () => {}],
    ]
    for (const [name, v, overhead, drive] of cases) {
      const seconds = 60
      const r = await cruise(v, seconds, overhead, drive)
      const hops = r.rows.filter((x) => x.mode === 'hop'), sides = r.rows.filter((x) => x.mode !== 'hop')
      const worst = r.rows.reduce((m, x) => Math.max(m, x.ms), 0)
      lines.push(`${name}: ${r.went.toFixed(0)} g in ${seconds} s, ${r.made} actions (${hops.length} hops asked, ${sides.length} sidesteps), most ahead ${r.most}, fluid pause ${r.paused ? 'TRIPPED' : 'never'}, longest hop ${Math.max(0, ...hops.map((x) => x.span))} g, tallest line h${Math.max(0, ...r.rows.map((x) => x.h))}, dearest proof ${worst.toFixed(0)} ms, ${(r.realMs / seconds).toFixed(1)} ms of test CPU per flown second`)
      // One action per ANCHOR_EVERY_MS, plus two for each line above h12 crossed (the close before it and the sidestep),
      // the sidesteps counted among every action made, those still behind the signer at the end included.
      const expected = Math.ceil((seconds * 1000) / ANCHOR_EVERY_MS)
      expect(r.made, name).toBeLessThanOrEqual(expected + 1 + 2 * sides.length + 2)
      expect(r.paused, name).toBe(false)
      expect(r.most, name).toBeLessThan(FLUID_PAUSE_AT - 6)
      if (!name.includes('weaving')) expect(r.went, name).toBeGreaterThan(v * (seconds - 2) * 0.97)
      await again()
    }
    console.log(`\nSHIP CRUISE, MEASURED (phone proof times ${JSON.stringify(PHONE)}, sidesteps at ${PHONE_SHA_PER_S} SHA-256 a second)\n` + lines.join('\n') + '\n')
  }, 240_000)
})
