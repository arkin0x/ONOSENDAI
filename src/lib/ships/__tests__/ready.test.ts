/**
 * ready.test.ts - a ship is made ready by a worker (lib/ships/ready.ts) and nothing of it is worked out on the page then;
 * with no worker, or one that fails or never answers, it is drawn as ever.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mesh, Object3D } from 'three'
import type { ShipPart, ShipWant } from '../cutJob'

const workers: FakeWorker[] = []
class FakeWorker {
  onmessage: ((e: { data: ShipPart | null }) => void) | null = null
  onerror: ((e: object) => void) | null = null
  wants: ShipWant[] = []
  ended = false
  constructor() { workers.push(this) }
  postMessage(want: ShipWant): void { this.wants.push(want) }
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
/** The worker answers what it was given last. */
async function answer(w: FakeWorker): Promise<void> {
  const { doShipWant } = await import('../cutJob')
  const done = doShipWant(w.wants[w.wants.length - 1])!
  w.onmessage!({ data: structuredClone(done.part, { transfer: done.transfer }) as ShipPart })
}
/** Until it is given nothing more. */
async function answerAll(w: FakeWorker): Promise<void> { while (!w.ended) await answer(w) }
const named = (w: FakeWorker): string[] => w.wants.map((x) => ('sky' in x ? 'sky' : `${x.id} ${x.view}`))

describe.each(['SKIFF', 'SAILFIN'] as const)('the %s', (which) => {
  it('is not ready until the worker has handed over its parts, and is asked for once', async () => {
    const m = await load(), id = m[which].id
    expect(m.shipReady(id, 'seat')).toBe(false)
    m.prepareShip(id); m.prepareShip(id)
    expect(workers).toHaveLength(1)
    await answerAll(workers[0])
    expect(named(workers[0])).toEqual(['sky', `${id} seat`, `${id} lite`, `${id} outside`])
    expect(workers).toHaveLength(1)
    for (const view of ['seat', 'lite', 'outside'] as const) expect(m.shipReady(id, view)).toBe(true)
    expect(workers[0].ended).toBe(true)
  }, 60_000)

  it('is the same ship corner for corner as one cut on the page, and then the page cuts and bakes nothing', async () => {
    const plain = await load(), id = plain[which].id
    const want = [plain.outside.shipOutside(id)!.build(false), plain.outside.shipOutside(id)!.build(true)].map((s) => corners(s.object))
    vi.resetModules(); workers.length = 0
    const m = await load()
    m.prepareShip(id)
    await answerAll(workers[0])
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
  it('the page stands still or is out of sight for long: the worker is not given up on', async () => {
    const m = await load(), id = m.SKIFF.id
    m.prepareShip(id)
    // Five seconds pass, then a minute in which nothing ran, twice over.
    vi.advanceTimersByTime(m.WAIT_MS - 1000)
    for (let i = 0; i < 2; i++) { vi.setSystemTime(Date.now() + 60_000); vi.advanceTimersByTime(1000) }
    expect(m.shipReady(id, 'seat')).toBe(false)
    expect(workers[0].ended).toBe(false)
    await answerAll(workers[0])
    expect(m.shipReady(id, 'outside')).toBe(true)
    expect(workers).toHaveLength(1)
  }, 60_000)
})

describe('two ships on the bar', () => {
  it('one worker does both, both cockpits first and the sky once, and then it goes', async () => {
    const m = await load(), a = m.SKIFF.id, b = m.SAILFIN.id
    m.prepareShip(a); m.prepareShip(b)
    await answerAll(workers[0])
    expect(workers).toHaveLength(1)
    expect(named(workers[0])).toEqual(['sky', `${a} seat`, `${b} seat`, `${a} lite`, `${b} lite`, `${a} outside`, `${b} outside`])
  }, 60_000)

  it('sat down in the second one, its cockpit is next, whatever was asked for first, and then the rest of it', async () => {
    const m = await load(), a = m.SKIFF.id, b = m.SAILFIN.id
    m.prepareShip(a); m.prepareShip(b)
    m.sitInShip(b)
    await answer(workers[0]); await answer(workers[0])
    expect(m.shipReady(b, 'seat')).toBe(true)
    expect(m.shipReady(a, 'seat')).toBe(false)
    await answerAll(workers[0])
    expect(named(workers[0])).toEqual(['sky', `${b} seat`, `${a} seat`, `${b} lite`, `${b} outside`, `${a} lite`, `${a} outside`])
  }, 60_000)

  it('nobody sits without a cockpit for longer than the wait, however busy the worker is: it is drawn as ever then', async () => {
    const m = await load(), a = m.SKIFF.id, b = m.SAILFIN.id
    m.prepareShip(a)
    m.sitInShip(b)
    vi.advanceTimersByTime(m.WAIT_MS - 1000)
    await answer(workers[0])
    vi.advanceTimersByTime(999)
    expect(m.shipReady(b, 'seat')).toBe(false)
    vi.advanceTimersByTime(2)
    expect(m.shipReady(b, 'seat')).toBe(true)
    // The other ship's, and yours seen from outside, still come from the worker.
    expect(m.shipReady(a, 'seat')).toBe(false)
    expect(m.shipReady(b, 'outside')).toBe(false)
    expect(workers[0].ended).toBe(false)
    m.sitInShip(null)
    expect(m.shipReady(b, 'seat')).toBe(false)
    await answerAll(workers[0])
    expect(m.shipReady(b, 'seat')).toBe(true)
  }, 60_000)
})
