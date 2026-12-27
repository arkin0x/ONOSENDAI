/**
 * farSize.test.ts - how a gravity well shows its size from far off (lib/gravityWell/farSize.ts): every size of placed
 * and wild well apart from the next, the small modest and the giant grand, and nothing of it near at hand.
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  FAR_FROM, FAR_TO, FLOOR_MOST, FLOOR_PX, HALO_ALPHA, HALO_REACH, RINGS_MOST, RING_FAINT, RING_OUT, RING_SOFT, STEP_MAX,
  farRingAlpha, farRingWidth, farShare, farSign, farSignSwitch, floorPx, floorScale, grandeur, haloAlpha, haloReach, ringCount, sizeStep,
} from '../farSize'
import { CORE_STEPS, GIBSONS_PER_CORE, coreRadiusOf } from '../wellRules'
import { TIERS } from '../../wildWells/wildWells'

const PLACED = CORE_STEPS.map((c) => coreRadiusOf(c))
const WILD = TIERS.flatMap((t) => t.reach.map((r) => r / 32))
const ALL = [...new Set([...PLACED, ...WILD])].sort((a, b) => a - b)

afterEach(() => { farSignSwitch.on = true })

describe('one scale for every well: its core, in doublings', () => {
  it('covers placed wells of 1 to 32 cores and wild cores of 4 to 256 gibsons', () => {
    expect(PLACED).toEqual([1, 2, 4, 8, 16, 32])
    expect(WILD).toEqual([4, 8, 16, 32, 64, 128, 256])
    expect(ALL.map(sizeStep)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    expect(grandeur(1)).toBe(0)
    expect(grandeur(256)).toBe(1)
  })
  it('never leaves its range, whatever it is given', () => {
    for (const c of [0, -4, Number.NaN, 0.5]) expect(sizeStep(c)).toBe(0)
    expect(sizeStep(1e9)).toBe(STEP_MAX)
    expect(sizeStep(Infinity)).toBe(STEP_MAX)
  })
})

describe('a larger well reads as larger', () => {
  it('every part of the sign grows with size and never shrinks', () => {
    for (const of of [ringCount, farRingAlpha, farRingWidth, haloReach, haloAlpha, floorPx]) {
      for (let i = 1; i < ALL.length; i++) expect(of(ALL[i]), `${of.name} ${ALL[i]}`).toBeGreaterThanOrEqual(of(ALL[i - 1]))
      expect(of(256)).toBeGreaterThan(of(1))
    }
  })
  it('each size is apart from the next: more rings, or a stronger and wider ring, at every doubling', () => {
    for (let i = 1; i < ALL.length; i++) {
      expect(farRingAlpha(ALL[i]) - farRingAlpha(ALL[i - 1])).toBeGreaterThan(0.04)
      expect(farRingWidth(ALL[i])).toBeGreaterThan(farRingWidth(ALL[i - 1]))
      expect(floorPx(ALL[i])).toBeGreaterThan(floorPx(ALL[i - 1]))
    }
    expect(ALL.map(ringCount)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3])
  })
  it('never a target: three rings at the most, the gaps growing outward, each ripple fainter and softer than the one inside it', () => {
    for (const c of [...ALL, 1e9]) expect(ringCount(c)).toBeLessThanOrEqual(RINGS_MOST)
    expect(RING_OUT).toHaveLength(RINGS_MOST)
    for (let k = 1; k < RINGS_MOST; k++) {
      expect(RING_FAINT[k]).toBeLessThan(RING_FAINT[k - 1] * 0.5)
      expect(RING_SOFT[k]).toBeGreaterThan(RING_SOFT[k - 1] * 1.5)
    }
    expect(RING_OUT[2] - RING_OUT[1]).toBeGreaterThan((RING_OUT[1] - RING_OUT[0]) * 1.5)
  })
  it('the small stay modest: no halo on the smallest, and the giant\'s reaches much farther than its core', () => {
    for (const c of [1, 2, 4]) { expect(haloReach(c)).toBe(0); expect(haloAlpha(c)).toBe(0) }
    expect(haloReach(8)).toBeGreaterThan(0)
    expect(haloReach(256)).toBe(HALO_REACH)
    expect(haloAlpha(256)).toBeCloseTo(HALO_ALPHA, 9)
    // Large and giant wild wells, and the biggest placed: a halo many core radii out.
    for (const c of [32, 64, 128, 256]) expect(haloReach(c)).toBeGreaterThanOrEqual(12)
    expect(haloReach(256)).toBeGreaterThan(haloReach(16) * 1.8)
  })
  it('the halo never reaches past the well\'s pull, and is never strong enough to hide what is behind it', () => {
    for (const c of ALL) {
      expect(haloReach(c)).toBeLessThanOrEqual(GIBSONS_PER_CORE)
      expect(haloAlpha(c)).toBeLessThanOrEqual(0.4)
    }
  })
})

describe('the least size on screen', () => {
  it('a larger well keeps a larger least size', () => {
    expect(floorPx(1)).toBe(FLOOR_PX[0])
    expect(floorPx(256)).toBe(FLOOR_PX[1])
  })
  it('drawn at its true size once that is enough; larger than life only while it would be smaller', () => {
    for (const c of ALL) {
      expect(floorScale(floorPx(c), c)).toBe(1)
      expect(floorScale(100, c)).toBe(1)
      expect(floorScale(floorPx(c) / 4, c)).toBeCloseTo(4, 9)
    }
  })
  it('never without end: a core of no size at all is held', () => {
    expect(floorScale(0, 4)).toBe(FLOOR_MOST)
    expect(floorScale(Number.NaN, 4)).toBe(FLOOR_MOST)
    expect(floorScale(1e-9, 256)).toBe(FLOOR_MOST)
  })
})

describe('the far view alone', () => {
  it('nothing near: off within FAR_FROM core radii, whole from FAR_TO, smooth and rising between', () => {
    for (const a of [0, 1, 3, FAR_FROM, Number.NaN]) expect(farShare(a)).toBe(0)
    expect(farShare(FAR_TO)).toBe(1)
    expect(farShare(1e6)).toBe(1)
    let last = 0
    for (let a = FAR_FROM; a <= FAR_TO; a += 0.5) { const s = farShare(a); expect(s).toBeGreaterThanOrEqual(last); expect(s).toBeLessThanOrEqual(1); last = s }
    expect(farShare((FAR_FROM + FAR_TO) / 2)).toBeCloseTo(0.5, 9)
  })
  it('a placed well shows it before it is whole in sight (48 core radii), and a walker inside its pull\'s inner half never sees it', () => {
    expect(farShare(48)).toBe(1)
    expect(farShare(GIBSONS_PER_CORE / 2)).toBeLessThan(0.05)
  })
  it('off for a comparison picture', () => {
    farSignSwitch.on = false
    expect(farShare(1000)).toBe(0)
  })
})

describe('the sign, worked out once a well', () => {
  it('its quad holds the outermost ring with its soft edge, and the halo', () => {
    for (const c of ALL) {
      const s = farSign(c, 2.2, 2.68)
      expect(s.rings).toBe(ringCount(c))
      expect(s.half).toBeGreaterThanOrEqual(2.68)
      expect(s.half).toBeGreaterThanOrEqual(2.2 + RING_OUT[s.rings - 1] + s.ringWidth * RING_SOFT[s.rings - 1] * 4 - 1e-9)
      expect(s.half).toBeGreaterThanOrEqual(s.haloReach)
    }
    expect(farSign(256, 2.2, 2.68).half).toBe(HALO_REACH)
  })
})
