import { describe, expect, it } from 'vitest'
import { HOLD_MS, guardLookMove, lookSpikeGuard, resetLookSpikeGuard, type LookSpikeGuard } from '../lookSpike'

/** Feed moves [dx, dy, gapMs] from t=1000 ms; returns the total turned and each move's answer. */
function feed(g: LookSpikeGuard, moves: Array<[number, number, number]>, t0 = 1000): { x: number; y: number; out: Array<[number, number]> } {
  let t = t0
  let x = 0
  let y = 0
  const out: Array<[number, number]> = []
  for (const [dx, dy, gap] of moves) {
    t += gap
    const o = guardLookMove(g, dx, dy, t)
    out.push(o)
    x += o[0]
    y += o[1]
  }
  return { x, y, out }
}

/** A steady turn: `n` moves of `px` every 16 ms (60 events a second). */
const steady = (n: number, px: number, py = 0): Array<[number, number, number]> => Array.from({ length: n }, () => [px, py, 16])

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
    const flick: Array<[number, number, number]> = [10, 40, 90, 160, 230, 280, 300, 240, 150, 70, 20].map((px) => [px, 0, 16])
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

  it('what a stall heaped into one event, at the speed the hand went, passes (lib/stallDt.ts spreads it)', () => {
    const g = lookSpikeGuard()
    const r = feed(g, [...steady(30, 15), [480, 0, 520], ...steady(10, 15)])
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
    const fast = (n: number): Array<[number, number, number]> => Array.from({ length: n }, () => [2, 1, 1])
    const r = feed(g, [...fast(200), [600, 0, 1], ...fast(200)])
    expect(r.x).toBe(800)
    expect(r.y).toBe(400)
    expect(g.dropped).toBe(1)
  })

  it('a new capture starts a new run; non-numbers turn nothing', () => {
    const g = lookSpikeGuard()
    feed(g, steady(20, 10))
    resetLookSpikeGuard(g)
    expect(g.run).toEqual([])
    expect(guardLookMove(g, Number.NaN, 3, 5000)).toEqual([0, 0])
  })
})
