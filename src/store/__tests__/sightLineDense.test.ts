/**
 * sightLineDense.test.ts - movement anchoring's line-of-sight question
 * (store/walkWalls.ts sightLine, DECK-0003 §1.12) in a dense build: 342
 * pillars, each its own shard, round a 90-gibson diagonal that is clear. WALK
 * asks it every step of a walk, so it must be cheap and make no garbage: the
 * shards whose walls' box the segment misses are passed by in floats, with
 * nothing made, before any bigint. And what it answers is exact: a line that
 * ends on a face, or on an edge, crosses it; one that starts on it does not;
 * one along a floor's face is not held by it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import v8 from 'node:v8'
import vm from 'node:vm'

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
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { useShards, type WorldItem } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { clearWalls, sightLine, wallItemsAt, wallsBuilt } from '../walkWalls'
import { withConstrain } from '../../lib/walkConstrain'
import { canonicalQuaternion, type Position } from '../../lib/space'
import { afterFirst } from '../../test/leastOf'

type V3 = [number, number, number]
const worldItemsOriginal = useShards.getState().worldItems

function box(name: string, lo: V3, hi: V3): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const faces: Array<[number, number, number]> = []
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) vertices.push({ p: [x, y, z], c: [1, 1, 1] })
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) faces.push([a, b, c], [a, c, d])
  return withConstrain({ ...newShard(name), mode: 'solid', vertices, faces }, 'all')
}

let start: Position
const at = (o: V3): Position => ({ x: start.x + BigInt(o[0]), y: start.y + BigInt(o[1]), z: start.z + BigInt(o[2]) })

function world(placed: Array<[ShardModel, V3]>): void {
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: WorldItem[] = placed.map(([shard, o], n) => ({ key: `p${n}-${shard.id}`, type: 'shard', at: at(o), plane, height: 84, mine: true, shard }))
  useShards.setState({ worldItems: () => items })
}

async function built(placed: Array<[ShardModel, V3]>): Promise<ReturnType<typeof wallItemsAt>> {
  world(placed)
  useWalk.getState().enter()
  await wallsBuilt()
  return wallItemsAt(useCyberspace.getState().plane, start)
}

beforeEach(async () => {
  useWalk.getState().exit()
  useShards.setState({ worldItems: worldItemsOriginal })
  useWorkshop.setState({ open: false })
  clearWalls()
  useCyberspace.setState({ cloudPrefs: { ...useCyberspace.getState().cloudPrefs, mode: 'off' }, scaleExp: 0, view: canonicalQuaternion() })
  await useCyberspace.getState().respawn()
  useCyberspace.getState().cancel()
  start = { ...useCyberspace.getState().position }
})

afterEach(() => {
  useWalk.getState().exit()
  useShards.setState({ worldItems: worldItemsOriginal })
})

/** 342 pillars, 2 by 2 and 6 high, on a grid 6 apart either side of the diagonal (x = z) from 0 to 90, none on it. */
function pillars(): Array<[ShardModel, V3]> {
  const out: Array<[ShardModel, V3]> = []
  for (let x = -54; x <= 144 && out.length < 342; x += 6) for (let z = -54; z <= 144 && out.length < 342; z += 6) {
    // Off the line x = z (and its gibson either side): the diagonal is clear.
    if (Math.abs(x - z) < 6) continue
    out.push([box(`pillar ${x},${z}`, [0, 0, 0], [2, 6, 2]), [x, 0, z]])
  }
  return out
}

const gcNow = ((): (() => void) => {
  v8.setFlagsFromString('--expose_gc')
  return vm.runInNewContext('gc') as () => void
})()

describe('sightLine in a dense build', () => {
  it('342 pillars round a clear 90-gibson diagonal: clear, fast, and nothing made per call', async () => {
    const placed = pillars()
    expect(placed).toHaveLength(342)
    const items = await built(placed)
    const from = at([0, 1, 0]), to = at([90, 1, 90])
    expect(sightLine(from, to, items)).toBeNull()
    // Warm (the index is made once), then time it.
    for (let n = 0; n < 200; n++) sightLine(from, to, items)
    // The best of ten rounds: a pause of the machine's own lands in some of them, a slow sightLine in all.
    let each = Infinity
    for (let round = 0; round < 10; round++) {
      const t0 = performance.now()
      for (let n = 0; n < 100; n++) sightLine(from, to, items)
      each = Math.min(each, (performance.now() - t0) / 100)
    }
    // About 7 µs here (it was 2 ms with a bigint pass over every shard near the line, and 7.7 KB made a call).
    expect(each).toBeLessThan(0.1)
    // Garbage: what 2,000 calls leave on the heap before any collection, against a collected start.
    const made = (): number => {
      gcNow()
      const before = process.memoryUsage().heapUsed
      for (let n = 0; n < 2_000; n++) sightLine(from, to, items)
      return (process.memoryUsage().heapUsed - before) / 2_000
    }
    // The three bigint differences it starts from are all it makes: nothing for any of the 342 pillars.
    expect(await afterFirst(made, 256)).toBeLessThan(256)
  })

  it('a pillar on the diagonal blocks it, as the float pass-by never hides a wall', async () => {
    const placed = pillars()
    placed[0] = [box('on the line', [0, 0, 0], [2, 6, 2]), [44, 0, 44]]
    const items = await built(placed)
    expect(sightLine(at([0, 1, 0]), at([90, 1, 90]), items)?.by?.shard.name).toBe('on the line')
  })
})

describe('where a line ends (DECK-0003 §1.12: a walker never lands on a wall)', () => {
  it('a line that ends exactly on a face crosses it; one that starts on it does not', async () => {
    const items = await built([[box('Wall', [0, 0, 0], [2, 6, 2]), [10, 0, 0]]])
    // The wall's near face is x = 10.
    expect(sightLine(at([0, 1, 1]), at([10, 1, 1]), items)?.by?.shard.name).toBe('Wall')
    expect(sightLine(at([0, 1, 1]), at([9, 1, 1]), items)).toBeNull()
    // Standing on it at the start: not held by it.
    expect(sightLine(at([12, 1, 1]), at([20, 1, 1]), items)).toBeNull()
  })

  it('a line that ends exactly on an edge or a corner crosses it', async () => {
    const items = await built([[box('Post', [0, 0, 0], [2, 6, 2]), [2, 0, 2]]])
    // The post's corner column is at (2, *, 2): a diagonal from the origin ending on it.
    expect(sightLine(at([0, 1, 0]), at([2, 1, 2]), items)?.by?.shard.name).toBe('Post')
    expect(sightLine(at([0, 1, 0]), at([1, 1, 1]), items)).toBeNull()
    // Its top edge, from above and beside.
    expect(sightLine(at([0, 8, 2]), at([2, 6, 2]), items)?.by?.shard.name).toBe('Post')
  })

  it("a line along a floor's face, ending on the floor, is not held by it", async () => {
    const items = await built([[box('Floor', [-40, -1, -40], [40, 0, 40]), [0, 0, 0]]])
    expect(sightLine(at([0, 0, 0]), at([30, 0, 20]), items)).toBeNull()
    // From above, ending on it: a walker never lands on a wall.
    expect(sightLine(at([0, 4, 0]), at([5, 0, 5]), items)?.by?.shard.name).toBe('Floor')
    // Standing on it, the start excused, up and away: clear.
    expect(sightLine(at([0, 0, 0]), at([5, 4, 5]), items)).toBeNull()
  })
})
