/**
 * triarchBody.test.ts - what each of TRIARCH's three builds draws (lib/ships/triarch/body.ts): the pilot's seat is the
 * bridge alone, framed as the approved pictures are; the ship seen from outside carries none of the bridge's room (a
 * quarter of its triangles, which nobody outside could see); and the ship other people are drawn with is lighter still.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildTriarchBody } from '../body'
import { TRIARCH_SEAT_FRAME } from '../look'
import { PRISM_AFTER_MS, prismFx, prismGlow } from '../prism'
import { prismReticle } from '../hud'

describe('TRIARCH\'s three builds', () => {
  // The studio the chrome reflects is painted on a canvas: here, one that only holds the numbers.
  beforeAll(() => { vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), measureText: () => ({ width: 10 }) } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (() => {}), set: () => true }) }) }) })
  afterAll(() => { vi.unstubAllGlobals() })

  it('outside holds no bridge room, the seat is the bridge alone, and the far ship is the lightest', () => {
    const outside = buildTriarchBody('outside'), seat = buildTriarchBody('seat'), lite = buildTriarchBody('lite')
    try {
      expect(outside.stats.triangles).toBeLessThan(26000)
      expect(seat.stats.triangles).toBeLessThan(11000)
      expect(lite.stats.triangles).toBeLessThan(8000)
      expect(lite.stats.triangles).toBeLessThan(outside.stats.triangles / 3)
      expect(outside.stats.draws).toBeLessThanOrEqual(9)
      expect(seat.stats.draws).toBeLessThanOrEqual(5)
      expect(lite.stats.draws).toBeLessThanOrEqual(3)
    } finally { outside.dispose(); seat.dispose(); lite.dispose() }
  })

  it('the seat is framed as the approved pictures are: wide at 66 degrees, a phone at 84, both looking ahead and a little down', () => {
    expect(TRIARCH_SEAT_FRAME.wide).toEqual({ aim: [0.45, -0.02, -4], fov: 66 })
    expect(TRIARCH_SEAT_FRAME.tall).toEqual({ aim: [0.16, -0.22, -4], fov: 84 })
  })
})

describe('the PRISM let go', () => {
  it('a tap stays on the screen long enough to be seen: its light fades over 420 ms', () => {
    expect(PRISM_AFTER_MS).toBe(420)
    const was = { held: prismFx.held, letGoAt: prismFx.letGoAt, pulsedAt: prismFx.pulsedAt }
    try {
      prismFx.held = false; prismFx.letGoAt = 1000; prismFx.pulsedAt = 990
      expect(prismGlow(1000)).toBeCloseTo(1, 5)
      expect(prismGlow(1210)).toBeCloseTo(0.5, 5)
      expect(prismGlow(1420)).toBe(0)
    } finally { prismFx.held = was.held; prismFx.letGoAt = was.letGoAt; prismFx.pulsedAt = was.pulsedAt }
  })

  it('at rest the reticle is the open one, dimmed: ten ticks wide of the ring', () => {
    const open = prismReticle(100, 100, 0, 1, 0.5)
    expect((open.match(/<line|<path|<rect/g) ?? []).length).toBeGreaterThanOrEqual(10)
    expect(open).toContain('0.5')
  })
})
