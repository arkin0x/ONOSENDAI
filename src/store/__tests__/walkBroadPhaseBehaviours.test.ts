/**
 * walkBroadPhaseBehaviours.test.ts - what WALK does among walls, with the
 * broad phase picking which shards each question looks at (store/walkWalls.ts
 * wallsNear; owner, 2026-12-16: collision light in the Cyber City). Every
 * scene here stands among forty far shards, so its lists are long enough to
 * be filed (INDEX_MIN), and every answer is asked again looking at every
 * shard, the old way, and must be the same:
 *
 * - walls stop you, one gibson short, and name the wall;
 * - a riser of 1 is climbed in one press under gravity, one of 3 is not;
 * - a lintel over a riser holds the lift; a step down settles onto a floor;
 * - gravity off, you fly at your height and a log holds you (#1207);
 * - gravity along another axis climbs the same way;
 * - a shard with constrain off, still or animated, is walked through;
 * - a shard holds only inside its region;
 * - a sliding platform carries the walker standing on it and publishes
 *   nothing, and stepping off ends contact with exactly one hop;
 * - a lift carries its rider up, publishing nothing.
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

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { rideClock, rideState, tickFall, tickRide, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { INDEX_MIN, clearWalls, entryFor, setWallIndex, setWallTime, stepLimit, wallsLookedAt, type WallItem } from '../walkWalls'
import { standing, walkStep, type WalkStep } from '../walkStep'
import { groundFluid, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { withAnim } from '../../lib/anim'
import { takeWalkTurn } from '../../lib/walkLook'
import { walkFacing } from '../../lib/walkEye'
import { holdEnd, holdStart, setRunKey } from '../walkHold'
import { canonicalQuaternion, type AxisDirection, type AxisName, type Position, type ViewAxes } from '../../lib/space'
import { walkKeysReleased } from '../../hooks/useKeyboard'

type V3 = [number, number, number]

/** Closed boxes from `lo` to `hi`, in gibsons from the shard's origin, at unit 0. Model axes are cyberspace axes. */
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

/** Forty small blocks in a ring 200 to 400 gibsons out: far from every scene, but in its list. */
function fillerOffsets(): V3[] {
  const out: V3[] = []
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * 2 * Math.PI
    const r = 200 + (k % 5) * 50
    out.push([Math.round(Math.cos(a) * r), (k % 7) - 3, Math.round(Math.sin(a) * r)])
  }
  return out
}
const FILLER = (): ShardModel => boxes('Filler', 'all', [[[-1, -1, -1], [1, 1, 1]]])

/** Asks `q` with the broad phase on, and again looking at every shard: the same answer, and the broad phase was asked. */
function bothWays<T>(q: () => T, norm: (t: T) => unknown = (t) => t): T {
  const asked = wallsLookedAt().asked
  setWallIndex(true)
  const near = q()
  expect(wallsLookedAt().asked).toBeGreaterThan(asked)
  setWallIndex(false)
  const full = q()
  setWallIndex(true)
  expect(norm(near)).toEqual(norm(full))
  return near
}
const stepKey = (s: WalkStep): unknown => ({ ...s, by: s.by?.key ?? null })

describe('the step, among many shards', () => {
  /** The shards' origin, in the middle of a region so no clip cuts them. */
  const AT: Position = { x: (1n << 50n) + (1n << 39n), y: (1n << 50n) + (1n << 39n), z: (1n << 50n) + (1n << 39n) }
  const rel = (x: number, y: number, z: number): Position => ({ x: AT.x + BigInt(x), y: AT.y + BigInt(y), z: AT.z + BigInt(z) })
  const off = (p: Position): V3 => [Number(p.x - AT.x), Number(p.y - AT.y), Number(p.z - AT.z)]
  let n = 0
  const item = (shard: ShardModel, at: Position = AT, extra: Partial<WallItem> = {}): WallItem => ({ key: `k${n++}`, at: { ...at }, height: 84, plane: 1, shard, ...extra })
  /** `scene` among the forty far blocks, built. */
  const among = (...scene: WallItem[]): WallItem[] => {
    const items = [...scene, ...fillerOffsets().map((o) => item(FILLER(), rel(...o)))]
    expect(items.length).toBeGreaterThanOrEqual(INDEX_MIN)
    for (const w of items) entryFor(w)
    return items
  }
  const FLOOR: [V3, V3] = [[-10, -1, -10], [10, 0, 10]]
  const press = (from: Position, axis: AxisName, dir: 1 | -1, length: bigint, items: readonly WallItem[], gravity = true, down?: AxisDirection, body?: number): WalkStep =>
    bothWays(() => walkStep(from, axis, dir, length, items, gravity, down, body), stepKey)

  beforeEach(() => {
    clearWalls()
    setWallIndex(true)
  })
  afterEach(() => setWallIndex(true))

  it('walls stop you one gibson short, and name the wall', () => {
    const wall = item(boxes('Wall', 'all', [[[-10, 0, 3], [10, 4, 4]]]))
    const items = among(item(boxes('Floor', 'all', [FLOOR])), wall)
    const s = press(rel(0, 1, 0), 'z', 1, 8n, items)
    expect(off(s.to)).toEqual([0, 1, 2])
    expect(s.by?.key).toBe(wall.key)
    // Gravity off too.
    expect(off(press(rel(0, 1, 0), 'z', 1, 8n, items, false).to)).toEqual([0, 1, 2])
  })

  it('a riser of 1 is climbed in one press under gravity; one of 3 is not, and is named', () => {
    const low = among(item(boxes('Floor', 'all', [FLOOR])), item(boxes('Riser', 'all', [[[-10, 0, 2], [10, 1, 10]]])))
    const up = press(rel(0, 1, 1), 'z', 1, 1n, low)
    expect(off(up.to)).toEqual([0, 2, 2])
    expect(bothWays(() => standing(up.to, low, true))).toBe(true)
    clearWalls()
    const tall = among(item(boxes('Floor', 'all', [FLOOR])), item(boxes('Riser 3', 'all', [[[-10, 0, 2], [10, 3, 10]]])))
    const held = press(rel(0, 1, 1), 'z', 1, 1n, tall)
    expect(off(held.to)).toEqual([0, 1, 1])
    expect(held.by?.shard.name).toBe('Riser 3')
  })

  it('a lintel over a riser holds the lift; a step down settles onto a floor 1 down', () => {
    const lintel = among(item(boxes('Floor', 'all', [FLOOR])), item(boxes('Riser', 'all', [[[-10, 0, 2], [10, 1.5, 10]]])), item(boxes('Lintel', 'all', [[[-10, 1.75, 2], [10, 3.75, 10]]])))
    const s = press(rel(0, 1, 1), 'z', 1, 1n, lintel)
    expect(s.to).toEqual(rel(0, 1, 1))
    expect(s.by?.shard.name).toBe('Riser')
    clearWalls()
    const ledge = among(item(boxes('Upper', 'all', [[[-10, -1, -10], [10, 0, 2]]])), item(boxes('Lower', 'all', [[[-10, -2, 2], [10, -1, 10]]])))
    expect(off(press(rel(0, 1, 2), 'z', 1, 1n, ledge).to)).toEqual([0, 0, 3])
  })

  it('gravity off, you fly at your height and a log holds you (#1207); a body that fits flies in under it', () => {
    const ground: [V3, V3] = [[-10, -2, -10], [10, -0.06, 10]]
    const items = among(item(boxes('Ground', 'all', [ground])), item(boxes('Log', 'all', [[[-10, 0.4, 2], [10, 0.8, 3]]])))
    expect(off(press(rel(0, 0, 1), 'z', 1, 3n, items, false).to)).toEqual([0, 0, 1])
    expect(off(press(rel(0, 0, 1), 'z', 1, 3n, items, false, undefined, 0.4).to)).toEqual([0, 0, 4])
  })

  it('gravity along another axis (down is -x) climbs a log the same way', () => {
    const items = among(item(boxes('Ground', 'all', [[[-2, -10, -10], [-0.06, 10, 10]]])), item(boxes('Log', 'all', [[[0.4, -10, 2], [0.8, 10, 3]]])))
    const down = { axis: 'x', dir: -1 } as const
    expect(bothWays(() => standing(rel(0, 0, 1), items, true, down))).toBe(true)
    expect(off(press(rel(0, 0, 1), 'z', 1, 1n, items, true, down).to)).toEqual([1, 0, 2])
  })

  it('a shard with constrain off, still or animated, is walked through', () => {
    const still = item(boxes('Ghost', 'off', [[[-10, 0, 3], [10, 4, 4]]]))
    const spun = item(withAnim(boxes('Spinner', 'off', [[[-10, 0, 5], [10, 4, 6]]]), [['turn', 'y', 1, 20, 0]]).shard)
    const items = among(item(boxes('Floor', 'all', [FLOOR])), still, spun)
    const s = press(rel(0, 1, 0), 'z', 1, 8n, items)
    expect(off(s.to)).toEqual([0, 1, 8])
    expect(s.by).toBeNull()
  })

  it('a shard holds only inside its region', () => {
    // At height 1 the region is the 2-gibson block holding AT: a face 3 out is outside it, so not drawn and not a wall.
    const cut = item(boxes('Cut', 'all', [[[-10, 3, -10], [10, 4, 10]]]), AT, { height: 1 })
    expect(bothWays(() => stepLimit(AT, 'y', 1, 10n, among(cut)).reach)).toBe(10n)
    clearWalls()
    const whole = item(boxes('Whole', 'all', [[[-10, 3, -10], [10, 4, 10]]]))
    expect(bothWays(() => stepLimit(AT, 'y', 1, 10n, among(whole)).reach)).toBe(2n)
  })
})

describe('moving shards, among many', () => {
  /** Right +X, up +Y, toward the camera +Z. */
  const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
  const worldItemsOriginal = useShards.getState().worldItems
  const T0 = 1_800_000_000
  let clock = 1_000_000
  let worldT = T0
  let start: Position

  /** The world holds these shards (origin `o` gibsons from `start`), and the forty far blocks. */
  function world(...placed: Array<[ShardModel, V3]>): WorldItem[] {
    const plane = useCyberspace.getState().plane as WorldItem['plane']
    const all = [...placed, ...fillerOffsets().map((o): [ShardModel, V3] => [FILLER(), o])]
    const items: WorldItem[] = all.map(([shard, o], n) => ({
      key: `w${n}-${shard.id}`, type: 'shard', at: { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }, plane, height: 84, mine: false, shard,
    }))
    useShards.setState({ worldItems: () => items })
    for (const w of items) entryFor(w as WallItem)
    return items
  }
  function walk(fluid: boolean): void {
    useFluidWalk.setState({ on: fluid, paused: false, resumedAt: 0 })
    useWalk.getState().setGravity(true)
    useWalk.getState().enter()
    useCyberspace.setState({ screenAxes: AXES })
  }
  /** The rig's frame: the ride, fluid WALK, the fall, the drawn feet. */
  function rig(ms = 16): void {
    clock += ms
    worldT += ms / 1000
    vi.advanceTimersByTime(ms)
    tickRide(worldT)
    tickFluid(clock)
    tickFall(clock)
    groundFluid(clock)
  }
  const hops = (): number => useWalk.getState().queue.length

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
    setWallIndex(true)
    setWallTime(T0)
    rideClock.now = () => worldT
    useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
    await useCyberspace.getState().respawn()
    useCyberspace.getState().cancel()
    useCalibration.setState({ cantorMsByHeight: undefined })
    start = { ...useCyberspace.getState().position }
    walkFacing.valid = false
    resetFluid()
    takeWalkTurn()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  })

  afterEach(() => {
    holdEnd('pad:forward')
    setRunKey(false)
    walkKeysReleased()
    useWalk.getState().exit()
    walkFacing.valid = false
    resetFluid()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('a sliding platform carries the walker standing on it, publishing nothing; stepping off ends contact with exactly one hop', () => {
    const platform: [V3, V3] = [[-3.5, -1, -3.5], [3.5, 0, 3.5]]
    world([boxes('Floor', 'all', [[[-30, -12, -30], [30, -11, 30]]]), [0, 0, 0]], [withAnim(boxes('Platform', 'all', [platform]), [['slide', 'x', 480, 1, 6, 0]]).shard, [0, -1, 0]])
    walk(true)
    walkFacing.forward = { x: 0, y: 0, z: -1 }
    walkFacing.right = { x: 1, y: 0, z: 0 }
    walkFacing.valid = true
    for (let k = 0; k < 10 && !rideState(); k++) rig()
    expect(rideState()?.on).toBe(true)
    const asked = wallsLookedAt().asked
    for (let k = 0; k < 150; k++) { rig(); expect(rideState()?.on).toBe(true) }
    // The broad phase answered the frames' questions.
    expect(wallsLookedAt().asked).toBeGreaterThan(asked)
    expect(hops()).toBe(0)
    walkFacing.forward = { x: 1, y: 0, z: 0 }
    walkFacing.right = { x: 0, y: 0, z: 1 }
    holdStart('pad:forward', { fwd: 1, strafe: 0, vert: 0 })
    for (let k = 0; k < 200 && rideState(); k++) rig()
    holdEnd('pad:forward')
    expect(rideState()).toBeNull()
    expect(hops()).toBe(1)
  })

  it('a lift carries its rider up, publishing nothing', async () => {
    const lift = withAnim(boxes('Lift', 'all', [[[-1.5, -1, -1.5], [1.5, 0, 1.5]]]), [['lift', 'y', 1920, 20, 1, 15, 0]]).shard
    const items = world([lift, [0, -1, 0]], [boxes('Pit', 'all', [[[-30, -31, -30], [30, -30, 30]]]), [0, -1, 0]])
    walk(false)
    for (let n = 0; n < 20; n++) await Promise.resolve()
    expect(useWalk.getState().falling).toBe(false)
    while (worldT + 1e-9 < T0 + 5.25) {
      clock += 16
      worldT += 0.016
      tickRide(worldT)
      tickFall(clock)
    }
    expect(rideState()?.item.host).toBe(items[0].key)
    expect(Number(useCyberspace.getState().cursor.y - start.y)).toBe(8)
    expect(posted).toHaveLength(0)
  })
})
