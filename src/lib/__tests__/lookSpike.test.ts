import { describe, expect, it } from 'vitest'
import { HOLD_MS, guardLookMove, lookSpikeGuard, noteLookFrame, resetLookSpikeGuard, takeLookSpikeStats, type LookSpikeGuard } from '../lookSpike'

/** A move [dx, dy, gapMs], and 'stall' when no frame was drawn in its gap (the page was blocked). */
type Move = [number, number, number] | [number, number, number, 'stall']

/**
 * Feed moves from t=1000 ms, a frame drawn every 16 ms of each gap unless the
 * move says the frames stalled; returns the total turned and each move's answer.
 */
function feed(g: LookSpikeGuard, moves: Move[], t0 = 1000): { x: number; y: number; out: Array<[number, number]> } {
  let t = t0
  let x = 0
  let y = 0
  const out: Array<[number, number]> = []
  noteLookFrame(g, t)
  for (const [dx, dy, gap, stalled] of moves) {
    if (stalled !== 'stall') for (let f = 16; f <= gap; f += 16) noteLookFrame(g, t + f)
    t += gap
    const o = guardLookMove(g, dx, dy, t)
    out.push(o)
    x += o[0]
    y += o[1]
  }
  return { x, y, out }
}

/** A steady turn: `n` moves of `px` every 16 ms (60 events a second). */
const steady = (n: number, px: number, py = 0): Move[] => Array.from({ length: n }, () => [px, py, 16])

describe('lookSpike: a lone impossible jump of a captured mouse is not turned (owner, 2026-12-04, :24 and 1:24)', () => {
  it('a steady turn passes untouched', () => {
    const r = feed(lookSpikeGuard(), steady(60, 12, -3))
    expect(r.x).toBe(720)
    expect(r.y).toBe(-180)
  })

  it('a lone 900 px jump in a steady turn is let go, and the turn around it is whole', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [...steady(30, 12), [900, 40, 8], ...steady(30, 12)])
    expect(r.x).toBe(720)
    expect(r.y).toBe(0)
    expect(g.dropped).toBe(1)
  })

  it('a lone jump the wrong way (the usual spike) is let go', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [...steady(20, 10), [-1400, 0, 16], ...steady(20, 10)])
    expect(r.x).toBe(400)
    expect(g.dropped).toBe(1)
  })

  it('a hard flick that builds up and dies down, as a hand does, passes whole', () => {
    const flick: Move[] = [10, 40, 90, 160, 230, 280, 300, 240, 150, 70, 20].map((px) => [px, 0, 16])
    const g = lookSpikeGuard()
    const r = feed(g, [...steady(10, 5), ...flick])
    expect(r.x).toBe(50 + flick.reduce((s, m) => s + m[0], 0))
    expect(g.dropped).toBe(0)
    expect(r.out.every(([x]) => x !== 0)).toBe(true)
  })

  it('a flick from a still mouse passes: no run, and a hand does not reach the lone limits', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [[0, 0, 0], [120, 10, 400], [260, 15, 16], [340, 20, 16], [180, 5, 16]])
    expect(r.x).toBe(900)
    expect(g.dropped).toBe(0)
  })

  it('what a stall heaped into one event, at the speed the hand went, passes', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [...steady(30, 15), [480, 0, 520, 'stall'], ...steady(10, 15)])
    expect(r.x).toBe(450 + 480 + 150)
    expect(g.dropped).toBe(0)
  })

  it('a sudden real whip held one event and then carried on is turned whole, one event late', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [...steady(20, 8), [420, 0, 16], [400, 0, 16], [350, 0, 16], ...steady(5, 8)])
    expect(r.out[20]).toEqual([0, 0])
    expect(r.out[21]).toEqual([820, 0])
    expect(r.x).toBe(160 + 420 + 400 + 350 + 40)
    expect(g.dropped).toBe(0)
  })

  it('a held jump that nothing follows soon is never turned', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [...steady(20, 8), [700, 0, 16], [8, 0, HOLD_MS + 50]])
    expect(r.x).toBe(160 + 8)
    expect(g.dropped).toBe(1)
  })

  it('at 1,000 events a second (a gaming mouse), a lone jump is still let go and the motion kept', () => {
    const g = lookSpikeGuard()
    const fast = (n: number): Move[] => Array.from({ length: n }, () => [2, 1, 1])
    const r = feed(g, [...fast(200), [600, 0, 1], ...fast(200)])
    expect(r.x).toBe(800)
    expect(r.y).toBe(400)
    expect(g.dropped).toBe(1)
  })

  it('a pause does not water a jump down: 1000 px the wrong way after 100 ms of a still mouse, frames running, is let go', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [...steady(20, 12), [-1000, 0, 100], ...steady(20, 12)])
    expect(r.x).toBe(480)
    expect(g.dropped).toBe(1)
  })

  it('the same 1000 px after a 100 ms stall of the frames is the hand\'s heaped moves, and passes', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [...steady(20, 12), [1000, 0, 100, 'stall'], ...steady(20, 12)])
    expect(r.x).toBe(480 + 1000)
    expect(g.dropped).toBe(0)
  })

  it('the first move of a capture (where Chromium\'s own jump lands) is judged as one from a still mouse', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [[-900, 300, 16], ...steady(20, 6)])
    expect(r.out[0]).toEqual([0, 0])
    expect(r.x).toBe(120)
    expect(r.y).toBe(0)
    expect(g.dropped).toBe(1)
    // A hand's first move, however quick, is far under the still-mouse limits.
    const h = lookSpikeGuard()
    expect(feed(h, [[60, 4, 16], ...steady(5, 20)]).x).toBe(160)
    expect(h.dropped).toBe(0)
  })

  it('a nearly still mouse: -1200 px after 40 ms of 1 px jitter is let go (it was turned: speed over the capped time)', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [[1, 0, 16], [-1, 1, 120], [-1200, 0, 40], [1, 0, 16], [0, -1, 16]])
    expect(r.x).toBe(1 - 1 + 1)
    expect(g.dropped).toBe(1)
  })

  it('a nearly still mouse: -900 px after 50 ms of drift is let go', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [[2, 1, 16], [-900, 0, 50], [2, 0, 16], [1, 1, 16]])
    expect(r.x).toBe(2 + 2 + 1)
    expect(g.dropped).toBe(1)
  })

  it('a real flick from a still mouse, 600 then 250 px, is turned whole, one frame late', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [[1, 0, 16], [600, 10, 200], [250, 5, 16], [60, 0, 16]])
    expect(r.out[1]).toEqual([0, 0])
    expect(r.out[2]).toEqual([850, 15])
    expect(r.x).toBe(1 + 600 + 250 + 60)
    expect(g.dropped).toBe(0)
  })

  it('a held whip followed by a 460 to 610 ms stall is turned whole: the window and the follow are on the frames\' time', () => {
    for (const stall of [460, 530, 610]) {
      const g = lookSpikeGuard()
      const r = feed(g, [...steady(20, 8), [420, 0, 16], [380, 0, stall, 'stall'], ...steady(5, 8)])
      expect(r.out[20]).toEqual([0, 0])
      expect(r.out[21]).toEqual([800, 0])
      expect(r.x).toBe(160 + 420 + 380 + 40)
      expect(g.dropped).toBe(0)
    }
  })

  it('a real snap from a still mouse (300, 700, 100) is turned whole: a tenth of the held speed, the same way, carries it', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [[0, 0, 0], [300, 0, 400], [700, 0, 16], [100, 0, 16]])
    expect(r.x).toBe(1100)
    expect(g.dropped).toBe(0)
  })

  it('the diagnostics read the moves let go and the largest raw move per window', () => {
    const g = lookSpikeGuard()
    feed(g, [...steady(20, 10), [-1400, 0, 16], ...steady(20, 10)])
    expect(takeLookSpikeStats(g)).toEqual({ dropped: 1, maxPx: 1400 })
    feed(g, steady(5, 7), 5000)
    expect(takeLookSpikeStats(g)).toEqual({ dropped: 0, maxPx: 7 })
    // A new capture starts a new run, never the counts.
    feed(g, [...steady(20, 10), [-1400, 0, 16], ...steady(3, 10)], 9000)
    resetLookSpikeGuard(g)
    expect(takeLookSpikeStats(g).dropped).toBe(1)
  })

  it('a new capture starts a new run; non-numbers turn nothing', () => {
    const g = lookSpikeGuard()
    feed(g, steady(20, 10))
    resetLookSpikeGuard(g)
    expect(g.run).toEqual([])
    expect(guardLookMove(g, Number.NaN, 3, 5000)).toEqual([0, 0])
  })
})
