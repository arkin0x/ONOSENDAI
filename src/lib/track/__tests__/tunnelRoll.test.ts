/**
 * tunnelRoll.test.ts - a full roll round the inside of THE MERIDIAN's tunnel (owner, 2026-12-31: "when I try to do a
 * full spin inside of the barrel, I whip around the seam because the two sides aren't actually connected geometry").
 * A closed section is one loop: over the roof is ordinary road, no edge, no wrap, no lip, no jump. Plain numbers.
 */
import { describe, expect, it } from 'vitest'
import { meridianCourse } from '../course'
import { freshRider, placeRider, stepRider, type RideInput } from '../follow'
import { CourseIndex, edgesMeet, frameAt, freshFrame } from '../surface'
import { edgeL, edgeR, sectionPoint } from '../pieces'

const course = meridianCourse()
const index = new CourseIndex(course.placed)
const tun = course.placed.find((q) => q.def.id === 'TUN')!
const DT = 1 / 60
const ang = (a: number[], b: number[]): number => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))

describe('the tunnel is one closed loop', () => {
  it('its two edges meet exactly at the roof, with the same normal', () => {
    const f = frameAt(tun, tun.L / 2, freshFrame())
    const a = new Float64Array(6), b = new Float64Array(6)
    sectionPoint(f.sec, edgeL(f.sec), a); sectionPoint(f.sec, edgeR(f.sec), b)
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-6)
    expect(Math.hypot(a[2] - b[2], a[3] - b[3])).toBeLessThan(1e-6)
    expect(edgesMeet(tun, tun.L / 2)).toBe(true)
  })
  for (const v of [32, 64, 128]) for (const side of [1, -1]) {
    it(`a full roll at ${v} g/s to the ${side > 0 ? 'right' : 'left'}: smooth up, no jump, no edge, no speed lost`, () => {
      const r = freshRider()
      placeRider(course, r, tun.index, tun.L / 2 - 40)
      r.v = v
      r.psi = side * (Math.PI / 2 - 0.12)
      const input: RideInput = { target: v, accel: 40, decel: 64, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0 }
      stepRider(course, index, r, DT, input, 0)
      let at = [...r.at], up = [...r.up], cam = [...r.camUp], turned = 0, maxUp = 0, maxStep = 0, minStep = Infinity, maxCam = 0, wraps = 0, w = r.w
      const faces = new Set<string>()
      for (let t = 0; t < 8 && turned < 2 * Math.PI + 0.5; t += DT) {
        const ev = stepRider(course, index, r, DT, input, t)
        expect(ev.map((e) => e.kind)).not.toContain('air')
        expect(r.mode).toBe('road')
        expect(r.piece).toBe(tun.index)
        faces.add(r.face)
        const du = ang(up, r.up)
        turned += du
        maxUp = Math.max(maxUp, du); maxCam = Math.max(maxCam, ang(cam, r.camUp))
        const step = Math.hypot(r.at[0] - at[0], r.at[1] - at[1], r.at[2] - at[2])
        maxStep = Math.max(maxStep, step); minStep = Math.min(minStep, step)
        if (Math.abs(r.w - w) > 20) wraps++
        at = [...r.at]; up = [...r.up]; cam = [...r.camUp]; w = r.w
        expect(r.v).toBeCloseTo(v, 6)
      }
      expect(turned).toBeGreaterThan(2 * Math.PI)
      expect(wraps).toBeGreaterThanOrEqual(1)
      expect([...faces]).toEqual(['top'])
      // Each frame turns your up no more than the curl's own bend at this speed (r = 10 g), seam or not, and moves you
      // no further than the speed.
      const bend = (v * DT) / 10
      expect(maxUp).toBeLessThan(bend * 1.1)
      expect(maxCam).toBeLessThan(bend * 1.1)
      expect(maxStep).toBeLessThan(v * DT * 1.02)
      // and never short of it either: no jump back over the seam.
      expect(minStep).toBeGreaterThan(v * DT * 0.9)
    })
  }
})
