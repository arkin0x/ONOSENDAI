/**
 * The throttle's lever on a phone on its side (hud/ShipThrottle.tsx leverFit): where the chips at the top left leave it
 * less height than it has, it is shorter by what is missing and no more, never under its shortest, and as it always is
 * wherever it fits.
 */
import { describe, expect, it } from 'vitest'
import { heightFor, leverFit } from '../ShipThrottle'

const high = (n: number, room: number): number => { const f = leverFit(n, room); return f.topY + (n - 1) * f.gap + f.foot }

describe('the lever under the chips', () => {
  it('is exactly as ever where it fits, and where nothing is over it', () => {
    for (const n of [3, 4, 5]) for (const room of [Infinity, 400, heightFor(n)]) {
      expect(leverFit(n, room)).toEqual({ burnY: 24, topY: 58, foot: 40, gap: 30 })
      expect(high(n, room)).toBe(heightFor(n))
    }
  })
  it('with less room it is as tall as the room, to the pixel, every measure shorter by the same share', () => {
    for (const n of [3, 4, 5]) for (const less of [1, 12, 30, 50]) {
      const room = heightFor(n) - less
      if (room < 48 + (n - 1) * 12 + 34) continue
      expect(high(n, room)).toBeCloseTo(room, 6)
      const f = leverFit(n, room)
      expect(f.gap).toBeLessThan(30); expect(f.topY).toBeLessThan(58); expect(f.foot).toBeLessThan(40); expect(f.burnY).toBeLessThan(24)
    }
  })
  it('never shorter than its shortest: the steps 12 px apart, the afterburner still over the top step', () => {
    for (const n of [3, 4, 5]) {
      const f = leverFit(n, 10)
      expect(f).toEqual({ burnY: 20, topY: 48, foot: 34, gap: 12 })
      expect(f.topY - f.burnY).toBeGreaterThanOrEqual(22)
      expect(leverFit(n, -50)).toEqual(f)
    }
  })
})
