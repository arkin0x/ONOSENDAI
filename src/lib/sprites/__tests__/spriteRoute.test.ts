/**
 * spriteRoute.test.ts - ROUTE on a sprite's card (lib/sprites/route.ts): the route it shows (since WATCH when watched,
 * its newest ROUTE_TURNS turns either way), and the zoom that fits all of it and where it is now on one screen.
 */
import { describe, expect, it } from 'vitest'
import { spriteOfId } from '../id'
import { MtpBook } from '../motion'
import { isMissing, newMark, pathNow, trailOf, type PathCtx, type PathNow, type WatchMark } from '../watch'
import { ROUTE_TURNS, recentRoute, routeFrame, routeScale, ROUTE_FILL, ROUTE_HALF_HEIGHT_CELLS, routeOf } from '../route'
import { MOVERS, hash, spriteVectors as V, time } from './spritesFixture'

const CLOCK = 970600
const HOUR = 3_600_000
const T0 = V.sprites[0].positions[0].t_ms as number
const ctx = (): PathCtx => ({ clock: CLOCK, time, hash, mtp: new MtpBook(time) })
const idOf = (i: number): string => MOVERS[i].id
const nowOf = (id: string, t: number): PathNow => pathNow(spriteOfId(id)!, t, ctx()) as PathNow
const markAt = (id: string, t: number): WatchMark => { const n = nowOf(id, t); return newMark(t, { block: n.k, units: n.P }) }

describe('the route a sprite shows', () => {
  it('unwatched, it is its newest turns, the same points a long watch\'s trail has', () => {
    const id = idOf(3)
    const s = spriteOfId(id)!
    const now = nowOf(id, T0 + 5 * HOUR)
    const r = recentRoute(s, now, ctx(), 4)
    if (!r || isMissing(r)) throw new Error('no route')
    const trail = trailOf(s, markAt(id, T0), now, ctx(), 4) as { points: Float64Array; last: number }
    expect([...r.points]).toEqual([...trail.points])
    expect(r.last).toBe(now.kLo - 1)
    expect(r.whole).toBe(false)
  })

  it('it never holds more than ROUTE_TURNS turns, however far back the headers go', () => {
    const id = idOf(3)
    const r = recentRoute(spriteOfId(id)!, nowOf(id, T0 + 5 * HOUR), ctx()) as { points: Float64Array }
    expect(r.points.length / 3).toBeLessThanOrEqual(ROUTE_TURNS)
    expect(r.points.length).toBeGreaterThan(3)
  })

  it('watched, it is the trail since WATCH, the mark in front', () => {
    const id = idOf(3)
    const s = spriteOfId(id)!
    const mark = markAt(id, T0)
    const now = nowOf(id, T0 + 3 * HOUR)
    const r = routeOf(s, mark, now, ctx()) as { points: Float64Array; whole: boolean }
    expect(r.whole).toBe(true)
    expect([...r.points.subarray(0, 3)]).toEqual(mark.from)
  })

  it('watched, but no turn since WATCH: its newest turns instead, so ROUTE always has a way to show', () => {
    const id = idOf(0)
    const s = spriteOfId(id)!
    const now = nowOf(id, T0 + 60_000)
    expect(trailOf(s, markAt(id, T0), now, ctx())).toBe(null)
    const r = routeOf(s, markAt(id, T0), now, ctx())
    expect(r).toEqual(recentRoute(s, now, ctx()))
  })
})

describe('the zoom that fits the route', () => {
  it('fits the narrower side of the screen: a phone held upright zooms out further than a wide screen', () => {
    // 100 gibsons from the middle: upright (412 x 915) the half width is 13.5 cells x 0.45; wide it is the half height.
    const phone = routeScale(100, 412 / 915, 0)
    const wide = routeScale(100, 1440 / 900, 0)
    expect(100 / 2 ** phone).toBeLessThanOrEqual(ROUTE_FILL * ROUTE_HALF_HEIGHT_CELLS * (412 / 915))
    expect(100 / 2 ** (phone - 1)).toBeGreaterThan(ROUTE_FILL * ROUTE_HALF_HEIGHT_CELLS * (412 / 915))
    expect(100 / 2 ** wide).toBeLessThanOrEqual(ROUTE_FILL * ROUTE_HALF_HEIGHT_CELLS)
    expect(phone).toBeGreaterThan(wide)
  })

  it('a phone whose lens is wider than FOV zooms in closer than FOV would, so the route is as big on its screen', () => {
    // The portrait lens can give an upright screen a vertical angle near 120 degrees: its half height then is 26 x tan(60).
    const half = (fov: number): number => 26 * Math.tan((fov / 2) * Math.PI / 180)
    const at55 = routeScale(10000, 412 / 915, 0)
    const at118 = routeScale(10000, 412 / 915, 0, 118)
    expect(at118).toBeLessThan(at55)
    expect(10000 / 2 ** at118).toBeLessThanOrEqual(ROUTE_FILL * half(118) * (412 / 915))
    expect(10000 / 2 ** (at118 - 1)).toBeGreaterThan(ROUTE_FILL * half(118) * (412 / 915))
    expect(routeScale(10000, 412 / 915, 0, 55)).toBe(at55)
  })

  it('never closer than the zoom its card\'s VIEW opens at, and never past the widest zoom', () => {
    expect(routeScale(1, 1, 7)).toBe(7)
    expect(routeScale(2 ** 100, 1, 0)).toBe(84)
  })

  it('the frame is the middle of the route and where it is now, and the farthest of them from there', () => {
    const base: [bigint, bigint, bigint] = [1000n, 2000n, 3000n]
    const u = 65536
    const points = new Float64Array([0, 0, 0, 10 * u, 0, 0])
    const f = routeFrame(base, points, [10 * u, 20 * u, 0])
    expect(f.centre).toEqual({ x: 1005n, y: 2010n, z: 3000n })
    expect(f.radius).toBeCloseTo(Math.hypot(5, 10), 6)
  })

  it('only the two axes across the screen count toward the radius: the camera looks straight along the third', () => {
    const u = 65536
    const points = new Float64Array([0, 0, 0, 2 * u, 4 * u, 300 * u])
    expect(routeFrame([0n, 0n, 0n], points, [0, 0, 0], [0, 1]).radius).toBeCloseTo(Math.hypot(1, 2), 6)
    expect(routeFrame([0n, 0n, 0n], points, [0, 0, 0]).radius).toBeCloseTo(Math.hypot(1, 2, 150), 6)
  })
})
