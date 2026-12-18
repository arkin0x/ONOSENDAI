/**
 * swarmStats.test.ts - the missiles' numbers for the preview's panel (owner, 2026-12-18): fired, landed, cleared
 * nothing, under 5, blocks a missile, and why each that cleared nothing did; a volley starts fresh, the session goes on.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { WEAK_UNDER, emptyTally, noteFired, noteLanded, perMissile, resetSwarmStats, startVolley, useSwarmStats, withLanded } from '../swarmStats'

beforeEach(() => resetSwarmStats())

describe('the missiles\' numbers', () => {
  it('count fired and landed, zeros and the weak (zeros included), and blocks a missile', () => {
    let t = emptyTally()
    for (const [n, why] of [[31, null], [0, 'empty'], [3, null], [0, 'protected'], [WEAK_UNDER, null], [0, null]] as const) t = withLanded(t, n, why)
    expect(t.landed).toBe(6)
    expect(t.zero).toBe(3)
    expect(t.weak).toBe(4)
    expect(t.cleared).toBe(31 + 3 + WEAK_UNDER)
    expect(perMissile(t)).toBeCloseTo((31 + 3 + WEAK_UNDER) / 6)
    expect(t.why).toEqual({ empty: 1, protected: 1, locked: 0, range: 0, other: 1 })
    expect(perMissile(emptyTally())).toBe(0)
  })

  it('a volley starts fresh at each barrage; the session keeps counting', () => {
    noteFired(); noteFired(); noteLanded(10, null); noteLanded(0, 'range')
    startVolley()
    noteFired(); noteLanded(0, 'locked')
    const { volley, session } = useSwarmStats.getState()
    expect([volley.fired, volley.landed, volley.zero, volley.why.locked, volley.why.range]).toEqual([1, 1, 1, 1, 0])
    expect([session.fired, session.landed, session.zero, session.cleared]).toEqual([3, 3, 2, 10])
  })
})
