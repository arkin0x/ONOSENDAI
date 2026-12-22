/** dotDim.test.ts: the terrain's dots dim with a ship's speed, gently, and are whole on foot (lib/ships/dotDim.ts). */
import { describe, expect, it } from 'vitest'
import { DIM_LEAST, DotDim, dotsAt } from '../dotDim'

/** `s` seconds at `speed`, in frames of `ms`. */
function fly(d: DotDim, speed: number | null, s: number, from: number, ms = 16): number {
  let now = from
  for (const end = from + s * 1000; now < end;) { now += ms; d.step(speed, now) }
  return now
}

describe('how much of the dots a speed leaves', () => {
  it('all of them to 6, none from 15, and less the faster between', () => {
    expect([0, 3, 6, -5].map(dotsAt)).toEqual([1, 1, 1, 1])
    // The owner's speeds: whole at 0 and 6, nearly gone at 14, exactly nothing at 15, 18, 22, 36 and 64.
    expect(dotsAt(0)).toBe(1)
    expect(dotsAt(6)).toBe(1)
    expect(dotsAt(14)).toBeGreaterThan(0)
    expect(dotsAt(14)).toBeLessThan(0.04)
    for (const v of [15, 18, 22, 36, 64, 1000, Infinity, -36]) expect(dotsAt(v)).toBe(0)
    expect(DIM_LEAST).toBe(0)
    for (let v = 6; v < 15; v += 0.25) expect(dotsAt(v + 0.25)).toBeLessThan(dotsAt(v))
    expect(dotsAt(10.5)).toBeCloseTo(0.5, 9)
    // No corner where it begins or ends: hovering about 15 moves them between nothing and next to nothing.
    expect(1 - dotsAt(6.2)).toBeLessThan(0.002)
    expect(dotsAt(14.8)).toBeLessThan(0.002)
  })

  it('held at 15 and faster they come to exactly nothing, which is what skips the draw; slowing brings them back smoothly', () => {
    for (const v of [15, 18, 22, 36, 64]) {
      const d = new DotDim()
      d.step(0, 0)
      let now = fly(d, v, 3, 0)
      expect(d.value, String(v)).toBe(0)
      let was = 0, most = 0
      for (let i = 0; i < 120; i++) { now += 16; const n = d.step(0, now); expect(n).toBeGreaterThanOrEqual(was); most = Math.max(most, n - was); was = n }
      expect(most, String(v)).toBeLessThan(0.03)
      expect(was).toBeGreaterThan(0.95)
    }
  })

  it('hovering about 15 never shows more than a trace', () => {
    const d = new DotDim()
    d.step(15, 0)
    let now = fly(d, 15, 2, 0), top = 0
    for (let i = 0; i < 600; i++) { now += 16; top = Math.max(top, d.step(15 + 0.6 * Math.sin(i / 7), now)) }
    expect(top).toBeLessThan(0.01)
  })

  it('a speed that is not a number leaves them whole', () => { expect(dotsAt(NaN)).toBe(1) })
})

describe('following the speed', () => {
  it('gets there in a second and not at once, either way, and never goes past', () => {
    const d = new DotDim()
    d.step(0, 0)
    let now = fly(d, 22, 0.33, 0)
    expect(d.value).toBeGreaterThan(0.3); expect(d.value).toBeLessThan(0.75)
    now = fly(d, 22, 0.67, now)
    expect(d.value).toBeLessThan(DIM_LEAST + 0.05)
    now = fly(d, 22, 2, now)
    expect(d.value).toBe(DIM_LEAST)
    let was = d.value
    for (let i = 0; i < 60; i++) { now += 16; expect(d.step(0, now)).toBeGreaterThanOrEqual(was); was = d.value }
    expect(d.value).toBeGreaterThan(0.93)
    fly(d, 0, 2, now)
    expect(d.value).toBe(1)
  })

  it('a bump that stops the ship dead for a frame or two is not seen, and one of a tenth of a second is a soft swell', () => {
    const most = (frames: number): number => {
      const d = new DotDim()
      let now = fly(d, 22, 3, 0), top = 0, step = 0
      for (let i = 0; i < 80; i++) { now += 16; const was = d.value; top = Math.max(top, d.step(i < frames ? 0 : 22, now)); step = Math.max(step, Math.abs(d.value - was)) }
      // Never a jump from one frame to the next.
      expect(step).toBeLessThan(0.05)
      return top
    }
    expect(most(2)).toBeLessThan(0.1)
    expect(most(6)).toBeLessThan(0.25)
  })

  it('is the same at any frame rate', () => {
    const at = (ms: number): number => { const d = new DotDim(); d.step(0, 0); fly(d, 22, 0.4, 0, ms); return d.value }
    expect(at(8)).toBeCloseTo(at(40), 6)
    expect(at(100)).toBeCloseTo(at(40), 6)
  })

  it('on foot they are whole, and getting out brings them back in a second', () => {
    const d = new DotDim()
    expect(d.step(null, 0)).toBe(1)
    let now = fly(d, null, 5, 0)
    expect(d.value).toBe(1)
    now = fly(d, 36, 3, now)
    fly(d, null, 1, now)
    expect(d.value).toBeGreaterThan(0.93)
  })

  it('no clock breaks it', () => {
    const d = new DotDim()
    for (const now of [0, NaN, 16, -5, Infinity, 32, 32, 1e12]) { const v = d.step(22, now); expect(v >= DIM_LEAST && v <= 1).toBe(true) }
  })
})
