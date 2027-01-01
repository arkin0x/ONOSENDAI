/**
 * hornetSurfacesSame.test.ts - the Cyber Hornet off a gravity well rides exactly as it did before the well fix of
 * 2027-01-01 (store/groundWell.ts; owner: "if you fix this, don't break anything else with tracks or other shard surfaces
 * please"). Each ride below is recorded frame by frame (where it is, which way is down, its speed, the look's pitch and
 * turn, its lean and the chase camera's roll, the up the rider is drawn along) and compared number for number with the
 * same ride recorded on v2 before the fix (fixtures/hornetSurfacesGolden.json, written by HORNET_GOLDEN_WRITE=1 on that
 * code):
 * - a flat floor, cruising and then steered hard at the top speed (the lean);
 * - over a convex edge of a block four thick, round onto its side and on round upside down (every block is Mossweave to it);
 * - into a wall six high, ridden up it;
 * - placed shards of other shapes: a steep wedge, and a round shard lying across the way;
 * - the field's blocks: over the edge of rock two thick;
 * - THE GAUNTLET (lib/track/follow.ts), a whole lap through its corkscrew, loops and Brinks: where the bike is and its up.
 * Off a well groundWellUp is null all the way: the well's path never switches on.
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
  // A throwaway test key used nowhere else: the same spawn, and so the same grid lines crossed, every run.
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
vi.mock('../../lib/blueprint/devGrant', async (orig) => ({ ...(await orig<typeof import('../../lib/blueprint/devGrant')>()), previewHost: () => true }))

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { newShard, type ShardModel } from 'sno-core/shards'
import { withConstrain } from '../../lib/walkConstrain'
import { useCyberspace } from '../useCyberspace'
import { useWalk, tickFall, walkDown } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { useTerrain } from '../useTerrain'
import { useToast } from '../useToast'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { fluidState, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing } from '../../lib/walkEye'
import { clearWalkLook } from '../../lib/walkLook'
import { useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { len } from '../../lib/fluidWalk'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { HORNET } from '../../lib/ships/shipDef'
import { shipDrive } from '../../lib/ships/drive'
import { shipFlight } from '../../lib/ships/flight'
import { enterShip, exitShip, setThrottle, tickShip } from '../useShip'
import { resetDownPresses } from '../downGravity'
import { resetGroundGrip } from '../groundGrip'
import { roundBall } from '../fixtures/roundBall'
import { GAUNTLET, layCourse } from '../../lib/track/course'
import { freshRider, placeRider, stepRider, type RideInput } from '../../lib/track/follow'
import { CourseIndex } from '../../lib/track/surface'
import { groundWellUp } from '../groundWell'

const GOLDEN = new URL('../fixtures/hornetSurfacesGolden.json', import.meta.url)
const WRITE = process.env.HORNET_GOLDEN_WRITE === '1'
const golden: Record<string, number[]> = !WRITE && existsSync(GOLDEN) ? JSON.parse(readFileSync(GOLDEN, 'utf8')) : {}
const recorded: Record<string, number[]> = {}

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems
type V3 = [number, number, number]

let clock = 1_000_000
function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
  tickShip(clock)
}
const key = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })

function face(deg: number): void {
  const r = (deg * Math.PI) / 180
  walkFacing.forward = { x: Math.sin(r), y: 0, z: -Math.cos(r) }
  walkFacing.right = { x: Math.cos(r), y: 0, z: Math.sin(r) }
  walkFacing.valid = true
}

let start: Position

function prism(poly: Array<[number, number]>, x0: number, x1: number, name = 'Prism'): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const P: V3[] = []
  for (const x of [x0, x1]) for (const [y, z] of poly) P.push([x, y, z])
  for (const q of P) {
    const t = q.map((v) => Math.round(v * 120))
    const p = t.map((v) => Math.floor(v / 120)) as V3
    const r = t.map((v, n) => v - p[n] * 120) as V3
    vertices.push(r.some((v) => v !== 0) ? { p, t: r, c: [1, 1, 1] } : { p, c: [1, 1, 1] })
  }
  const n = poly.length
  const c: V3 = [0, 1, 2].map((i) => P.reduce((s, q) => s + q[i], 0) / P.length) as V3
  const faces: Array<[number, number, number]> = []
  const add = (a: number, b: number, d: number): void => {
    const u = [0, 1, 2].map((i) => P[b][i] - P[a][i]), v = [0, 1, 2].map((i) => P[d][i] - P[a][i])
    const nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const out = [0, 1, 2].reduce((s, i) => s + nrm[i] * (P[a][i] - c[i]), 0)
    faces.push(out >= 0 ? [a, b, d] : [a, d, b])
  }
  for (let i = 1; i < n - 1; i++) { add(0, i, i + 1); add(n, n + i, n + i + 1) }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; add(i, j, n + j); add(i, n + j, n + i) }
  return withConstrain({ ...newShard(name), mode: 'solid', vertices, faces }, 'all')
}

/** Shards at one under the start; `at` moves one (gibsons from there). */
async function ridingOn(...list: Array<ShardModel | [ShardModel, V3]>): Promise<void> {
  const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, HORNET, 'granted')
  useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: 0 } })
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: WorldItem[] = list.map((e, n) => {
    const [shard, off] = Array.isArray(e) ? e : [e, [0, 0, 0] as V3]
    return { key: `p${n}`, type: 'shard', at: { x: start.x + BigInt(off[0]), y: start.y - 1n + BigInt(off[1]), z: start.z + BigInt(off[2]) }, plane, height: 84, mine: false, shard }
  })
  useShards.setState({ worldItems: () => items })
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
  await wallsBuilt()
  expect(enterShip(HORNET)).toBe(true)
  face(0)
}

function cruise(speed: number): void {
  setThrottle(HORNET.steps.findIndex((s) => s >= speed))
  shipDrive.cap = speed
}
const DOWN: Record<string, number> = { 'x-1': 0, x1: 1, 'y-1': 2, y1: 3, 'z-1': 4, z1: 5 }

/** Ride `ms`, a record every 4th frame; `steer` presses D from then on. */
async function ride(name: string, speed: number, ms: number, steerAt = Infinity): Promise<void> {
  cruise(speed)
  const out: number[] = []
  let n = 0, steering = false
  for (let t = 0; t < ms; t += 16) {
    if (!steering && t >= steerAt) { walkKeyDown(key('KeyD')); steering = true }
    frame(16)
    await Promise.resolve()
    // Off a well the well's path never switches on.
    expect(groundWellUp(), `${name} at ${t} ms`).toBeNull()
    if (n++ % 4) continue
    const c = useCyberspace.getState().cursor, f = fluidState().frac, d = walkDown()
    out.push(Number(c.x - start.x) + f.x, Number(c.y - start.y) + f.y, Number(c.z - start.z) + f.z, DOWN[`${d.axis}${d.dir}`], len(fluidState().v),
      shipFlight.pitch ?? 0, shipFlight.yawRate ?? 0, shipFlight.lean ?? 0, shipFlight.camRoll ?? 0, walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z)
  }
  if (steering) walkKeyUp('KeyD', false)
  check(name, out)
}

function check(name: string, out: number[]): void {
  recorded[name] = out
  if (WRITE) return
  const was = golden[name]
  expect(was, `${name}: recorded on v2 before the fix`).toBeDefined()
  expect(out.length, name).toBe(was.length)
  let worst = 0, at = -1
  for (let i = 0; i < out.length; i++) { const e = Math.abs(out[i] - was[i]); if (e > worst) { worst = e; at = i } }
  expect(worst, `${name}: the most any number moved (index ${at})`).toBeLessThan(1e-9)
}


beforeEach(async () => {
  posted.length = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  walkKeysReleased()
  exitShip()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  useWalk.getState().setHardGravity(false)
  useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: worldItemsOriginal })
  useWorkshop.setState({ open: false })
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useToast.setState({ toast: null })
  clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  resetFluid()
  resetWalkClock()
  resetDownPresses()
  clearWalkLook()
  resetGroundGrip()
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

describe('off a well, every number as before the fix', () => {
  it('a flat floor: cruising, then steered hard at the top speed', async () => {
    await ridingOn(prism([[0, 40], [0, -2000], [-1, -2000], [-1, 40]], -400, 400, 'Floor'))
    await ride('floor', 128, 4000, 2000)
  })
  for (const speed of [40, 128]) it(`${speed} g/s over a convex edge of a block four thick, onto its side and on round upside down`, async () => {
    await ridingOn(prism([[0, 10], [0, -24], [-4, -24], [-4, 10]], -10, 10, 'Block'))
    await ride(`edge-${speed}`, speed, Math.max(2500, (60 / speed) * 1000))
  })
  it('40 g/s into a wall six high, ridden up it', async () => {
    await ridingOn(prism([[0, 20], [0, -400], [-1, -400], [-1, 20]], -20, 20, 'Floor'), prism([[0, -30], [6, -30], [6, -36], [0, -36]], -20, 20, 'Wall'))
    await ride('wall', 40, 2500)
  })
  it('40 g/s up a steep wedge of a placed shard and over its top', async () => {
    await ridingOn(prism([[0, 20], [0, -400], [-1, -400], [-1, 20]], -20, 20, 'Floor'), prism([[0, -20], [12, -26], [12, -34], [0, -34]], -20, 20, 'Wedge'))
    await ride('wedge', 40, 3000)
  })
  it('40 g/s over a round shard lying across the way', async () => {
    await ridingOn(prism([[0, 20], [0, -400], [-1, -400], [-1, 20]], -20, 20, 'Floor'), [roundBall(6), [0, 2, -30]])
    await ride('round', 40, 3000)
  })
  it('128 g/s over the edge of the field\'s rock two thick', async () => {
    await ridingOn(prism([[0.5, 10.5], [0.5, -23.5], [-1.5, -23.5], [-1.5, 10.5]], -10.5, 10.5, 'Rock2'))
    await ride('rock', 128, 1500)
  })
  it('THE GAUNTLET, a whole lap through the corkscrew and the loops', () => {
    const course = layCourse(GAUNTLET)
    const index = new CourseIndex(course.placed)
    const r = freshRider()
    placeRider(course, r, course.gate, 40)
    r.v = 128
    const input: RideInput = { target: 128, accel: 40, decel: 64, yawRate: 0, push: 0, laneOn: true, laneStrength: 1, jump: 0 }
    const out: number[] = []
    const ids = new Set<string>()
    for (let t = 0, n = 0; t < 85; t += 1 / 30, n++) {
      stepRider(course, index, r, 1 / 30, input, t)
      ids.add(course.placed[r.piece].def.id)
      if (n % 4 === 0) out.push(...r.at, ...r.up, r.v, r.mode === 'road' ? 1 : 0)
    }
    expect(ids.has('CORK')).toBe(true)
    check('gauntlet', out)
  })
})

describe('the record', () => {
  it('is written only when asked (HORNET_GOLDEN_WRITE=1, on the code before the fix)', () => {
    if (WRITE) writeFileSync(GOLDEN, JSON.stringify(recorded))
    expect(Object.keys(WRITE ? recorded : golden).length).toBeGreaterThanOrEqual(8)
  })
})
