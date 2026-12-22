/**
 * shipWells.test.ts - gravity wells on a ship in the app (store/shipWells.ts, store/walkFluid.ts), flown as WALK flies
 * it, with the view's part played by turning the facing by what the wells turned (scene/shipRoll.ts does it on screen).
 * The rule itself is lib/ships/__tests__/wells.test.ts.
 *
 * - the switch off, or no well near: every frame of a flight is exactly what it is without wells;
 * - on, a pass bends toward the well, tops the ship's own speed and eases back, and nothing jumps;
 * - never inside a core, never through a block, and a block that stops the ship stops the wells' part too;
 * - what a well lends costs no fuel; a ship nobody touches for 10 minutes stops, a held afterburner is a touch.
 */
import { Quaternion, Vector3 } from 'three'
import { wellField } from '../wellHold'
import { lentNow, setShipWellsForTest, shipTouched, takeShipTurn } from '../shipWells'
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
import { len } from '../../lib/fluidWalk'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { SKIFF } from '../../lib/ships/shipDef'
import { shipDrive } from '../../lib/ships/drive'
import { shipFlight } from '../../lib/ships/flight'
import { enterShip, exitShip, holdBurn, setThrottle, tickShip, useShip } from '../useShip'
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
async function cruising(step = 1): Promise<void> {
  await seated()
  setThrottle(step)
  for (let t = 0; t < 1500; t += 16) flown()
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
