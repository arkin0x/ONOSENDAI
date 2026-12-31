/**
 * The Cyber Hornet's thumb on the throttle, sideways (owner, 2026-12-31: "I currently feel like I have to pull it fairly
 * far to the left or right to get any response and then it seems to be over-correcting"): lib/ships/throttleDrag.ts
 * curvedSide and the drags with a vehicle's own SideCurve (shipDef.ts HORNET.ground.steer.thumb).
 */
import { describe, expect, it } from 'vitest'
import { AnalogDrag, ThrottleDrag, curvedSide, thumbCurve, SIDE_DEAD_PX } from '../throttleDrag'
import { HORNET } from '../shipDef'
import { steerRate, steerShare } from '../ground/ride'

const c = HORNET.ground!.steer.thumb!

describe("the Hornet's thumb steer", () => {
  it('has practically no dead zone and full lock at a short reach (40 to 50 px)', () => {
    expect(c.dead).toBeLessThanOrEqual(2)
    expect(c.full).toBeGreaterThanOrEqual(40)
    expect(c.full).toBeLessThanOrEqual(50)
  })

  it('&steer=linear: equal finger steps give equal steer steps, the same gain all the way', () => {
    const l = thumbCurve(c, '?steer=linear')!
    const step = curvedSide(l.dead + 10, l) - curvedSide(l.dead + 5, l)
    expect(step).toBeGreaterThan(0)
    for (let x = l.dead; x + 5 <= l.full; x += 5) expect(curvedSide(x + 5, l) - curvedSide(x, l)).toBeCloseTo(step, 6)
    expect(curvedSide(l.full, l)).toBe(1)
    expect(curvedSide(-l.full * 2, l)).toBe(-1)
    expect(curvedSide(l.dead + 5, l)).toBeGreaterThan(0.1)
  })

  it('by default (and &steer=curve): a mild 30% expo, 0.7 x + 0.3 x^3, answering at once with a touch more precision near the middle', () => {
    expect(thumbCurve(c, '')).toBe(c)
    expect(thumbCurve(c, '?steer=curve')).toBe(c)
    expect(c.expo).toBeCloseTo(0.3)
    const span = c.full - c.dead
    for (const x of [0.1, 0.25, 0.5, 0.75, 1]) expect(curvedSide(c.dead + x * span, c)).toBeCloseTo(0.7 * x + 0.3 * x ** 3, 9)
    // Never a dead zone: a few pixels past the jitter guard already steers, at 70% of the linear gain at the middle.
    expect(curvedSide(c.dead + 5, c)).toBeGreaterThan(0.07)
    let was = 0
    for (let x = c.dead + 1; x <= c.full; x += 1) { const v = curvedSide(x, c); expect(v).toBeGreaterThan(was); was = v }
    expect(curvedSide(c.full, c)).toBe(1)
    expect(curvedSide(-(c.dead + span / 2), c)).toBeCloseTo(-curvedSide(c.dead + span / 2, c), 9)
  })

  it('keeps most of its turn at speed: at least 70% of it at 128 g/s', () => {
    const g = HORNET.ground!
    expect(steerShare(32, g)).toBeGreaterThan(0.9)
    expect(steerShare(64, g)).toBeGreaterThan(0.8)
    expect(steerShare(128, g)).toBeGreaterThanOrEqual(0.7)
  })

  it('turns the bike linearly with the push too: nothing squares it further along', () => {
    const g = HORNET.ground!
    for (const v of [0, 64, 128]) {
      const full = steerRate(1, v, g)
      for (const p of [0.25, 0.5, 0.75]) expect(steerRate(p, v, g)).toBeCloseTo(full * p, 9)
    }
  })

  it('takes hold once the finger has moved a little, and steers from where it was then, not from where it landed', () => {
    for (const d of [new AnalogDrag(0, 0, 4, c), new ThrottleDrag(0, 4, 0, c)]) {
      const move = (dx: number, dy: number): number => (d instanceof AnalogDrag ? d.move(dx, dy) : d.move(dx, dy, 0)).side
      // Under the take: nothing.
      expect(move(0, -3)).toBe(0)
      // The drag takes hold a little up and to the right: that is the new middle.
      expect(move(4, -6)).toBe(0)
      expect(move(4 + c.dead, -30)).toBe(0)
      expect(move(4 + c.dead + 10, -30)).toBeGreaterThan(0)
      expect(move(4 - c.dead - 10, -30)).toBeLessThan(0)
      expect(Math.abs(move(4 - c.dead - 10, -30))).toBeCloseTo(move(4 + c.dead + 10, -30), 6)
    }
  })

  it('leaves every other ship its own sideways throttle', () => {
    const d = new ThrottleDrag(0, 4, 0)
    expect(d.move(SIDE_DEAD_PX, 0, 0).side).toBe(0)
    expect(d.move(SIDE_DEAD_PX + 10, 0, 0).side).toBeGreaterThan(0)
  })
})
