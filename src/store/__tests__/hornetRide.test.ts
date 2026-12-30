/**
 * hornetRide.test.ts - riding the Cyber Hornet (lib/ships/ground/ride.ts, store/useShip.ts, store/walkFluid.ts) with the
 * real walk and real floors: a ground vehicle is WALK with a throttle and GRAVITY held on.
 *
 * - its seat holds gravity on, and gives it back off on getting out if it was off;
 * - it stays on the floor at its top speed, never lifting off, and forward is the look laid flat on the floor;
 * - ACCEL (Shift) climbs to the top while held and eases back to a stage once let go; A and D steer, less at speed;
 * - at 128 gibsons a second into a wall a quarter of a gibson thick it never passes through (it rides up it);
 * - ridden off the end of the floor over nothing, the walk's failsafe turns gravity off and takes you out of the seat;
 * - what a cruise at 128 gibsons a second publishes, measured with a phone's proof times and a slow remote signer (the
 *   brief's question: does the hop standard keep up?).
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

import { writeFileSync } from 'node:fs'
import { findLcaHeight } from 'cyberspace-core'
import { newShard, type ShardModel } from 'sno-core/shards'
import { withConstrain } from '../../lib/walkConstrain'
import { useCyberspace } from '../useCyberspace'
import { useWalk, tickFall } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { useTerrain } from '../useTerrain'
import { useToast } from '../useToast'
import { clearWalls, wallsBuilt } from '../walkWalls'
import { fluidState, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { eventsAhead } from '../walkAhead'
import { walkFacing } from '../../lib/walkEye'
import { takeWalkLookRad, clearWalkLook } from '../../lib/walkLook'
import { ignite } from '../../lib/ships/ignition'
import { projectCantorMs, sidestepHashes, useCalibration } from '../../lib/calibration'
import { resetWalkClock } from '../../lib/stallDt'
import { ANCHOR_EVERY_MS } from '../../lib/walkAnchor'
import { FLUID_PAUSE_AT, len } from '../../lib/fluidWalk'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { HORNET } from '../../lib/ships/shipDef'
import { shipDrive } from '../../lib/ships/drive'
import { shipFlight } from '../../lib/ships/flight'
import { enterShip, exitShip, setThrottle, tickShip, useShip } from '../useShip'
import { resetDownPresses } from '../downGravity'
import { GRAVITY_OFF_VOID } from '../useWalk'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems

type V3 = [number, number, number]
function rel(start: Position, p: Position = useCyberspace.getState().cursor): V3 {
  return [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]
}
function done(req: (typeof posted)[number]) {
  return { type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 }
}

/** A closed box from `lo` to `hi`, in gibsons from the shard's origin. */
function box(lo: V3, hi: V3, name = 'Floor'): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
    const t = [x, y, z].map((v) => Math.round(v * 120))
    const p = t.map((v) => Math.floor(v / 120)) as V3
    const r = t.map((v, n) => v - p[n] * 120) as V3
    vertices.push(r.some((v) => v !== 0) ? { p, t: r, c: [1, 1, 1] } : { p, c: [1, 1, 1] })
  }
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([a, b, c], [a, c, d])
  return withConstrain({ ...newShard(name), mode: 'solid', vertices, faces }, 'all')
}
/** The world holds these boxes, each `[lo, hi]` in gibsons from one under the start. */
function world(start: Position, ...boxes: Array<[V3, V3]>): void {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: WorldItem[] = boxes.map(([lo, hi], n) => ({ key: `b${n}`, type: 'shard', at: { x: start.x, y: start.y - 1n, z: start.z }, plane, height: 84, mine: false, shard: box(lo, hi, `B${n}`) }))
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
const gps = (): number => len(fluidState().v)

const isShift = (code: string): boolean => code === 'ShiftLeft' || code === 'ShiftRight'
let shiftHeld = false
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

function terrain(): void {
  const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, HORNET, 'granted')
  useTerrain.setState({ active: true, sheet: false, inventory: { ...inv, slot: 0 } })
}

/** In WALK and TERRAIN with GRAVITY as asked, on the world given, seated on the Hornet. */
async function riding(gravity: boolean, ...boxes: Array<[V3, V3]>): Promise<void> {
  terrain()
  world(start, ...boxes)
  useWalk.getState().setGravity(gravity)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
  await wallsBuilt()
  expect(enterShip(HORNET)).toBe(true)
  // Its start on getting on (lib/ships/ignition.ts) runs on the clock, not the frames here: done already.
  ignite(HORNET.ignition, performance.now() - 10_000)
  face(0)
}

/** A wide floor, its top one under the start (the walker stands on it). */
const FLOOR = (r = 400): [V3, V3] => [[-r, -1, -r], [r, 0, r]]

beforeEach(async () => {
  posted.length = 0
  shiftHeld = false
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

describe('the seat', () => {
  it('holds GRAVITY on, and gives it back off on getting out', async () => {
    await riding(false, FLOOR())
    expect(useWalk.getState().gravity).toBe(true)
    expect(shipDrive.ground).toBe(HORNET.ground)
    exitShip()
    expect(useWalk.getState().gravity).toBe(false)
  })

  it('at its top speed it stays on the floor, forward along the look laid flat: looking up never lifts it', async () => {
    await riding(true, FLOOR(2000))
    setThrottle(HORNET.steps.length - 1)
    face(0, 30)
    frames(5000)
    const at = rel(start)
    expect(at[1]).toBe(0)
    expect(-at[2]).toBeGreaterThan(400)
    expect(Math.abs(at[0])).toBeLessThanOrEqual(1)
    expect(gps()).toBeGreaterThan(120 * 0.99)
    expect(useShip.getState().seated).toBe(HORNET)
  })
})

describe('ACCEL and steering', () => {
  it('Shift held climbs faster and faster to the top; let go it eases back to the stage under it, and the throttle sits there', async () => {
    await riding(true, FLOOR(2000))
    setThrottle(1)
    frames(1500)
    expect(shipFlight.speed).toBeCloseTo(32, 0)
    down('ShiftLeft')
    frames(500)
    const early = shipFlight.speed
    frames(1000)
    const later = shipFlight.speed
    // Faster and faster: the second second gains more than the first half second did twice over.
    expect(later - early).toBeGreaterThan(2 * (early - 32))
    frames(3000)
    expect(shipFlight.speed).toBeCloseTo(128, 0)
    up('ShiftLeft')
    frames(3000)
    // At the top it stays at the top stage.
    expect(useShip.getState().step).toBe(4)
    // From part way up, let go: back to the stage under it.
    setThrottle(1)
    frames(2500)
    down('ShiftLeft')
    frames(1800)
    const reached = shipFlight.asked
    up('ShiftLeft')
    frames(4000)
    const stage = HORNET.steps.filter((s) => s <= reached).length - 1
    expect(stage).toBeGreaterThan(1)
    expect(useShip.getState().step).toBe(stage)
    expect(shipFlight.speed).toBeCloseTo(HORNET.steps[stage], 0)
  })

  it('A and D steer it: a turn asked of the view, less at speed', async () => {
    await riding(true, FLOOR(2000))
    down('KeyD')
    frames(500)
    const [still] = takeWalkLookRad(100)
    up('KeyD')
    expect(still).toBeGreaterThan(0)
    setThrottle(4)
    frames(3000)
    clearWalkLook()
    down('KeyA')
    frames(300)
    // Leaned into the turn: to the left, as the look turns left.
    const leaned = shipFlight.lean ?? 0
    frames(200)
    const [fast] = takeWalkLookRad(100)
    up('KeyA')
    expect(leaned).toBeLessThan(-0.05)
    expect(fast).toBeLessThan(0)
    // The vehicle table's cut at 128 (ride.ts steerShare: floor 0.65, half at 64) leaves about 0.72 of the turn.
    expect(Math.abs(fast)).toBeLessThan(still * 0.85)
  })

  it('C is ACCEL too, and Z does nothing in the seat', async () => {
    await riding(true, FLOOR(2000))
    down('KeyC')
    frames(800)
    expect(shipFlight.asked).toBeGreaterThan(0)
    up('KeyC')
    down('KeyZ'); up('KeyZ')
    expect(useWalk.getState().gravity).toBe(true)
    expect(useShip.getState().seated).toBe(HORNET)
  })
})

describe('never through, and the failsafe', () => {
  it('at 128 gibsons a second into a wall a quarter of a gibson thick, it stops at its face', async () => {
    // The floor, and 60 gibsons ahead (-z) a wall 0.25 thick, ten high, right across it.
    await riding(true, FLOOR(400), [[-400, 0, -60.25], [400, 10, -60]])
    setThrottle(4)
    // It rides up the wall (store/groundGrip.ts) and may go on over it, but it is never beyond it below its top.
    let furthest = 0, through = 0
    for (let t = 0; t < 4000; t += 16) {
      frame(16)
      const at = rel(start)
      furthest = Math.max(furthest, -at[2])
      if (-at[2] > 60 && at[1] < 10) through++
    }
    expect(through).toBe(0)
    expect(furthest).toBeGreaterThan(50)
  })

  it('over nothing at all it is not sat in: gravity stays off and says why', async () => {
    terrain()
    world(start, [[100, -1, 100], [110, 0, 110]])
    useWalk.getState().setGravity(false)
    useWalk.getState().enter()
    useCyberspace.setState({ screenAxes: AXES })
    frame(16)
    await wallsBuilt()
    expect(enterShip(HORNET)).toBe(false)
    expect(useShip.getState().seated).toBeNull()
    expect(useWalk.getState().gravity).toBe(false)
    expect(useToast.getState().toast).toMatchObject({ label: GRAVITY_OFF_VOID.label })
  })

  it('ridden off the end of the floor over nothing: gravity goes off and you are out of the seat', async () => {
    await riding(true, [[-20, -1, -20], [20, 0, 20]])
    setThrottle(2)
    for (let t = 0; t < 6000 && useShip.getState().seated; t += 16) { frame(16); await Promise.resolve() }
    expect(useShip.getState().seated).toBeNull()
    expect(useWalk.getState().gravity).toBe(false)
    expect(useToast.getState().toast).toMatchObject({ label: GRAVITY_OFF_VOID.label })
    expect(-rel(start)[2]).toBeGreaterThan(20)
  })
})

describe('what a cruise at 128 gibsons a second publishes (measured)', () => {
  const PHONE = { 14: 300, 15: 700, 16: 1600, 17: 3800 }
  const PHONE_SHA_PER_S = 500_000

  function proofMs(req: (typeof posted)[number]): { ms: number; h: number } {
    const hs = (['x', 'y', 'z'] as const).filter((a) => req.from[a] !== req.to[a]).map((a) => findLcaHeight(req.from[a], req.to[a]))
    const h = Math.max(0, ...hs)
    if (req.mode === 'sidestep') return { ms: (sidestepHashes(h) / PHONE_SHA_PER_S) * 1000, h }
    return { ms: hs.reduce((ms, x) => ms + projectCantorMs(PHONE, x), 0), h }
  }

  async function cruise(seconds: number, overheadMs: number, drive: (ms: number) => void) {
    useCalibration.setState({ cantorMsByHeight: PHONE })
    await riding(true, FLOOR(9000))
    setThrottle(4)
    const askedAt: number[] = []
    const rows: Array<{ mode: string; span: number; h: number; ms: number }> = []
    let landed = 0, lastLand = clock, most = 0, paused = false
    const t0 = clock
    const step = async (): Promise<void> => {
      drive(clock - t0)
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
    const went = rel(start)
    const made = landed + eventsAhead()
    const t1 = clock
    while (rows.length < made && clock - t1 < 60_000) await step()
    return { most, paused, made, rows: rows.slice(0, made), went: Math.hypot(...went), height: went[1] }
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

  it('anchors about every 10 s, never near the fluid pause, with a phone\'s proofs, a local and a slow remote signer', async () => {
    const lines: string[] = []
    const cases: Array<[string, number, (ms: number) => void]> = [
      ['128 g/s straight, local signer (300 ms an action)', 300, () => face(0)],
      ['128 g/s oblique, local signer', 300, () => face(33)],
      ['128 g/s weaving 40 degrees each way every 2 s, local signer', 300, (ms) => face(Math.floor(ms / 2000) % 2 ? 40 : -40)],
      ['128 g/s oblique, slow remote signer (5 s an action)', 5000, () => face(33)],
      ['128 g/s straight, very slow remote signer (9 s an action)', 9000, () => face(0)],
    ]
    for (const [name, overhead, drive] of cases) {
      const seconds = 50
      const r = await cruise(seconds, overhead, drive)
      const hops = r.rows.filter((x) => x.mode === 'hop'), sides = r.rows.filter((x) => x.mode !== 'hop')
      const worst = r.rows.reduce((m, x) => Math.max(m, x.ms), 0)
      lines.push(`${name}: ${r.went.toFixed(0)} g in ${seconds} s, ${r.made} actions (${hops.length} hops, ${sides.length} sidesteps), most ahead ${r.most}, fluid pause ${r.paused ? 'TRIPPED' : 'never'}, longest hop ${Math.max(0, ...hops.map((x) => x.span))} g, tallest line h${Math.max(0, ...r.rows.map((x) => x.h))}, dearest proof ${worst.toFixed(0)} ms`)
      const expected = Math.ceil((seconds * 1000) / ANCHOR_EVERY_MS)
      expect(r.made, name).toBeLessThanOrEqual(expected + 1 + 2 * sides.length + 2)
      expect(r.paused, name).toBe(false)
      expect(r.most, name).toBeLessThan(FLUID_PAUSE_AT - 6)
      expect(r.height, name).toBe(0)
      if (!name.includes('weaving')) expect(r.went, name).toBeGreaterThan(128 * (seconds - 3) * 0.97)
      await again()
    }
    const report = 'HORNET CRUISE AT 128 G/S, MEASURED (phone proof times ' + JSON.stringify(PHONE) + ')\n' + lines.join('\n') + '\n'
    console.log('\n' + report)
    // The figures for the build's report, where the run asks for them.
    if (process.env.HORNET_MEASURE_OUT) writeFileSync(process.env.HORNET_MEASURE_OUT, report)
  }, 400_000)
})
