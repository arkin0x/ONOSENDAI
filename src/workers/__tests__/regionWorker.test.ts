/**
 * regionWorker.test.ts - the region worker file itself: a height it cannot
 * compute is skipped, and every other height still comes, then `done`.
 *
 * On Safari and Firefox (BigInts capped at 2^20 bits) the height-12 key of
 * every discovery scan threw, the worker answered `error` for the whole
 * request, and discovery threw the twelve keys it had away: nothing was ever
 * found there, the tutorial's chest included (arkinox, 2026-12-01). The
 * engine's own words stand in for it here.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegionRequest, RegionResponse } from '../region.worker'

const JSC = 'Out of memory: BigInt generated from this operation is too big'

interface FakeSelf { onmessage?: (m: { data: RegionRequest }) => void; postMessage: (r: RegionResponse) => void }

let posted: RegionResponse[]

beforeEach(() => {
  posted = []
  const fakeSelf: FakeSelf = { postMessage: (r) => { posted.push(r) } }
  vi.stubGlobal('self', fakeSelf)
  vi.resetModules()
  vi.doMock('../../lib/shardCrypto', () => ({
    regionKeyAt: (_at: unknown, h: number) => {
      if (h === 12) throw new Error(JSC)
      return { key: new Uint8Array(32).fill(h), lookupId: `lookup-${h}` }
    },
  }))
})

afterEach(() => {
  vi.doUnmock('../../lib/shardCrypto')
  vi.unstubAllGlobals()
})

const scan = (heights: number[]): { data: RegionRequest } => ({ data: { id: 7, x: '1', y: '2', z: '3', heights, maxComputeHeight: 20 } })

describe('region worker', () => {
  it('skips a height it cannot compute and still answers every other one, then done', async () => {
    await import('../region.worker')
    const self = globalThis.self as unknown as FakeSelf
    self.onmessage!(scan(Array.from({ length: 13 }, (_, h) => 12 - h)))
    const keys = posted.filter((m) => m.type === 'key').map((m) => m.type === 'key' && m.key.height)
    expect(keys).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(posted.filter((m) => m.type === 'error')).toEqual([])
    expect(posted.at(-2)).toEqual({ type: 'skip', id: 7, height: 12, message: JSC })
    expect(posted.at(-1)).toEqual({ type: 'done', id: 7 })
  })

  it('goes on past a failed height in the middle', async () => {
    await import('../region.worker')
    const self = globalThis.self as unknown as FakeSelf
    self.onmessage!(scan([11, 12, 13]))
    expect(posted.map((m) => m.type)).toEqual(['key', 'skip', 'key', 'done'])
  })

  it('refuses a request whose coordinate is not a number, and says nothing more for it', async () => {
    await import('../region.worker')
    const self = globalThis.self as unknown as FakeSelf
    self.onmessage!({ data: { id: 3, x: 'not a number', y: '0', z: '0', heights: [0, 1], maxComputeHeight: 20 } })
    expect(posted).toHaveLength(1)
    expect(posted[0].type).toBe('error')
  })
})
