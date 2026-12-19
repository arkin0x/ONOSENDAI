/**
 * framePacer.test.ts: the stream's fixed frame rate (lib/framePacer, lib/tv/broadcast
 * BROADCAST_FPS). On a 60 Hz display a 30 fps cap draws every other frame, evenly
 * spaced, and a hidden or slow tab never leaves it frames to catch up with close together.
 */
import { describe, expect, it } from 'vitest'
import { FramePacer } from '../framePacer'

const HZ60 = 1000 / 60
/** `n` display frames at `hz`, from t0. */
const display = (n: number, hz = 60, t0 = 5000): number[] => Array.from({ length: n }, (_, i) => t0 + (i * 1000) / hz)
/** The frames of `times` a pacer at `fps` draws. */
const drawn = (times: number[], fps = 30, pacer = new FramePacer(fps)): number[] => times.filter((t) => pacer.shouldDraw(t))
const gaps = (ts: number[]): number[] => ts.slice(1).map((t, i) => t - ts[i])

describe('30 a second on a 60 Hz display', () => {
  it('draws N/2 of N display frames', () => {
    expect(drawn(display(600)).length).toBe(300)
    expect(drawn(display(60)).length).toBe(30)
  })

  it('draws every other frame, starting with the first: every gap is exactly two display frames', () => {
    const times = display(120)
    const d = drawn(times)
    expect(d[0]).toBe(times[0])
    for (const g of gaps(d)) expect(g).toBeCloseTo(2 * HZ60, 6)
  })

  it('stays even when the display\'s frames land a few ms early or late', () => {
    // rAF times wobble: up to 4 ms either way here, on a pseudo-random pattern.
    const times = display(600).map((t, i) => t + 4 * Math.sin(i * 12.9898))
    const index = new Map(times.map((t, i) => [t, i]))
    const d = drawn(times)
    expect(d.length).toBe(300)
    for (let i = 1; i < d.length; i++) expect(index.get(d[i])! - index.get(d[i - 1])!).toBe(2)
  })
})

describe('other displays and rates', () => {
  it('averages 30 a second on a 144 Hz display, never closer than a 30 fps frame less one display frame', () => {
    const d = drawn(display(1440, 144))
    expect(d.length).toBeGreaterThanOrEqual(299)
    expect(d.length).toBeLessThanOrEqual(300)
    for (const g of gaps(d)) {
      expect(g).toBeGreaterThan(1000 / 30 - 1000 / 144)
      expect(g).toBeLessThan(1000 / 30 + 1000 / 144)
    }
  })

  it('draws every fourth frame of a 120 Hz display, exactly', () => {
    for (const g of gaps(drawn(display(480, 120)))) expect(g).toBeCloseTo(4 * (1000 / 120), 6)
  })

  it('averages 25 a second at fps=25 on a 60 Hz display, as evenly as 60 allows', () => {
    const d = drawn(display(600), 25)
    expect(d.length).toBeGreaterThanOrEqual(249)
    expect(d.length).toBeLessThanOrEqual(250)
    for (const g of gaps(d)) expect([2, 3]).toContain(Math.round(g / HZ60))
  })

  it('draws every frame of a 60 Hz display at 60', () => {
    expect(drawn(display(600), 60).length).toBe(600)
  })
})

describe('a hidden or slow tab', () => {
  it('does not burst when frames come back after the tab was hidden', () => {
    const pacer = new FramePacer(30)
    drawn(display(60, 60, 0), 30, pacer)
    // Hidden for 10 s (no display frames at all), then shown again.
    const back = display(120, 60, 11_000)
    const d = drawn(back, 30, pacer)
    expect(d[0]).toBe(back[0])
    expect(d.length).toBe(60)
    for (const g of gaps(d)) expect(g).toBeCloseTo(2 * HZ60, 6)
  })

  it('does not burst after a late frame: the next draw is a full frame on, not the next display frame', () => {
    const pacer = new FramePacer(30)
    const times = [...display(30, 60, 0), 30 * HZ60 + 120, ...display(60, 60, 30 * HZ60 + 120 + HZ60)]
    const d = drawn(times, 30, pacer)
    expect(d).toContain(30 * HZ60 + 120)
    // Never closer than three fifths of a 30 fps frame (the grid less its slack, twice): 20 ms.
    for (const g of gaps(d)) expect(g).toBeGreaterThan(19.99)
  })

  it('under a slow main thread (frames 10 to 50 ms apart) never draws more than 30 a second, nor two frames close together', () => {
    let t = 0
    const times: number[] = []
    for (let i = 0; i < 400; i++) { t += 10 + 40 * Math.abs(Math.sin(i * 78.233)); times.push(t) }
    const d = drawn(times)
    for (const g of gaps(d)) expect(g).toBeGreaterThan(19.99)
    expect(d.length).toBeLessThanOrEqual(Math.ceil(((t - times[0]) / 1000) * 30) + 1)
  })
})
