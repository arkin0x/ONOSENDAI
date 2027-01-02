/**
 * hoverKit.test.ts - UNDERTOW's course and its hold (lib/track/hoverKit.ts, lib/track/follow.ts hover): THE TIDEWAY
 * closes; the hovercraft rides the corkscrew all the way round held to its normal and rides up a wall's curl (smooth
 * curvature is followed); a sharp edge is never wrapped: it flies off (owner, 2026-12-31), where the Hornet wraps round
 * onto the underside. Plain numbers: nothing drawn, stored or sent.
 */
import { describe, expect, it } from 'vitest'
import { TIDEWAY, HV_HALF } from '../hoverKit'
import { layCourse, meridianCourse, type Course } from '../course'
import { edgeGap, freshRider, hoverHit, placeRider, stepRider, type RideInput } from '../follow'
import { UNDERTOW_TUNE } from '../../ships/undertow/tune'
import { CourseIndex } from '../surface'

const DT = 1 / 60
const hover = { wallGravity: 0, lipBand: 0, lipCost: 0.9 }
const input = (o: Partial<RideInput> = {}): RideInput => ({ target: 256, accel: 40, decel: 22, yawRate: 0, push: 0, laneOn: true, laneStrength: 1, jump: 0, top: 256, hover, ...o })

describe('THE TIDEWAY', () => {
  const c = layCourse(TIDEWAY)
  it('closes on its start, with one checkpoint and its gate', () => {
    expect(c.closed).toBe(true)
    expect(c.checks).toHaveLength(1)
    expect(c.length).toBeGreaterThan(10000)
  })
  it('is 48 wide with walls 32 high', () => {
    const pl = c.placed[1]
    expect(pl.sec[0]).toBe(HV_HALF)
    expect(pl.sec[1]).toBe(HV_HALF)
  })
})

function rideFrom(c: Course, id: string, s: number, seconds: number, o: Partial<RideInput>, setup?: (r: ReturnType<typeof freshRider>) => void) {
  const index = new CourseIndex(c.placed)
  const r = freshRider()
  const pl = c.placed.find((q) => q.def.id === id)!
  placeRider(c, r, pl.index, s)
  r.v = o.target ?? 256
  setup?.(r)
  const events: string[] = []
  let minUp = 1, pieces = new Set<string>()
  for (let t = 0; t < seconds; t += DT) {
    for (const e of stepRider(c, index, r, DT, input(o), t)) events.push(e.kind)
    if (r.mode === 'road') { minUp = Math.min(minUp, r.up[1]); pieces.add(c.placed[r.piece].def.id) }
  }
  return { r, events, minUp, pieces }
}

describe('the hover hold', () => {
  const c = layCourse(TIDEWAY)
  it('rides the corkscrew all the way round at 256, held to it, never off', () => {
    const got = rideFrom(c, 'HV-CORK-1024', 2, 4.5, {})
    expect(got.events).not.toContain('air')
    expect(got.events).not.toContain('lost')
    // Upside down at its middle, held to the surface.
    expect(got.minUp).toBeLessThan(-0.9)
    expect(got.pieces.has('HV-ST-256')).toBe(true)
  })
  it('rides up a wall\'s curl (concave: followed), never off', () => {
    const got = rideFrom(c, 'HV-ST-1024', 10, 1.5, { target: 128, laneOn: false }, (r) => { r.psi = 0.25 })
    expect(got.events).not.toContain('air')
    expect(got.r.w).toBeGreaterThan(HV_HALF)
  })
  it('never wraps a sharp edge: off the side of an open slab it flies, where the Hornet wraps onto its underside', () => {
    const m = meridianCourse()
    const flat = (o: Partial<RideInput>) => rideFrom(m, 'ST-512', 20, 0.6, { target: 64, ...o }, (r) => { r.psi = 1.0 })
    const hov = flat({})
    expect(hov.events).toContain('air')
    const bike = flat({ hover: undefined })
    expect(bike.events).not.toContain('air')
    expect(bike.r.face).not.toBe('top')
  })
})

describe('the edge scrapes, the walls ride free (owner, 2027-01-01: "Riding on walls is a very effective strategy")', () => {
  const c = layCourse(TIDEWAY)
  const scrape = UNDERTOW_TUNE.scrape
  const along = (w: number) => {
    const got = rideFrom(c, 'HV-ST-1024', 20, 2, { target: 200, accel: 40, laneOn: false, hover: { ...hover, scrape } }, (r) => { r.w = w; r.psi = 0 })
    return got
  }
  it('up a curled wall, well short of its rim: no cost, no sparks', () => {
    const pl = c.placed.find((q) => q.def.id === 'HV-ST-1024')!
    const rim = edgeGap(pl, 20, 0)
    expect(rim.gap).toBeGreaterThan(HV_HALF + 10)
    const got = along(HV_HALF + 10)
    expect(got.events).not.toContain('air')
    expect(got.r.v).toBeCloseTo(200, 0)
    expect(hoverHit.scrape).toBe(0)
  })
  it('the hull at the rim: speed lost and the scrape struck', () => {
    const pl = c.placed.find((q) => q.def.id === 'HV-ST-1024')!
    const w = edgeGap(pl, 20, 0).gap - scrape.touch / 2
    const got = along(w)
    expect(got.r.v).toBeLessThan(190)
    expect(hoverHit.scrape).toBeGreaterThan(0.3)
    expect(hoverHit.scrapeSide).toBe(1)
  })
})
