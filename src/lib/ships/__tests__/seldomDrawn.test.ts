/**
 * seldomDrawn.test.ts - the ship a gravity well reflects while you sit in it is drawn a few times a second at most, on any
 * device. The ships time themselves as they are drawn, and five slow seconds move every ship, your cockpit with them, to
 * the simple look for the rest of the visit (skiff/quality.ts): the reflection's copy is no part of that.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Object3D, WebGLRenderer } from 'three'

/** Draw `object` every `ms` for `seconds`, on a clock of our own. */
let now = 0
function drawn(object: Object3D, ms: number, seconds: number): void {
  const gl = { properties: { get: () => undefined } } as unknown as WebGLRenderer
  for (let t = 0; t < seconds * 1000; t += ms) {
    now += ms
    object.traverse((o) => (o.onBeforeRender as unknown as (r: WebGLRenderer) => void)(gl))
  }
}

beforeEach(() => { vi.resetModules(); now = 1000; vi.spyOn(performance, 'now').mockImplementation(() => now) })
afterEach(() => { vi.restoreAllMocks() })

describe.each(['SKIFF', 'SAILFIN'] as const)('the %s, drawn ten times a second for ten seconds', (which) => {
  async function ship(seldom: boolean) {
    const { shipOutside } = await import('../outside')
    const quality = await import('../skiff/quality')
    const made = shipOutside((await import('../shipDef'))[which].id)!.build(seldom)
    return { made, quality }
  }

  it('in the reflection alone: the look stays as it was', async () => {
    const { made, quality } = await ship(true)
    expect(quality.skiffQuality()).toBe('full')
    drawn(made.object, 100, 10)
    expect(quality.skiffQuality()).toBe('full')
    made.dispose()
  })

  it('in your view: the device is slow, and gets the simple look', async () => {
    const { made, quality } = await ship(false)
    expect(quality.skiffQuality()).toBe('full')
    drawn(made.object, 100, 10)
    expect(quality.skiffQuality()).toBe('simple')
    made.dispose()
  })
})
