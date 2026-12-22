/**
 * walkRideParts.test.ts - riding a moving PART inside an assembly in WALK
 * under GRAVITY (store/walkWalls.ts Entry `movers`, walkConstrain WallMover;
 * store/useWalk.ts, the ride). A follow-up to #1006, which rode moving
 * shards placed on their own: a moving piece placed as a part of another
 * shard (DECK-0003 §1.9), beside a still base, moved on screen and held no
 * one.
 *
 * The fixtures are synthetic: a still base (landings and a pit) and a car
 * with the elevator motion of walkRide.test.ts, `["lift", "y", 1920, 20, 1,
 * 15, 0]` (16 gibsons up at unit 0, 15 s a cycle, 3 s rest at each stop),
 * both carried in the assembly that places them.
 *
 * - the part's walls are at its placed transform plus its motion now;
 * - riding up and down publishes nothing; stepping off is ONE hop;
 * - a part placed turned or scaled moves along its turned, scaled axis;
 * - an assembly placed inside another (two levels) rides the same;
 * - a refresh of the world's shards mid-ride keeps carrying you;
 * - the host's own still walls still hold the carry (a roof);
 * - a part that turns holds no one; a still composite asks nothing far
 *   from its moving parts;
 * - a part inside a shard that itself moves is carried by both;
 * - a part of a shard placed upright on the Earth (a pose) moves as that
 *   shard would move on its own;
 * - another moving part holds the carry; an edit that reorders the parts
 *   never makes the carry jump to another part.
 */
import { provedFor } from '../fixtures/provedHop'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  // One fixed throwaway identity, so one fixed spawn, as walkGravity.test.ts does.
  const m = new Map<string, string>([['onosendai:nsec', 'nsec1tkpfjw7uzeyjxgrpr4mujt7nkzdpxw9n4dmwjcse57sjag83yq4q790w5c']])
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
const ceiling = vi.hoisted(() => ({ hopHeight: 40 }))
vi.mock('../../lib/calibration', async (orig) => {
  const mod = await orig<typeof import('../../lib/calibration')>()
  return { ...mod, recommendedHopHeight: () => ceiling.hopHeight }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})

import { newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { partMatrix } from 'sno-core/parts'
import { useCyberspace } from '../useCyberspace'
import { rideClock, rideState, tickFall, tickRide, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, entryFor, movingNear, setWallTime, stepLimit, wallItemsAt, wallShift, type WallItem } from '../walkWalls'
import { standing } from '../walkStep'
import { resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { withAnim } from '../../lib/anim'
import { walkFacing } from '../../lib/walkEye'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'

/** Right +X, up +Y, toward the camera +Z. */
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

const worldItemsOriginal = useShards.getState().worldItems

type V3 = [number, number, number]

/** Closed boxes from `lo` to `hi`, in model units from the object's origin, at unit 0 (as walkRide.test.ts builds them). */
function boxes(name: string, c: Constrain, list: Array<[V3, V3]>): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  for (const [lo, hi] of list) {
    const base = vertices.length
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) {
      const t = [x, y, z].map((v) => Math.round(v * 120))
      const p = t.map((v) => Math.floor(v / 120)) as V3
      const r = t.map((v, n) => v - p[n] * 120) as V3
      vertices.push(r.some((v) => v !== 0) ? { p, t: r, c: [1, 1, 1] } : { p, c: [1, 1, 1] })
    }
    for (const [a, b, cc, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) {
      faces.push([base + a, base + b, base + cc], [base + a, base + cc, base + d])
    }
  }
  return withConstrain({ ...newShard(name), mode: 'solid', vertices, faces }, c)
}

/** The elevator motion: 16 up, 15 s a cycle, 20 % rest at each stop. */
const LIFT = [['lift', 'y', 1920, 20, 1, 15, 0]]
/** A 3 by 3 car, 1 thick, its top at its origin. */
const CAR: [V3, V3] = [[-1.5, -1, -1.5], [1.5, 0, 1.5]]
const UPPER: [V3, V3] = [[1.5, 15, -10], [10, 16, 10]]
const LOWER: [V3, V3] = [[-10, -1, -10], [-1.5, 0, 10]]
const PIT: [V3, V3] = [[-10, -31, -10], [10, -30, 10]]

/** The author every carried object is written under. */
const PK = 'a'.repeat(64)
const addr = (d: string): string => `33331:${PK}:${d}`

/** One part: which carried object, where (ticks), turned (degrees), at what step. */
interface Part { d: string; at: V3; turn?: V3; step?: number }

/**
 * A shard that is nothing but the arrangement of others (§1.9 rule 13),
 * every object it places carried in it (`objects`, by address), so nothing
 * is fetched. Objects that place others list their own parts; every object
 * of the whole tree is carried here, as a kit's assembly carries them.
 */
function assembly(name: string, parts: Part[], carried: Record<string, ShardModel | { shard: ShardModel; parts: Part[] }>): ShardModel {
  const refOf = (list: Part[]): { refs: Array<['a', string]>; parts: Array<[number, number, number, number, number, number, number, number]> } => {
    const ds = [...new Set(list.map((p) => p.d))]
    return {
      refs: ds.map((d) => ['a', addr(d)] as ['a', string]),
      parts: list.map((p) => [ds.indexOf(p.d), ...p.at, ...(p.turn ?? [0, 0, 0]), p.step ?? 0] as [number, number, number, number, number, number, number, number]),
    }
  }
  const objects: Record<string, unknown> = {}
  for (const [d, o] of Object.entries(carried)) {
    if ('shard' in o) objects[addr(d)] = { ...toPayload({ ...o.shard, author: PK }), ...refOf(o.parts) }
    else objects[addr(d)] = toPayload({ ...o, author: PK })
  }
  const top = refOf(parts)
  return withConstrain({ ...newShard(name), mode: 'solid', vertices: [], faces: [], author: PK, refs: top.refs, parts: top.parts.map(([ref, x, y, z, a, b, c, step]) => ({ ref, at: [x, y, z] as V3, turn: [a, b, c] as V3, step })), objects } as ShardModel, 'off')
}

const car = (motion: unknown[][] = LIFT): ShardModel => withAnim(boxes('Car', 'all', [CAR]), motion).shard
const base = (): ShardModel => boxes('Landings', 'all', [UPPER, LOWER, PIT])
/** The elevator as an assembly: its landings and its car, both parts, placed at its origin. */
const elevatorAssembly = (): ShardModel => assembly('Lift assembly', [{ d: 'base', at: [0, 0, 0] }, { d: 'car', at: [0, 0, 0] }], { base: base(), car: car() })

/** The world holds exactly these shards, each with its origin `o` gibsons from `start`. */
function world(start: Position, ...placed: Array<[ShardModel, V3]>): Array<WorldItem & { shard: ShardModel }> {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: Array<WorldItem & { shard: ShardModel }> = placed.map(([shard, o], n) => ({
    key: `w${n}-${shard.id}`, type: 'shard', at: { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }, plane, height: 84, mine: false, shard,
  }))
  useShards.setState({ worldItems: () => items })
  return items
}

function rel(start: Position, p: Position = useCyberspace.getState().cursor): V3 {
  return [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]
}

/** Until every carried part has resolved (they land within the task). */
async function settle(): Promise<void> {
  for (let n = 0; n < 20; n++) await new Promise((r) => setTimeout(r, 0))
}

/** The walls of `items` built, and their parts resolved, before WALK asks for a floor. */
async function built(items: readonly WallItem[]): Promise<void> {
  for (const w of items) entryFor(w)
  await settle()
}

const T0 = 1_800_000_000
let clock = 1_000_000
let worldT = T0
/** One frame of `ms`: the ride, fluid WALK, then the fall, as the rig runs them. */
function frame(ms = 16, fluid = false): void {
  clock += ms
  worldT += ms / 1000
  if (fluid) vi.advanceTimersByTime(ms)
  tickRide(worldT)
  if (fluid) tickFluid(clock)
  tickFall(clock)
}
function until(t: number, fluid = false): void {
  while (worldT + 1e-9 < t) frame(Math.min(16, (t - worldT) * 1000), fluid)
}

let start: Position

beforeEach(async () => {
  posted.length = 0
  clock = 1_000_000
  worldT = T0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  ceiling.hopHeight = 40
  walkKeysReleased()
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  useWalk.getState().setHardGravity(false)
  useFluidWalk.setState({ on: false, paused: false, resumedAt: 0 })
  useShards.setState({ worldItems: worldItemsOriginal })
  useWorkshop.setState({ open: false })
  clearWalls()
  setWallTime(T0)
  rideClock.now = () => worldT
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  start = { ...useCyberspace.getState().position }
  walkFacing.valid = false
  resetFluid()
})

afterEach(() => {
  walkKeysReleased()
  useWalk.getState().exit()
  useFluidWalk.setState({ on: false })
  walkFacing.valid = false
  resetFluid()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Into WALK with gravity on and the level keys, the walls of `items` built first. */
async function walk(items: readonly WallItem[]): Promise<void> {
  await built(items)
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
  await settle()
}

function done(req: (typeof posted)[number]) {
  return { type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 }
}

/**
 * Which way cyberspace +X of an object goes once it is placed turned `turn`,
 * read from sno-core's own part matrix (render Z is cyberspace -Z): the
 * sign the scene draws it with, worked out apart from WALK's walls.
 */
function turnedX(turn: V3): V3 {
  const f = partMatrix({ ref: 0, at: [0, 0, 0], turn, step: 0 }, 0, 0)
  return [Math.round(f[0]), Math.round(f[1]), -Math.round(f[2])] as V3
}

/** Whose face is right under `at`: what a step down meets (WallStop `by`). */
function under(at: Position): WallItem | null {
  return stepLimit(at, 'y', -1, 1n, wallItemsAt(useCyberspace.getState().plane, at), true).by
}

describe('where a moving part\'s walls are', () => {
  it('a moving part holds a walker where it is drawn now, and a step meets it by its own name', async () => {
    const items = world(start, [elevatorAssembly(), [0, -1, 0]])
    await built(items)
    const at = wallItemsAt(useCyberspace.getState().plane, start)
    expect(standing(start, at, true)).toBe(true)
    const by = under(start)!
    expect(by.host).toBe(items[0].key)
    expect(by.shard.name).toBe('Car')
    // Halfway up: the car's top is 7 over the walker's floor; the landings stay where they are.
    setWallTime(T0 + 5.25)
    expect(wallShift(by)).toEqual({ x: 0n, y: 8n, z: 0n })
    expect(standing(start, at, true)).toBe(false)
    expect(standing({ ...start, y: start.y + 8n }, at, true)).toBe(true)
    expect(stepLimit(start, 'y', 1, 10n, at).reach).toBe(5n)
    // The lower landing is still under its own foot, at rest height.
    const onLanding = { ...start, x: start.x - 3n }
    expect(standing(onLanding, at, true)).toBe(true)
    expect(under(onLanding)?.host).toBeUndefined()
  })

  it('a part placed turned a quarter about Y slides along its turned axis', async () => {
    // A car sliding +X 4 and back over 4 s, placed turned 90 degrees about Y: it slides along -Z in the world.
    const asm = assembly('Turned slider', [{ d: 'car', at: [0, 0, 0], turn: [0, 90, 0] }], { car: car([['slide', 'x', 480, 1, 4, 0]]) })
    const items = world(start, [asm, [0, -1, 0]])
    await built(items)
    const by = under(start)!
    expect(by.host).toBe(items[0].key)
    // A quarter cycle on: +X 4 in the car's own frame.
    setWallTime(T0 + 1)
    const s = wallShift(by)
    const way = turnedX([0, 90, 0])
    expect(way[0]).toBe(0)
    expect(Math.abs(way[2])).toBe(1)
    expect(s).toEqual({ x: 0n, y: 0n, z: BigInt(4 * way[2]) })
    // Its walls went with it: the walker is held there, and not where it rested.
    const at = wallItemsAt(useCyberspace.getState().plane, start)
    expect(standing({ ...start, z: start.z + s.z }, at, true)).toBe(true)
  })

  it('a part placed at twice its size travels twice as far', async () => {
    // Step 1: the car drawn at unit 1, so its 16 up are 32 gibsons, and it is 6 across.
    const asm = assembly('Big lift', [{ d: 'car', at: [0, 0, 0], step: 1 }], { car: car() })
    const items = world(start, [asm, [0, -1, 0]])
    await built(items)
    const by = under(start)!
    setWallTime(T0 + 7.5)
    expect(wallShift(by)).toEqual({ x: 0n, y: 32n, z: 0n })
    const at = wallItemsAt(useCyberspace.getState().plane, start)
    expect(standing({ ...start, y: start.y + 32n }, at, true)).toBe(true)
    expect(standing({ ...start, x: start.x + 2n, y: start.y + 32n }, at, true)).toBe(true)
  })

  it('a part that turns holds its walker: you ride it, publishing nothing', async () => {
    const asm = assembly('Carousel', [{ d: 'pit', at: [0, 0, 0] }, { d: 'disc', at: [0, 0, 0] }], { pit: boxes('Pit', 'all', [PIT]), disc: car([['turn', 'y', 1, 20, 0]]) })
    const items = world(start, [asm, [0, -1, 0]])
    await walk(items)
    expect(useWalk.getState().falling).toBe(false)
    frame()
    expect(rideState()).not.toBeNull()
    until(T0 + 5)
    expect(rideState()).not.toBeNull()
    expect(rel(start)).toEqual([0, 0, 0])
    expect(posted).toHaveLength(0)
  })

  it('a big still composite asks nothing far from its moving part, and its walls stay put frame after frame at rest', async () => {
    // Sixty still tiles across 120 gibsons, and one moving car among them.
    const tiles: Part[] = Array.from({ length: 60 }, (_, n) => ({ d: 'tile', at: [(n - 30) * 480, -2400, 0] as V3 }))
    const asm = assembly('Course', [...tiles, { d: 'car', at: [0, 0, 0] }], { tile: boxes('Tile', 'all', [[[-1, -1, -1], [1, 0, 1]]]), car: car() })
    const items = world(start, [asm, [0, -1, 0]])
    await built(items)
    const plane = useCyberspace.getState().plane
    expect(movingNear(start, plane)).toBe(true)
    // Over a tile 40 gibsons off, inside the composite's reach: not near the car.
    expect(movingNear({ ...start, x: start.x + 40n, y: start.y - 20n }, plane)).toBe(false)
    // At rest (the car's first 3 s), no frame moves anything: the reach is the same object.
    const e = entryFor(items[0])
    const reach = e.reach
    expect(setWallTime(T0 + 1)).toBe(false)
    expect(setWallTime(T0 + 2)).toBe(false)
    expect(e.reach).toBe(reach)
    expect(setWallTime(T0 + 5.25)).toBe(true)
    expect(e.reach).not.toBe(reach)
  })
})

describe('riding a moving part', () => {
  it('riding up publishes nothing; stepping off at the top is two hops from the boarding spot (up to the car\'s edge, then off: never through the landing\'s edge)', async () => {
    const items = world(start, [elevatorAssembly(), [0, -1, 0]])
    await walk(items)
    frame()
    expect(rideState()).not.toBeNull()
    expect(rideState()!.item.host).toBe(items[0].key)
    until(T0 + 5.25)
    expect(rel(start)).toEqual([0, 8, 0])
    until(T0 + 7.6)
    expect(rel(start)).toEqual([0, 16, 0])
    expect(useWalk.getState().queue).toEqual([])
    expect(posted).toHaveLength(0)
    useWalk.getState().press('right')
    expect(rel(start)).toEqual([1, 16, 0])
    expect(rideState()).not.toBeNull()
    useWalk.getState().press('right')
    expect(rel(start)).toEqual([2, 16, 0])
    expect(rideState()).toBeNull()
    const off = { ...start, x: start.x + 2n, y: start.y + 16n }
    const top = { ...start, x: start.x + 1n, y: start.y + 16n }
    // Movement anchoring D3 (DECK-0003 §1.12): straight from the boarding spot to the landing crosses its edge.
    expect(useWalk.getState().queue).toEqual([top, off])
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual(top)
    await useCyberspace.getState().applyProofMessage(done(posted[0]))
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1].from).toEqual(top)
    expect(posted[1].to).toEqual(off)
    await useCyberspace.getState().applyProofMessage(done(posted[1]))
    expect(useCyberspace.getState().position).toEqual(off)
    // The car goes back down without you: you are on the landing.
    until(T0 + 13)
    expect(rel(start)).toEqual([2, 16, 0])
    expect(posted).toHaveLength(2)
  })

  it('riding up and back down publishes nothing; stepping off where you began is the step alone', async () => {
    const items = world(start, [elevatorAssembly(), [0, -1, 0]])
    await walk(items)
    frame()
    until(T0 + 15.2)
    expect(rel(start)).toEqual([0, 0, 0])
    expect(posted).toHaveLength(0)
    useWalk.getState().press('left')
    useWalk.getState().press('left')
    expect(rideState()).toBeNull()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual({ ...start, x: start.x - 2n })
  })

  it('an assembly placed in another, two levels down and offset, rides the same', async () => {
    // A course placing the lift assembly 5 over in X: the car is a part of a part.
    const course = assembly('Course', [{ d: 'lift', at: [600, 0, 0] }], { lift: { shard: newShard('Lift assembly'), parts: [{ d: 'base', at: [0, 0, 0] }, { d: 'car', at: [0, 0, 0] }] }, base: base(), car: car() })
    const items = world(start, [course, [-5, -1, 0]])
    await walk(items)
    frame()
    expect(rideState()).not.toBeNull()
    expect(rideState()!.item.key).toBe(`${items[0].key}#0.1@${addr('car')}`)
    until(T0 + 7.6)
    expect(rel(start)).toEqual([0, 16, 0])
    expect(posted).toHaveLength(0)
    useWalk.getState().press('right')
    useWalk.getState().press('right')
    expect(rideState()).toBeNull()
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    // Up to the car's edge at the top first (movement anchoring D3), as in the lift on its own.
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual({ ...start, x: start.x + 1n, y: start.y + 16n })
    expect(useWalk.getState().queue).toEqual([{ ...start, x: start.x + 1n, y: start.y + 16n }, { ...start, x: start.x + 2n, y: start.y + 16n }])
  })

  it('the lift assembly placed turned a quarter inside a course: up 16, and off onto its turned landing by the car\'s edge', async () => {
    const course = assembly('Course', [{ d: 'lift', at: [0, 0, 0], turn: [0, 90, 0] }], { lift: { shard: newShard('Lift assembly'), parts: [{ d: 'base', at: [0, 0, 0] }, { d: 'car', at: [0, 0, 0] }] }, base: base(), car: car() })
    const items = world(start, [course, [0, -1, 0]])
    await walk(items)
    frame()
    expect(rideState()?.item.host).toBe(items[0].key)
    until(T0 + 7.6)
    expect(rel(start)).toEqual([0, 16, 0])
    expect(posted).toHaveLength(0)
    // The upper landing was on the assembly's +X side: turned, it is along Z.
    const way = turnedX([0, 90, 0])
    const key = way[2] > 0 ? 'toward' : 'away'
    useWalk.getState().press(key)
    useWalk.getState().press(key)
    expect(rideState()).toBeNull()
    const off = { ...start, y: start.y + 16n, z: start.z + BigInt(2 * way[2]) }
    expect(useCyberspace.getState().cursor).toEqual(off)
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual({ ...start, y: start.y + 16n, z: start.z + BigInt(way[2]) })
    expect(useWalk.getState().queue[useWalk.getState().queue.length - 1]).toEqual(off)
  })

  it('a moving part inside a moving part moves with both', async () => {
    // A slider (+X 4 and back over 4 s) carrying a lift: the car goes up 16 and sideways with the slider.
    const course = assembly('Moving lift', [{ d: 'sled', at: [0, 0, 0] }], {
      sled: { shard: withAnim(newShard('Sled'), [['slide', 'x', 480, 1, 4, 0]]).shard, parts: [{ d: 'car', at: [0, 0, 0] }] },
      car: car(),
    })
    const items = world(start, [course, [0, -1, 0]])
    await built(items)
    const by = under(start)!
    expect(by.key).toBe(`${items[0].key}#0.0@${addr('car')}`)
    // 1 s in: the slider at +4 (a quarter of its cycle), the lift still resting.
    setWallTime(T0 + 1)
    expect(wallShift(by)).toEqual({ x: 4n, y: 0n, z: 0n })
    // 7.5 s in: the slider an eighth short of two cycles (4 sin(-45 degrees), nearest -3), the lift at its top.
    setWallTime(T0 + 7.5)
    expect(wallShift(by)).toEqual({ x: -3n, y: 16n, z: 0n })
  })

  it('nested parts: a carried part moves exactly with what carries it, plus its own motion', async () => {
    // The sled slides 4 on X, the car on it 2/3 of a gibson on X, in step.
    // When the sled is 2.4 over, the car is 2.4 + 0.4 = 2.8 over (nearest 3):
    // its walls are its sled's and its own, never rounded level by level.
    const course = assembly('Nest', [{ d: 'sled', at: [0, 0, 0] }], {
      sled: { shard: withAnim(boxes('Sled', 'all', [[[-3, -2, -3], [3, -1, 3]]]), [['slide', 'x', 480, 1, 4, 0]]).shard, parts: [{ d: 'car', at: [0, 0, 0] }] },
      car: car([['slide', 'x', 80, 1, 4, 0]]),
    })
    const items = world(start, [course, [0, -1, 0]])
    await built(items)
    const [sled, inner] = entryFor(items[0]).movers.map((v) => v.item)
    const t = T0 + (Math.asin(0.6) / (2 * Math.PI)) * 4
    setWallTime(t)
    expect(wallShift(sled)).toEqual({ x: 2n, y: 0n, z: 0n })
    expect(wallShift(inner)).toEqual({ x: 3n, y: 0n, z: 0n })
  })

  it('a part of a shard placed upright on the Earth moves as that shard would move placed on its own', async () => {
    // The same slider, once as a shard placed upright (a pose, plane 0), once as the only part of an upright assembly.
    const motion = [['slide', 'x', 480, 1, 4, 0]]
    const alone: ShardModel = { ...car(motion), up: true, spin: 30 }
    const asm: ShardModel = { ...assembly('Upright', [{ d: 'car', at: [0, 0, 0] }], { car: car(motion) }), up: true, spin: 30 }
    const at = { ...start }
    const a: WallItem = { key: 'alone', at, plane: 0, height: 84, shard: alone }
    const b: WallItem = { key: 'upright', at, plane: 0, height: 84, shard: asm }
    await built([a, b])
    const part = entryFor(b).movers[0].item
    let turned = false
    for (const dt of [0.3, 0.7, 1, 1.6, 2.5, 3.3]) {
      setWallTime(T0 + dt)
      const s = wallShift(a)
      expect(wallShift(part)).toEqual(s)
      // The pose turned it: it does not slide along cyberspace X alone.
      if (s.y !== 0n || s.z !== 0n) turned = true
    }
    expect(turned).toBe(true)
  })

  it('a part inside a shard that itself moves: the rider is carried by both, and never dropped', async () => {
    // The whole host slides 4 on X and back over 4 s; its car lifts 16 inside it.
    const host = withAnim(assembly('Sliding lift', [{ d: 'car', at: [0, 0, 0] }], { car: car() }), [['slide', 'x', 480, 1, 4, 0]]).shard
    const items = world(start, [host, [0, -1, 0]], [boxes('Pit', 'all', [[[-30, -31, -30], [30, -30, 30]]]), [0, -1, 0]])
    await walk(items)
    frame()
    expect(rideState()?.item.host).toBe(items[0].key)
    // A quarter cycle on: the host 4 over, the car still resting.
    until(T0 + 1)
    expect(rel(start)).toEqual([4, 0, 0])
    expect(wallShift(rideState()!.item)).toEqual({ x: 4n, y: 0n, z: 0n })
    // At the car's top: the host an eighth short of two cycles (nearest -3).
    until(T0 + 7.5)
    expect(rel(start)).toEqual([-3, 16, 0])
    expect(rideState()).not.toBeNull()
    expect(useWalk.getState().falling).toBe(false)
    expect(posted).toHaveLength(0)
  })

  it('STOP mid-ride on a part inside a shard that itself moves: back on the boarding spot, nothing published (arkinox, 2026-12-02)', async () => {
    const host = withAnim(assembly('Sliding lift', [{ d: 'car', at: [0, 0, 0] }], { car: car() }), [['slide', 'x', 480, 1, 4, 0]]).shard
    const items = world(start, [host, [0, -1, 0]], [boxes('Pit', 'all', [[[-30, -31, -30], [30, -30, 30]]]), [0, -1, 0]])
    await walk(items)
    frame()
    until(T0 + 7.5)
    expect(rel(start)).toEqual([-3, 16, 0])
    useWalk.getState().stopPressed()
    expect(rideState()).toBeNull()
    expect(useWalk.getState().riding).toBe(false)
    expect(useCyberspace.getState().cursor).toEqual(start)
    expect(useWalk.getState().queue).toEqual([])
    until(T0 + 9)
    expect(posted).toHaveLength(0)
  })

  it('another moving part over the column holds the carry, and you wait under it', async () => {
    // A wide slab 9 up that drifts a gibson on Z over a minute: it covers the car's column all the while.
    const slab = withAnim(boxes('Slab', 'all', [[[-5, 9, -5], [5, 10, 5]]]), [['slide', 'z', 120, 1, 60, 0]]).shard
    const asm = assembly('Lift under a slab', [{ d: 'base', at: [0, 0, 0] }, { d: 'car', at: [0, 0, 0] }, { d: 'slab', at: [0, 0, 0] }], { base: base(), car: car(), slab })
    const items = world(start, [asm, [0, -1, 0]])
    await walk(items)
    frame()
    until(T0 + 7.6)
    expect(rel(start)).toEqual([0, 7, 0])
    expect(rideState()?.item.shard.name).toBe('Car')
    expect(useWalk.getState().falling).toBe(false)
    until(T0 + 15.2)
    expect(rel(start)).toEqual([0, 0, 0])
    expect(rideState()).not.toBeNull()
    expect(posted).toHaveLength(0)
  })

  it('an edit that reorders the parts mid-ride never moves the carry to another part', async () => {
    // The car first and a slider far off second; the refreshed copy lists them the other way round.
    const slider = withAnim(boxes('Far slider', 'all', [CAR]), [['slide', 'x', 480, 1, 4, 0]]).shard
    const make = (order: Part[]): ShardModel => ({ ...assembly('Two movers', order, { base: base(), car: car(), slider }), id: 'two-movers' })
    const first = make([{ d: 'base', at: [0, 0, 0] }, { d: 'car', at: [0, 0, 0] }, { d: 'slider', at: [2400, 0, 0] }])
    const items = world(start, [first, [0, -1, 0]])
    await walk(items)
    frame()
    until(T0 + 4.5)
    const mid = rel(start)
    expect(mid[0]).toBe(0)
    expect(mid[1]).toBeGreaterThan(0)
    const swapped = make([{ d: 'base', at: [0, 0, 0] }, { d: 'slider', at: [2400, 0, 0] }, { d: 'car', at: [0, 0, 0] }])
    useShards.setState({ worldItems: () => [{ ...items[0], shard: swapped }] })
    frame()
    await settle()
    until(T0 + 7.6)
    expect(rel(start)).toEqual([0, 16, 0])
    expect(rideState()?.item.shard.name).toBe('Car')
    expect(posted).toHaveLength(0)
  })

  it('a refresh of the world\'s shards mid-ride keeps carrying you, nothing published', async () => {
    const items = world(start, [elevatorAssembly(), [0, -1, 0]])
    await walk(items)
    frame()
    until(T0 + 4.5)
    expect(rel(start)[1]).toBeGreaterThan(0)
    // The same keys, new objects (a relay re-read, a re-parse): the host's walls are built again.
    const fresh = items.map((w) => ({ ...w, shard: JSON.parse(JSON.stringify(w.shard)) as ShardModel }))
    useShards.setState({ worldItems: () => fresh })
    frame()
    await settle()
    until(T0 + 7.6)
    expect(rideState()).not.toBeNull()
    expect(rideState()!.item.host).toBe(fresh[0].key)
    expect(rel(start)).toEqual([0, 16, 0])
    expect(posted).toHaveLength(0)
    expect(useWalk.getState().queue).toEqual([])
    useWalk.getState().press('right')
    useWalk.getState().press('right')
    await vi.waitFor(() => expect(posted).toHaveLength(1))
    // Up to the car's edge at the top first (movement anchoring D3).
    expect(posted[0].to).toEqual({ ...start, x: start.x + 1n, y: start.y + 16n })
  })

  it('the host\'s own still walls hold the carry: a roof in the assembly, and you wait under it', async () => {
    // A roof over the car's column in the same assembly, its underside 8 over the walker's floor.
    const asm = assembly('Lift with roof', [{ d: 'base', at: [0, 0, 0] }, { d: 'car', at: [0, 0, 0] }], { base: boxes('Landings', 'all', [UPPER, LOWER, PIT, [[-1.5, 9, -1.5], [1.5, 10, 1.5]]]), car: car() })
    const items = world(start, [asm, [0, -1, 0]])
    await walk(items)
    frame()
    until(T0 + 7.6)
    expect(rel(start)).toEqual([0, 7, 0])
    expect(rideState()).not.toBeNull()
    expect(useWalk.getState().falling).toBe(false)
    until(T0 + 15.2)
    expect(rel(start)).toEqual([0, 0, 0])
    expect(rideState()).not.toBeNull()
    expect(posted).toHaveLength(0)
  })
})

describe('fluid WALK', () => {
  const key = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })

  it('rides a moving part up with the anchor, publishing nothing, and walking off at the top is up to the car\'s edge, then off', async () => {
    const items = world(start, [elevatorAssembly(), [0, -1, 0]])
    // Built and resolved first: the clock is faked from here on.
    await walk(items)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
    resetFluid()
    walkFacing.forward = { x: 1, y: 0, z: 0 }
    walkFacing.right = { x: 0, y: 0, z: 1 }
    walkFacing.valid = true
    frame(16, true)
    expect(rideState()?.item.host).toBe(items[0].key)
    until(T0 + 7.6, true)
    expect(rel(start)).toEqual([0, 16, 0])
    expect(posted).toHaveLength(0)
    walkKeyDown(key('KeyW'))
    for (let n = 0; n < 120 && rideState(); n++) frame(16, true)
    expect(rideState()).toBeNull()
    walkKeyUp('KeyW')
    for (let n = 0; n < 20; n++) frame(16, true)
    const [x, y, z] = rel(start)
    expect(y).toBe(16)
    expect(z).toBe(0)
    expect(x).toBeGreaterThanOrEqual(2)
    await vi.waitFor(() => expect(posted.length).toBeGreaterThanOrEqual(1))
    expect(posted[0].from).toEqual(start)
    expect(posted[0].to).toEqual({ ...start, x: start.x + 1n, y: start.y + 16n })
  })
})
