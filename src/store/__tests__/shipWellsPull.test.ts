/**
 * shipWellsPull.test.ts - gravity wells pull a seated ship, everywhere since 2.67.0 (store/shipWells.ts, lib/ships/wells.ts),
 * flown as WALK flies it, the view's part played by turning the facing by what the wells turned (lib/walkLook.ts
 * walkTurnBy, which the scene's rig spends). Switched off (a preview's `?shipwells=0`), a ship is not pulled at all:
 * shipWell.test.ts, and the second case here.
 *
 * - no well in reach: a flight is the flight with the pull switched off, to the bit; switched off, a flight past a well
 *   is the flight without one;
 * - on: every ship (Skiff, Sailfin, Brawler) is pulled toward a placed well and slung past its throttle's speed, never
 *   below it, and is back at it within SLING_HOLD_S + SLING_EASE_S of the closest pass;
 * - a wild well does the same;
 * - parked with parking orbits switched off (lib/ships/orbitSwitch.ts, the kill switch), a well does nothing: no drift;
 *   with them on, as everywhere since 2.71.0, a well draws a parked ship down to its surface (ruling 6: shipOrbit.test.ts);
 * - what says you are pulled (the chip) is on while a well acts on the ship, and goes out with you;
 * - lent speed costs no fuel (it is never asked); a ship nobody touches for 10 minutes stops;
 * - (review of #1686, and onosendai/ships/WELLS-AND-SHIPS.md part 5) frames of 16, 50 and 200 ms; walls; a grid line
 *   this device cannot cross; a minute of circling signs no more moves than a minute of flying straight; an empty tank,
 *   and one that runs dry mid-sling, never read as braking while the sling eases back; parked mid-sling (a free VIEW,
 *   through the seat's own rules) lets it go; a parked ship is never moved, by a moving wild core either; the walk
 *   stopping being fluid lets it go.
 */
import '../../test/steadySpawn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setOrbitsSwitchForTest } from '../../lib/ships/orbitSwitch'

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

import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { newShard, type ShardModel } from 'sno-core/shards'
import { withConstrain } from '../../lib/walkConstrain'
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
import { walkKeysReleased } from '../../hooks/useKeyboard'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { BRAWLER, SAILFIN, SKIFF, type ShipKind } from '../../lib/ships/shipDef'
import { enterShip, exitShip, holdBurn, setThrottle, shipParked, tickShip, useShip } from '../useShip'
import { resetDownPresses } from '../downGravity'
import { wellHold } from '../wellHold'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems
const walkCrossesOriginal = useCyberspace.getState().walkCrosses
const atHeadOriginal = useCyberspace.getState().atHead
const identityOriginal = useCyberspace.getState().identity

type V3 = [number, number, number]
function rel(start: Position, p: Position = useCyberspace.getState().cursor): V3 {
  return [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]
}

let clock = 1_000_000
let world = 0
function frame(ms = 16): void {
  clock += ms
  world += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
  tickShip(clock)
}
function frames(ms: number, each = 16): void {
  for (let t = 0; t < ms; t += each) frame(each)
}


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
  // A full test tank each time: the empty-tank cases leave theirs dry.
  await tank(1)
  resetShipFuelForTest()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid()
  resetWalkClock()
  resetDownPresses()
  face(0)
})

afterEach(() => {
  setOrbitsSwitchForTest(true)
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
import { lentNow, setShipWellsForTest, shipTouched } from '../shipWells'
import { SLING_EASE_S, SLING_HOLD_S, SLING_SHARE, UNTOUCHED_STOP_S } from '../../lib/ships/wells'
import { EMPTY_CRAWL, TANK } from '../../lib/ships/fuel'
import { kvUpdate } from '../../lib/kvStore'
import { resetShipFuelForTest, shipFuel } from '../shipFuel'
import { following } from '../followView'
import { openFreeView, pressView } from '../viewToggle'
import { shipDrive } from '../../lib/ships/drive'
import { shipFlight } from '../../lib/ships/flight'
import { takeWalkTurn } from '../../lib/walkLook'
import { len } from '../../lib/fluidWalk'
import { setWildClockForTest } from '../wildClock'
import { setWildWellsSwitchForTest } from '../../lib/wildWells/switch'
import { T0_MS, type Orbit } from '../../lib/wildWells/wildWells'

beforeEach(() => { setWildWellsSwitchForTest(true); setWildClockForTest(() => world) })
afterEach(() => {
  setShipWellsForTest(true)
  wellField.clear()
  resetWellHold()
  setWildWellsSwitchForTest(null)
  setWildClockForTest(null)
})

/** A placed well of `cores`, `o` gibsons from the start, in your plane, standing already. */
function well(o: V3, cores: number): void {
  const at = { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }
  expect(sameRoom(at, start)).toBe(true)
  wellField.set([{ key: 'w', at, plane: useCyberspace.getState().plane as 0 | 1, cores, strength: 1 }], clock, true)
}

/** A wild well of `cores` whose centre is `o` gibsons from the start and barely moves (a lap of 4,000 at 0.01 a second). */
function wildWell(o: V3, cores: number): void {
  const a = 4000
  const P = (2 * Math.PI * a) / 0.01
  const orbit: Orbit = { a, b: a, P, Pp: 1e15, phase: 0, sense: 1, pair: false, C: [o[0] + 0.5 - a, o[1] + 0.5, o[2] + 0.5], U0: [1, 0, 0], V0: [0, 0, 1] }
  world = T0_MS + P * 1000 * 50
  wellField.setWild([{ key: 'wild:test:0', at: { ...start }, plane: useCyberspace.getState().plane as 0 | 1, cores, strength: 1, instant: true, move: { orbit, member: 0 } }], clock)
  wellField.tick(world)
}

/** Where you are, gibsons from the start, with the part of a gibson. */
function where(): V3 {
  const r = rel(start), f = fluidState().frac
  return [r[0] + f.x, r[1] + f.y, r[2] + f.z]
}
const speed = (): number => len(fluidState().v)

/** One frame as the scene draws it: the wells' turn goes into the facing (as scene/Scene.tsx turnAbout does). */
function flown(ms = 16): void {
  frame(ms)
  const t = takeWalkTurn()
  if (!t) return
  const [x, y, z] = t.axis, c = Math.cos(t.rad), s = Math.sin(t.rad)
  for (const k of ['forward', 'right'] as const) {
    const a = walkFacing[k]
    const d = (x * a.x + y * a.y + z * a.z) * (1 - c)
    walkFacing[k] = {
      x: a.x * c + (y * a.z - z * a.y) * s + x * d,
      y: a.y * c + (z * a.x - x * a.z) * s + y * d,
      z: a.z * c + (x * a.y - y * a.x) * s + z * d,
    }
  }
}

/** In WALK, in TERRAIN, seated in `kind`. */
async function seatedIn(kind: ShipKind): Promise<void> {
  const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, kind, 'granted')
  useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: 0 } })
  walk(false)
  await wallsBuilt()
  expect(enterShip(kind)).toBe(true)
}

interface Pass { path: V3[]; speeds: number[]; top: number; topAt: number; low: number; near: number; turned: number; fedAt: number }
/** Fly `ms`, recording, measuring against the well at `w`. */
function fly(ms: number, w: V3, each = 16): Pass {
  const out: Pass = { path: [], speeds: [], top: 0, topAt: 0, low: Infinity, near: Infinity, turned: 0, fedAt: -1 }
  for (let t = 0; t < ms; t += each) {
    const lent = lentNow()
    flown(each)
    if (lentNow() > lent + 1e-9) out.fedAt = t
    out.turned = Math.max(out.turned, (Math.acos(Math.max(-1, Math.min(1, -walkFacing.forward.z))) * 180) / Math.PI)
    const p = where(), s = speed()
    out.path.push(p); out.speeds.push(s)
    if (s > out.top) { out.top = s; out.topAt = t }
    out.low = Math.min(out.low, s)
    out.near = Math.min(out.near, Math.hypot(p[0] - w[0], p[1] - w[1], p[2] - w[2]))
  }
  return out
}

/** The throttle's top step, up to its speed. */
async function cruising(kind: ShipKind): Promise<number> {
  await seatedIn(kind)
  const step = kind.steps.length - 1
  setThrottle(step)
  frames(Math.ceil((kind.steps[step] / kind.accel) * 1000) + 300)
  // Inside a well's field it may already be a little over (lent), never under.
  expect(speed()).toBeGreaterThan(kind.steps[step] - 0.5)
  return kind.steps[step]
}

const WELL: V3 = [24, 0, -120]

describe('no well nearby: unchanged', () => {
  it('with no well in reach a Sailfin flies the very path it flies with the pull switched off, frame for frame', async () => {
    // A well far out of reach (8 cores reach 256): nothing to do with it.
    setShipWellsForTest(false)
    await cruising(SAILFIN)
    const off = fly(6000, WELL)
    exitShip()
    useWalk.getState().exit()
    await useCyberspace.getState().respawn()
    useCyberspace.getState().cancel()
    resetFluid()
    resetWalkClock()
    face(0)
    setShipWellsForTest(true)
    well([2000, 0, 0], 8)
    await cruising(SAILFIN)
    const on = fly(6000, WELL)
    expect(on.path).toEqual(off.path)
    expect(on.speeds).toEqual(off.speeds)
    expect(lentNow()).toBe(0)
    expect(wellHold.ship).toBe(false)
  })

  it('switched off (a preview\'s ?shipwells=0): a Sailfin flying past a well flies the very path it flies with none there, frame for frame', async () => {
    setShipWellsForTest(false)
    await cruising(SAILFIN)
    const plain = fly(6000, WELL)
    exitShip()
    useWalk.getState().exit()
    await useCyberspace.getState().respawn()
    useCyberspace.getState().cancel()
    resetFluid()
    resetWalkClock()
    face(0)
    setShipWellsForTest(false)
    well(WELL, 8)
    await cruising(SAILFIN)
    const beside = fly(6000, WELL)
    expect(beside.path).toEqual(plain.path)
    expect(beside.speeds).toEqual(plain.speeds)
    expect(lentNow()).toBe(0)
    expect(wellHold.ship).toBe(false)
  })
})

describe('on (as everywhere since 2.67.0)', () => {
  for (const kind of [SKIFF, SAILFIN, BRAWLER]) {
    it(`${kind.name}: pulled toward a placed well, slung past its throttle's speed, then back to it in time`, async () => {
      setShipWellsForTest(true)
      well(WELL, 8)
      const asked = await cruising(kind)
      const p = fly(8000, WELL)
      // Pulled: it bent toward the well (on its right), the nose with it, and came near it.
      // A straight course misses its middle by 24: it came nearer.
      expect(p.near).toBeLessThan(20)
      expect(p.turned).toBeGreaterThan(5)
      // Slung past the throttle's speed, never below it, never more than its share of the afterburner over it.
      expect(p.top).toBeGreaterThan(asked + 4)
      expect(p.top).toBeLessThanOrEqual(asked + SLING_SHARE * kind.burn + 1e-6)
      expect(p.low).toBeGreaterThan(asked - 0.5)
      // The pilot steers straight out, away from the well; back at its own speed within the hold and the ease of the
      // last time the well fed it, plus the brakes' own time.
      const [x, , z] = where()
      const ax = x - WELL[0], az = z - WELL[2], al = Math.hypot(ax, az)
      walkFacing.forward = { x: ax / al, y: 0, z: az / al }
      walkFacing.right = { x: -az / al, y: 0, z: ax / al }
      const out = fly(14000, WELL)
      expect(out.fedAt).toBeLessThan(4000)
      const back = Math.max(0, out.fedAt) + (SLING_HOLD_S + SLING_EASE_S) * 1000 + 600
      for (let i = Math.ceil(back / 16); i < out.speeds.length; i++) expect(out.speeds[i]).toBeLessThan(asked + 0.3)
      // What was lent was never asked for: no fuel for it.
      expect(shipDrive.asking).toBeLessThanOrEqual(asked + 1e-9)
    })
  }

  for (const kind of [SAILFIN, BRAWLER]) {
    it(`${kind.name}: straight at a well's middle skims round its core, never into it, never stopped`, async () => {
      setShipWellsForTest(true)
      const MIDDLE: V3 = [0, 0, -120]
      well(MIDDLE, 8)
      const asked = await cruising(kind)
      const p = fly(12000, MIDDLE)
      expect(p.near).toBeGreaterThan(8 + 2 - 0.2)
      expect(p.low).toBeGreaterThan(asked * 0.5)
    })
  }

  it('a wild well does the same', async () => {
    setShipWellsForTest(true)
    wildWell(WELL, 8)
    const asked = await cruising(SAILFIN)
    const p = fly(12000, WELL)
    expect(p.near).toBeLessThan(40)
    expect(p.top).toBeGreaterThan(asked + 4)
    expect(p.low).toBeGreaterThan(asked - 0.5)
  })

  it('counts what is lent as asked, so falling past a well never reads as braking', async () => {
    setShipWellsForTest(true)
    well(WELL, 8)
    await cruising(SAILFIN)
    let over = 0
    for (let t = 0; t < 8000; t += 16) {
      flown()
      over = Math.max(over, lentNow())
      expect(shipFlight.asked).toBeCloseTo(SAILFIN.steps[3] + lentNow(), 9)
    }
    expect(over).toBeGreaterThan(4)
  })

  it('parking orbits switched off: parked in a well\'s field (throttle at zero), nothing moves and nothing says you are pulled', async () => {
    setShipWellsForTest(true)
    setOrbitsSwitchForTest(false)
    well([10, 0, -20], 8)
    await seatedIn(SAILFIN)
    const at = where()
    frames(3000)
    expect(where()).toEqual(at)
    expect(wellHold.ship).toBe(false)
    expect(useWellPull.getState().wells.size).toBe(0)
  })

  it('the chip says you are pulled while a well acts on the ship, and stops when you get out', async () => {
    setShipWellsForTest(true)
    well(WELL, 8)
    await cruising(SAILFIN)
    flown()
    expect(wellHold.ship).toBe(true)
    expect(useWellPull.getState().wells.size).toBe(1)
    exitShip()
    expect(wellHold.ship).toBe(false)
    expect(lentNow()).toBe(0)
  })

  it('a ship nobody touches for 10 minutes stops by itself; a held afterburner is a touch', async () => {
    setShipWellsForTest(true)
    await cruising(SAILFIN)
    shipTouched(clock - UNTOUCHED_STOP_S * 1000 + 500)
    frames(300)
    expect(useShip.getState().step).toBe(3)
    frames(400)
    expect(useShip.getState().step).toBe(0)
    // The afterburner held: somebody is there, however long since anything else was touched.
    setThrottle(3)
    holdBurn(true)
    frames(200)
    shipTouched(clock - UNTOUCHED_STOP_S * 1000 - 60_000)
    frames(1000)
    expect(useShip.getState()).toMatchObject({ step: 3, burn: true })
    holdBurn(false)
    frames(100)
    expect(useShip.getState().step).toBe(3)
  })
})

// ---------------------------------------------------------------------------
// Review of #1686 and the design's build plan (onosendai/ships/WELLS-AND-SHIPS.md part 5).

/** A closed box from `lo` to `hi`, in gibsons from the shard's origin (as walkFluid.test.ts builds them). */
function box(lo: V3, hi: V3): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) vertices.push({ p: [x, y, z], c: [1, 1, 1] })
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([a, b, c], [a, c, d])
  return withConstrain({ ...newShard('Wall'), mode: 'solid', vertices, faces }, 'all')
}

/** The Sailfin's test tank, `left` of a whole one (store/shipFuel.ts testTank: this device's own, never synced). */
async function tank(left: number): Promise<void> {
  await kvUpdate(`onosendai:ship-fuel-test:${useCyberspace.getState().identity.pubkey}:sailfin`, () => JSON.stringify({ left: Math.round(left * TANK), cores: 0 }))
}

/** Frames until the sling is over (nothing lent) or `ms` pass; every frame's speed and what the cockpit reads as asked. */
function untilEased(ms: number): Array<{ speed: number; asked: number; lent: number }> {
  const out: Array<{ speed: number; asked: number; lent: number }> = []
  for (let t = 0; t < ms; t += 16) { flown(); out.push({ speed: speed(), asked: shipFlight.asked, lent: lentNow() }) }
  return out
}

describe('the build plan\'s cases', () => {
  for (const each of [16, 50, 200]) {
    it(`frames of ${each} ms: slung past the throttle's speed and back to it, the same way`, async () => {
      setShipWellsForTest(true)
      well(WELL, 8)
      const asked = await cruising(SAILFIN)
      const p = fly(8000, WELL, each)
      expect(p.top).toBeGreaterThan(asked + 4)
      expect(p.low).toBeGreaterThan(asked - 0.5)
      expect(p.near).toBeGreaterThan(8 + 2 - 0.2)
      const [x, , z] = where()
      const ax = x - WELL[0], az = z - WELL[2], al = Math.hypot(ax, az)
      walkFacing.forward = { x: ax / al, y: 0, z: az / al }
      walkFacing.right = { x: -az / al, y: 0, z: ax / al }
      const out = fly(14000, WELL, each)
      expect(out.fedAt).toBeLessThan(4000)
      expect(out.speeds[out.speeds.length - 1]).toBeLessThan(asked + 0.3)
    })
  }

  it('a wall in the way holds the ship as it always does, and takes what was lent with the speed it stops', async () => {
    setShipWellsForTest(true)
    // A wall across the way 40 ahead, the well beyond it.
    const plane = useCyberspace.getState().plane as WorldItem['plane']
    const shard = box([-60, -30, 0], [60, 30, 2])
    const items: WorldItem[] = [{ key: 'wall', type: 'shard', at: { x: start.x, y: start.y, z: start.z - 42n }, plane, height: 84, mine: false, shard }]
    useShards.setState({ worldItems: () => items })
    well([0, 0, -120], 8)
    await cruising(SAILFIN)
    const p = fly(6000, [0, 0, -120])
    // Never through it.
    expect(Math.min(...p.path.map((q) => q[2]))).toBeGreaterThan(-42)
    // Held at it: what was lent went with the speed the wall stopped.
    expect(speed()).toBeLessThan(SAILFIN.steps[3])
    expect(lentNow()).toBeLessThan(1)
  })

  it('a grid line this device cannot cross stops the ship before it, as ever, and nothing lent carries on', async () => {
    setShipWellsForTest(true)
    const line = start.z - 50n
    useCyberspace.setState({ walkCrosses: (from: Position, to: Position) => !(from.z > line && to.z <= line) })
    well([0, 0, -150], 8)
    await cruising(SAILFIN)
    const a = fly(6000, [0, 0, -150]), b = fly(2000, [0, 0, -150])
    expect(Math.min(...[...a.path, ...b.path].map((q) => q[2]))).toBeGreaterThan(-50)
    expect(useShip.getState().step).toBe(0)
    expect(lentNow()).toBe(0)
    expect(speed()).toBe(0)
  })

  it('a minute circling a large well hands off signs no more moves than a minute of flying straight, and is never faster than the most lent', async () => {
    setShipWellsForTest(true)
    const asked = await cruising(SAILFIN)
    const straight0 = posted.length, events0 = useCyberspace.getState().events.length
    fly(60_000, [0, 0, 0])
    const straight = posted.length - straight0, straightEvents = useCyberspace.getState().events.length - events0
    exitShip()
    useWalk.getState().exit()
    await useCyberspace.getState().respawn()
    useCyberspace.getState().cancel()
    start = { ...useCyberspace.getState().position }
    resetFluid(); resetWalkClock(); face(0)
    // 32 cores (reach 1024), its middle 87 to the right: a Sailfin at 22 goes round it.
    well([87, 0, 0], 32)
    await cruising(SAILFIN)
    const c0 = posted.length, e0 = useCyberspace.getState().events.length
    const p = fly(60_000, [87, 0, 0])
    expect(Math.max(...p.path.map((q) => Math.hypot(q[0] - 87, q[1], q[2])))).toBeLessThan(1024)
    expect(p.top).toBeLessThanOrEqual(asked + SLING_SHARE * SAILFIN.burn + 1e-6)
    expect(posted.length - c0).toBeLessThanOrEqual(straight + 2)
    expect(useCyberspace.getState().events.length - e0).toBeLessThanOrEqual(straightEvents + 2)
  })

  it('an empty tank: a crawl is slung too (gravity is free), eased back to the crawl without ever reading as braking', async () => {
    setShipWellsForTest(true)
    await tank(0)
    well([10, 0, -60], 8)
    await seatedIn(SAILFIN)
    setThrottle(3)
    frames(600)
    expect(shipFuel.empty).toBe(true)
    const run = untilEased(20_000)
    const top = Math.max(...run.map((r) => r.speed))
    expect(top).toBeGreaterThan(EMPTY_CRAWL + 4)
    // Never read as braking while anything is lent: what is asked keeps up with the speed.
    for (const r of run) if (r.lent > 0) expect(r.asked).toBeGreaterThan(r.speed - 0.5)
    expect(speed()).toBeLessThan(EMPTY_CRAWL + 0.3)
  })

  it('a tank that runs dry mid-sling: the ease back first, never fought by the empty tank\'s brake; then the crawl', async () => {
    setShipWellsForTest(true)
    await tank(1)
    well(WELL, 8)
    const asked = await cruising(SAILFIN)
    // Into the sling.
    let i = 0
    while (lentNow() < 10 && i++ < 500) flown()
    expect(lentNow()).toBeGreaterThan(10)
    await tank(0)
    frames(50)
    expect(shipFuel.empty).toBe(true)
    const run = untilEased(12_000)
    const sling = run.filter((r) => r.lent > 0)
    expect(sling.length).toBeGreaterThan(30)
    for (const r of sling) expect(r.asked).toBeGreaterThan(r.speed - 0.5)
    // While it lasts the throttle's own speed holds under it: never down toward the crawl.
    for (const r of sling) expect(r.speed).toBeGreaterThan(asked - 0.5)
    // Then the crawl, gently, as any dry tank.
    frames(8000)
    expect(speed()).toBeCloseTo(EMPTY_CRAWL, 3)
  })

  it('parked mid-sling (a free VIEW, through the seat\'s own rules): the throttle goes to zero and what was lent goes with it', async () => {
    setShipWellsForTest(true)
    well(WELL, 8)
    await cruising(SAILFIN)
    let i = 0
    while (lentNow() < 6 && i++ < 500) flown()
    expect(lentNow()).toBeGreaterThan(6)
    if (!following()) pressView()
    expect(openFreeView()).toBe('view')
    expect(shipParked()).toBe(true)
    expect(lentNow()).toBe(0)
    expect(wellHold.ship).toBe(false)
    frames(3000)
    expect(speed()).toBe(0)
    expect(lentNow()).toBe(0)
  })

  it('parking orbits switched off: a parked ship is never moved, a wild core going right through where it sits leaves it where it is', async () => {
    setShipWellsForTest(true)
    setOrbitsSwitchForTest(false)
    // A wild well of 8 cores whose middle passes 3 from the ship at 3 gibsons a second.
    const a = 4000
    const P = (2 * Math.PI * a) / 3
    const orbit: Orbit = { a, b: a, P, Pp: 1e15, phase: 0, sense: 1, pair: false, C: [3.5 - a, 0.5, -20 + 0.5], U0: [1, 0, 0], V0: [0, 0, 1] }
    world = T0_MS + P * 1000 * 50
    wellField.setWild([{ key: 'wild:test:0', at: { ...start }, plane: useCyberspace.getState().plane as 0 | 1, cores: 8, strength: 1, instant: true, move: { orbit, member: 0 } }], clock)
    wellField.tick(world)
    await seatedIn(SAILFIN)
    const at = where()
    frames(12_000)
    expect(where()).toEqual(at)
    expect(speed()).toBe(0)
  })

  it('the walk stopping being fluid while seated lets go of what was lent', async () => {
    setShipWellsForTest(true)
    well(WELL, 8)
    await cruising(SAILFIN)
    let i = 0
    while (lentNow() < 6 && i++ < 500) flown()
    expect(lentNow()).toBeGreaterThan(6)
    // Off the head with no store change telling the seat (as in a grid line crossing's moment, when the seat leaves
    // itself alone): only the walk sees it, and lets go.
    const cs = useCyberspace.getState()
    const head = cs.atHead
    cs.atHead = () => false
    try {
      frame()
      expect(lentNow()).toBe(0)
      expect(wellHold.ship).toBe(false)
    } finally { cs.atHead = head }
  })
})
