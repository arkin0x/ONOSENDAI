/** The lap timer never sits over the map, LOOK, the throttle or the pad (owner, 2026-12-31). */
import { describe, expect, it } from 'vitest'
import { placeLap } from '../TrackLapHud'

const W = 128, H = 50
const over = (at: { left: number; top: number; scale?: number }, b: { l: number; t: number; r: number; b: number }, w = W, h = H): boolean =>
  at.left < b.r && at.left + w * (at.scale ?? 1) > b.l && at.top < b.b && at.top + h * (at.scale ?? 1) > b.t

describe('placeLap', () => {
  it('on his tall phone (411 x 525 css): clear of LOOK, the map, the chips and the throttle', () => {
    const clear = [{ l: 8, t: 12, r: 174, b: 142 }, { l: 271, t: 12, r: 399, b: 140 }, { l: 12, t: 145, r: 134, b: 393 }, { l: 285, t: 143, r: 397, b: 255 }, { l: 275, t: 285, r: 397, b: 413 }, { l: 10, t: 427, r: 399, b: 469 }]
    const at = placeLap(W, H, 411, 525, clear)
    for (const b of clear) expect(over(at, b)).toBe(false)
  })
  it('on a wide screen: top centre', () => {
    const at = placeLap(W, H, 1440, 900, [{ l: 16, t: 12, r: 182, b: 108 }, { l: 1264, t: 12, r: 1424, b: 172 }])
    expect(at.left).toBe((1440 - W) / 2)
    expect(at.top).toBe(12)
  })
  it('on an upright phone with no room at the top (390 x 844): still in the middle, just under the chips (owner, 2027-01-02)', () => {
    const map = { l: 250, t: 12, r: 378, b: 140 }
    const at = placeLap(W, H, 390, 844, [{ l: 8, t: 12, r: 174, b: 142 }, map, { l: 264, t: 462, r: 376, b: 574 }])
    expect(at.left).toBe((390 - W) / 2)
    expect(at.top).toBe(142 + 16)
  })
  it('under the map at the right only where the middle under the chips is taken', () => {
    const map = { l: 250, t: 12, r: 378, b: 140 }
    const at = placeLap(W, H, 390, 844, [{ l: 8, t: 12, r: 174, b: 142 }, map, { l: 60, t: 150, r: 236, b: 260 }])
    expect(at.left + W * at.scale).toBe(map.r)
  })
  it('pinned (an upright phone, compact): on the top line in the middle of the room between the chips and LOOK', () => {
    const chain = { l: 12, t: 12, r: 127, b: 56 }, look = { l: 250, t: 12, r: 348, b: 110 }
    const at = placeLap(106, 32, 360, 640, [chain, look], 12, { l: chain.r, r: look.l })
    expect(at.top).toBe(12)
    expect(at.scale).toBe(1)
    expect(at.left - chain.r).toBeGreaterThan(0)
    expect(look.l - (at.left + 106)).toBeGreaterThan(0)
    expect(Math.abs((at.left - chain.r) - (look.l - (at.left + 106)))).toBeLessThanOrEqual(0.5)
  })
  it('as wide as it is drawn there (165 css), on his phone in either view: a little smaller between the throttle and LOOK, never in a notch', () => {
    const clear = [{ l: 8, t: 12, r: 174, b: 142 }, { l: 271, t: 12, r: 399, b: 140 }, { l: 12, t: 145, r: 134, b: 393 }, { l: 285, t: 143, r: 397, b: 255 }, { l: 275, t: 285, r: 397, b: 413 }, { l: 10, t: 427, r: 399, b: 469 }]
    const at = placeLap(165, 52, 411, 525, clear)
    for (const b of clear) expect(over(at, b, 165, 52)).toBe(false)
    expect(at.top).toBe(158)
    expect(at.scale).toBeLessThan(1)
    expect(at.scale).toBeGreaterThanOrEqual(0.72)
  })
})
