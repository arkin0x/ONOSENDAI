/**
 * A lane declares its width (owner, 2026-12-30, RULED): the kit pieces' lanes, made from their sections, give the guard
 * rail the very edges the sections did, on every piece of The Meridian, so nothing changes on the course.
 */
import { describe, expect, it } from 'vitest'
import { Matrix4 } from 'three'
import { meridianCourse } from '../course'
import { edgeL, edgeR, pieceDef } from '../pieces'
import { frameAt, freshFrame } from '../surface'
import { laneEdges, pieceLane, placeLane } from '../laneData'

const course = meridianCourse()

describe('a lane declares its width', () => {
  it('gives the same edges, so the same distance to a lip, as the section on every piece of The Meridian', () => {
    const f = freshFrame(), e: [number, number] = [0, 0]
    let checked = 0
    for (const pl of course.placed) {
      expect(pl.lane.points.length).toBe(pl.n)
      for (let s = 0; s <= pl.L; s += 0.37) {
        frameAt(pl, s, f)
        const x = Math.max(0, Math.min(pl.n - 1, s / pl.step)), i = Math.min(pl.n - 2, Math.floor(x))
        laneEdges(pl.lane, i, x - i, e)
        for (const w of [-9, 0, 4.5]) {
          expect(e[1] - w).toBeCloseTo(edgeR(f.sec) - w, 9)
          expect(w - e[0]).toBeCloseTo(w - edgeL(f.sec), 9)
        }
        checked++
      }
    }
    expect(checked).toBeGreaterThan(5000)
  })

  it('lays its points down the middle of the deck, with the deck\'s up', () => {
    const f = freshFrame()
    for (const pl of course.placed) {
      for (const i of [0, Math.floor(pl.n / 2), pl.n - 1]) {
        frameAt(pl, i * pl.step, f)
        for (let k = 0; k < 3; k++) {
          expect(pl.lane.points[i][k]).toBeCloseTo(f.p[k], 6)
          expect(pl.lane.up[i][k]).toBeCloseTo(f.U[k], 6)
        }
      }
    }
  })

  it('widens where a piece\'s wall grows, and swaps left and right when ridden the other way or mirrored', () => {
    const wall = pieceLane(pieceDef('WALL'))
    const n = wall.halfWidths.length
    expect(wall.halfWidths[0]).toEqual([11, 11])
    expect(wall.halfWidths[Math.floor(n / 2)][0]).toBeGreaterThan(11)
    expect(wall.halfWidths[Math.floor(n / 2)][1]).toBe(11)
    const I = new Matrix4()
    expect(placeLane(wall, I, false, true).halfWidths[Math.floor(n / 2)][1]).toBeGreaterThan(11)
    expect(placeLane(wall, I, true, false).halfWidths[n - 1 - Math.floor(n / 2)][1]).toBeGreaterThan(11)
    expect(placeLane(wall, I, true, true).halfWidths[n - 1 - Math.floor(n / 2)][0]).toBeGreaterThan(11)
  })
})
