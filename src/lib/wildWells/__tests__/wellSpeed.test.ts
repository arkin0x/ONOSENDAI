/**
 * A wild well's SPEED in its details (owner, 2026-12-29: "I want to see the speed in Gibson's per second of a wild well
 * in the well stats - in the codex and on the card overlay chip"): how fast it goes now is its velocity's length (the
 * exact derivative stateAt gives), which rises and falls through each lap; its range is worked out exactly; both read
 * in g/s with their tenth always shown, so the number never changes width.
 */
import { describe, expect, it } from 'vitest'
import { T0_MS, TIERS, stateAt, wellOf, type WildWell } from '../wildWells'
import { speedRangeWords, speedWords, wildSpeedAt, wildSpeedRange } from '../watch'

const NOW = T0_MS + 555_000_000_000

function wells(tier: 0 | 1 | 2, want: (w: WildWell) => boolean, n = 1): WildWell[] {
  const out: WildWell[] = []
  const sh = BigInt(TIERS[tier].n)
  for (let i = 0; i < 60000 && out.length < n; i++) {
    const w = wellOf(tier, (300_000n + BigInt(i)) << sh, 77n << sh, (400_000n + BigInt(i % 7)) << sh, 0)
    if (w && want(w)) out.push(w)
  }
  if (out.length < n) throw new Error('no well')
  return out
}

/** Its speed by a small step of time, for checking the exact one. */
function stepped(w: WildWell, t: number): number {
  const p0 = new Float64Array(6), p1 = new Float64Array(6), v = new Float64Array(6)
  const h = 1
  stateAt(w, t - h, p0, v)
  stateAt(w, t + h, p1, v)
  return Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) / ((2 * h) / 1000)
}

describe('how fast a wild well goes', () => {
  it('now: its velocity\'s length, gibsons a second, as its moving place says', () => {
    for (const tier of [0, 1, 2] as const) {
      for (const w of wells(tier, () => true, 3)) {
        for (let i = 0; i < 5; i++) {
          const t = NOW + i * 37_000
          expect(wildSpeedAt(w, t)).toBeCloseTo(stepped(w, t), 3)
        }
      }
    }
  })

  it('it rises and falls through a lap, never past its range, and reaches both ends', () => {
    for (const tier of [0, 1, 2] as const) {
      for (const w of [...wells(tier, (x) => !x.pair, 2), ...(tier === 0 ? wells(0, (x) => x.pair, 2) : [])]) {
        const [lo, hi] = wildSpeedRange(w)
        let least = Infinity, most = 0
        for (let i = 0; i < 2000; i++) {
          const s = wildSpeedAt(w, NOW + (i / 2000) * w.P * 1000)
          least = Math.min(least, s)
          most = Math.max(most, s)
        }
        expect(least).toBeGreaterThanOrEqual(lo - 1e-9)
        expect(most).toBeLessThanOrEqual(hi + 1e-9)
        expect(least).toBeCloseTo(lo, 3)
        expect(most).toBeCloseTo(hi, 3)
        // Not one speed: an ellipse is gone round at an even angle, faster at its ends.
        expect(hi).toBeGreaterThan(lo)
        // Near the speed its size is given (TIERS v), a pair's two at half.
        const k = w.pair ? 0.5 : 1
        expect(hi).toBeLessThan(TIERS[tier].v[1] * k * 1.3)
        expect(lo).toBeGreaterThan(TIERS[tier].v[0] * k * 0.4)
      }
    }
  })

  it('a pair\'s two wells go the same speed', () => {
    const w = wells(0, (x) => x.pair)[0]
    const p = new Float64Array(6), v = new Float64Array(6)
    stateAt(w, NOW, p, v)
    expect(Math.hypot(v[3], v[4], v[5])).toBeCloseTo(Math.hypot(v[0], v[1], v[2]), 9)
    expect(wildSpeedAt(w, NOW)).toBeCloseTo(Math.hypot(v[0], v[1], v[2]), 9)
  })
})

describe('how its speed reads', () => {
  it('g/s, always with its tenth, so it never changes width', () => {
    expect(speedWords(3)).toBe('3.0 g/s')
    expect(speedWords(3.44)).toBe('3.4 g/s')
    expect(speedWords(3.46)).toBe('3.5 g/s')
    expect(speedWords(0.04)).toBe('0.0 g/s')
    expect(speedWords(Number.NaN)).toBe('0.0 g/s')
    expect(speedWords(-2)).toBe('0.0 g/s')
    for (const w of wells(0, () => true, 5)) expect(speedWords(wildSpeedAt(w, NOW))).toMatch(/^\d+\.\d g\/s$/)
  })

  it('the range: slowest to fastest, or one speed when both ends read the same', () => {
    for (const tier of [0, 1, 2] as const) {
      const w = wells(tier, () => true)[0]
      const [lo, hi] = wildSpeedRange(w)
      expect(speedRangeWords(w)).toBe(`${lo.toFixed(1)} to ${hi.toFixed(1)} g/s`)
    }
    // A round orbit with no turning goes one speed all the way round.
    const round = { a: 1000, b: 1000, P: 2000, Pp: 1e12, pair: false, sense: 1 }
    expect(speedRangeWords(round)).toBe(`${((2 * Math.PI * 1000) / 2000).toFixed(1)} g/s`)
  })
})
