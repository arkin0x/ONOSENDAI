/**
 * A lane declares its width (owner, 2026-12-30, RULED), in the published form of DECK-0003 §1.22 (whole ticks, null
 * for no edge: owner, 2026-12-31, RULED): the kit pieces' lanes, made from their sections, give the guard rail the very
 * edges the sections did (to a tick), on every piece of The Meridian, so nothing changes on the course; where a section
 * is closed (the tunnel's roof) the lane declares no edge.
 */
import { describe, expect, it } from 'vitest'
import { Matrix4 } from 'three'
import { meridianCourse } from '../course'
import { edgeL, edgeR, pieceDef } from '../pieces'
import { frameAt, freshFrame } from '../surface'
import { TICKS, laneEdges, pieceLane, placeLane, readLane, sectionClosed, type HalfWidth } from '../laneData'

const course = meridianCourse()
/** Half a tick each way for a point and each half-width, as rounding to whole ticks leaves them. */
const TICK_G = 1 / TICKS

describe('a lane declares its width', () => {
  it('gives the same edges, so the same distance to a lip, as the section on every piece of The Meridian (to a tick), and none where it is closed', () => {
    const f = freshFrame(), e: [HalfWidth, HalfWidth] = [0, 0]
    let checked = 0, closed = 0
    for (const pl of course.placed) {
      expect(pl.lane.points.length).toBe(pl.n)
      for (let i = 0; i < pl.n - 1; i++) for (const k of [0, 0.37, 0.81]) {
        frameAt(pl, (i + k) * pl.step, f)
        laneEdges(pl.lane, i, k, e)
        // A null at either end of a stretch: no edge along it.
        frameAt(pl, i * pl.step, f); const c0 = sectionClosed(f.sec)
        frameAt(pl, (i + 1) * pl.step, f); const c1 = sectionClosed(f.sec)
        frameAt(pl, (i + k) * pl.step, f)
        if (c0 || c1) { expect(e).toEqual([null, null]); closed++; continue }
        expect(Math.abs((e[1] as number) - edgeR(f.sec))).toBeLessThanOrEqual(TICK_G)
        expect(Math.abs((e[0] as number) - edgeL(f.sec))).toBeLessThanOrEqual(TICK_G)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(5000)
    // The tunnel's roof, closed overhead.
    expect(closed).toBeGreaterThan(50)
  })

  it('lays its points down the middle of the deck (to a tick), with the deck\'s up', () => {
    const f = freshFrame()
    for (const pl of course.placed) {
      for (const i of [0, Math.floor(pl.n / 2), pl.n - 1]) {
        frameAt(pl, i * pl.step, f)
        for (let k = 0; k < 3; k++) {
          expect(Math.abs(pl.lane.points[i][k] - f.p[k])).toBeLessThanOrEqual(TICK_G)
          expect(Math.abs(pl.lane.up[i][k] - f.U[k])).toBeLessThan(2e-4)
        }
      }
    }
  })

  it('is written as a shard publishes it: whole ticks, ups to four places, and it reads back (DECK-0003 §1.22)', () => {
    for (const pl of course.placed) {
      const lane = pieceLane(pl.def)
      for (const p of lane.points) for (const c of p) expect(Number.isInteger(c)).toBe(true)
      for (const h of lane.halfWidths) for (const w of h) expect(w === null || Number.isInteger(w)).toBe(true)
      for (const u of lane.up) for (const c of u) expect(Math.round(c * 1e4) / 1e4).toBe(c)
      expect(readLane(lane).error, pl.def.id).toBeUndefined()
    }
  })

  it('widens where a piece\'s wall grows, and swaps left and right when ridden the other way or mirrored', () => {
    const wall = pieceLane(pieceDef('WALL'))
    const n = wall.halfWidths.length, mid = Math.floor(n / 2)
    expect(wall.halfWidths[0]).toEqual([11 * TICKS, 11 * TICKS])
    expect(wall.halfWidths[mid][0]).toBeGreaterThan(11 * TICKS)
    expect(wall.halfWidths[mid][1]).toBe(11 * TICKS)
    const I = new Matrix4()
    // Laid, it is read back in gibsons.
    expect(placeLane(wall, I, false, false).halfWidths[0]).toEqual([11, 11])
    expect(placeLane(wall, I, false, true).halfWidths[mid][1]).toBeGreaterThan(11)
    expect(placeLane(wall, I, true, false).halfWidths[n - 1 - mid][1]).toBeGreaterThan(11)
    expect(placeLane(wall, I, true, true).halfWidths[n - 1 - mid][0]).toBeGreaterThan(11)
  })
})
