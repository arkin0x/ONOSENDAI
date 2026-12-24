/**
 * shipWells.test.ts - gravity wells on a ship in the app (store/shipWells.ts, store/walkFluid.ts), flown as WALK flies
 * it, with the view's part played by turning the facing by what the wells turned (scene/shipRoll.ts does it on screen).
 * The rule itself is lib/ships/__tests__/wells.test.ts.
 *
 * - the switch off, or no well near: every frame of a flight is exactly what it is without wells;
 * - on, a pass bends toward the well, tops the ship's own speed and eases back, and nothing jumps;
 * - never inside a core, never through a block, and a block that stops the ship stops the wells' part too;
 * - a round solid with a well at its middle, 60, 120 and 200 across: flown past, touched and landed on, never through
 *   it, never stuck to it;
 * - what a well lends costs no fuel, and an empty tank still crawls out, steered by hand;
 * - what says you are pulled (the streaks, the chip) is on exactly while a well acts on the ship. Switched off, neither:
 *   that is shipWell.test.ts;
 * - no frame carries the ship further than the view takes for going there (scene/Scene.tsx WENT_CELLS);
 * - a ship nobody touches for 10 minutes stops, a held afterburner is a touch.
 */
import '../../test/steadySpawn'
import { Quaternion, Vector3 } from 'three'
import { wellField } from '../wellHold'
import { lentNow, setShipWellsForTest, shipTouched, takeShipTurn } from '../shipWells'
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
import { faceWalkToward, walkFacePending } from '../../lib/walkLook'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { len } from '../../lib/fluidWalk'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeysReleased } from '../../hooks/useKeyboard'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { SAILFIN, SKIFF, type ShipKind } from '../../lib/ships/shipDef'
import { shipDrive } from '../../lib/ships/drive'
import { shipFlight } from '../../lib/ships/flight'
import { enterShip, exitShip, gravityChoice, holdBurn, holdReverse, setThrottle, tickShip, useShip } from '../useShip'
import { EMPTY_CRAWL, TANK } from '../../lib/ships/fuel'
import { toLookState } from '../../lib/ships/looks'
import { makeShipFlightState, speedShare } from '../../lib/ships/look/shipFlightState'
import { kvUpdate } from '../../lib/kvStore'
import { resetShipFuelForTest, shipFuel } from '../shipFuel'
import { wellHold } from '../wellHold'
import { useWellPull } from '../wellPull'
import { publishMany } from '../../lib/relay'
import { roomBaseOf } from '../../lib/aurora/auroraEntry'
import { TRY_OWNER, setTryWells, tryWellsIn } from '../../lib/ships/wellsTry'
import { resetGravityWellsForTest, startGravityWells, takeRoom, useGravityWells } from '../useGravityWells'
import type { RoomBags } from '../useAuroras'
import { resetDownPresses } from '../downGravity'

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
const speed = (): number => len(fluidState().v)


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

/** TERRAIN open with the ship granted, in slot 1 (index 0), a block in slot 2. */
function terrain(kind: ShipKind): void {
  const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, kind, 'granted')
  useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: 0 } })
}

function walk(gravity = false): void {
  useWalk.getState().setGravity(gravity)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
}

/** In WALK, in TERRAIN, seated in the ship. */
async function seated(gravity = false, kind: ShipKind = SKIFF): Promise<void> {
  terrain(kind)
  if (gravity) floor(start)
  walk(gravity)
  await wallsBuilt()
  expect(enterShip(kind)).toBe(true)
}

/** The Sailfin's tank as it stands on this device, `left` of 1. */
async function tank(left: number): Promise<void> {
  resetShipFuelForTest()
  await kvUpdate(`onosendai:ship-fuel-test:${useCyberspace.getState().identity.pubkey}:sailfin`, () => JSON.stringify({ left: Math.round(left * TANK), cores: 0 }))
}

beforeEach(async () => {
  posted.length = 0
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
  for (const a of ['x', 'y', 'z'] as const) expect(Math.abs(Number(start[a] & 4095n) - 2048)).toBeLessThan(600)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  // A full tank for every test: what the one before burned is kept on the device.
  await tank(1)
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

// ---------------------------------------------------------------------------

const turnQ = new Quaternion()
const vecQ = new Vector3()
/** One frame as the scene draws it: the wells' turn goes into the facing. */
function flown(ms = 16): void {
  frame(ms)
  if (!takeShipTurn(turnQ)) return
  for (const k of ['forward', 'right'] as const) {
    const a = walkFacing[k]
    vecQ.set(a.x, a.y, a.z).applyQuaternion(turnQ)
    walkFacing[k] = { x: vecQ.x, y: vecQ.y, z: vecQ.z }
  }
}
const FACING = { x: 0, y: 0, z: -1 }
/** Wells of the room, standing already: each `at` gibsons from the start. */
function wells(...list: Array<{ at: V3; cores: number; strength?: number }>): void {
  const plane = useCyberspace.getState().plane as 0 | 1
  wellField.set(list.map((w, i) => ({ key: `w${i}`, at: { x: start.x + BigInt(w.at[0]), y: start.y + BigInt(w.at[1]), z: start.z + BigInt(w.at[2]) }, plane, cores: w.cores, strength: w.strength ?? 1, instant: true })), clock)
}
/** Where you are, gibsons from the start, the smooth part too. */
function at(): V3 {
  const f = fluidState(), r = rel(start, f.anchor ?? undefined)
  return [r[0] + f.frac.x, r[1] + f.frac.y, r[2] + f.frac.z]
}
const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
interface Pass { path: V3[]; speeds: number[]; near: number; top: number; low: number; jump: number; turned: number }
/** Fly `ms`, `each` a frame, recording. */
function fly(ms: number, well: V3, each = 16): Pass {
  const out: Pass = { path: [], speeds: [], near: Infinity, top: 0, low: Infinity, jump: 0, turned: 0 }
  let was = speed()
  for (let t = 0; t < ms; t += each) {
    flown(each)
    const p = at(), s = speed()
    out.path.push(p); out.speeds.push(s)
    out.near = Math.min(out.near, dist(p, well))
    out.top = Math.max(out.top, s); out.low = Math.min(out.low, s)
    out.jump = Math.max(out.jump, Math.abs(s - was))
    was = s
  }
  const f = walkFacing.forward
  out.turned = (Math.acos(Math.max(-1, Math.min(1, f.x * FACING.x + f.y * FACING.y + f.z * FACING.z))) * 180) / Math.PI
  return out
}
async function cruising(step = 1, kind: ShipKind = SKIFF, steer?: () => void): Promise<void> {
  await seated(false, kind)
  setThrottle(step)
  for (let t = 0; t < 1500; t += 16) { steer?.(); flown() }
}

afterEach(() => { setShipWellsForTest(false); wellField.set([], clock, true); wellField.set([], clock + 60_000, true) })

describe('switched off, or with no well near', () => {
  it('a flight past a well is the flight without one, to the bit, and one with the switch on and no well too', async () => {
    const paths: Pass[] = []
    const WELL: V3 = [5, 0, -80]
    for (const [on, well] of [[false, false], [false, true], [true, false]] as const) {
      exitShip()
      useWalk.getState().exit()
      await useCyberspace.getState().respawn()
      useCyberspace.getState().cancel()
      start = { ...useCyberspace.getState().position }
      resetFluid(); face(0)
      setShipWellsForTest(on)
      wells(...(well ? [{ at: WELL, cores: 1 }] : []))
      await seated()
      setThrottle(2)
      const a = fly(1500, WELL)
      face(12, 7)
      const b = fly(1500, WELL)
      paths.push({ ...b, path: [...a.path, ...b.path], speeds: [...a.speeds, ...b.speeds] })
    }
    expect(paths[1].path).toEqual(paths[0].path)
    expect(paths[1].speeds).toEqual(paths[0].speeds)
    expect(paths[2].path).toEqual(paths[0].path)
    expect(paths[2].speeds).toEqual(paths[0].speeds)
  })
})

describe('a pass', () => {
  for (const each of [16, 50, 200]) {
    it(`bends toward the well, throws you past the throttle's speed and eases back (${each} ms a frame)`, async () => {
      setShipWellsForTest(true)
      const WELL: V3 = [6, 0, -100]
      wells({ at: WELL, cores: 1 })
      await cruising(2)
      const p = fly(6000, WELL, each)
      expect(p.near).toBeGreaterThan(2.9)
      expect(p.near).toBeLessThan(9)
      expect(p.top).toBeGreaterThan(SKIFF.steps[2] + 8)
      expect(p.low).toBeGreaterThan(SKIFF.steps[2] - 1)
      // No faster gained or lost than the ship itself can.
      expect(p.jump).toBeLessThanOrEqual((Math.max(SKIFF.accel, SKIFF.decel) * each) / 1000 + 1e-6)
      // Turned toward it (it was on the right), and the nose with the way it goes.
      expect(p.turned).toBeGreaterThan(20)
      expect(walkFacing.forward.x).toBeGreaterThan(0.3)
      const v = fluidState().v, s = speed()
      expect((v.x * walkFacing.forward.x + v.y * walkFacing.forward.y + v.z * walkFacing.forward.z) / s).toBeGreaterThan(0.99)
      fly(12000, WELL, each)
      expect(speed()).toBeLessThan(SKIFF.steps[2] + 0.3)
    })
  }

  it('straight at the middle never goes into the core and never stops', async () => {
    setShipWellsForTest(true)
    const WELL: V3 = [0, 0, -100]
    wells({ at: WELL, cores: 4 })
    await cruising(3)
    const p = fly(8000, WELL)
    expect(p.near).toBeGreaterThan(5.9)
    expect(p.low).toBeGreaterThan(SKIFF.steps[3] * 0.8)
  })

  it('counts what is lent as asked for, so it never looks like braking, and burns nothing for it', async () => {
    setShipWellsForTest(true)
    const WELL: V3 = [6, 0, -100]
    wells({ at: WELL, cores: 1 })
    await cruising(2)
    let over = 0
    for (let t = 0; t < 5000; t += 16) {
      flown()
      over = Math.max(over, shipFlight.speed - shipFlight.asked)
      expect(shipDrive.asking).toBeLessThanOrEqual(SKIFF.steps[2] + 1e-9)
    }
    expect(over).toBeLessThan(2)
  })

  it('a wall that stops the ship takes the wells part with it', async () => {
    setShipWellsForTest(true)
    const WELL: V3 = [0, 0, -100]
    const plane = useCyberspace.getState().plane as WorldItem['plane']
    const shard = box([-200, -200, 0], [200, 200, 6])
    useShards.setState({ worldItems: () => [{ key: 'wall', type: 'shard', at: { x: start.x, y: start.y, z: start.z - 94n }, plane, height: 84, mine: false, shard }] })
    wells({ at: WELL, cores: 1 })
    await cruising(2)
    const p = fly(5000, WELL)
    expect(Math.min(...p.path.map((q) => q[2]))).toBeGreaterThan(-89)
    expect(lentNow()).toBeLessThan(3)
  })
})

/** Sit in the Sailfin with `left` tanks in it. */
async function fuelled(left: number): Promise<void> {
  await tank(left)
  await seated(false, SAILFIN)
}

describe('fuel', () => {
  it('a slingshot burns what the same seconds of cruising burn', async () => {
    const spent: number[] = []
    let top = 0
    for (const well of [false, true]) {
      exitShip()
      useWalk.getState().exit()
      await useCyberspace.getState().respawn()
      useCyberspace.getState().cancel()
      start = { ...useCyberspace.getState().position }
      resetFluid(); face(0)
      setShipWellsForTest(true)
      wells(...(well ? [{ at: [6, 0, -100] as V3, cores: 1 }] : []))
      await fuelled(1)
      setThrottle(3)
      const p = fly(9000, [6, 0, -100])
      if (well) top = p.top
      spent.push(1 - shipFuel.gauge)
    }
    expect(top).toBeGreaterThan(SAILFIN.steps[3] + 5)
    expect(spent[0]).toBeGreaterThan(0.003)
    expect(spent[1]).toBeCloseTo(spent[0], 5)
  })

  it('an empty Sailfin beside a core crawls out of the well, steered by hand', async () => {
    setShipWellsForTest(true)
    const WELL: V3 = [0, 0, -8]
    wells({ at: WELL, cores: 2, strength: 2 })
    await fuelled(0)
    expect(shipFuel.empty).toBe(true)
    setThrottle(3)
    let near = Infinity, t = 0
    for (; t < 40_000 && dist(at(), WELL) < 64; t += 16) {
      const p = at()
      turnTo([p[0] - WELL[0], p[1] - WELL[1], p[2] - WELL[2]], 60)
      flown()
      near = Math.min(near, dist(p, WELL))
      expect(shipDrive.asking).toBeLessThanOrEqual(EMPTY_CRAWL + 1e-9)
    }
    expect(dist(at(), WELL)).toBeGreaterThanOrEqual(64)
    expect(near).toBeGreaterThan(3.9)
  })
})

describe('what says you are pulled', () => {
  const said = (): [boolean, number, number] => [wellHold.ship, useWellPull.getState().wells.size, wellField.pulls[0]]
  it('is on while a well acts on the ship, and only then', async () => {
    setShipWellsForTest(true)
    const WELL: V3 = [14, 0, -20]
    wells({ at: WELL, cores: 1 })
    await seated(false, SAILFIN)
    for (let t = 0; t < 500; t += 16) flown()
    expect(said()).toEqual([false, 0, 0])
    setThrottle(1)
    for (let t = 0; t < 200; t += 16) flown()
    expect(said().slice(0, 2)).toEqual([true, 1])
    expect(wellField.pulls[0]).toBeGreaterThan(0.1)
    expect(useWellPull.getState().warned.size).toBe(1)
    // The walker's own hold is not taken for it.
    expect(wellHold.active).toBe(false)
    setThrottle(0)
    for (let t = 0; t < 200; t += 16) flown()
    expect(said()).toEqual([false, 0, 0])
    holdReverse(true)
    for (let t = 0; t < 200; t += 16) flown()
    expect(said()).toEqual([false, 0, 0])
    holdReverse(false)
    setThrottle(3)
    for (let t = 0; t < 200; t += 16) flown()
    expect(said()[0]).toBe(true)
    for (let t = 0; t < 20_000 && dist(at(), WELL) < 40; t += 16) { const p = at(); turnTo([p[0] - WELL[0], p[1] - WELL[1], p[2] - WELL[2]], 120); flown() }
    expect(dist(at(), WELL)).toBeGreaterThanOrEqual(40)
    expect(said().slice(0, 2)).toEqual([false, 0])
    // The warning lingers its moment, and is out.
    for (let t = 0; t < 1000; t += 16) flown()
    expect(useWellPull.getState().warned.size).toBe(0)
  })

  it('goes out as you get out of the seat', async () => {
    setShipWellsForTest(true)
    wells({ at: [14, 0, -20], cores: 1 })
    await seated(false, SAILFIN)
    setThrottle(1)
    for (let t = 0; t < 500; t += 16) flown()
    expect(said()[0]).toBe(true)
    exitShip()
    expect(said().slice(0, 2)).toEqual([false, 0])
  })
})

describe('the controls', () => {
  it('beside a core, at its strongest: every step, the afterburner and back thrust do at once what they do anywhere', async () => {
    setShipWellsForTest(true)
    const WELL: V3 = [0, 0, -14]
    wells({ at: WELL, cores: 8, strength: 2 })
    await seated(false, SAILFIN)
    for (const step of [1, 2, 3]) {
      setThrottle(step)
      for (let t = 0; t < 600; t += 16) flown()
      expect(shipDrive.cruise).toBe(SAILFIN.steps[step])
      expect(speed()).toBeGreaterThan(SAILFIN.steps[step] - 1)
    }
    holdBurn(true)
    for (let t = 0; t < 600; t += 16) flown()
    expect(speed()).toBeGreaterThan(SAILFIN.burn - 1)
    holdBurn(false)
    holdReverse(true)
    for (let t = 0; t < 1500; t += 16) flown()
    const v = fluidState().v, f = walkFacing.forward
    expect(v.x * f.x + v.y * f.y + v.z * f.z).toBeLessThan(-SAILFIN.thrust + 1)
    holdReverse(false)
    setThrottle(0)
    for (let t = 0; t < 1500; t += 16) flown()
    expect(speed()).toBeLessThan(0.01)
  })
})

describe('a slow frame at the most a well can lend', () => {
  for (const kind of [SAILFIN, SKIFF]) it(`${kind.id}: under 32 gibsons along every axis, at 4 frames a second on the afterburner`, async () => {
    setShipWellsForTest(true)
    const WELL: V3 = [40, 0, -260]
    wells({ at: WELL, cores: 16, strength: 2 })
    await seated(false, kind)
    holdBurn(true)
    let most = 0, was = at(), top = 0
    for (let t = 0; t < 9000; t += 250) {
      flown(250)
      const p = at()
      most = Math.max(most, Math.abs(p[0] - was[0]), Math.abs(p[1] - was[1]), Math.abs(p[2] - was[2]))
      was = p
      top = Math.max(top, speed())
    }
    expect(top).toBeGreaterThan(kind.burn * 1.3)
    expect(most).toBeLessThan(32)
  })
})

describe('the look and the sound past the top speed', () => {
  it('keep to their own top, and never read a slingshot as braking', async () => {
    setShipWellsForTest(true)
    const WELL: V3 = [6, 0, -100]
    wells({ at: WELL, cores: 1 })
    await seated(false, SAILFIN)
    setThrottle(3)
    const s = makeShipFlightState(SAILFIN.burn)
    let top = 0, brake = 0
    holdBurn(true)
    for (let t = 0; t < 5000; t += 16) {
      flown()
      toLookState(s, shipFlight, SAILFIN.steps)
      top = Math.max(top, s.speed); brake = Math.max(brake, s.brake ?? 0)
      expect(speedShare(s)).toBeLessThanOrEqual(1)
    }
    expect(top).toBeGreaterThan(SAILFIN.burn + 3)
    expect(brake).toBeLessThan(0.1)
  })
})

describe('getting out near a well', () => {
  for (const gravity of [false, true]) it(`at the core, ${gravity ? 'with gravity on: you come down onto it' : 'floating: you stay where you are'}, never inside`, async () => {
    setShipWellsForTest(true)
    const WELL: V3 = [0, 0, -60]
    wells({ at: WELL, cores: 4, strength: 2 })
    await seated()
    setThrottle(1)
    for (let t = 0; t < 12_000 && dist(at(), WELL) > 7; t += 16) flown()
    expect(dist(at(), WELL)).toBeLessThan(7.1)
    useWalk.getState().setGravity(gravity)
    exitShip()
    expect(lentNow()).toBe(0)
    for (let t = 0; t < 4000; t += 16) {
      frame()
      expect(dist(at(), WELL)).toBeGreaterThan(3.9)
      expect(dist(at(), WELL)).toBeLessThan(20)
    }
    expect(speed()).toBeLessThan(0.5)
  })
})

describe('two wells to try', () => {
  const base = (): Position => roomBaseOf(start)
  const room = (): RoomBags => ({ lookupId: 'a'.repeat(64), key: new Uint8Array(32), base: base(), bags: [], open: async () => [], alive: () => true, answered: true }) as unknown as RoomBags
  beforeEach(() => { localStorage.removeItem('onosendai:ship-wells-gravity'); setTryWells([]); startGravityWells(); takeRoom(room()) })
  afterEach(() => { faceWalkToward(null); setTryWells([]); resetGravityWellsForTest(); setShipWellsForTest(false) })
  it('stand ahead of the ship once you sit down, pulling and listed, with nothing signed or sent', async () => {
    const sign = vi.spyOn(useCyberspace.getState(), 'signEvent')
    vi.mocked(publishMany).mockClear()
    setShipWellsForTest(true, true)
    expect(tryWellsIn(base())).toHaveLength(0)
    await seated(false, SAILFIN)
    const [small, large] = tryWellsIn(base())
    // Facing -Z, and turned to them.
    expect(rel(start, small.at)[2]).toBeLessThan(-50)
    expect(rel(start, large.at)[2]).toBeLessThan(-300)
    expect(walkFacePending()).toBe(true)
    faceWalkToward(null)
    expect(useGravityWells.getState().owners).toEqual([{ owner: TRY_OWNER, wells: [small, large] }])
    expect(wellField.any()).toBe(true)
    expect(wellHold.ship).toBe(false)
    expect(sign).not.toHaveBeenCalled()
    expect(publishMany).not.toHaveBeenCalled()
    // Out and in again beside them: they stay where they are.
    exitShip()
    expect(enterShip(SAILFIN)).toBe(true)
    expect(tryWellsIn(base())[0]).toBe(small)
  })
  it('GRAVITY is on for getting out, once: switched off again, it stays off', async () => {
    setShipWellsForTest(true, true)
    await seated(false, SAILFIN)
    expect(gravityChoice()).toBe(true)
    expect(useWalk.getState().gravity).toBe(false)
    useWalk.getState().setGravity(false)
    exitShip()
    setTryWells([])
    expect(enterShip(SAILFIN)).toBe(true)
    expect(tryWellsIn(base())).toHaveLength(2)
    expect(gravityChoice()).toBe(false)
  })
  it('none, and GRAVITY untouched, where this page was not opened with the switch, or it is off', async () => {
    for (const on of [true, false]) {
      setShipWellsForTest(on, !on)
      await seated(false, SAILFIN)
      expect(tryWellsIn(base())).toHaveLength(0)
      expect(useGravityWells.getState().owners).toEqual([])
      expect(gravityChoice()).toBe(false)
      exitShip()
    }
  })
})

describe('left alone', () => {
  it('stops by itself after 10 minutes untouched, still seated; a touch starts the time again', async () => {
    setShipWellsForTest(true)
    await seated()
    setThrottle(1)
    const T = 600_000
    shipTouched(clock)
    clock += T - 1000; tickShip(clock)
    expect(useShip.getState().step).toBe(1)
    shipTouched(clock)
    clock += T - 1000; tickShip(clock)
    expect(useShip.getState().step).toBe(1)
    clock += 2000; tickShip(clock)
    expect(useShip.getState()).toMatchObject({ step: 0, seated: SKIFF })
    // Holding the afterburner is somebody.
    holdBurn(true)
    clock += T + 1000; tickShip(clock)
    expect(useShip.getState().burn).toBe(true)
  })

  it('never with the switch off', async () => {
    await seated()
    setThrottle(1)
    shipTouched(clock)
    clock += 700_000; tickShip(clock)
    expect(useShip.getState().step).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// A round solid with a well at its middle: a small moon.

/** A plain ball of radius `r` gibsons, cut from an icosahedron `cuts` times, stopping whoever meets it as a published one does. */
function ball(r: number, cuts: number): ShardModel {
  const t = (1 + Math.sqrt(5)) / 2
  const on = (p: V3): V3 => { const n = Math.hypot(...p); return [p[0] / n, p[1] / n, p[2] / n] }
  const vs = ([[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]] as V3[]).map(on)
  let fs: V3[] = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
  for (let c = 0; c < cuts; c++) {
    const mids = new Map<string, number>()
    const mid = (a: number, b: number): number => {
      const k = a < b ? `${a},${b}` : `${b},${a}`
      let i = mids.get(k)
      if (i === undefined) { i = vs.push(on([vs[a][0] + vs[b][0], vs[a][1] + vs[b][1], vs[a][2] + vs[b][2]])) - 1; mids.set(k, i) }
      return i
    }
    fs = fs.flatMap(([a, b, d]) => { const x = mid(a, b), y = mid(b, d), z = mid(d, a); return [[a, x, z], [b, y, x], [d, z, y], [x, y, z]] as V3[] })
  }
  return withConstrain({ ...newShard('Ball'), mode: 'solid', vertices: vs.map((v) => ({ p: [v[0] * r, v[1] * r, v[2] * r] as V3, c: [1, 1, 1] as V3 })), faces: fs }, 'opaque')
}
const upright = (): void => { const f = walkFacing.forward; const n = Math.hypot(f.x, f.z) || 1; walkFacing.right = { x: -f.z / n, y: 0, z: f.x / n } }
/** The nose turned toward `way`, `deg` degrees a second at most. */
function turnTo(way: V3, deg: number, ms = 16): void {
  const f = walkFacing.forward, n = Math.hypot(...way)
  const a = vecQ.set(f.x, f.y, f.z).normalize().clone(), b = new Vector3(way[0] / n, way[1] / n, way[2] / n)
  const angle = a.angleTo(b)
  if (angle < 1e-6) return
  const axis = a.clone().cross(b)
  if (axis.lengthSq() < 1e-9) axis.set(0, 1, 0)
  a.applyQuaternion(turnQ.setFromAxisAngle(axis.normalize(), Math.min(angle, (deg * Math.PI * ms) / 180_000)))
  walkFacing.forward = { x: a.x, y: a.y, z: a.z }
  upright()
}

describe('a round solid with a well at its middle', () => {
  for (const kind of [SAILFIN, SKIFF]) for (const [across, cores, cuts] of [[60, 4, 3], [120, 8, 2], [120, 16, 4], [200, 8, 4]] as const) {
    const R = across / 2
    const name = `${kind.id}, ${across} across, ${20 * 4 ** cuts} faces`
    /** How far a flat face lies under the round at most, and a little. */
    const SAG = (cuts === 2 ? 0.05 : 0.02) * R + 0.5
    const setUp = async (aim: number, step: number, steer?: () => void): Promise<V3> => {
      setShipWellsForTest(true)
      const C: V3 = [aim, 0, -(R + 70)]
      const plane = useCyberspace.getState().plane as WorldItem['plane']
      const shard = ball(R, cuts)
      const items: WorldItem[] = [{ key: 'ball', type: 'shard', at: { x: start.x + BigInt(aim), y: start.y, z: start.z + BigInt(C[2]) }, plane, height: 84, mine: true, shard }]
      useShards.setState({ worldItems: () => items })
      wells({ at: C, cores, strength: 2 })
      await cruising(step, kind, steer)
      return C
    }

    it(`${name}: flown past at the top step with a light hand on the course, never touched, never slowed, and lent speed`, async () => {
      const hand = (): void => turnTo([0, 0, -1], 25)
      const C = await setUp(R + 14, 3, hand)
      let near = Infinity, low = Infinity, top = 0
      for (let t = 0; t < 7000; t += 16) {
        hand()
        flown()
        near = Math.min(near, dist(at(), C)); low = Math.min(low, speed()); top = Math.max(top, speed())
      }
      expect(near).toBeGreaterThan(R + 5)
      expect(low).toBeGreaterThan(kind.steps[3] - 1)
      expect(top).toBeGreaterThan(kind.steps[3] + 5)
      expect(at()[2]).toBeLessThan(C[2] - R)
    }, 120_000)

    // How wide a pass the well draws down onto the ball is the wells' feel, and not held here: only that it stops you.
    it(`${name}: flown past with nobody steering, it may draw you down onto it, never through`, async () => {
      for (const miss of [14, 44]) {
        const C = await setUp(R + miss, 3)
        expect(fly(7000, C).near).toBeGreaterThan(R - SAG)
        wellField.set([], clock, true)
        wellField.set([], clock + 60_000, true)
        exitShip()
        useWalk.getState().exit()
        clearWalls()
        resetFluid()
        resetWalkClock()
        await useCyberspace.getState().respawn()
        useCyberspace.getState().cancel()
        start = { ...useCyberspace.getState().position }
        face(0)
      }
    }, 120_000)

    it(`${name}: brushed at the top step, it never goes through, and turned away it leaves`, async () => {
      const C = await setUp(R - 4, 3)
      let near = Infinity
      for (let t = 0; t < 6000; t += 16) { flown(); near = Math.min(near, dist(at(), C)) }
      expect(near).toBeGreaterThan(R - SAG)
      expect(near).toBeLessThan(R + 6)
      const from = at()
      for (let t = 0; t < 12_000 && dist(at(), C) < R + 40; t += 16) {
        const p = at()
        turnTo([p[0] - C[0], p[1] - C[1], p[2] - C[2]], 120)
        flown(); near = Math.min(near, dist(at(), C))
      }
      expect(near).toBeGreaterThan(R - SAG)
      expect(dist(at(), C), `from ${dist(from, C)}`).toBeGreaterThanOrEqual(R + 40)
    }, 120_000)

    it(`${name}: into it on the afterburner at 10 frames a second, never through`, async () => {
      const C = await setUp(Math.round(R * 0.4), 3)
      holdBurn(true)
      const p = fly(6000, C, 100)
      expect(p.near).toBeGreaterThan(R - SAG)
      holdBurn(false)
      setThrottle(0)
      fly(1500, C, 100)
      // Out with gravity off, as somebody who came in over nothing has it: you stay where you got out.
      exitShip()
      const out = at()
      for (let t = 0; t < 2000; t += 16) frame()
      expect(dist(at(), out)).toBeLessThan(1.5)
      expect(dist(at(), C)).toBeGreaterThan(R - SAG)
    }, 120_000)

    it(`${name}: landed on nose first, you get out onto it, stand, and fly off again`, async () => {
      const C = await setUp(0, 1)
      let near = Infinity
      for (let t = 0; t < 12_000; t += 16) {
        // Held at it by hand.
        const p = at()
        turnTo([C[0] - p[0], C[1] - p[1], C[2] - p[2]], 120)
        flown(); near = Math.min(near, dist(at(), C))
      }
      expect(near).toBeGreaterThan(R - SAG)
      expect(near).toBeLessThan(R + 3)
      setThrottle(0)
      for (let t = 0; t < 1500; t += 16) flown()
      expect(speed()).toBeLessThan(0.01)
      expect(lentNow()).toBeLessThan(0.01)
      const sat = at()
      for (let t = 0; t < 2000; t += 16) flown()
      expect(dist(at(), sat)).toBeLessThan(0.05)
      // Out, with gravity: the well holds you on the ball.
      useWalk.getState().setGravity(true)
      exitShip()
      for (let t = 0; t < 5000; t += 16) { frame(); near = Math.min(near, dist(at(), C)) }
      expect(near).toBeGreaterThan(R - SAG)
      expect(dist(at(), C)).toBeLessThan(R + 3)
      expect(speed()).toBeLessThan(0.05)
      // Back in, turned away, and off.
      expect(enterShip(kind)).toBe(true)
      setThrottle(1)
      for (let t = 0; t < 14_000 && dist(at(), C) < R + 40; t += 16) {
        const p = at()
        turnTo([p[0] - C[0], p[1] - C[1], p[2] - C[2]], 120)
        flown(); near = Math.min(near, dist(at(), C))
      }
      expect(near).toBeGreaterThan(R - SAG)
      expect(dist(at(), C)).toBeGreaterThanOrEqual(R + 40)
    }, 180_000)
  }
})
