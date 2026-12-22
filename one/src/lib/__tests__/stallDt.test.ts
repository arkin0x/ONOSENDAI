import { describe, expect, it } from 'vitest'
import { STALL_DT_MAX, STALL_DT_MIN, clampStall, resetWalkClock, stallClamp, tickWalkClock, walkNow } from '../stallDt'
import { clearWalkLook, takeWalkLook, walkLookBy } from '../walkLook'

describe('stallDt: a frame after a stall spends a few frames, not the stall (owner, 2026-12-04)', () => {
  it('steady 60 and 30 fps frames are spent whole', () => {
    const c = stallClamp()
    for (let i = 0; i < 60; i++) expect(clampStall(c, 1 / 60)).toBeCloseTo(1 / 60, 9)
    for (let i = 0; i < 60; i++) expect(clampStall(c, 1 / 30)).toBeCloseTo(1 / 30, 9)
  })

  it('a half-second stall at 60 fps is cut to STALL_DT_MIN, and the frames after it are whole again', () => {
    const c = stallClamp()
    for (let i = 0; i < 120; i++) clampStall(c, 1 / 60)
    expect(clampStall(c, 0.5)).toBeCloseTo(STALL_DT_MIN, 9)
    expect(clampStall(c, 1 / 60)).toBeCloseTo(1 / 60, 9)
  })

  it('a slow device is not cut: 15 fps frames are spent whole within a second', () => {
    const c = stallClamp()
    for (let i = 0; i < 120; i++) clampStall(c, 1 / 60)
    const spent: number[] = []
    for (let i = 0; i < 15; i++) spent.push(clampStall(c, 1 / 15))
    expect(spent.slice(-5).every((s) => Math.abs(s - 1 / 15) < 1e-9)).toBe(true)
  })

  it('the first frame, with nothing to compare it with, is spent whole up to STALL_DT_MAX and starts the average', () => {
    const slow = stallClamp()
    expect(clampStall(slow, 0.6)).toBe(STALL_DT_MAX)
    expect(clampStall(slow, 0.6)).toBe(STALL_DT_MAX)
    const fast = stallClamp()
    expect(clampStall(fast, 1 / 60)).toBeCloseTo(1 / 60, 9)
    expect(clampStall(fast, 0.5)).toBeCloseTo(STALL_DT_MIN, 9)
  })

  it('a device that turns slow all at once is caught up with in about a second: 60 fps, then 600 ms frames (review of #1121)', () => {
    const c = stallClamp()
    for (let i = 0; i < 120; i++) clampStall(c, 1 / 60)
    // The first long frame could be a stall: cut.
    expect(clampStall(c, 0.6)).toBeCloseTo(STALL_DT_MIN, 9)
    // The second, 1.2 s in: the device is this slow now, spent whole up to STALL_DT_MAX, and so on.
    expect(clampStall(c, 0.6)).toBe(STALL_DT_MAX)
    for (let i = 0; i < 5; i++) expect(clampStall(c, 0.6)).toBe(STALL_DT_MAX)
    // And 200 ms frames, slow but under the old cap, are spent whole.
    for (let i = 0; i < 5; i++) expect(clampStall(c, 0.2)).toBeCloseTo(0.2, 9)
  })

  it('two stalls a few frames apart are each cut', () => {
    const c = stallClamp()
    for (let i = 0; i < 120; i++) clampStall(c, 1 / 60)
    expect(clampStall(c, 0.45)).toBeCloseTo(STALL_DT_MIN, 9)
    for (let i = 0; i < 3; i++) clampStall(c, 1 / 60)
    expect(clampStall(c, 0.5)).toBeCloseTo(STALL_DT_MIN, 9)
  })

  it('the walk\'s clock is real time less what stalls cut, and never goes back', () => {
    resetWalkClock()
    let t = 10_000
    expect(walkNow(t)).toBe(t)
    tickWalkClock(t)
    let seen = walkNow(t)
    const step = (ms: number): void => {
      // Read between frames, as a key press is, then the frame.
      for (const f of [0.25, 0.5, 0.75, 1]) { const now = walkNow(t + ms * f); expect(now).toBeGreaterThanOrEqual(seen); seen = now }
      t += ms
      tickWalkClock(t)
      expect(walkNow(t)).toBeGreaterThanOrEqual(seen)
      seen = walkNow(t)
    }
    for (let i = 0; i < 60; i++) step(1000 / 60)
    const before = walkNow(t)
    step(500)
    // Half a second stalled: the walk's time moved STALL_DT_MIN.
    expect(walkNow(t) - before).toBeCloseTo(STALL_DT_MIN * 1000, 6)
    for (let i = 0; i < 60; i++) step(1000 / 60)
    resetWalkClock()
  })

  it('never more than STALL_DT_MAX, and nothing for a frame that went back or did not move', () => {
    const c = stallClamp()
    for (let i = 0; i < 200; i++) clampStall(c, 0.2)
    expect(clampStall(c, 5)).toBe(STALL_DT_MAX)
    expect(clampStall(c, 0)).toBe(0)
    expect(clampStall(c, -1)).toBe(0)
    expect(clampStall(c, Number.NaN)).toBe(0)
  })

  it('WALK\'s look spends every pixel of a turn made during a stall, over the next frames rather than in one', () => {
    clearWalkLook()
    const c = stallClamp()
    for (let i = 0; i < 120; i++) { clampStall(c, 1 / 60); takeWalkLook(1 / 60) }
    // The mouse moved 600 px while the page was stalled for half a second.
    walkLookBy(600, 0)
    const first = takeWalkLook(clampStall(c, 0.5))[0]
    expect(first).toBeLessThan(600 * 0.6)
    let total = first
    for (let i = 0; i < 120; i++) total += takeWalkLook(clampStall(c, 1 / 60))[0]
    expect(total).toBeCloseTo(600, 6)
  })
})
