/**
 * importKeep.test.ts - how UPDATE judges a piece imported before marks
 * existed by its time (lib/importKeep.ts batchStamped). Synthetic times only.
 *
 * What these prove: a piece stamped among a batch of its kit's pieces (one
 * import, seconds apart) is untouched; a piece an edit stamped later, alone,
 * is not, even inside the window; a batch too small to tell, or no time at
 * all, is not (kept: the safe answer).
 */
import { describe, expect, it } from 'vitest'
import { BATCH, batchStamped } from '../importKeep'

const T0 = 1_700_000_000_000
/** One import: n pieces, `gap` ms apart, from `start`. */
const batch = (n: number, start = T0, gap = 400): number[] => Array.from({ length: n }, (_, i) => start + i * gap)

describe('batchStamped', () => {
  it('a piece inside one import\'s batch is untouched: first, middle and last', () => {
    const times = batch(40)
    for (const i of [0, 20, 39]) expect(batchStamped(times[i], times.filter((_, k) => k !== i))).toBe(true)
  })

  it('a slow import (a publish run, a signer seconds per piece) is still one batch', () => {
    const times = batch(30, T0, 8000)
    expect(batchStamped(times[29], times.slice(0, 29))).toBe(true)
  })

  it('a lone edit is not: hours later, or minutes later inside the window', () => {
    const others = batch(40)
    expect(batchStamped(T0 + 2 * 3_600_000, others)).toBe(false)
    expect(batchStamped(T0 + 40 * 400 + 5 * 60_000, others)).toBe(false)
  })

  it('an edit between two imports of the kit is not', () => {
    const others = [...batch(20, T0), ...batch(20, T0 + 86_400_000)]
    expect(batchStamped(T0 + 43_200_000, others)).toBe(false)
  })

  it('a batch too small to tell, or no time, is kept', () => {
    const few = batch(BATCH.minOthers - 1)
    expect(batchStamped(T0 + 100, few)).toBe(false)
    expect(batchStamped(T0 + 100, batch(BATCH.minOthers))).toBe(true)
    expect(batchStamped(undefined, batch(40))).toBe(false)
    expect(batchStamped(Number.NaN, batch(40))).toBe(false)
  })
})
