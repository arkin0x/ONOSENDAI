/**
 * airUpright.test.ts - a jump keeps the bike upright on its heading (owner, 2026-12-31: "jumping the bike while at 0g/s
 * does a super awkward thing - the bike instantly rotates to face straight up, and then instantly rotates to face
 * straight down"). The nose never follows the flight; at speed it pitches a little with the arc, at rest not at all.
 */
import { describe, expect, it } from 'vitest'
import { meridianCourse } from '../course'
import { freshRider, placeRider, stepRider, type RideInput } from '../follow'
import { CourseIndex } from '../surface'

const course = meridianCourse()
const index = new CourseIndex(course.placed)
const DT = 1 / 60
const deg = (a: ArrayLike<number>, b: ArrayLike<number>): number => (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI

describe('in the air the bike stays upright on its heading', () => {
  for (const v of [0, 8, 64, 128]) {
    it(`a jump at ${v} g/s: the nose within ${v === 0 ? 1 : v <= 8 ? 12 : 30} degrees of its heading at takeoff, the up within as much of the up it left`, () => {
      const r = freshRider()
      const st = course.placed.find((q) => q.def.id.startsWith('ST'))!
      placeRider(course, r, st.index, Math.min(20, st.L / 4))
      r.v = v
      const input: RideInput = { target: v, accel: 40, decel: 64, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0 }
      stepRider(course, index, r, DT, input, 0)
      const fwd0 = [...r.fwd], up0 = [...r.up]
      stepRider(course, index, r, DT, { ...input, jump: 12 }, DT)
      expect(r.mode).toBe('air')
      let most = 0, mostUp = 0
      for (let t = 2 * DT; t < 3 && r.mode === 'air'; t += DT) {
        stepRider(course, index, r, DT, input, t)
        if (r.mode !== 'air') break
        most = Math.max(most, deg(r.fwd, fwd0)); mostUp = Math.max(mostUp, deg(r.up, up0))
      }
      const lim = v === 0 ? 1 : v <= 8 ? 12 : 30
      expect(most).toBeLessThan(lim)
      expect(mostUp).toBeLessThan(lim)
    })
  }
})
