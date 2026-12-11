/**
 * earthDots.test.ts: the size, thinning and finger rules for Earth's hyperjump dots (owner item 13, ruled 2026-12-10).
 * The phone numbers are the ones the proposal measured from the running app (research/earth-hyperjump-sizes-2026-12-10).
 */
import { describe, expect, it } from 'vitest'
import {
  EARTH_DOT_MAX_PX, EARTH_DOT_MIN_PX, FINGER_REACH_PX, MARK_DOT_PX, MOUSE_SLACK_PX, TAP_SPACING_MIN_PX, SPHERE_FINGER_REACH_PX,
  capToPlanet, destCubePx, earthDotPx, earthDotSpacingPx, earthDotsDrawn, earthDotsStandDown, landfallDotPx, landfallFingerReachPx, landfallMouseReachPx, markCubePx,
  planetRadiusPx, priorityOrder,
} from '../earthDots'
import { drawnSet, hashHeight } from '../sample'
import { DEST_CUBE_PX } from '../../markerSize'

/** Pixels per render unit at unit depth: a phone held upright (120 degrees over 915 CSS px) and a desktop (55 over 900). */
const PHONE = 915 / (2 * Math.tan(Math.PI / 3))
const DESK = 900 / (2 * Math.tan((55 * Math.PI) / 360))

describe('the planet on screen', () => {
  it('matches the app at the EARTH view (2^52, the camera 26 cells from the centre)', () => {
    expect(planetRadiusPx(12.1517, 26, PHONE)).toBeCloseTo(139.64, 1)
    expect(planetRadiusPx(12.1517, 26, DESK)).toBeCloseTo(457.0, 0)
  })

  it('fills everything with the eye inside, and is nothing for no planet', () => {
    expect(planetRadiusPx(10, 5, PHONE)).toBe(Infinity)
    expect(planetRadiusPx(0, 26, PHONE)).toBe(0)
  })
})

describe('a dot is 1/60 of the planet\'s radius on screen, between 1 px and 3 px', () => {
  it('follows the proposal\'s phone table', () => {
    // 2^56 to 2^54: the floor.
    expect(earthDotPx(7.7)).toBe(EARTH_DOT_MIN_PX)
    expect(earthDotPx(31.1)).toBe(EARTH_DOT_MIN_PX)
    // 2^53, 2^52 EARTH view, 2^52 place view, 2^51.
    expect(earthDotPx(63.5)).toBeCloseTo(1.06, 2)
    expect(earthDotPx(139.6)).toBeCloseTo(2.33, 2)
    expect(earthDotPx(88.8)).toBeCloseTo(1.48, 2)
    expect(earthDotPx(145.7)).toBeCloseTo(2.43, 2)
    // 2^50 and every desktop view from 2^53 in: the cap.
    expect(earthDotPx(226.7)).toBe(EARTH_DOT_MAX_PX)
    expect(earthDotPx(457)).toBe(EARTH_DOT_MAX_PX)
    expect(earthDotPx(Infinity)).toBe(EARTH_DOT_MAX_PX)
  })

  it('ignores the lens: the same planet on screen gets the same dot through any camera', () => {
    // Desktop 2^54 (102 px) and a phone planet of the same size on screen.
    expect(earthDotPx(planetRadiusPx(3.0379, 26, DESK))).toBeCloseTo(earthDotPx(102), 1)
  })

  it('never jumps from one scale to the next: each halving of the planet at most halves the dot', () => {
    let r = 2000
    let prev = earthDotPx(r)
    while (r > 0.5) {
      r /= 2
      const d = earthDotPx(r)
      expect(d).toBeLessThanOrEqual(prev)
      expect(d).toBeGreaterThanOrEqual(prev / 2 - 1e-9)
      prev = d
    }
  })

  it('hands over to the sphere of interest without shrinking: 3 px at 2^49, rising to 5 px by 2^46', () => {
    expect(landfallDotPx(false, 50, 226.7)).toBe(3)
    expect(landfallDotPx(true, 49, Infinity)).toBeCloseTo(3, 10)
    expect(landfallDotPx(true, 48, Infinity)).toBeCloseTo(10 / 3, 10)
    expect(landfallDotPx(true, 47, Infinity)).toBeCloseTo(25 / 6, 10)
    expect(landfallDotPx(true, 46, Infinity)).toBe(5)
    let prev = landfallDotPx(false, 53, 63.5)
    for (const [sphere, s, r] of [[false, 52, 139.6], [false, 51, 145.7], [false, 50, 226.7], [true, 49, 338], [true, 48, 492], [true, 47, 700], [true, 46, 997]] as const) {
      const d = landfallDotPx(sphere, s, r)
      expect(d).toBeGreaterThanOrEqual(prev)
      prev = d
    }
  })
})

describe('on a tiny planet, fewer dots: at most a quarter of the disc, never none', () => {
  it('follows the proposal\'s phone table', () => {
    // 2^56, 2^55, 2^54 (about 90, 380 and 1,500).
    expect(earthDotsDrawn(5013, 7.718, 1)).toBe(93)
    expect(earthDotsDrawn(5013, 15.457, 1)).toBe(375)
    expect(earthDotsDrawn(5013, 31.075, 1)).toBe(1516)
    // 2^53 and in: all of them.
    expect(earthDotsDrawn(5013, 63.5, earthDotPx(63.5))).toBe(5013)
    expect(earthDotsDrawn(5013, 139.6, earthDotPx(139.6))).toBe(5013)
  })

  it('keeps the facing half over at most a quarter of the disc', () => {
    for (const r of [3, 8, 15, 31, 63, 140, 457]) {
      const s = earthDotPx(r)
      const n = earthDotsDrawn(1_000_000, r, s)
      expect(((n / 2) * s * s) / (Math.PI * r * r)).toBeLessThanOrEqual(0.25 + 1e-9)
    }
  })

  it('a planet under a pixel is one point of light; no dots is none', () => {
    expect(earthDotsDrawn(5013, 0.3, 1)).toBe(1)
    expect(earthDotsDrawn(0, 100, 1)).toBe(0)
    expect(earthDotsDrawn(5013, Infinity, 3)).toBe(5013)
  })
})

describe('the thinned dots are always the same dots', () => {
  const heights = Array.from({ length: 6000 }, (_, i) => 3 + i * 7)
  const order = priorityOrder(heights)
  const firstN = (n: number): Set<number> => new Set(order.slice(0, n).map((i) => heights[i]))

  it('stores them smallest identity hash first, ties to the lower height', () => {
    for (let k = 1; k < order.length; k++) {
      const a = heights[order[k - 1]], b = heights[order[k]]
      expect(hashHeight(a) < hashHeight(b) || (hashHeight(a) === hashHeight(b) && a < b)).toBe(true)
    }
  })

  it('a smaller draw is inside every larger one, so zooming back in brings the same dots back', () => {
    const counts = [1, 93, 375, 1516, 4000, 6000]
    for (let k = 1; k < counts.length; k++) {
      const small = firstN(counts[k - 1])
      const large = firstN(counts[k])
      for (const h of small) expect(large.has(h)).toBe(true)
    }
    // Out and back in: the same set, whatever the order the field was built in.
    const shuffled = [...heights].reverse()
    const again = priorityOrder(shuffled)
    expect(new Set(again.slice(0, 375).map((i) => shuffled[i]))).toEqual(firstN(375))
  })

  it('is the identity sample\'s own choice: the first n are drawnSet at a budget of n', () => {
    expect(firstN(500)).toEqual(drawnSet(heights, 500))
  })
})

describe('who takes a finger', () => {
  it('stands down under 14 px: raised from the ruled 12 so a tablet at 2^52 behaves like a phone (review of #1216)', () => {
    expect(TAP_SPACING_MIN_PX).toBe(14)
    // Tablet (1024 x 768) at 2^52: the planet 390 px in radius, its dots about 13.8 px apart.
    expect(earthDotSpacingPx(5014, 390)).toBeGreaterThan(12)
    expect(earthDotsStandDown(false, earthDotSpacingPx(5014, 390))).toBe(true)
    // Desktop (1440 x 900) at 2^52: 457 px, about 16 px apart, still takes a tap.
    expect(earthDotsStandDown(false, earthDotSpacingPx(5014, 457))).toBe(false)
  })

  it('measures spacing on the disc: phone 2^50 to 2^53 under the line, desktop 2^52 and 2^50 over', () => {
    expect(earthDotSpacingPx(5013, 226.7)).toBeLessThan(TAP_SPACING_MIN_PX)
    expect(earthDotSpacingPx(5013, 145.7)).toBeLessThan(TAP_SPACING_MIN_PX)
    expect(earthDotSpacingPx(5013, 139.6)).toBeLessThan(TAP_SPACING_MIN_PX)
    expect(earthDotSpacingPx(5013, 63.5)).toBeLessThan(TAP_SPACING_MIN_PX)
    // Thinned at 2^54 they are still crowded.
    expect(earthDotSpacingPx(1516, 31.1)).toBeLessThan(TAP_SPACING_MIN_PX)
    expect(earthDotSpacingPx(5013, 457)).toBeGreaterThan(TAP_SPACING_MIN_PX)
    expect(earthDotSpacingPx(5013, 742)).toBeGreaterThan(TAP_SPACING_MIN_PX)
    expect(earthDotSpacingPx(0, 100)).toBe(Infinity)
    expect(earthDotSpacingPx(5013, Infinity)).toBe(Infinity)
  })

  it('crowded dots on the open globe take no tap; spread ones take #1195\'s fingertip; the sphere\'s take 44 px', () => {
    expect(earthDotsStandDown(false, 5)).toBe(true)
    expect(earthDotsStandDown(false, TAP_SPACING_MIN_PX - 0.01)).toBe(true)
    expect(earthDotsStandDown(false, TAP_SPACING_MIN_PX)).toBe(false)
    expect(earthDotsStandDown(false, Infinity)).toBe(false)
    // In the sphere of interest, never, however close.
    expect(earthDotsStandDown(true, 5)).toBe(false)
    expect(landfallFingerReachPx(false)).toBe(FINGER_REACH_PX)
    expect(landfallFingerReachPx(true)).toBe(SPHERE_FINGER_REACH_PX)
    expect(SPHERE_FINGER_REACH_PX * 2).toBe(44)
  })

  it('a mouse takes the dot and 3 px around it: 4.5 px from a 3 px dot\'s centre, 5.5 px from a 5 px one', () => {
    expect(MOUSE_SLACK_PX).toBe(3)
    expect(landfallMouseReachPx(3)).toBe(4.5)
    expect(landfallMouseReachPx(5)).toBe(5.5)
    expect(landfallMouseReachPx(1)).toBe(3.5)
  })
})

describe('marks over a chosen dot', () => {
  it('cubes are twice the dot they mark', () => {
    expect(markCubePx(earthDotPx(139.6), 139.6)).toBeCloseTo(4.65, 2)
    expect(markCubePx(landfallDotPx(true, 49, Infinity), Infinity)).toBeCloseTo(6, 10)
    expect(markCubePx(landfallDotPx(true, 46, Infinity), Infinity)).toBe(10)
  })

  it('no mark is wider than the planet\'s radius on screen', () => {
    // 2^56 on a phone: the 9 px destination dot on a planet 7.7 px in radius.
    expect(capToPlanet(MARK_DOT_PX, 7.7)).toBe(7.7)
    expect(capToPlanet(MARK_DOT_PX, 140)).toBe(MARK_DOT_PX)
    expect(markCubePx(3, 2.5)).toBe(2.5)
    // No planet measured: the mark as it is.
    expect(capToPlanet(MARK_DOT_PX, 0)).toBe(MARK_DOT_PX)
  })

  it('the destination cube is twice the dot only with Earth framed whole; at 2^49 and finer, 16 px as anywhere (review of #1216)', () => {
    // Phone, Earth view: 2^52 (planet 139.6 px in radius) and 2^53 (63.5 px).
    expect(destCubePx(52, 139.6)).toBeCloseTo(4.65, 2)
    expect(destCubePx(53, 63.5)).toBeCloseTo(2.12, 2)
    // Desktop at 2^52: the dot at its 3 px most, the cube 6.
    expect(destCubePx(52, 457)).toBe(6)
    // A planet a few pixels across: the cube never wider than its radius.
    expect(destCubePx(53, 1.5)).toBe(1.5)
    // The sphere of interest and every finer zoom with a cube: DEST_CUBE_PX, however large the planet.
    expect(destCubePx(49, 338.6)).toBe(DEST_CUBE_PX)
    expect(destCubePx(40, 1e6)).toBe(DEST_CUBE_PX)
    expect(destCubePx(30, Infinity)).toBe(16)
  })
})
