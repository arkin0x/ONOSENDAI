/**
 * nebulaFarWorkerLife.test.tsx - the far-level worker (hooks/useNebulaFar.ts)
 * ends when the last nebula goes (Nebulas off, or the scene gone), and a new
 * one is made when a nebula asks again; React's development double mount
 * keeps it (review of #1326: a worker left running unseen).
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { mount } from '../../test/elementRoot'
import type { ViewAxes } from '../../lib/space'
import type { TerrainVolume } from '../useTerrainVolume'

/** Workers made, each with whether it was ended and what it was asked. */
const made: Array<{ ended: boolean; asks: number }> = []
class FakeWorker {
  me = { ended: false, asks: 0 }
  constructor() { made.push(this.me) }
  addEventListener(): void {}
  postMessage(): void { this.me.asks++ }
  terminate(): void { this.me.ended = true }
}

let useNebulaFar: typeof import('../useNebulaFar').useNebulaFar
beforeAll(async () => {
  vi.stubGlobal('Worker', FakeWorker)
  ;({ useNebulaFar } = await import('../useNebulaFar'))
})
afterAll(() => { vi.unstubAllGlobals() })

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }
const VOLUME: TerrainVolume = { values: new Uint8Array(19 ** 3), radius: 9, centre: { x: 1n << 50n, y: 1n << 50n, z: 1n << 50n }, axes: AXES, scaleExp: 8 }

let probed: TerrainVolume = VOLUME
function Probe(): null {
  useNebulaFar(probed, 1, false)
  return null
}

describe('the far-level worker', () => {
  it('is made on first ask, ends when the last nebula goes, and is made again for the next', async () => {
    const a = await mount(createElement(Probe))
    expect(made).toHaveLength(1)
    expect(made[0].asks).toBe(1)
    // Two at once (a remount on the way): one worker, ended only when both have gone.
    const b = await mount(createElement(Probe))
    expect(made).toHaveLength(1)
    await a.unmount()
    expect(made[0].ended).toBe(false)
    await b.unmount()
    expect(made[0].ended).toBe(true)
    const c = await mount(createElement(Probe))
    expect(made).toHaveLength(2)
    expect(made[1].ended).toBe(false)
    await c.unmount()
    expect(made[1].ended).toBe(true)
  })

  it('outlives React\'s development double mount', async () => {
    const before = made.length
    const m = await mount(createElement(Probe), { strict: true })
    expect(made.length - before).toBe(1)
    expect(made[made.length - 1].ended).toBe(false)
    await m.unmount()
    expect(made[made.length - 1].ended).toBe(true)
  })

  it('is not asked to work anything out from 2^12 up, where the far field is blank', async () => {
    const before = made.length
    const asked = made.reduce((n, w) => n + w.asks, 0)
    for (const scaleExp of [11, 12, 20]) {
      probed = { ...VOLUME, scaleExp }
      const m = await mount(createElement(Probe))
      await m.unmount()
      // 2^11 asks once; 2^12 and 2^20 make no worker and ask nothing: the far levels are none, blank by construction.
      expect(made.length - before).toBe(1)
      expect(made.reduce((n, w) => n + w.asks, 0)).toBe(asked + 1)
    }
    probed = VOLUME
  })
})
