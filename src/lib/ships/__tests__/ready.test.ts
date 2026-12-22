/**
 * ready.test.ts - a ship is made ready by a worker (lib/ships/ready.ts) and nothing of it is worked out on the page then;
 * with no worker, or one that fails or never answers, it is drawn as ever.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mesh, Object3D } from 'three'
import type { ShipJob, ShipPart } from '../cutJob'

const workers: FakeWorker[] = []
class FakeWorker {
  onmessage: ((e: { data: ShipPart | null }) => void) | null = null
  onerror: ((e: object) => void) | null = null
  jobs: ShipJob[] = []
  ended = false
  constructor() { workers.push(this) }
  postMessage(job: ShipJob): void { this.jobs.push(job) }
  terminate(): void { this.ended = true }
}

/** Every number of every mesh of a built ship, in order. */
function corners(object: Object3D): Array<[string, number, Float32Array]> {
  const out: Array<[string, number, Float32Array]> = []
  object.traverse((o) => { const g = (o as Mesh).geometry; if (g) for (const [n, a] of Object.entries(g.attributes)) out.push([n, a.itemSize, a.array as Float32Array]) })
  return out
}

beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); workers.length = 0; vi.stubGlobal('Worker', FakeWorker) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const load = async () => ({ ...(await import('../ready')), ...(await import('../cutJob')), ...(await import('../shipDef')), outside: await import('../outside') })
/** Do what the worker was asked, as it would. */
async function answer(w: FakeWorker, job: ShipJob): Promise<void> {
  const { doShipJob } = await import('../cutJob')
  doShipJob(job, (part, transfer) => w.onmessage!({ data: structuredClone(part, { transfer }) as ShipPart }))
  w.onmessage!({ data: null })
}

describe.each(['SKIFF', 'SAILFIN'] as const)('the %s', (which) => {
  it('is not ready until the worker has handed over its parts, and is asked for once', async () => {
    const m = await load(), id = m[which].id
    expect(m.shipReady(id, 'seat')).toBe(false)
    m.prepareShip(id); m.prepareShip(id)
    expect(workers).toHaveLength(1)
    expect(workers[0].jobs).toEqual([{ id, sky: true, views: ['seat', 'lite', 'outside'] }])
    await answer(workers[0], workers[0].jobs[0])
    for (const view of ['seat', 'lite', 'outside'] as const) expect(m.shipReady(id, view)).toBe(true)
    expect(workers[0].ended).toBe(true)
  }, 60_000)

  it('is the same ship corner for corner as one cut on the page, and then the page cuts and bakes nothing', async () => {
    const plain = await load(), id = plain[which].id
    const want = [plain.outside.shipOutside(id)!.build(false), plain.outside.shipOutside(id)!.build(true)].map((s) => corners(s.object))
    vi.resetModules(); workers.length = 0
    const m = await load()
    m.prepareShip(id)
    await answer(workers[0], workers[0].jobs[0])
    const kit = await import('../skiff/kit'), sky = await import('../skiff/sky')
    const cut = vi.spyOn(kit.Kit.prototype, 'add')
    const maps = sky.acquireSky()
    const got = [m.outside.shipOutside(id)!.build(false), m.outside.shipOutside(id)!.build(true)].map((s) => corners(s.object))
    // The fire alone is still cut as each is built: a few small sweeps.
    expect(cut.mock.calls.length).toBeLessThan(20)
    got.forEach((g, i) => { expect(g.length).toBe(want[i].length); g.forEach(([n, size, array], k) => { expect([n, size]).toEqual(want[i][k].slice(0, 2)); expect(array).toEqual(want[i][k][2]) }) })
    const image = (maps[0].image as unknown as Array<{ image: { data: Uint16Array } }>).map((f) => f.image.data)
    expect(image).toEqual(sky.bakeSkyFaces(...sky.SKY_LEVELS[0]))
  }, 60_000)
})

describe('no help from a worker', () => {
  it('none to be had: ready at once', async () => {
    vi.stubGlobal('Worker', undefined)
    const m = await load()
    m.prepareShip(m.SKIFF.id)
    expect(m.shipReady(m.SKIFF.id, 'seat')).toBe(true)
  })
  it('it fails: ready then', async () => {
    const m = await load()
    m.prepareShip(m.SKIFF.id)
    expect(m.shipReady(m.SKIFF.id, 'seat')).toBe(false)
    workers[0].onerror!({})
    expect(m.shipReady(m.SKIFF.id, 'seat')).toBe(true)
  })
  it('it never answers: ready after a while', async () => {
    const m = await load()
    m.prepareShip(m.SKIFF.id)
    vi.advanceTimersByTime(m.WAIT_MS - 1)
    expect(m.shipReady(m.SKIFF.id, 'seat')).toBe(false)
    vi.advanceTimersByTime(2)
    expect(m.shipReady(m.SKIFF.id, 'seat')).toBe(true)
    expect(workers[0].ended).toBe(true)
  })
  it('a second ship asked for meanwhile is done by the same worker, which ends after both', async () => {
    const m = await load()
    m.prepareShip(m.SKIFF.id); m.prepareShip(m.SAILFIN.id)
    expect(workers).toHaveLength(1)
    await answer(workers[0], workers[0].jobs[0])
    expect(workers[0].ended).toBe(false)
    await answer(workers[0], workers[0].jobs[1])
    expect(workers[0].ended).toBe(true)
    expect(m.shipReady(m.SAILFIN.id, 'outside')).toBe(true)
  }, 60_000)
})
