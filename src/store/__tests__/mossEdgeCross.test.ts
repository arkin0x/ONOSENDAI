/**
 * mossEdgeCross.test.ts - over a Mossweave edge, the walk's crossing (store/useWalk.ts fluidCross), with the real walk
 * and real floors: when the corner hook says the step goes over an edge, the step is one gibson level the way of the
 * edge and one more the way that was down, whatever floor lies one or two lower past the edge. The owner, 2026-12-26:
 * "behavior is different when there is another floor below versus not". Before, the walk's own step settled onto a
 * floor one or two lower and the roll started from there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Every ask of the hop cost, counted: the fall search is 85 of them. */
const costAsks = vi.hoisted(() => ({ n: 0 }))
vi.mock('cyberspace-core', async (orig) => {
  const mod = await orig<typeof import('cyberspace-core')>()
  return { ...mod, estimateHopCost: (...a: Parameters<typeof mod.estimateHopCost>) => { costAsks.n++; return mod.estimateHopCost(...a) } }
})

vi.hoisted(() => {
  // One fixed identity, so one fixed spawn (identity IS position): with a
  // fresh key each run, about 1 spawn in 230 has no cap that puts a big
  // boundary 16 to 4095 gibsons under it (capNear), and (C) failed at random.
  // A throwaway key, only ever used here.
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
/** The machine's hop ceiling, which sets the walk's segment budget (h <= hopHeight - 3 here). */
const ceiling = vi.hoisted(() => ({ hopHeight: 40 }))
vi.mock('../../lib/calibration', async (orig) => {
  const mod = await orig<typeof import('../../lib/calibration')>()
  return { ...mod, recommendedHopHeight: () => ceiling.hopHeight }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  // Offline under these overrides too: no live relay is ever asked (src/test/offlineRelay.ts).
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { clearWalls } from '../walkWalls'
import { canonicalQuaternion, type Position, type ViewAxes } from '../../lib/space'
import { fallState, fluidCross, setCornerHook, useWalk, type CornerHook } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useToast } from '../useToast'
import { useWorkshop } from '../useWorkshop'
import { useCalibration } from '../../lib/calibration'
import { withConstrain, type Constrain } from '../../lib/walkConstrain'
import { clearStepPushes, stepPushes } from '../stepPush'

/** Right +X, up +Y, toward the camera +Z: 'away' walks -Z. Level, as GRAVITY keeps the keys. */
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

const worldItemsOriginal = useShards.getState().worldItems

type V3 = [number, number, number]

/** Closed boxes from `lo` to `hi`, in gibsons from the shard's origin, at unit 0 (as walkStep.test.ts builds them). */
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

/** The world holds exactly these shards, each with its origin `o` gibsons from `start`. */
function world(start: Position, ...placed: Array<[ShardModel, V3]>): WorldItem[] {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: WorldItem[] = placed.map(([shard, o], n) => ({
    key: `w${n}-${shard.id}`, type: 'shard', at: { x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) }, plane, height: 84, mine: false, shard,
  }))
  useShards.setState({ worldItems: () => items })
  return items
}

/**
 * A ledge whose top is 1 under the walker, ending half a gibson behind it
 * (-Z), and a floor `drop` further down that runs on past the edge. 'away'
 * steps off. The shards' origin is 1 under the walker.
 */
const LEDGE: [V3, V3] = [[-10, -1, -0.5], [10, 0, 10]]
const lowFloor = (drop: number): [V3, V3] => [[-10, -drop - 1, -20], [10, -drop, 10]]

/** Where the walker is, from where it started. */
function at(start: Position, p: Position = useCyberspace.getState().cursor): V3 {
  return [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]
}

/** The clock the walk runs on. */
const clock = 1_000_000

let start: Position

beforeEach(async () => {
  posted.length = 0
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  ceiling.hopHeight = 40
  useWalk.getState().exit()
  useWalk.getState().setGravity(false)
  useWalk.getState().setHardGravity(false)
  useShards.setState({ worldItems: worldItemsOriginal })
  useWorkshop.setState({ open: false })
  clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  useCalibration.setState({ cantorMsByHeight: undefined })
  useToast.setState({ toast: null })
  start = { ...useCyberspace.getState().position }
})

afterEach(() => {
  setCornerHook(null)
  vi.restoreAllMocks()
})

/** Into WALK with the level keys, gravity as asked. */
function walk(gravity: boolean): void {
  useWalk.getState().setGravity(gravity)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: AXES })
}


describe('rows 3, 4 and 6: over an edge the walk steps level and then down the side, whatever floor lies past the edge', () => {
  const AWAY = { axis: 'z', dir: -1 } as const
  /** A hook that sends every step over the edge, the way the walk is going; what it was asked, and its turns. */
  function overHook(): { asked: Array<{ to: V3; floored: boolean; main: unknown }>; turns: number } {
    const seen = { asked: [] as Array<{ to: V3; floored: boolean; main: unknown }>, turns: 0 }
    const hook: CornerHook = (_from, to, _g, floored, main) => { seen.asked.push({ to: at(start, to), floored, main: { ...main } }); return { along: { axis: 'z', dir: -1 }, turn: () => { seen.turns++ } } }
    setCornerHook(hook)
    return seen
  }

  it('the same step with a floor one lower, two lower, five lower, and none at all', () => {
    for (const drop of [1, 2, 5, 0]) {
      useWalk.getState().exit()
      clearWalls()
      useCyberspace.setState({ cursor: { ...start }, position: { ...start } })
      world(start, ...(drop ? [[boxes('Ledge', 'all', [LEDGE, lowFloor(drop)]), [0, -1, 0]] as [ShardModel, V3]] : [[boxes('Ledge', 'all', [LEDGE]), [0, -1, 0]] as [ShardModel, V3]]))
      walk(true)
      const seen = overHook()
      const r = fluidCross(AWAY, null)
      expect(r.kind, `floor ${drop} lower`).toBe('moved')
      // One level out over the edge and one down its side: never the settle onto the floor past it.
      expect(r.kind === 'moved' && at(start, r.to), `floor ${drop} lower`).toEqual([0, -1, -1])
      expect(r.kind === 'moved' && r.rolled, `floor ${drop} lower`).toEqual({ along: { axis: 'z', dir: -1 }, down: { axis: 'y', dir: -1 } })
      expect(at(start), `floor ${drop} lower`).toEqual([0, -1, -1])
      expect(seen.turns).toBe(1)
      // The hook was asked of the walk's own step: settled onto a floor one or two lower, level over anything deeper; and told the way walked.
      expect(seen.asked[0], `floor ${drop} lower`).toEqual({ to: [0, drop === 1 || drop === 2 ? -drop : 0, -1], floored: drop === 1 || drop === 2, main: AWAY })
      // Nothing falls in between.
      expect(fallState()).toBeNull()
    }
  })

  it('a hook that says go leaves the walk\'s own step: settled onto the floor one lower', () => {
    world(start, [boxes('Ledge', 'all', [LEDGE, lowFloor(1)]), [0, -1, 0]])
    walk(true)
    setCornerHook(() => 'go')
    const r = fluidCross(AWAY, null)
    expect(r.kind === 'moved' && at(start, r.to)).toEqual([0, -1, -1])
    expect(r.kind === 'moved' && r.rolled).toBeFalsy()
    world(start, [boxes('Ledge', 'all', [LEDGE, lowFloor(2)]), [0, -1, 0]])
  })

  it('a hook that says stop holds the walk where it is, as a wall does', () => {
    world(start, [boxes('Ledge', 'all', [LEDGE, lowFloor(2)]), [0, -1, 0]])
    walk(true)
    setCornerHook(() => 'stop')
    expect(fluidCross(AWAY, null)).toEqual({ kind: 'held', by: true })
    expect(at(start)).toEqual([0, 0, 0])
  })

  it('a look ahead (a probe) over an edge moves nothing and turns nothing', () => {
    world(start, [boxes('Ledge', 'all', [LEDGE, lowFloor(1)]), [0, -1, 0]])
    walk(true)
    const seen = overHook()
    const r = fluidCross(AWAY, null, false, true)
    expect(r.kind === 'moved' && at(start, r.to)).toEqual([0, 0, -1])
    expect(at(start)).toEqual([0, 0, 0])
    expect(seen.turns).toBe(0)
  })
})

// The owner, 2026-12-28: "bug: mossweave does not work in non-fluid walk mode". The step WALK's press (fluid off, as
// every test here starts) asks the same corner hook as fluidCross, with its own way as the push, and notes each way it
// pushed and did not go (store/stepPush.ts), which Mossweave's walls read (store/mossCaught.ts).
describe('the step WALK: a press asks Mossweave\'s corners and notes its pushes, as fluid WALK does', () => {
  beforeEach(() => { clearStepPushes() })

  it('over an edge: one level out and one down the side, the turn made once, the press\'s way as the push, and one segment for it', () => {
    world(start, [boxes('Ledge', 'all', [LEDGE, lowFloor(1)]), [0, -1, 0]])
    walk(true)
    const seen = { asked: [] as unknown[], turns: 0 }
    setCornerHook((_from, to, _g, floored, main, wish) => { seen.asked.push({ to: at(start, to), floored, main: { ...main }, wish: wish && { ...wish } }); return { along: { axis: 'z', dir: -1 }, turn: () => { seen.turns++ } } })
    useWalk.getState().press('away')
    expect(at(start)).toEqual([0, -1, -1])
    expect(seen.turns).toBe(1)
    expect(seen.asked).toEqual([{ to: [0, -1, -1], floored: true, main: { axis: 'z', dir: -1 }, wish: { x: 0, y: 0, z: -1 } }])
    expect(fallState()).toBeNull()
    // One straight segment from where you stood to the side of the edge: the chain sees whole gibsons, one hop.
    const open = useWalk.getState().open
    expect(open && [at(start, open.from), at(start, open.end)]).toEqual([[0, 0, 0], [0, -1, -1]])
  })

  it('a hook that says stop holds the press where it is, and the way it pushed is noted', () => {
    world(start, [boxes('Ledge', 'all', [LEDGE, lowFloor(2)]), [0, -1, 0]])
    walk(true)
    setCornerHook(() => 'stop')
    useWalk.getState().press('away')
    expect(at(start)).toEqual([0, 0, 0])
    expect(useWalk.getState().open).toBeNull()
    expect(typeof stepPushes().get('z-')).toBe('number')
  })

  it('a press a wall holds notes the way it pushed; a press that goes notes nothing', () => {
    world(start, [boxes('Room', 'all', [[[-10, -1, -10], [10, 0, 10]], [[-10, 0, -1.5], [10, 3, -0.5]]]), [0, -1, 0]])
    walk(true)
    useWalk.getState().press('right')
    expect(at(start)).toEqual([1, 0, 0])
    expect(stepPushes().size).toBe(0)
    useWalk.getState().press('away')
    expect(at(start)).toEqual([1, 0, 0])
    expect([...stepPushes().keys()]).toEqual(['z-'])
  })

  it('with nothing set, the press is the walk\'s own as ever: settled onto the floor one lower', () => {
    world(start, [boxes('Ledge', 'all', [LEDGE, lowFloor(1)]), [0, -1, 0]])
    walk(true)
    useWalk.getState().press('away')
    expect(at(start)).toEqual([0, -1, -1])
  })
})
