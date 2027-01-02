/**
 * VIEW's camera behind you and a gravity well's core (scene/followRoom.ts ballShare): riding round a core, the arm back
 * from your eye stops where it would enter the ball (kept CORE_CLEAR off its surface), so the camera is never inside it.
 */
import { describe, expect, it } from 'vitest'
import { ballShare, coreClearRadius, CORE_CLEAR } from '../followRoom'

const C = [0, 0, 0]

describe('the camera behind you kept out of a well\'s core', () => {
  it('an arm that misses the ball, or points away from it, is whole', () => {
    expect(ballShare([0, 33, 0], [0, 0, 10], C, 32.8)).toBe(1)
    expect(ballShare([0, 33.5, 0], [0, 10, 0], C, 32.8)).toBe(1)
  })
  it('an arm back and down round the curve stops where it meets the ball', () => {
    // the eye 1.2 over the top of a 32 core, the camera asked 12 back and 3 down: it cuts the ball
    const f = [0, 33.2, 0], d = [0, -3, 12]
    const t = ballShare(f, d, C, 32.8)
    expect(t).toBeGreaterThan(0)
    expect(t).toBeLessThan(1)
    const p = f.map((v, i) => v + d[i] * t)
    expect(Math.hypot(p[0], p[1], p[2])).toBeCloseTo(32.8, 5)
  })
  it('from inside the ball: no room', () => {
    expect(ballShare([0, 32.5, 0], [0, 0, 5], C, 32.8)).toBe(0)
  })
  it('nothing for a zero arm or no ball', () => {
    expect(ballShare([0, 40, 0], [0, 0, 0], C, 32)).toBe(1)
    expect(ballShare([0, 40, 0], [0, -20, 0], C, 0)).toBe(1)
  })
  it('the ball kept: CORE_CLEAR off the surface, or through a start nearer than that, even one a little inside', () => {
    expect(coreClearRadius(40, 32)).toBe(32 + CORE_CLEAR)
    expect(coreClearRadius(32.5, 32)).toBeCloseTo(32.49, 6)
    // The eye drawn 0.1 into the core at speed: the arm back and up from it is whole, never cut to nothing.
    const r = coreClearRadius(31.9, 32)
    expect(r).toBeCloseTo(31.89, 6)
    expect(ballShare([0, 31.9, 0], [0, 2, -8], C, r)).toBe(1)
    // Down into the core from there: cut at once.
    expect(ballShare([0, 31.9, 0], [0, -4, -3], C, r)).toBeLessThan(0.05)
  })
})
