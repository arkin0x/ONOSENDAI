/**
 * makeBlocksClient.test.ts - each blocks client has its own worker: one
 * client's release (TERRAIN closing) never answers another's jobs (TV's) with
 * an error. A stub Worker answers by the same code the real one runs.
 */
import { afterEach, expect, it } from 'vitest'
import { handleBlocks, type BlocksRequest } from '../blocksJob'
import { makeBlocksClient } from '../makeBlocksClient'

class StubWorker {
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  postMessage(req: BlocksRequest): void { setTimeout(() => this.onmessage?.({ data: handleBlocks(req).answer } as MessageEvent), 5) }
  terminate(): void { this.onmessage = null }
}
const had = (globalThis as { Worker?: unknown }).Worker
afterEach(() => { (globalThis as { Worker?: unknown }).Worker = had })

it('one client\'s release leaves the other\'s jobs alone', async () => {
  ;(globalThis as { Worker?: unknown }).Worker = StubWorker
  const field = makeBlocksClient(), tv = makeBlocksClient()
  const base = { x: 0x468ace02468ace024680n, y: 0x13579bdf13579bdf13560n, z: 0x0abcdef0abcdef0abce0n, plane: 0 }
  const fieldJob = field.generateChunk(base, 2)
  const tvJob = tv.generateChunk(base, 2)
  field.release('TERRAIN closed')
  await expect(fieldJob).rejects.toThrow('TERRAIN closed')
  expect((await tvJob).blocks.length).toBe(32768)
})

/** A worker that answers grounds and dies at every mesh. */
let born = 0
class Fragile extends StubWorker {
  constructor() { super(); born++ }
  override postMessage(req: BlocksRequest): void { if (req.type === 'mesh') setTimeout(() => this.onerror?.(), 1); else super.postMessage(req) }
}
const BASE = { x: 0x468ace02468ace024680n, y: 0x13579bdf13579bdf13560n, z: 0x0abcdef0abcdef0abce0n, plane: 0 }
const NONE = [null, null, null, null, null, null] as never

it('a worker that dies at its work is started again, the grounds it held are still made, and the page does none of it', async () => {
  ;(globalThis as { Worker?: unknown }).Worker = Fragile
  born = 0
  const c = makeBlocksClient()
  await c.generateChunk(BASE, 2)
  for (let k = 0; k < 2; k++) {
    const mesh = c.meshChunkAsync(new Uint8Array(32768).fill(1), NONE), ground = c.generateChunk(BASE, 2)
    await expect(mesh).rejects.toThrow('the blocks worker failed')
    expect((await ground).blocks.length).toBe(32768)
  }
  expect(born).toBe(3)
})

it('one that can never work leaves the page to do it, with no crafted shapes', async () => {
  ;(globalThis as { Worker?: unknown }).Worker = Fragile
  born = 0
  const c = makeBlocksClient()
  await expect(c.meshChunkAsync(new Uint8Array(32768), NONE)).rejects.toThrow()
  const blocks = new Uint8Array(32768)
  blocks[0] = 64
  const m = await c.meshChunkAsync(blocks, NONE, { side: 32, blocks: new Uint8Array(48 ** 3).fill(64), at: [0, 0, 0] })
  expect([m.quads, m.craft, born]).toEqual([6, null, 1])
})
