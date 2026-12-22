/**
 * stats.test.ts: the ticker's numbers are as of the moment on tape. Its
 * CHAIN OF n ACTIONS is counted, not read: lib/tv/__tests__/tickerChain.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { countTo } from '../stats'

describe('countTo', () => {
  it('counts the times at or before t', () => {
    expect(countTo([], 5)).toBe(0)
    expect(countTo([1, 2, 2, 5, 9], 2)).toBe(3)
    expect(countTo([1, 2, 2, 5, 9], 0)).toBe(0)
    expect(countTo([1, 2, 2, 5, 9], 100)).toBe(5)
  })
})
