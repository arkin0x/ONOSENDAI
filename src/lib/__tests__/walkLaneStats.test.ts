/**
 * walkLaneStats.test.ts: ?diag=1 can say where a WALK step's time went
 * (arkinox, 2026-11-30: "my chain gets backed up pretty easily" on his
 * laptop, never on his phone), and nothing is timed or kept until a capture
 * asks.
 */
import { describe, expect, it } from 'vitest'
import { countLanes, countingLanes, laneNow, laneRecord, laneSince } from '../walkLaneStats'
import { taskRow } from '../diagCore'

describe('WALK step stages for the diagnostics', () => {
  it('times nothing and keeps nothing until a capture counts', () => {
    expect(countingLanes()).toBe(false)
    expect(laneNow()).toBe(0)
    laneSince('proof', 0)
    laneRecord('proof', 12)
    expect(countingLanes()).toBe(false)
  })

  it('sums each stage per window, and each take starts a fresh window', () => {
    const lanes = countLanes()
    expect(countingLanes()).toBe(true)
    laneRecord('proof', 10)
    laneRecord('proof', 30)
    laneRecord('commit', 5)
    laneRecord('look', Number.NaN)
    const first = lanes.take()
    expect(first.get('proof')).toEqual({ n: 2, ms: 40, max: 30 })
    expect(first.get('commit')).toEqual({ n: 1, ms: 5, max: 5 })
    expect(first.has('look')).toBe(false)
    expect(lanes.take().size).toBe(0)
  })

  it('a stage started before counting began is not timed; one started after is', () => {
    const lanes = countLanes()
    lanes.take()
    laneSince('sign', 0)
    const t0 = laneNow()
    expect(t0).toBeGreaterThan(0)
    laneSince('sign', t0)
    const got = lanes.take()
    expect(got.get('sign')?.n).toBe(1)
  })

  it('goes into the report in the task table\'s row shape, the slowest stage first', () => {
    const lanes = countLanes()
    lanes.take()
    laneRecord('look', 400)
    laneRecord('proof', 3)
    expect(taskRow(7, lanes.take())).toEqual([7, [['look', 1, 400, 400], ['proof', 1, 3, 3]]])
  })
})
