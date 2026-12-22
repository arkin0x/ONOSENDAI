/** fieldWorkers.test.ts - how many workers make TERRAIN's blocks: one, more only while a ship flies, and gone soon after. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { handleBlocks, type BlocksRequest } from '../blocksJob'
import { makeBlocksClient } from '../makeBlocksClient'

const ORIGIN = { x: 0x468ace02468ace024680n, y: 0x13579bdf13579bdf13560n, z: 0x0abcdef0abcdef0abce0n, plane: 0 as const }

beforeEach(() => { vi.resetModules() })
afterEach(() => { vi.unstubAllGlobals() })

const load = async (cores: number, memory?: number): Promise<typeof import('../fieldWorkers')> => {
  vi.stubGlobal('navigator', { hardwareConcurrency: cores, deviceMemory: memory })
  return import('../fieldWorkers')
}

it('takes as many as the device can carry: one extra at most with 4 GB or less, or when it does not say', async () => {
  const { workersFor } = await load(8, 8)
  expect([workersFor(8, 8), workersFor(8, 4), workersFor(8, 2), workersFor(8, undefined), workersFor(6, 8), workersFor(4, 8), workersFor(2, 8)]).toEqual([3, 2, 2, 2, 2, 2, 1])
})

it('has more only while a ship flies, and one again a second after it stops', async () => {
  const f = await load(8, 8)
  const said: number[] = []
  f.onWorkers((n) => said.push(n))
  f.noteFlying(null, 0)
  f.noteFlying(0, 100)
  expect(f.workersNow()).toBe(1)
  f.noteFlying(22, 200)
  expect(f.workersNow()).toBe(3)
  // Backwards is flying too.
  f.noteFlying(-6, 5000)
  f.noteFlying(0, 5900)
  expect(f.workersNow()).toBe(3)
  f.noteFlying(0, 6000)
  expect(f.workersNow()).toBe(1)
  f.noteFlying(64, 7000)
  // Out of the ship.
  f.noteFlying(null, 8000)
  expect(f.workersNow()).toBe(1)
  expect(said).toEqual([3, 1, 3, 1])
})

it('has one at once when the page is hidden', async () => {
  const heard: Array<() => void> = []
  const doc = { hidden: false, addEventListener: (_: string, f: () => void) => { heard.push(f) } }
  vi.stubGlobal('document', doc)
  const f = await load(8, 8)
  f.noteFlying(64, 100)
  expect(f.workersNow()).toBe(3)
  doc.hidden = true
  for (const h of heard) h()
  expect(f.workersNow()).toBe(1)
})

it('starts the extra ones when there is work for them, ends each once its job is done, and loses no job', async () => {
  let alive = 0, peak = 0
  class StubWorker {
    onmessage: ((e: MessageEvent) => void) | null = null
    onerror: (() => void) | null = null
    constructor() { alive++; peak = Math.max(peak, alive) }
    postMessage(req: BlocksRequest): void { setTimeout(() => this.onmessage?.({ data: handleBlocks(req).answer } as MessageEvent), 20) }
    terminate(): void { alive--; this.onmessage = null }
  }
  vi.stubGlobal('Worker', StubWorker)
  const c = makeBlocksClient()
  const jobs = (n: number): Array<Promise<{ blocks: Uint8Array }>> => Array.from({ length: n }, (_, i) => c.generateChunk({ ...ORIGIN, x: ORIGIN.x + 32n * BigInt(i) }, 2))
  await Promise.all(jobs(3))
  expect(peak).toBe(1)
  c.atMost(3)
  const out = jobs(6)
  expect(alive).toBe(3)
  // The ship stops with work still out.
  c.atMost(1)
  expect(alive).toBe(3)
  const done = await Promise.all(out)
  expect(done.every((g) => g.blocks.length === 32768)).toBe(true)
  expect(alive).toBe(1)
  c.release('over')
  expect(alive).toBe(0)
})
