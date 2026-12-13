/**
 * starMark.test.ts: a Starred Place's star is a size in the world and fades
 * out with the fog (lib/starMark.ts; arkinox, 2026-12-10: "stars should not be
 * the same size regardless of distance ... this star is about 25nm away and it
 * shouldnt even be visible at this distance"). It is one gibson at every zoom
 * and fades by its distance in gibsons (arkinox, 2026-12-11, of a star filling
 * the cursor in VIEW at 2^84: "the star is ridiculous at cyberspace scale. I
 * thought we gave them a definite size and fade out").
 */

import { describe, expect, it } from 'vitest'
import { STAR_GIBSONS, STAR_GONE, STAR_SHOWN_OFF, STAR_SHOWN_ON, starGoneAt, starPixels, starShare, starShareAt, starShownNext, starSide } from '../starMark'
import { fogFar, fogNear, WALK_FOG_FAR, WALK_FOG_NEAR } from '../../scene/fog'
import { ORBIT_MAX_DISTANCE, ORBIT_MIN_DISTANCE } from '../../scene/camera'

/** Gibsons in a nanometre (2^33 a metre); at 2^0 a render cell is a gibson. */
const NM = 2 ** 33 / 1e9

describe('the star is a size in the world', () => {
  it('shrinks with distance: half as wide at twice the distance', () => {
    const near = starPixels(10, 55, 844)
    expect(starPixels(20, 55, 844)).toBeCloseTo(near / 2, 6)
    expect(starPixels(40, 55, 844)).toBeCloseTo(near / 4, 6)
  })

  it('is one gibson across at every zoom: the cursor\'s size at 2^0, a coin\'s size zoomed out', () => {
    expect(STAR_GIBSONS).toBe(1)
    expect(starSide(0)).toBe(1)
    expect(starSide(4)).toBe(1 / 16)
    expect(starSide(84)).toBe(2 ** -84)
    // A cell 10 cells off on a 844 px tall view at 55 degrees.
    expect(starPixels(10, 55, 844)).toBeCloseTo(844 / (2 * Math.tan((55 * Math.PI) / 360) * 10), 6)
  })

  it('stands about as large as before at the usual orbit, and a few pixels 25 nm off in WALK', () => {
    // The old star was 20 px; at the usual 26-cell orbit the new one is about that.
    expect(starPixels(26, 55, 844)).toBeGreaterThan(20)
    expect(starPixels(26, 55, 844)).toBeLessThan(40)
    expect(starPixels(25 * NM, 70, 844)).toBeLessThan(4)
  })
})

describe('when the star counts as shown (its taps, the pin\'s name)', () => {
  it('comes on at STAR_SHOWN_ON and goes off under STAR_SHOWN_OFF, so it does not flicker at the edge', () => {
    expect(STAR_SHOWN_OFF).toBeLessThan(STAR_SHOWN_ON)
    expect(starShownNext(false, 1)).toBe(true)
    expect(starShownNext(false, STAR_SHOWN_ON)).toBe(true)
    expect(starShownNext(false, (STAR_SHOWN_ON + STAR_SHOWN_OFF) / 2)).toBe(false)
    expect(starShownNext(true, (STAR_SHOWN_ON + STAR_SHOWN_OFF) / 2)).toBe(true)
    expect(starShownNext(true, STAR_SHOWN_OFF - 0.01)).toBe(false)
    expect(starShownNext(true, 0)).toBe(false)
  })

  it('in WALK a star 180 cells off, faint in the fog, does not count', () => {
    const k = starShare(180, fogNear('walk', 0), fogFar('walk', 0))
    expect(k).toBeGreaterThan(0)
    expect(starShownNext(false, k)).toBe(false)
    expect(starShownNext(true, k)).toBe(false)
  })
})

describe('the star fades out with the fog', () => {
  const walk = [fogNear('walk', 0), fogFar('walk', 0)] as const

  it('is whole up to the fog\'s start', () => {
    expect(starShare(0, ...walk)).toBe(1)
    expect(starShare(WALK_FOG_NEAR, ...walk)).toBe(1)
  })

  it('is gone STAR_GONE of the way to the fog\'s end, and past it', () => {
    const gone = WALK_FOG_NEAR + (WALK_FOG_FAR - WALK_FOG_NEAR) * STAR_GONE
    expect(starGoneAt(...walk)).toBe(gone)
    expect(starShare(gone, ...walk)).toBe(0)
    expect(starShare(gone + 1, ...walk)).toBe(0)
    expect(starShare(1e9, ...walk)).toBe(0)
  })

  it('eases down without a step between', () => {
    let last = 1
    for (let d = WALK_FOG_NEAR; d <= starGoneAt(...walk); d += 2) {
      const k = starShare(d, ...walk)
      expect(k).toBeLessThanOrEqual(last)
      expect(last - k).toBeLessThan(0.05)
      last = k
    }
  })

  it('in WALK at 2^0: 1 nm and 5 nm whole, 25 nm not drawn', () => {
    expect(starShare(1 * NM, ...walk)).toBe(1)
    expect(starShare(5 * NM, ...walk)).toBe(1)
    expect(starShare(25 * NM, ...walk)).toBe(0)
    // Gone a few nanometres short of the owner's 25.
    expect(starGoneAt(...walk) / NM).toBeLessThan(23)
  })

  it('follows the orbit\'s fog in VIEW: pulled back, a star sees further, as shards do', () => {
    const close = [fogNear('orbit', 26), fogFar('orbit', 26)] as const
    const back = [fogNear('orbit', ORBIT_MAX_DISTANCE), fogFar('orbit', ORBIT_MAX_DISTANCE)] as const
    expect(starGoneAt(...back)).toBeGreaterThan(starGoneAt(...close))
    // What the camera looks at is always whole: the fog begins past it.
    expect(starShare(26, ...close)).toBe(1)
    expect(starShare(ORBIT_MAX_DISTANCE, ...back)).toBe(1)
  })

  it('zoomed out, the same place is as far off in gibsons, so still gone', () => {
    const d0 = 25 * NM // cells at 2^0
    expect(starShareAt(d0, 0, ...walk)).toBe(0)
    // At 2^4 a cell is 16 gibsons: about 13 cells off, still 25 nm, still gone.
    expect(starShareAt(d0 / 2 ** 4, 4, ...walk)).toBe(0)
  })

  it('at 2^0 the share in gibsons is the share in cells', () => {
    for (const d of [0, 50, 80, 120, 150, 189, 190, 400]) expect(starShareAt(d, 0, ...walk)).toBe(starShare(d, ...walk))
  })

  it('with no fog to go by, is whole as it always was', () => {
    expect(starShare(500, 0, 0)).toBe(1)
    expect(starShare(500, NaN, NaN)).toBe(1)
    expect(starGoneAt(0, 0)).toBe(Infinity)
  })
})

/**
 * The owner's screenshot (2026-12-11): VIEW at 2^84, a star named "test" at the
 * cursor filling the cursor. Pinned at every zoom from 2^0 to 2^85: a star at
 * the cursor, the camera at the usual orbit (26 cells), at the closest and at
 * the farthest, with the orbit's own fog.
 */
describe('a star at the VIEW cursor, at every zoom 2^0 to 2^85', () => {
  const FOV = 55
  const H = 900
  const orbits = [ORBIT_MIN_DISTANCE, 26, ORBIT_MAX_DISTANCE]
  const at = (exp: number, d: number) => starShareAt(d, exp, fogNear('orbit', d), fogFar('orbit', d))

  it('is one gibson across: 2^-N of the cursor, never larger than at 2^0', () => {
    for (let exp = 0; exp <= 85; exp++) {
      expect(starSide(exp)).toBe(2 ** -exp)
      expect(starPixels(26, FOV, H, exp)).toBeCloseTo(starPixels(26, FOV, H) / 2 ** exp, 9)
      expect(starPixels(26, FOV, H, exp)).toBeLessThanOrEqual(starPixels(26, FOV, H))
    }
  })

  it('fades out as the zoom widens, and never comes back', () => {
    for (const d of orbits) {
      let last = 1
      for (let exp = 0; exp <= 85; exp++) {
        const k = at(exp, d)
        expect(k).toBeLessThanOrEqual(last)
        last = k
      }
    }
  })

  it('at the usual orbit: whole at 2^0 and 2^1, fading at 2^2, gone from 2^3', () => {
    expect(at(0, 26)).toBe(1)
    expect(at(1, 26)).toBe(1)
    expect(at(2, 26)).toBeGreaterThan(0)
    expect(at(2, 26)).toBeLessThan(1)
    for (let exp = 3; exp <= 85; exp++) expect(at(exp, 26)).toBe(0)
  })

  it('at any orbit it is gone from 2^6 up', () => {
    for (const d of orbits) for (let exp = 6; exp <= 85; exp++) expect(at(exp, d)).toBe(0)
  })

  it('at 2^84, the owner\'s screenshot: not drawn, and a speck far under a pixel were it drawn', () => {
    for (const d of orbits) expect(at(84, d)).toBe(0)
    expect(starSide(84)).toBe(2 ** -84)
    expect(starPixels(26, FOV, H, 84)).toBeLessThan(1e-20)
  })
})
