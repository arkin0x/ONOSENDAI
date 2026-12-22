/**
 * walkDecorMovers.test.ts - an animated piece that stops no walker
 * (`constrain` off) is never a moving collider in WALK (store/walkWalls.ts
 * build, sweptNear, movingNear). Since every motion collides where it is
 * drawn, such a piece was put in the moving set and made the ride's
 * "moving object near" gate (store/useWalk.ts tickRide) fire next to
 * decoration, running the dear contact checks every frame for nothing.
 *
 * Synthetic fixtures only:
 * - a lone animated piece with constrain off, beside the walker: never near,
 *   never moved by the broad phase, no contact check;
 * - an animated part with constrain off in a still assembly: the same;
 * - a carrier with no walls that carries a part that blocks: near, through
 *   the carried part;
 * - a lone animated piece that blocks, beside the walker: near, moved, and
 *   the contact checks run (unchanged);
 * - a shard that moves itself with constrain off, placing a still part that
 *   blocks: near, the contact checks run, and the walker rides it;
 * - a blocking carrier that carries a decorative part: near;
 * - a decorative mover beside the walker and a blocking one far off in the
 *   same shard: the broad phase moves nothing and leaves it stale.
 */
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

/** Every time the ride gathers walls for a contact check (touchingMover, bodyPushes, moverAcross all take bodyItems' answer). */
const contact = vi.hoisted(() => ({ calls: 0 }))
vi.mock('../walkWalls', async (orig) => {
  const mod = await orig<typeof import('../walkWalls')>()
  return { ...mod, bodyItems: (...a: Parameters<typeof mod.bodyItems>) => { contact.calls++; return mod.bodyItems(...a) } }
})

import { newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { rideClock, rideState, tickFall, tickRide, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, entryFor, movingNear, setWallTime, type WallItem } from '../walkWalls'
import { resetFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { withAnim } from '../../lib/anim'
import { walkFacing } from '../../lib/walkEye'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { walkKeysReleased } from '../../hooks/useKeyboard'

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


/** The world holds exactly these shards, each with its origin `o` gibsons from `start`. */
function world(start: Position, ...placed: Array<[ShardModel, V3]>): Array<WorldItem & { shard: ShardModel }> {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: Array<WorldItem & { shard: ShardModel }> = placed.map(([shard, o], n) => ({
    key: `w${n}-${shard.id}`, type: 'shard', at: { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }, plane, height: 84, mine: false, shard,
  }))
  useShards.setState({ worldItems: () => items })
  return items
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


/** The lift beside the walker: 3 by 3, its top level with the walker's floor, 1.5 gibsons off in +X. */
const BESIDE: [V3, V3] = [[1.5, -1, -1.5], [4.5, 0, 1.5]]
/** A still floor under the walker, clear of the lift's column. */
const FLOOR: [V3, V3] = [[-10, -1, -10], [1, 0, 10]]

const floor = (): ShardModel => boxes('Floor', 'all', [FLOOR])
const lifted = (name: string, c: Constrain): ShardModel => withAnim(boxes(name, c, [BESIDE]), LIFT).shard

/** A 3 by 3 pad under the walker, its top level with the walker's floor. */
const PAD: [V3, V3] = [[-1.5, -1, -1.5], [1.5, 0, 1.5]]
/** Far below, so a walker that slips off lands somewhere. */
const PIT: [V3, V3] = [[-30, -31, -30], [30, -30, 30]]

/** Frames of the ride and the fall, as the rig runs them, until world time `t`; the contact checks they ran. */
function rideUntil(t: number): number {
  const before = contact.calls
  while (worldT + 1e-9 < t) {
    clock += 16
    worldT += 0.016
    tickRide(worldT)
    tickFall(clock)
  }
  return contact.calls - before
}

/** `n` frames of the ride alone, counting the contact checks they ran. */
function rideFrames(n: number): number {
  const before = contact.calls
  for (let k = 0; k < n; k++) {
    clock += 16
    worldT += 0.016
    tickRide(worldT)
  }
  return contact.calls - before
}

describe('a moving piece that stops no walker is no moving collider', () => {
  it('a lone animated piece with constrain off beside the walker: never near, never moved, no contact check', async () => {
    const items = world(start, [floor(), [0, -1, 0]], [lifted('Decor', 'off'), [0, -1, 0]])
    await walk(items)
    const plane = useCyberspace.getState().plane
    expect(useWalk.getState().falling).toBe(false)
    expect(movingNear(start, plane)).toBe(false)
    expect(setWallTime(T0 + 5.25, false, { at: start, plane })).toBe(false)
    setWallTime(T0)
    expect(rideFrames(120)).toBe(0)
    expect(posted).toHaveLength(0)
  })

  it('an animated part with constrain off in a still assembly: never near, no contact check', async () => {
    const asm = assembly('Plaza', [{ d: 'floor', at: [0, 0, 0] }, { d: 'decor', at: [0, 0, 0] }], { floor: floor(), decor: lifted('Decor', 'off') })
    const items = world(start, [asm, [0, -1, 0]])
    await walk(items)
    const plane = useCyberspace.getState().plane
    expect(useWalk.getState().falling).toBe(false)
    // It still has a moving part (the decoration), but none with walls.
    expect(entryFor(items[0]).movers.length).toBeGreaterThan(0)
    expect(movingNear(start, plane)).toBe(false)
    expect(setWallTime(T0 + 5.25, false, { at: start, plane })).toBe(false)
    setWallTime(T0)
    expect(rideFrames(120)).toBe(0)
  })

  it('a carrier with no walls counts through the part it carries that blocks', async () => {
    const carrier = withAnim(boxes('Carrier', 'off', [[[-1, 5, -1], [1, 6, 1]]]), [['slide', 'x', 120, 1, 8, 0]]).shard
    const asm = assembly('Carried', [{ d: 'floor', at: [0, 0, 0] }, { d: 'carrier', at: [0, 0, 0] }], { floor: floor(), carrier: { shard: carrier, parts: [{ d: 'car', at: [0, 0, 0] }] }, car: lifted('Car', 'all') })
    const items = world(start, [asm, [0, -1, 0]])
    await built(items)
    const plane = useCyberspace.getState().plane
    expect(movingNear(start, plane)).toBe(true)
    expect(setWallTime(T0 + 5.25, false, { at: start, plane })).toBe(true)
  })
})

describe('a moving piece that blocks is a moving collider, as before', () => {
  it('a lone animated piece that blocks beside the walker: near, moved, and the contact checks run', async () => {
    const items = world(start, [floor(), [0, -1, 0]], [lifted('Lift', 'all'), [0, -1, 0]])
    await walk(items)
    const plane = useCyberspace.getState().plane
    expect(useWalk.getState().falling).toBe(false)
    expect(movingNear(start, plane)).toBe(true)
    expect(setWallTime(T0 + 5.25, false, { at: start, plane })).toBe(true)
    setWallTime(T0)
    expect(rideFrames(120)).toBeGreaterThan(0)
  })

  it('a blocking animated part in a still assembly: near, and the contact checks run', async () => {
    const asm = assembly('Station', [{ d: 'floor', at: [0, 0, 0] }, { d: 'car', at: [0, 0, 0] }], { floor: floor(), car: lifted('Car', 'all') })
    const items = world(start, [asm, [0, -1, 0]])
    await walk(items)
    const plane = useCyberspace.getState().plane
    expect(movingNear(start, plane)).toBe(true)
    setWallTime(T0)
    expect(rideFrames(120)).toBeGreaterThan(0)
  })
})

describe('moving pieces mixed with walls', () => {
  it('a shard that moves itself with constrain off, placing a still part that blocks: near, contact checks run, the walker rides it', async () => {
    const host = withAnim(assembly('Moving deck', [{ d: 'pad', at: [0, 0, 0] }], { pad: boxes('Pad', 'all', [PAD]) }), LIFT).shard
    const items = world(start, [host, [0, -1, 0]], [boxes('Pit', 'all', [PIT]), [0, -1, 0]])
    await walk(items)
    const plane = useCyberspace.getState().plane
    expect(useWalk.getState().falling).toBe(false)
    expect(movingNear(start, plane)).toBe(true)
    expect(rideUntil(T0 + 5.25)).toBeGreaterThan(0)
    expect(rideState()?.item.host).toBe(items[0].key)
    expect(Number(useCyberspace.getState().cursor.y - start.y)).toBe(8)
    expect(useWalk.getState().falling).toBe(false)
    expect(posted).toHaveLength(0)
  })

  it('a blocking carrier that carries a decorative part: still near, and the contact checks run', async () => {
    const carrier = lifted('Carrier', 'all')
    const asm = assembly('Carrier and trim', [{ d: 'floor', at: [0, 0, 0] }, { d: 'carrier', at: [0, 0, 0] }], { floor: floor(), carrier: { shard: carrier, parts: [{ d: 'trim', at: [0, 0, 0] }] }, trim: withAnim(boxes('Trim', 'off', [[[2, 0, -1], [4, 1, 1]]]), [['turn', 'y', 1, 20, 0]]).shard })
    const items = world(start, [asm, [0, -1, 0]])
    await walk(items)
    const plane = useCyberspace.getState().plane
    // Two moving parts: the carrier (walls) and the trim it carries (none).
    expect(entryFor(items[0]).movers.length).toBe(2)
    expect(movingNear(start, plane)).toBe(true)
    expect(setWallTime(T0 + 5.25, false, { at: start, plane })).toBe(true)
    setWallTime(T0)
    expect(rideFrames(120)).toBeGreaterThan(0)
  })

  it('a decorative mover beside the walker and a blocking one far off: the broad phase moves nothing and leaves the shard stale', async () => {
    const far = 60 * 120
    const asm = assembly('Split yard', [{ d: 'floor', at: [0, 0, 0] }, { d: 'decor', at: [0, 0, 0] }, { d: 'car', at: [far, 0, 0] }], { floor: floor(), decor: lifted('Decor', 'off'), car: lifted('Car', 'all') })
    const items = world(start, [asm, [0, -1, 0]])
    await built(items)
    const plane = useCyberspace.getState().plane
    const e = entryFor(items[0])
    expect(e.movers.length).toBe(2)
    expect(e.stale).toBeFalsy()
    expect(movingNear(start, plane)).toBe(false)
    expect(setWallTime(T0 + 5.25, false, { at: start, plane })).toBe(false)
    expect(e.stale).toBe(true)
    // Beside the far car, the same frame moves it.
    expect(setWallTime(T0 + 5.5, false, { at: { ...start, x: start.x + 60n }, plane })).toBe(true)
  })
})
