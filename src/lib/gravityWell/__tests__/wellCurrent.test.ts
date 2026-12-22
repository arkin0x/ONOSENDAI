/**
 * wellCurrent.test.ts - the streaks that show a gravity well's pull (lib/gravityWell/wellCurrent.ts): from behind you,
 * faster and faster into the core, clear of the middle of the view near you, and gone at rest.
 */
import { describe, expect, it } from 'vitest'
import { CLEAR, WellCurrent } from '../wellCurrent'
import { NOW, vec3, WellField } from '../wellField'

const AT = { x: 2000n, y: 2000n, z: 2000n }
/** A 1-core well `away` gibsons along +X of the gibson AT. */
function well(away: number, key = 'w'): WellField {
  const f = new WellField()
  f.set([{ key, at: { ...AT, x: AT.x + BigInt(away) }, plane: 0, cores: 1, strength: 1 }], 0, true)
  f.setAnchor(AT)
  f.io[NOW] = 10_000
  return f
}
const rand = (seed: number) => (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
const DT = 1 / 60
const eye = vec3()

describe('the streaks', () => {
  it('begin behind you and to the side, and speed up all the way into the core', () => {
    const f = well(20)
    const c = new WellCurrent(1, rand(7))
    c.rebase(AT)
    const seen: Array<{ x: number; y: number; z: number; side: number; long: number }> = []
    for (let i = 0; i < 1200; i++) {
      if (c.step(f, 0, eye, 0.6, 5, DT)) seen.push({ x: c.head[0], y: c.head[1], z: c.head[2], side: Math.hypot(c.head[1], c.head[2]), long: Math.hypot(c.head[0] - c.tail[0], c.head[1] - c.tail[1], c.head[2] - c.tail[2]) })
      else if (seen.length) break
    }
    expect(seen.length).toBeGreaterThan(20)
    expect(seen[0].x).toBeLessThan(-1)
    expect(seen[0].side).toBeGreaterThan(CLEAR * 0.95)
    // To the core's surface, never through it.
    expect(seen[seen.length - 1].x).toBeGreaterThan(17)
    const speed = seen.slice(1).map((s, i) => Math.hypot(s.x - seen[i].x, s.y - seen[i].y, s.z - seen[i].z))
    for (let i = 1; i < speed.length; i++) expect(speed[i]).toBeGreaterThanOrEqual(speed[i - 1] - 1e-3)
    expect(speed[speed.length - 1]).toBeGreaterThan(speed[0] * 1.5)
    // Longer the faster it goes.
    expect(seen[seen.length - 1].long).toBeGreaterThan(seen[0].long * 1.5)
  })

  it('keep the way ahead of you clear: none within arm\'s reach of the line you look down until well past you', () => {
    const f = well(24)
    const c = new WellCurrent(64, rand(3))
    c.rebase(AT)
    for (let i = 0; i < 900; i++) {
      c.step(f, 0, eye, 0.6, 5, DT)
      for (let k = 0; k < c.live; k++) if (Math.abs(c.head[3 * k]) < 4) expect(Math.hypot(c.head[3 * k + 1], c.head[3 * k + 2])).toBeGreaterThan(CLEAR * 0.75)
    }
  })

  it('looking across the current, most fall through the view, to both sides of your aim and never over it, on a phone too', () => {
    const f = well(24)
    for (const half of [0.25, 0.75]) {
      const c = new WellCurrent(64, rand(11))
      c.rebase(AT)
      c.look[2] = -1; c.half = half
      let seen = 0, all = 0, left = 0, near = 0
      for (let i = 0; i < 900; i++) {
        c.step(f, 0, eye, 0.6, 5, DT)
        for (let k = 0; k < c.live; k++) {
          const x = c.head[3 * k], y = c.head[3 * k + 1], z = c.head[3 * k + 2]
          if (Math.abs(x) > 1.5) continue
          all++
          const off = Math.atan2(Math.abs(y), -z)
          if (Math.abs(y) < 0.2) near++
          if (off < half * 1.05) { seen++; if (y > 0) left++;  }
        }
      }
      expect(all).toBeGreaterThan(100)
      // Never over your aim: a crowd there would hide it.
      expect(near / all).toBeLessThan(0.05)
      expect(seen / all).toBeGreaterThan(0.6)
      expect(left / seen).toBeGreaterThan(0.3)
      expect(left / seen).toBeLessThan(0.7)
    }
  })

  it('show only while pulled and moving, coming and going smoothly, and at rest nothing is left to draw', () => {
    const f = well(20)
    const c = new WellCurrent(64, rand(5))
    c.rebase(AT)
    for (let i = 0; i < 300; i++) expect(c.step(f, 0, eye, 0, 5, DT)).toBe(false)
    for (let i = 0; i < 300; i++) expect(c.step(f, 0, eye, 0.6, 0, DT)).toBe(false)
    let was = 0
    for (let i = 0; i < 300; i++) { c.step(f, 0, eye, 0.6, 5, DT); expect(c.show - was).toBeLessThan(0.1); was = c.show }
    expect(c.live).toBeGreaterThan(20)
    for (let i = 0; i < 180; i++) { c.step(f, 0, eye, 0.6, 0, DT); expect(was - c.show).toBeLessThan(0.1); was = c.show }
    expect([c.show, c.live]).toEqual([0, 0])
    expect(c.step(f, 0, eye, 0.6, 0, DT)).toBe(false)
  })

  it('grow from nothing with the pull, with no step on the way, and a pull that cancels out shows nothing', () => {
    // Walking in from the edge of a well's reach: how strongly they show once settled at each place.
    let was = 0
    for (let d = 32; d > 8; d--) {
      const f = well(d)
      const c = new WellCurrent(16, rand(3))
      c.rebase(AT)
      const pull = Math.min(1, (32 - d) / 31)
      for (let i = 0; i < 150; i++) c.step(f, 0, eye, pull, 5, DT)
      if (d === 32) expect(c.show).toBe(0)
      expect(c.show).toBeGreaterThanOrEqual(was - 1e-6)
      expect(c.show - was).toBeLessThan(0.06)
      was = c.show
    }
    expect(was).toBeGreaterThan(0.95)
    // Midway between two alike, each pulling 0.4 g the other way.
    const f = new WellField()
    f.set([20n, -20n].map((x, i) => ({ key: `w${i}`, at: { ...AT, x: AT.x + x }, plane: 0 as const, cores: 1, strength: 1 as const })), 0, true)
    f.setAnchor(AT); f.io[NOW] = 10_000
    const c = new WellCurrent(16, rand(3))
    c.rebase(AT)
    for (let i = 0; i < 150; i++) expect(c.step(f, 0, eye, 0.8, 5, DT)).toBe(false)
  })

  it('flow evenly: once they are there, their strength together does not swell and fade', () => {
    for (const [away, speed] of [[20, 9.5], [28, 9.5], [20, 30]] as const) {
      const f = well(away)
      const c = new WellCurrent(120, rand(13))
      c.rebase(AT)
      const sums: number[] = []
      for (let i = 0; i < 900; i++) { c.step(f, 0, eye, 0.8, speed, DT); if (i >= 240) sums.push(c.alpha.subarray(0, c.live).reduce((s, a) => s + a, 0)) }
      expect(Math.max(...sums) / Math.min(...sums)).toBeLessThan(1.35)
      // And most of them are at work.
      expect(sums.reduce((s, a) => s + a, 0) / sums.length).toBeGreaterThan(0.25 * c.cap * c.show)
    }
  })

  it('stay where they are when you cross into the next gibson, and are let go when you are somewhere else', () => {
    const f = well(20)
    const c = new WellCurrent(64, rand(9))
    c.rebase(AT)
    for (let i = 0; i < 240; i++) c.step(f, 0, eye, 0.6, 5, DT)
    const was = Float32Array.from(c.head.subarray(0, 3 * c.live)), n = c.live
    const next = { ...AT, x: AT.x + 1n }
    f.setAnchor(next); c.rebase(next)
    c.step(f, 0, vec3(-1, 0, 0), 0.6, 5, 0)
    expect(c.live).toBe(n)
    for (let k = 0; k < n; k++) expect(c.head[3 * k]).toBeCloseTo(was[3 * k] - 1, 4)
    const far = { ...AT, x: AT.x + 900n }
    f.setAnchor(far); c.rebase(far)
    c.step(f, 0, eye, 0.6, 5, 0)
    expect(c.live).toBe(0)
  })
})
