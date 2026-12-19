/** A worker that keeps failing is not restarted on every request: the wait doubles, and an answer clears it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let made = 0
let behaviour: 'fail' | 'answer' = 'fail'

class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null
  onerror: ((e: { preventDefault(): void }) => void) | null = null
  constructor() { made++ }
  postMessage(msg: { id: number }): void {
    queueMicrotask(() => {
      if (behaviour === 'fail') this.onerror?.({ preventDefault() {} })
      else this.onmessage?.({ data: { id: msg.id, residents: [], targets: [] } } as unknown as MessageEvent)
    })
  }
  terminate(): void {}
}

const REQ = { plane: 0, boxes: [], heights: [], hashes: [] } as never

describe('sprites worker client back-off', () => {
  let now = 1000
  beforeEach(() => {
    vi.resetModules()
    made = 0
    behaviour = 'fail'
    now = 1000
    vi.stubGlobal('Worker', FakeWorker)
    vi.spyOn(performance, 'now').mockImplementation(() => now)
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('waits before starting a new worker after a failure, doubling each time', async () => {
    const { computeSprites } = await import('../client')
    expect(await computeSprites(REQ)).toBeNull()
    expect(made).toBe(1)
    for (let i = 0; i < 100; i++) expect(await computeSprites(REQ)).toBeNull()
    expect(made).toBe(1)
    now += 2001
    expect(await computeSprites(REQ)).toBeNull()
    expect(made).toBe(2)
    now += 2001
    await computeSprites(REQ)
    expect(made).toBe(2)
    now += 2000
    await computeSprites(REQ)
    expect(made).toBe(3)
  })

  it('an answer clears the failures', async () => {
    const { computeSprites } = await import('../client')
    await computeSprites(REQ)
    now += 2001
    behaviour = 'answer'
    expect(await computeSprites(REQ)).not.toBeNull()
    behaviour = 'fail'
    await computeSprites(REQ)
    expect(made).toBe(2)
    now += 2001
    await computeSprites(REQ)
    expect(made).toBe(3)
  })
})
