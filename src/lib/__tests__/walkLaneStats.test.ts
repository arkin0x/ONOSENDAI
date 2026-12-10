/**
 * walkLaneStats.test.ts: ?diag=1 can say where a WALK step's time went
 * (arkinox, 2026-11-30: "my chain gets backed up pretty easily" on his
 * laptop, never on his phone), and nothing is timed or kept until a capture
 * asks.
 */
import { describe, expect, it } from 'vitest'
import { countLanes, countingLanes, laneNow, laneProofDone, laneRecord, laneSidestepDone, laneSince, SLOW_PROOF_MS } from '../walkLaneStats'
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

  it('a proof answered says its height, its K, its own time and the waits before and after it (2026-12-06: a 16 s step at block 101)', () => {
    const lanes = countLanes()
    lanes.take()
    const origin = performance.timeOrigin
    // Asked at 1000 on the page's clock; the worker began 40 ms later and took 16,456 ms; the page took the answer 60 ms after that.
    const startedAt = origin + 1040
    laneProofDone({ elapsedMs: 16_456, startedAt, lca: { x: 17, y: 1, z: 0 }, terrainK: 8 }, 1000, 1040 + 16_456 + 60)
    laneProofDone({ elapsedMs: 12, lca: { x: 3, y: 0, z: 2 }, terrainK: 10 }, 2000, 2100)
    const got = lanes.take()
    expect(got.get('proof:worker')).toEqual({ n: 2, ms: 16_468, max: 16_456 })
    expect(got.get('proof:h')).toEqual({ n: 2, ms: 20, max: 17 })
    expect(got.get('proof:K')).toEqual({ n: 2, ms: 18, max: 10 })
    expect(got.get('proof:slow:h17:K8')).toEqual({ n: 1, ms: 16_456, max: 16_456 })
    // Only the answer that said when its worker began has the waits.
    expect(got.get('proof:start')?.n).toBe(1)
    expect(got.get('proof:start')?.ms).toBeCloseTo(40, 3)
    expect(got.get('proof:back')?.ms).toBeCloseTo(60, 3)
    expect([...got.keys()].filter((k) => k.startsWith('proof:slow'))).toHaveLength(1)
    expect(SLOW_PROOF_MS).toBe(1000)
  })

  it('a proof asked before the capture began is not counted', () => {
    const lanes = countLanes()
    lanes.take()
    laneProofDone({ elapsedMs: 5000, startedAt: performance.timeOrigin, lca: { x: 17, y: 0, z: 0 }, terrainK: 3 }, 0)
    expect(lanes.take().size).toBe(0)
  })

  it('the walk table keeps every stage, where the task table keeps the slowest 8', () => {
    const lanes = countLanes()
    lanes.take()
    for (const label of ['proof', 'proof:worker', 'proof:start', 'proof:back', 'proof:h', 'proof:K', 'commit', 'wait', 'look', 'check', 'sign', 'ahead']) laneRecord(label, 1)
    const all = lanes.take()
    expect((taskRow(7, all) as [number, unknown[]])[1]).toHaveLength(8)
    expect((taskRow(7, all, Infinity) as [number, unknown[]])[1]).toHaveLength(12)
  })

  it('goes into the report in the task table\'s row shape, the slowest stage first', () => {
    const lanes = countLanes()
    lanes.take()
    laneRecord('look', 400)
    laneRecord('proof', 3)
    expect(taskRow(7, lanes.take())).toEqual([7, [['look', 1, 400, 400], ['proof', 1, 3, 3]]])
  })

  it('lists a step signed as a sidestep by its height, and a slow one apart from slow hops (ruling of 2026-12-06)', () => {
    const lanes = countLanes()
    lanes.take()
    const at = laneNow()
    laneProofDone({ mode: 'sidestep', elapsedMs: 700, lca: { x: 17, y: 1, z: 0 }, terrainK: 8 }, at)
    laneProofDone({ mode: 'sidestep', elapsedMs: SLOW_PROOF_MS + 1, lca: { x: 0, y: 17, z: 0 }, terrainK: 8 }, at)
    laneProofDone({ elapsedMs: 20, lca: { x: 3, y: 0, z: 0 }, terrainK: 8 }, at)
    // A route's sidestep is counted on its own.
    laneSidestepDone({ elapsedMs: 50, lca: { x: 13, y: 0, z: 0 }, terrainK: 8 })
    laneSidestepDone({ elapsedMs: SLOW_PROOF_MS, lca: { x: 14, y: 0, z: 0 }, terrainK: 6 })
    const t = lanes.take()
    expect(t.get('proof:sidestep:h17')).toEqual({ n: 2, ms: 700 + SLOW_PROOF_MS + 1, max: SLOW_PROOF_MS + 1 })
    expect(t.get('proof:sidestep:h13')).toEqual({ n: 1, ms: 50, max: 50 })
    expect(t.get(`proof:slow:sidestep:h17:K8`)).toMatchObject({ n: 1 })
    expect(t.has('proof:slow:h17:K8')).toBe(false)
    expect(t.has('proof:sidestep:h3')).toBe(false)
    // A route's slow sidestep is listed apart too.
    expect(t.get('proof:slow:sidestep:h14:K6')).toMatchObject({ n: 1 })
  })
})
