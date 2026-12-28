/**
 * smashLetGoAtEnd.test.ts - a SMASH hold let go once its bar was full (owner, 2026-12-27: "when the 5 second timer is
 * up, the compiler fails to do the normal swing and kinda just flips sideways"; "it isnt broken every time"). On a
 * busy page the let-go can be heard before the hold's own timer: the let-go's own time says the hold was complete, so
 * it smashes and swings, and the held tool never plays the let-go's way back to its corner. A let-go before the end
 * still cancels, and nothing runs twice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelSmashHold, heldToEnd, startSmashHold, useSmashHold } from '../smashHold'
import { hammerClock } from '../hammerClock'
import { phaseAt } from '../../lib/blueprint/hammerAnim'
import { SWING_MS } from '../../lib/blueprint/smash'

const AT: readonly [number, number, number] = [1, 2, 3]
const MS = 4000

describe('a SMASH hold let go at its end', () => {
  beforeEach(() => {
    // The timers only: performance.now is the clock the event times are on, and it runs as it does in the page.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    useSmashHold.setState({ since: null, ms: 0, target: null, bare: false, swingAt: null })
  })
  afterEach(() => {
    cancelSmashHold()
    vi.useRealTimers()
  })

  it('a let-go heard before the timer, but after the hold was complete, smashes and swings', () => {
    const done = vi.fn(() => true)
    // The hold began a little more than its length ago (performance.now, the event times' clock): its timer not yet run.
    const since = performance.now() - MS - 50
    startSmashHold(AT, MS, false, done, since)
    // The page was busy as the bar filled: the finger lifted 30 ms after the end, and is heard before the timer runs.
    cancelSmashHold(since + MS + 30)
    expect(done).toHaveBeenCalledTimes(1)
    expect(done).toHaveBeenCalledWith(AT, false)
    const h = useSmashHold.getState()
    expect(h.since).toBeNull()
    expect(h.swingAt).not.toBeNull()
    // The held tool swings: the clock reads a swing, never a let-go.
    const c = hammerClock()
    expect(c.cancelAt).toBeNull()
    expect(phaseAt((h.swingAt as number) + 10, c, SWING_MS).phase).toBe('swing')
    // The timer, run late, does nothing more.
    vi.advanceTimersByTime(MS + 100)
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('a let-go before the end still cancels, and the timer never smashes', () => {
    const done = vi.fn(() => true)
    const since = performance.now() - MS - 50
    startSmashHold(AT, MS, false, done, since)
    cancelSmashHold(since + MS - 200)
    expect(useSmashHold.getState().since).toBeNull()
    expect(useSmashHold.getState().swingAt).toBeNull()
    vi.advanceTimersByTime(MS + 100)
    expect(done).not.toHaveBeenCalled()
    expect(hammerClock().cancelAt).not.toBeNull()
  })

  it('no time, or a time on another clock, cancels as before', () => {
    const done = vi.fn(() => true)
    const since = performance.now() - MS - 50
    startSmashHold(AT, MS, false, done, since)
    // A Date-based event time (a test's DOM): far past performance.now, it says nothing.
    expect(heldToEnd(Date.now() + 1e12)).toBe(false)
    cancelSmashHold(Date.now() + 1e12)
    vi.advanceTimersByTime(MS + 100)
    expect(done).not.toHaveBeenCalled()
    startSmashHold(AT, MS, false, done, since)
    cancelSmashHold()
    vi.advanceTimersByTime(MS + 100)
    expect(done).not.toHaveBeenCalled()
  })

  it('a smash that asks first (done says false) completes without its swing, as at the timer', () => {
    const done = vi.fn(() => false)
    const since = performance.now() - MS - 50
    startSmashHold(AT, MS, false, done, since)
    cancelSmashHold(since + MS + 5)
    expect(done).toHaveBeenCalledTimes(1)
    expect(useSmashHold.getState().since).toBeNull()
    expect(useSmashHold.getState().swingAt).toBeNull()
  })
})
