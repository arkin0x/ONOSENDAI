/**
 * hornetWrap.test.ts - the Cyber Hornet over edges and up walls (store/groundGrip.ts), with the real walk and real walls,
 * the floors placed shards (the field's blocks are walls of the same kind: lib/terrain/walls.ts): owner, 2026-12-30,
 * "hitting an edge freezes the bike for a second, and then I just go flying" and "it will wrap around shards too right?".
 *
 * At 10, 40 and 128 gibsons a second:
 * - over a convex edge of a block four thick it goes round onto the side, then the underside, in one motion: no frame
 *   at a standstill, still seated, gravity on, never the failsafe;
 * - into a wall six high it rides up it, the speed carried on up;
 * - off the end of a plate one thick (thinner than wrapDepth) it does not wrap: it leaves as a jump along the way it
 *   was going;
 * - up a steep slanted face, and round a rounded shard, never at a standstill and never thrown while a face is in reach.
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
import { walkKeysReleased } from '../../hooks/useKeyboard'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { HORNET } from '../../lib/ships/shipDef'
import { shipDrive } from '../../lib/ships/drive'
import { enterShip, exitShip, setThrottle, tickShip, useShip } from '../useShip'
import { resetDownPresses } from '../downGravity'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems

type V3 = [number, number, number]
function rel(start: Position, p: Position = useCyberspace.getState().cursor): V3 {
  return [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]
}


let clock = 1_000_000
function frame(ms = 16): void {
  clock += ms
  vi.advanceTimersByTime(ms)
  tickFluid(clock)
  tickFall(clock)
  tickShip(clock)
}
const gps = (): number => len(fluidState().v)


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

import { groundWraps, resetGroundGrip } from '../groundGrip'
import { groundAheadState, setGroundPending } from '../groundAhead'
import { roundBall } from '../fixtures/roundBall'
import { groundPending } from '../useTerrain'

/** A solid prism: the convex polygon `poly` ([y, z] pairs, gibsons) run from x0 to x1, its faces turned outward. */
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
/** The world holds these shards, at one under the start. */
function shards(...list: ShardModel[]): void {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: WorldItem[] = list.map((shard, n) => ({ key: `p${n}`, type: 'shard', at: { x: start.x, y: start.y - 1n, z: start.z }, plane, height: 84, mine: false, shard }))
  useShards.setState({ worldItems: () => items })
}
async function ridingOn(...list: ShardModel[]): Promise<void> {
  terrain()
  shards(...list)
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  frame(16)
  await wallsBuilt()
  expect(enterShip(HORNET)).toBe(true)
  face(0)
}

const SPEEDS = [10, 40, 128]
/** Up to `speed`: the stage over it, held to it. */
function cruise(speed: number): void {
  setThrottle(HORNET.steps.findIndex((s) => s >= speed))
  shipDrive.cap = speed
}
const downOf = (): string => { const d = walkDown(); return `${d.axis}${d.dir > 0 ? '+' : '-'}` }

/** Ride for `ms`, once the speed has come; what each frame saw. */
async function ride(speed: number, ms: number, step = 16): Promise<{ slowest: number; downs: string[]; out: boolean; gravityOff: boolean; frames: number }> {
  cruise(speed)
  let slowest = Infinity, frames = 0, came = false
  const downs: string[] = [downOf()]
  for (let t = 0; t < ms; t += step) {
    frame(step)
    await Promise.resolve()
    const v = gps()
    if (!came && v >= speed * 0.9) came = true
    if (came) { slowest = Math.min(slowest, v); frames++ }
    const d = downOf()
    if (d !== downs[downs.length - 1]) downs.push(d)
    if (!useShip.getState().seated) break
  }
  return { slowest, downs, out: !useShip.getState().seated, gravityOff: !useWalk.getState().gravity, frames }
}

beforeEach(() => resetGroundGrip())

describe('over a convex edge, at every speed', () => {
  for (const speed of SPEEDS) {
    it(`${speed} g/s: off the top of a block four thick, round onto its side and on round, never stopping`, async () => {
      // The block: 20 wide, four thick, its top under you, its edge 24 ahead (-z) and 10 behind.
      await ridingOn(prism([[0, 10], [0, -24], [-4, -24], [-4, 10]], -10, 10, 'Block'))
      const r = await ride(speed, Math.max(2500, (60 / speed) * 1000))
      expect(groundWraps.over).toBeGreaterThanOrEqual(1)
      expect(r.downs.slice(0, 2)).toEqual(['y-', 'z+'])
      // On round the block, face after face, never back onto the face it has just left (no flicker over an edge).
      for (let i = 2; i < r.downs.length; i++) expect(r.downs[i], r.downs.join(' ')).not.toBe(r.downs[i - 2])
      expect(r.out).toBe(false)
      expect(r.gravityOff).toBe(false)
      // Never at a standstill, nor near it, through the wrap.
      expect(r.slowest).toBeGreaterThan(speed * 0.5)
    })
  }
})

describe('into a wall, at every speed', () => {
  for (const speed of SPEEDS) {
    it(`${speed} g/s: into a wall six high it rides up it, the speed carried on up`, async () => {
      await ridingOn(prism([[0, 20], [0, -400], [-1, -400], [-1, 20]], -20, 20, 'Floor'), prism([[0, -30], [6, -30], [6, -36], [0, -36]], -20, 20, 'Wall'))
      const r = await ride(speed, Math.max(2500, (50 / speed) * 1000))
      expect(groundWraps.up).toBeGreaterThanOrEqual(1)
      expect(r.downs.slice(0, 2)).toEqual(['y-', 'z-'])
      expect(r.out).toBe(false)
      expect(r.slowest).toBeGreaterThan(speed * 0.5)
    })
  }
})

describe('a plate one thick', () => {
  for (const speed of SPEEDS) {
    it(`${speed} g/s: off its end it does not wrap, and leaves along the way it was going`, async () => {
      await ridingOn(prism([[0, 10], [0, -24], [-1, -24], [-1, 10]], -10, 10, 'Plate'))
      cruise(speed)
      let furthest = 0, slowest = Infinity, came = false
      for (let t = 0; t < 8000 && useShip.getState().seated; t += 16) {
        frame(16)
        await Promise.resolve()
        furthest = Math.max(furthest, -rel(start)[2])
        if (gps() >= speed * 0.9) came = true
        if (came && furthest < 23) slowest = Math.min(slowest, gps())
      }
      expect(groundWraps.over).toBe(0)
      expect(slowest).toBeGreaterThan(speed * 0.5)
      // Past the end: it went on off it, not stopped at it.
      expect(furthest).toBeGreaterThanOrEqual(24)
    })
  }
})

describe('blocks of the field (walls centred on their gibsons, lib/terrain/walls.ts)', () => {
  it('128 g/s: over the edge of rock two thick it wraps round onto the side', async () => {
    // A block's top is half a gibson under the walker's feet, its faces on the half gibsons.
    await ridingOn(prism([[0.5, 10.5], [0.5, -23.5], [-1.5, -23.5], [-1.5, 10.5]], -10.5, 10.5, 'Rock2'))
    const r = await ride(128, 1500)
    expect(groundWraps.over).toBeGreaterThanOrEqual(1)
    expect(r.downs.slice(0, 2)).toEqual(['y-', 'z+'])
    expect([r.out, r.gravityOff]).toEqual([false, false])
    expect(r.slowest).toBeGreaterThan(64)
  })

  it('128 g/s: over the edge of rock one thick it does not wrap: it leaves, along the way it was going', async () => {
    await ridingOn(prism([[0.5, 10.5], [0.5, -23.5], [-0.5, -23.5], [-0.5, 10.5]], -10.5, 10.5, 'Rock1'))
    const r = await ride(128, 1500)
    expect(groundWraps.over).toBe(0)
    expect(r.downs).toEqual(['y-'])
  })
})

describe('shards of other shapes', () => {
  it('up a steep slanted face (two up for one along) and over its top, never stopping, never thrown', async () => {
    // Floor, then a wedge rising 12 over 6 ahead, its top 8 long.
    await ridingOn(prism([[0, 20], [0, -400], [-1, -400], [-1, 20]], -20, 20, 'Floor'), prism([[0, -20], [12, -26], [12, -34], [0, -34]], -20, 20, 'Wedge'))
    const r = await ride(40, 3000)
    expect(r.out).toBe(false)
    expect(r.gravityOff).toBe(false)
    expect(r.slowest).toBeGreaterThan(40 * 0.3)
    expect(groundWraps.up + groundWraps.over).toBeGreaterThanOrEqual(1)
  })

  it('round a rounded shard lying across the way: never stopping, never thrown', async () => {
    const poly: Array<[number, number]> = []
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; poly.push([6 + 6 * Math.sin(a), -30 + 6 * Math.cos(a)]) }
    await ridingOn(prism([[0, 20], [0, -400], [-1, -400], [-1, 20]], -20, 20, 'Floor'), prism(poly, -20, 20, 'Drum'))
    const r = await ride(40, 3000)
    expect(r.out).toBe(false)
    expect(r.gravityOff).toBe(false)
    expect(r.slowest).toBeGreaterThan(40 * 0.3)
  })
})

describe('ground still on its way ahead (slice 2, item 1: "never drop the rider")', () => {
  afterEach(() => setGroundPending(groundPending))
  it('128 g/s: held to a stop short of ground not yet come, for as long as it takes, never ridden off it; once it comes, on to full speed', async () => {
    await ridingOn(prism([[0, 20], [0, -2000], [-1, -2000], [-1, 20]], -20, 20, 'Road'))
    // Past 400 ahead the ground is still loading, until it comes.
    const edge = -400
    let come = false
    setGroundPending((dir, _down, reach) => {
      if (come || !(dir[2] < -0.5)) return null
      const d = rel(start)[2] - edge
      return d <= reach ? Math.max(0, d) : null
    })
    cruise(128)
    let furthest = 0, fastest = 0
    for (let t = 0; t < 7000; t += 16) {
      frame(16)
      await Promise.resolve()
      furthest = Math.max(furthest, -rel(start)[2])
      fastest = Math.max(fastest, gps())
    }
    expect(fastest).toBeGreaterThan(100)
    // Stopped short of it, by about its margin, and close to it.
    expect(furthest).toBeLessThan(400)
    expect(furthest).toBeGreaterThan(370)
    expect(gps()).toBeLessThan(2)
    expect(groundAheadState.clear).not.toBeNull()
    expect(useShip.getState().seated).not.toBeNull()
    expect(useWalk.getState().gravity).toBe(true)
    // Still held, however long it takes: never let go onto ground not there (it once was, after 5 s at a crawl).
    for (let t = 0; t < 8000; t += 64) {
      frame(64)
      await Promise.resolve()
      furthest = Math.max(furthest, -rel(start)[2])
    }
    expect(furthest).toBeLessThan(400)
    expect(useShip.getState().seated).not.toBeNull()
    // It comes: on at once, up to full speed.
    come = true
    let after = 0
    for (let t = 0; t < 4500; t += 16) {
      frame(16)
      await Promise.resolve()
      after = Math.max(after, gps())
    }
    expect(after).toBeGreaterThan(120)
    expect(-rel(start)[2]).toBeGreaterThan(500)
    expect(groundAheadState.most).toBe(Infinity)
  })
})

// A ball resting on the ground (sunk one gibson) and a dome (sunk to its middle): the case on real terrain. Up its face,
// over its top, and off its back: past the ball's middle its face falls away under the bike, and following it would take
// the bike in under the ball into the crease, with no room to stand (it stalled there and threw the rider:
// store/groundGrip.ts lettingGo). It lets go there and lands on the ground beyond, upright, riding on.
describe('a round shard sunk in the floor, looking down the road', () => {
    // [what, how high its middle is, how far to the side, frame ms]: met square on, met off its middle, and at a few frames a
  // second (this machine's software renderer runs at 1 to 3; the game's frame is held to 0.25 s at most).
  const cases: Array<[string, bigint, bigint, number]> = [['a ball resting on the ground', 3n, 0n, 16], ['a dome, sunk to its middle', -1n, 0n, 16], ['a ball met off its middle', 2n, 2n, 16], ['a ball at four frames a second', 2n, 1n, 250]]
  for (const [what, rise, side, step] of cases) for (const speed of SPEEDS) {
    it(`${speed} g/s, ${what}: up it, over it, off its back onto the ground, never stuck`, async () => {
      await ridingOn(prism([[0, 20], [0, -400], [-1, -400], [-1, 20]], -20, 20, 'Floor'))
      const plane = useCyberspace.getState().plane as WorldItem['plane']
      const floorItem = useShards.getState().worldItems()
      useShards.setState({ worldItems: () => [...floorItem, { key: 'ball', type: 'shard', at: { x: start.x + side, y: start.y + rise, z: start.z - 12n }, plane, height: 84, mine: false, shard: roundBall(5, 3) }] })
      frame(16)
      await wallsBuilt()
      face(0, -21)
      const r = await ride(speed, Math.max(3000, (60 / speed) * 1000), step)
      const c = useCyberspace.getState().cursor
      expect(r.out).toBe(false)
      expect(r.gravityOff).toBe(false)
      expect(groundWraps.up + groundWraps.over, r.downs.join(' ')).toBeGreaterThanOrEqual(1)
      // Past the ball and back on the ground, upright, riding on the way it went.
      expect(Number(c.z - start.z), r.downs.join(' ')).toBeLessThan(-20)
      expect(r.downs[r.downs.length - 1]).toBe('y-')
      expect(r.slowest, r.downs.join(' ')).toBeGreaterThan(speed * 0.3)
    })
  }
})
