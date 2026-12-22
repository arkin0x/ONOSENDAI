/**
 * reflectedShip.test.ts - the ship a gravity well reflects while you sit in it (scene/ships/ShipOutside.tsx `fromSeat`).
 * It is the light ship: the whole one, made as a room with a well was entered, took up to three quarters of a second in
 * the middle of a flight. And it is drawn a few times a second at most, on any device. The whole ships time
 * themselves as they are drawn, and five slow seconds move every ship, your cockpit with them, to the simple look for the
 * rest of the visit (skiff/quality.ts): the light one is no part of that.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mesh, Object3D, WebGLRenderer } from 'three'

let now = 0
/** Draw `object` every `ms` for `seconds`, on a clock of our own. */
function drawn(object: Object3D, ms: number, seconds: number): void {
  const gl = { properties: { get: () => undefined } } as unknown as WebGLRenderer
  for (let t = 0; t < seconds * 1000; t += ms) {
    now += ms
    object.traverse((o) => (o.onBeforeRender as unknown as (r: WebGLRenderer) => void)(gl))
  }
}
function triangles(object: Object3D): number {
  let n = 0
  object.traverse((o) => { const g = (o as Mesh).geometry; if (g) n += (g.index?.count ?? g.attributes.position.count) / 3 })
  return n
}

beforeEach(() => { vi.resetModules(); now = 1000; vi.spyOn(performance, 'now').mockImplementation(() => now) })
afterEach(() => { vi.restoreAllMocks() })

describe.each(['SKIFF', 'SAILFIN'] as const)('the %s', (which) => {
  // The Skiff's whole hull is cut in these two. Measured 2026-12-22: inside the usual limit on a quiet machine, past the usual
  // 5 s limit on a busy one, and 11.6 s for the first with a browser run beside it. Their own limit; the Sailfin keeps the usual.
  const SLOW = which === 'SKIFF' ? 30_000 : undefined
  async function ship(lite: boolean) {
    const { shipOutside } = await import('../outside')
    const quality = await import('../skiff/quality')
    return { made: shipOutside((await import('../shipDef'))[which].id)!.build(lite), quality }
  }

  it('reflected: a fraction of the whole ship to make', async () => {
    const whole = (await ship(false)).made, light = (await ship(true)).made
    expect(triangles(light.object)).toBeGreaterThan(100)
    expect(triangles(light.object)).toBeLessThan(triangles(whole.object) / 4)
    whole.dispose(); light.dispose()
  }, SLOW)

  it('reflected, drawn ten times a second for ten seconds: every ship\'s look stays as it was', async () => {
    const { made, quality } = await ship(true)
    expect(quality.skiffQuality()).toBe('full')
    drawn(made.object, 100, 10)
    expect(quality.skiffQuality()).toBe('full')
    made.dispose()
  }, SLOW)

  it('in your view at that pace: the device is slow, and gets the simple look', async () => {
    const { made, quality } = await ship(false)
    expect(quality.skiffQuality()).toBe('full')
    drawn(made.object, 100, 10)
    expect(quality.skiffQuality()).toBe('simple')
    made.dispose()
  })
})
