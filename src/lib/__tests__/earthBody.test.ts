/**
 * earthBody.test.ts - Earth as a solid in render space (lib/earthBody.ts): the WGS84 semi-axes on the render axes, a
 * ray's entry into the ground, and whether the planet hides a point from the eye.
 */
import { describe, expect, it } from 'vitest'
import { EARTH_BODY_SHARE, behindEarth, rayEntersEarth, wgs84Semi, type EarthBody } from '../earthBody'
import { WGS84_A_M, WGS84_B_M } from '../earthSurface'

const R = 100
const ball: EarthBody = { centre: [0, 0, 0], radius: R }

describe('the WGS84 semi-axes', () => {
  it('the polar one along whichever render axis shows cyberspace y, the equatorial ones along the others', () => {
    const up = wgs84Semi(R, { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } })
    expect(up[1]).toBeCloseTo((WGS84_B_M / 6371000) * R, 9)
    expect(up[0]).toBeCloseTo((WGS84_A_M / 6371000) * R, 9)
    expect(up[2]).toBe(up[0])
    const side = wgs84Semi(R, { right: { axis: 'y', dir: -1 }, up: { axis: 'z', dir: 1 }, out: { axis: 'x', dir: 1 } })
    expect(side[0]).toBeLessThan(side[1])
    expect(side[1]).toBe(side[2])
  })
})

describe('a ray into the ground', () => {
  it('enters where the near side is; misses past the limb; nothing from inside', () => {
    expect(rayEntersEarth(ball, 0, 0, 300, 0, 0, -1)).toBeCloseTo(200, 9)
    expect(rayEntersEarth(ball, 0, 0, 300, 0, 0, -2)).toBeCloseTo(100, 9)
    expect(rayEntersEarth(ball, 101, 0, 300, 0, 0, -1)).toBeNull()
    expect(rayEntersEarth(ball, 0, 0, 300, 0, 0, 1)).toBeNull()
    expect(rayEntersEarth(ball, 0, 0, 50, 0, 0, -1)).toBeNull()
  })

  it('meets the flattened poles, not the mean sphere', () => {
    const flat: EarthBody = { centre: [0, 0, 0], radius: R, semi: [101, 99, 101] }
    expect(rayEntersEarth(flat, 0, 300, 0, 0, -1, 0)).toBeCloseTo(201, 9)
    expect(rayEntersEarth(flat, 300, 0, 0, -1, 0, 0)).toBeCloseTo(199, 9)
  })
})

describe('what the planet hides', () => {
  it('the far side, and a point inside; not the near crust, nor anything from inside', () => {
    expect(behindEarth(ball, 0, 0, 300, 0, 0, -100)).toBe(true)
    expect(behindEarth(ball, 0, 0, 300, 10, 0, -99)).toBe(true)
    expect(behindEarth(ball, 0, 0, 300, 0, 0, 0)).toBe(true)
    expect(behindEarth(ball, 0, 0, 300, 0, 0, 100)).toBe(false)
    expect(behindEarth(ball, 0, 0, 300, 60, 0, 80)).toBe(false)
    // Out past the limb, beside the planet: seen.
    expect(behindEarth(ball, 0, 0, 300, 150, 0, -100)).toBe(false)
    // The eye inside: the drawn body has only an outside.
    expect(behindEarth(ball, 0, 0, 10, 0, 0, -100)).toBe(false)
  })

  it('by the drawn body\'s own size: no sliver at the limb where a far-side label peeks past a test smaller than it', () => {
    // A line from the eye past the limb that grazes the body (0.995 of the ground) and clears 0.99 of it.
    const graze = R * 0.993
    expect(graze).toBeLessThan(R * EARTH_BODY_SHARE)
    expect(behindEarth(ball, graze, 0, 1000, graze, 0, -1000)).toBe(true)
    expect(behindEarth(ball, graze, 0, 1000, graze, 0, -1000, EARTH_BODY_SHARE)).toBe(true)
    // Just outside the body: seen.
    expect(behindEarth(ball, R * 0.996, 0, 1000, R * 0.996, 0, -1000)).toBe(false)
  })
})
