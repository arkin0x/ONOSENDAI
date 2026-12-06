/**
 * walkHedgeMaze.test.ts: a hedge maze never takes the walker between its
 * walls (arkinox, 2026-12-02: "i made a hedge maze and I randomly get sucked
 * into between the walls").
 *
 * A hedge maze laid out of modules on a 4-gibson grid, each module 3.9
 * gibsons across so neighbours never overlap, leaves a gap 0.1 wide between
 * two hedges standing back to back, and at every joint along a corridor a
 * slit 0.1 wide crosses the corridor's hedge. The walker's point is a whole
 * gibson, and on that grid the slits and gaps are centred on whole gibsons:
 * a step measured along the walker's line alone went through the slit into
 * the gap between the two hedges, and walked on inside the hedge. Steps are
 * now measured with the walker's width (store/walkWalls.ts
 * WALKER_HALF_WIDTH). The modules here are plain boxes made for this test,
 * with the same sizes. No network.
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
})

const posted: Array<{ id: number; mode: string; from: { x: bigint; y: bigint; z: bigint }; to: { x: bigint; y: bigint; z: bigint } }> = []
vi.mock('../../lib/workers', () => ({
  postProof: vi.fn((req: (typeof posted)[number]) => { posted.push(req) }),
  cancelProof: vi.fn(),
  setProofHandler: vi.fn(),
}))
vi.mock('../../lib/calibration', async (orig) => {
  const mod = await orig<typeof import('../../lib/calibration')>()
  return { ...mod, recommendedHopHeight: () => 40 }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
vi.mock('../../lib/contacts', () => ({ GENERAL_RELAYS: [], followsOf: async () => [], fetchContacts: async () => [] }))

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { tickFall, useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { SLIT_WIDTH, WALKER_HALF_WIDTH, clearWalls, faceDistance, stepLimit, wallItemsAt, wallsBuilt, type WallItem } from '../walkWalls'
import { walkStep } from '../walkStep'
import { fluidState, resetFluid, tickFluid } from '../walkFluid'
import { useFluidWalk } from '../fluidSwitch'
import { walkFacing } from '../../lib/walkEye'
import { useCalibration } from '../../lib/calibration'
import { withConstrain } from '../../lib/walkConstrain'
import { canonicalQuaternion, type AxisDirection, type Position, type ViewAxes } from '../../lib/space'
import { walkKeyDown, walkKeyUp, walkKeysReleased } from '../../hooks/useKeyboard'

type V3 = [number, number, number]

/** Closed boxes from `lo` to `hi`, in gibsons from the shard's origin, at unit 0 (as walkStep.test.ts builds them), holding a walker. */
function boxes(name: string, list: Array<[V3, V3]>): ShardModel {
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
  return withConstrain({ ...newShard(name), mode: 'solid', vertices, faces }, 'all')
}

/** A hedge module's outer edge and its hedge's inner face, gibsons from its middle; and the hedge's height. */
const EDGE = 1.95
const INNER = 1.2
const TALL = 3.5

/**
 * A hedge module 3.9 across (EDGE), its hedges 0.75 thick and 3.5 tall,
 * with a corridor open on the sides named (`+x`, `-x`, `+z`, `-z`); a post
 * stands in every corner, and a side not open is hedge. None open: a solid
 * block of hedge.
 */
function module(name: string, open: string[]): ShardModel {
  if (open.length === 0) return boxes(name, [[[-EDGE, 0, -EDGE], [EDGE, TALL, EDGE]]])
  const list: Array<[V3, V3]> = []
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = [sx * INNER, sx * EDGE].sort((a, b) => a - b), z = [sz * INNER, sz * EDGE].sort((a, b) => a - b)
    list.push([[x[0], 0, z[0]], [x[1], TALL, z[1]]])
  }
  if (!open.includes('+x')) list.push([[INNER, 0, -INNER], [EDGE, TALL, INNER]])
  if (!open.includes('-x')) list.push([[-EDGE, 0, -INNER], [-INNER, TALL, INNER]])
  if (!open.includes('+z')) list.push([[-INNER, 0, INNER], [INNER, TALL, EDGE]])
  if (!open.includes('-z')) list.push([[-INNER, 0, -EDGE], [INNER, TALL, -INNER]])
  return boxes(name, list)
}

/** A flat lawn whose top is the walker's floor (0), 40 gibsons each way. */
function lawn(): ShardModel {
  return boxes('Lawn', [[[-40, -1, -40], [40, 0, 40]]])
}

/**
 * Two corridors of straight modules side by side, each three modules long
 * along Z (modules at z 0, -4, -8), one at x 0 and one at x 4: back to back
 * along x 2, joints at z -2 and -6.
 */
function corridors(): Array<[ShardModel, V3]> {
  const out: Array<[ShardModel, V3]> = []
  for (const x of [0, 4]) for (const z of [0, -4, -8]) out.push([module(`straight-${x}-${z}`, ['+z', '-z']), [x, 0, z]])
  return out
}

const AT: Position = { x: 1n << 40n, y: 1n << 40n, z: 1n << 40n }
/** The walker's up, as walkStep passes it with gravity along -Y. */
const UP: AxisDirection = { axis: 'y', dir: 1 }
const at = (o: V3, from: Position = AT): Position => ({ x: from.x + BigInt(o[0]), y: from.y + BigInt(o[1]), z: from.z + BigInt(o[2]) })
const wallItem = ([shard, o]: [ShardModel, V3], n: number): WallItem => ({ key: `h${n}-${shard.id}`, at: at(o), height: 84, plane: 1, shard })

async function built(items: WallItem[]): Promise<void> {
  stepLimit(at([0, 0, 0]), 'x', 1, 1n, items)
  await wallsBuilt()
}

describe('hedge modules, step by step (store/walkWalls.ts stepLimit, store/walkStep.ts walkStep)', () => {
  beforeEach(() => clearWalls())

  it('the modules really leave the slit: the walker\'s line alone goes through it at the joint', async () => {
    const items = corridors().map(wallItem)
    await built(items)
    // Measured as before, along the line alone: the joint's slit lets the step through, into the gap at x 2.
    expect(stepLimit(at([1, 0, -2]), 'x', 1, 1n, items).reach).toBe(1n)
    // Beside the joint the hedge holds, as it always did.
    expect(stepLimit(at([1, 0, -1]), 'x', 1, 1n, items).reach).toBe(0n)
    expect(stepLimit(at([1, 0, -3]), 'x', 1, 1n, items).reach).toBe(0n)
  })

  it('a level step is measured with the walker\'s width: no step goes through the slit at any height of the hedge', async () => {
    const items = corridors().map(wallItem)
    await built(items)
    for (const y of [0, 1, 2, 3]) for (const z of [-1, -2, -3, -6]) {
      expect(stepLimit(at([1, y, z]), 'x', 1, 1n, items, false, null, UP).reach).toBe(0n)
      expect(stepLimit(at([-1, y, z]), 'x', -1, 1n, items, false, null, UP).reach).toBe(0n)
      expect(stepLimit(at([3, y, z]), 'x', -1, 1n, items, false, null, UP).reach).toBe(0n)
    }
    // A press is that step, with gravity off and on.
    expect(walkStep(at([1, 0, -2]), 'x', 1, 1n, items, false).to).toEqual(at([1, 0, -2]))
    // The gap between back-to-back hedges is not entered from its open end either (the maze's edge, z 2 at x 2).
    expect(stepLimit(at([2, 0, 2]), 'z', -1, 1n, items, false, null, UP).reach).toBe(0n)
  })

  it('the width narrows nothing else: the corridor\'s side line walks the whole maze, past both joints', async () => {
    const items = corridors().map(wallItem)
    await built(items)
    for (const x of [-1, 0, 1, 3, 4, 5]) {
      // From the module at z 0 to the far module's middle, 8 gibsons, past the joints at -2 and -6.
      expect(walkStep(at([x, 0, 0]), 'z', -1, 8n, items, false).to).toEqual(at([x, 0, -8]))
    }
    // The width is wider than the slit is from its middle (0.05), and narrow: a walker still passes a face 0.15 beside its line.
    expect(WALKER_HALF_WIDTH).toBeGreaterThan(0.05)
    expect(WALKER_HALF_WIDTH).toBeLessThan(0.15)
    const close = [wallItem([boxes('Close', [[[0.15, 0, -6], [1, 3, -2]]]), [0, 0, 0]], 99)]
    await built(close)
    expect(walkStep(at([0, 0, 0]), 'z', -1, 8n, close, false).to).toEqual(at([0, 0, -8]))
  })

  it('a slit of thin walls along the step, open at its mouth, is not walked into: where the step lands is asked too', async () => {
    // Two walls with no thickness, 0.1 apart across x 2, running along -z from z -0.4: the width's side lines pass beside them, never meeting a face.
    const thin = (gap: number, top = 3): WallItem[] => [wallItem([lawn(), [0, 0, 0]], 0), wallItem([boxes('Thin', [[[2 - gap / 2, 0, -3], [2 - gap / 2, top, -0.4]], [[2 + gap / 2, 0, -3], [2 + gap / 2, top, -0.4]]]), [0, 0, 0]], 1)]
    const slit = thin(0.1)
    await built(slit)
    expect(stepLimit(at([2, 0, 0]), 'z', -1, 1n, slit).reach).toBe(1n)
    expect(stepLimit(at([2, 0, 0]), 'z', -1, 1n, slit, false, null, UP).reach).toBe(0n)
    expect(walkStep(at([2, 0, 0]), 'z', -1, 1n, slit, false).to).toEqual(at([2, 0, 0]))
    // A long step stops at its mouth, a gibson short of the first slit gibson, held by the slit's wall.
    expect(stepLimit(at([2, 0, 2]), 'z', -1, 3n, slit, false, null, UP).reach).toBe(2n)
    expect(stepLimit(at([2, 0, 2]), 'z', -1, 3n, slit, false, null, UP).by?.key).toBe(slit[1].key)
    // A coarse step whose landing is past the slit's far end (z -3) stops at the mouth too.
    expect(stepLimit(at([2, 0, 3]), 'z', -1, 8n, slit, false, null, UP).reach).toBe(3n)
    // A walker already in the slit (come down into it) walks out along it, as it always did.
    expect(stepLimit(at([2, 0, -2]), 'z', 1, 3n, slit, false, null, UP).reach).toBe(3n)
    // Walls 0.2 apart are still a slit (SLIT_WIDTH): the walker fits, but no one means to walk there.
    clearWalls()
    const narrow = thin(0.2)
    await built(narrow)
    expect(stepLimit(at([2, 0, 0]), 'z', -1, 1n, narrow, false, null, UP).reach).toBe(0n)
    // The same walls only half a gibson tall are a crack in the ground, open a gibson higher: no slit, it walks in.
    clearWalls()
    const crack = thin(0.1, 0.5)
    await built(crack)
    expect(stepLimit(at([2, 0, 0]), 'z', -1, 2n, crack, false, null, UP).reach).toBe(2n)
    // Walls 0.3 apart are a way: it walks in.
    expect(SLIT_WIDTH).toBeLessThan(0.3)
    clearWalls()
    const wide = thin(0.3)
    await built(wide)
    expect(stepLimit(at([2, 0, 0]), 'z', -1, 2n, wide, false, null, UP).reach).toBe(2n)
  })

  it('a walker already standing in the gap between two hedges walks out of its open end', async () => {
    const items = corridors().map(wallItem)
    await built(items)
    // The gap at x 2 is open at z 1.95: from its middle, out along it.
    expect(stepLimit(at([2, 0, 0]), 'z', 1, 2n, items, false, null, UP).reach).toBe(2n)
  })

  it('a step along the walker\'s up is measured along its line alone, as before', async () => {
    const items = corridors().map(wallItem)
    await built(items)
    // Standing in the gap (as a walker who came down into it before): up and down along it are not held by the width.
    expect(stepLimit(at([2, 0, -2]), 'y', 1, 2n, items, false, null, UP).reach).toBe(2n)
  })

  it('corners, crossings, tees, dead ends and blocks: no level step anywhere in a 3 by 3 maze lands in a slit between hedges', async () => {
    const pieces: Array<[ShardModel, V3]> = []
    const kinds = [['+x', '-z'], ['+x', '-x', '+z', '-z'], [], ['+z', '-z'], ['-x', '+x', '-z'], ['-z']]
    let n = 0
    for (const x of [0, 4, 8]) for (const z of [0, -4, -8]) { pieces.push([module(`p${n}`, kinds[n % kinds.length]), [x, 0, z]]); n++ }
    const items = pieces.map(wallItem)
    await built(items)
    /** In a slit: a face within 0.1 on both sides along a level axis. */
    const slit = (p: Position): boolean => (['x', 'z'] as const).some((a) => {
      const near = (d: 1 | -1): boolean => { const f = faceDistance(p, a, d, items, 1n); return f !== null && f < 0.1 }
      return near(1) && near(-1)
    })
    let alone = 0, wide = 0, open = 0
    for (let x = -2; x <= 10; x++) for (let z = -10; z <= 2; z++) {
      const from = at([x, 0, z])
      if (slit(from)) continue
      for (const [axis, dir] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]] as const) {
        const to = { ...from, [axis]: from[axis] + BigInt(dir) }
        if (!slit(to)) {
          if (stepLimit(from, axis, dir, 1n, items, false, null, UP).reach === 1n) open++
          continue
        }
        if (stepLimit(from, axis, dir, 1n, items).reach === 1n) alone++
        if (stepLimit(from, axis, dir, 1n, items, false, null, UP).reach === 1n) wide++
      }
    }
    // Measured along the line alone, steps went into a slit; with the width, none does, and the open floor still walks.
    expect(alone).toBeGreaterThan(3)
    expect(wide).toBe(0)
    expect(open).toBeGreaterThan(300)
  })
})

/** Right +X, up +Y, toward the camera +Z: 'away' walks -Z. */
const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const worldItemsOriginal = useShards.getState().worldItems

describe('fluid WALK in the hedge maze (store/walkFluid.ts)', () => {
  let start: Position
  let clock = 1_000_000
  const frame = (ms = 16): void => {
    clock += ms
    vi.advanceTimersByTime(ms)
    tickFluid(clock)
    tickFall(clock)
  }
  const key = (code: string) => ({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, preventDefault: () => {} })
  /** Facing `deg` degrees right of -Z, level. */
  const face = (deg: number): void => {
    const r = (deg * Math.PI) / 180
    walkFacing.forward = { x: Math.sin(r), y: 0, z: -Math.cos(r) }
    walkFacing.right = { x: Math.cos(r), y: 0, z: Math.sin(r) }
    walkFacing.valid = true
  }
  const rel = (p: Position = useCyberspace.getState().cursor): V3 => [Number(p.x - start.x), Number(p.y - start.y), Number(p.z - start.z)]
  const done = (req: (typeof posted)[number]) => ({ type: 'done' as const, id: req.id, mode: req.mode as 'hop' | 'sidestep', elapsedMs: 5, ...provedFor(req), terrainK: 3, lca: { x: 1, y: 0, z: 0 }, totalOps: 4 })

  beforeEach(async () => {
    posted.length = 0
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    walkKeysReleased()
    useWalk.getState().exit()
    useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
    useWorkshop.setState({ open: false })
    clearWalls()
    useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
    await useCyberspace.getState().respawn()
    useCyberspace.getState().cancel()
    useCalibration.setState({ cantorMsByHeight: undefined })
    start = { ...useCyberspace.getState().position }
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    resetFluid()
    const plane = useCyberspace.getState().plane as WorldItem['plane']
    const placed: Array<[ShardModel, V3]> = [[lawn(), [0, 0, 0]], ...corridors()]
    const items: WorldItem[] = placed.map(([shard, o], n) => ({ key: `m${n}-${shard.id}`, type: 'shard', at: at(o, start), plane, height: 84, mine: false, shard }))
    useShards.setState({ worldItems: () => items })
  })

  afterEach(() => {
    walkKeysReleased()
    useWalk.getState().exit()
    useFluidWalk.setState({ on: false })
    useShards.setState({ worldItems: worldItemsOriginal })
    walkFacing.valid = false
    resetFluid()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  for (const gravity of [true, false]) {
    for (const deg of [20, 45, -20, -45]) {
      it(`walking down the corridor ${Math.abs(deg)} degrees into its ${deg > 0 ? 'right' : 'left'} hedge, gravity ${gravity ? 'on' : 'off'}: slides along it past both joints, never into the hedge`, async () => {
        face(deg)
        useWalk.getState().setGravity(gravity)
        useWalk.getState().enter()
        useCyberspace.setState({ screenAxes: AXES })
        frame(16)
        await wallsBuilt()
        walkKeyDown(key('KeyW'))
        const side = deg > 0 ? 1 : -1
        let furthest = 0
        let landed = 0
        // Until it reaches the last module's middle (z -8): past it the maze ends and the hedges with it.
        for (let t = 0; t < 4000 && furthest > -8; t += 16) {
          frame(16)
          if (posted.length > landed) await useCyberspace.getState().applyProofMessage(done(posted[landed++]))
          const c = rel()
          // The anchor stays in the corridor, the hedge's side of it at most: never in the gap between hedges, nor past it.
          expect(c[0] * side, `anchor ${c.join(',')}`).toBeLessThanOrEqual(1)
          expect(c[1]).toBe(0)
          // The drawn walker never goes into the hedge, whose face is INNER from the corridor's middle line.
          const drawn = c[0] + fluidState().frac.x
          expect(drawn * side).toBeLessThan(INNER)
          furthest = Math.min(furthest, c[2])
        }
        walkKeyUp('KeyW')
        // It slid down the corridor past both joints (-2, -6), to the last module's middle.
        expect(furthest).toBe(-8)
        // Wherever it stopped, the hedge is still beside it.
        const cs = useCyberspace.getState()
        expect(stepLimit(cs.cursor, 'x', side, 1n, wallItemsAt(cs.plane, cs.cursor), false, null, UP).reach).toBe(0n)
      })
    }
  }
})

/** One face with no thickness, 80 gibsons each way, its height `y(x, z)` (cyberspace axes, gibsons from its origin), holding a walker. */
function surface(name: string, y: (x: number, z: number) => number, cut: number[] = []): ShardModel {
  const xs = [-40, ...cut, 40]
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  const put = (x: number, z: number): number => {
    const t = [x, y(x, z), z].map((v) => Math.round(v * 120))
    const p = t.map((v) => Math.floor(v / 120)) as V3
    const r = t.map((v, n) => v - p[n] * 120) as V3
    vertices.push(r.some((v) => v !== 0) ? { p, t: r, c: [1, 1, 1] } : { p, c: [1, 1, 1] })
    return vertices.length - 1
  }
  // Strips along z (cyberspace), cut along x where `cut` says: a crease is an edge.
  const zs = [-40, ...cut, 40]
  for (let a = 0; a + 1 < xs.length; a++) for (let b = 0; b + 1 < zs.length; b++) {
    const p00 = put(xs[a], zs[b]), p10 = put(xs[a + 1], zs[b]), p11 = put(xs[a + 1], zs[b + 1]), p01 = put(xs[a], zs[b + 1])
    faces.push([p00, p10, p11], [p00, p11, p01])
  }
  return withConstrain({ ...newShard(name), mode: 'solid', vertices, faces }, 'all')
}

describe('ground sloping across a level step never holds it (review of the walker\'s width)', () => {
  beforeEach(() => clearWalls())

  it('a hill tilted both ways: every lane walks its 20 steps, up and down, under gravity', async () => {
    const tilt = (x: number, z: number): number => 0.37 * x + 0.53 * z
    const items = [wallItem([surface('Hill', tilt), [0, 0, 0]], 0)]
    await built(items)
    for (const [axis, dir] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]] as const) {
      for (const lane of [-9, -5, -1, 0, 3, 7, 8, 11, 13]) {
        const x0 = axis === 'x' ? -dir * 10 : lane, z0 = axis === 'z' ? -dir * 10 : lane
        let p = at([x0, Math.floor(tilt(x0, z0)) + 1, z0])
        for (let n = 0; n < 20; n++) p = walkStep(p, axis, dir, 1n, items, true).to
        expect(Number(p[axis] - at([x0, 0, z0])[axis])).toBe(dir * 20)
      }
    }
  })

  it('along the crease of a valley, the walker just over it, at every steepness', async () => {
    for (const steep of [0.25, 0.5, 1]) {
      clearWalls()
      const v = (_x: number, z: number): number => -0.05 + steep * Math.abs(z)
      const items = [wallItem([surface(`Valley ${steep}`, v, [0]), [0, 0, 0]], 0)]
      await built(items)
      let p = at([-10, 0, 0])
      for (let n = 0; n < 20; n++) p = walkStep(p, 'x', 1, 1n, items, true).to
      expect(p).toEqual(at([10, 0, 0]))
      // Gravity off, one long level step along it.
      expect(stepLimit(at([-10, 0, 0]), 'x', 1, 20n, items, false, null, UP).reach).toBe(20n)
    }
  })
})

