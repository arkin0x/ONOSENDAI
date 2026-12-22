/**
 * walkSidestep.test.ts: which action a WALK step signs (arkinox, RULED
 * 2026-12-06: hops above h12 default to sidestep in first-person WALK).
 */
import { describe, expect, it } from 'vitest'
import { findLcaHeight } from 'cyberspace-core'
import { WALK_HOP_MAX, walkCeilings, walkHopCeiling, walkStepKind, withinWalkHop } from '../walkSidestep'
import { SCAN_MIN_HEIGHT } from '../scanCube'
import { buildMovePlan, nextStep } from '../movePlan'

/** The leaf touching the wall at height h, going up, in the block at `base`. */
const wallAt = (base: bigint, h: number): bigint => base + (1n << BigInt(h - 1)) - 1n
const at = (x: bigint) => ({ x, y: 5000n, z: 7000n })

describe('WALK step kind', () => {
  it('stops WALK hops at the passive scan ceiling, h12, or the machine ceiling when lower', () => {
    expect(WALK_HOP_MAX).toBe(12)
    expect(WALK_HOP_MAX).toBe(SCAN_MIN_HEIGHT)
    expect(walkHopCeiling(17)).toBe(12)
    expect(walkHopCeiling(9)).toBe(9)
  })

  it('a 1-gibson step across an h13 line or taller is a sidestep; across h12 it is a hop', () => {
    for (const h of [13, 14, 16, 17, 18, 20]) {
      const w = wallAt(1n << 40n, h)
      expect(findLcaHeight(w, w + 1n)).toBe(h)
      expect(walkStepKind(at(w), at(w + 1n), 0, 12, 30)).toBe('sidestep')
      // Going down across the same wall.
      expect(walkStepKind(at(w + 1n), at(w), 0, 12, 30)).toBe('sidestep')
    }
    const w12 = wallAt(1n << 40n, 12)
    expect(walkStepKind(at(w12), at(w12 + 1n), 0, 12, 30)).toBe('hop')
  })

  it('a diagonal step with one axis across h17 is one multi-axis sidestep (spec 6.9)', () => {
    const w = wallAt(1n << 40n, 17)
    expect(walkStepKind({ x: w, y: 10n, z: 0n }, { x: w + 1n, y: 11n, z: 0n }, 0, 12, 30)).toBe('sidestep')
  })

  it('a longer step across a tall line is a route: hops to the wall, the sidestep, hops on', () => {
    const w = wallAt(1n << 40n, 13)
    const from = at(w - 3n)
    const to = at(w + 5n)
    expect(walkStepKind(from, to, 0, 12, 30)).toBe('route')
    const plan = buildMovePlan(from, to, { hop: 12, sidestep: 30, cloudHop: 0, cloudSidestep: 0 })
    expect(plan.map((s) => s.kind)).toEqual(['hop', 'sidestep', 'hop'])
    expect(plan[1]).toMatchObject({ from: at(w), to: at(w + 1n), maxHeight: 13 })
  })

  it('a sidestep past this machine\'s sidestep ceiling is a route, which the commit refuses or offers', () => {
    const w = wallAt(1n << 40n, 20)
    expect(walkStepKind(at(w), at(w + 1n), 0, 12, 19)).toBe('route')
  })

  it('a WALK segment stays within h12', () => {
    const w = wallAt(1n << 40n, 13)
    expect(withinWalkHop(at(w - 100n), at(w))).toBe(true)
    expect(withinWalkHop(at(w - 100n), at(w + 1n))).toBe(false)
  })

  it('keeps the old stop above this machine\'s hop ceiling: LOOT and TIME hand that wall to HOSAKA, COST never', () => {
    const w15 = wallAt(1n << 40n, 15)
    const w13 = wallAt(1n << 40n, 13)
    const loot = { hop: 14, sidestep: 30, cloudHop: 25, cloudSidestep: 29, offloadFrom: 15 }
    const time = { ...loot, offloadFrom: 13 }
    const cost = { ...loot, offloadFrom: Infinity }
    for (const c of [loot, time]) {
      const wc = walkCeilings(c, 12)
      expect(wc).toMatchObject({ hop: 12, offloadFrom: 15 })
      expect(nextStep(at(w15), at(w15 + 1n), wc)?.source).toBe('cloud')
      expect(nextStep(at(w13), at(w13 + 1n), wc)).toMatchObject({ kind: 'sidestep', source: 'local' })
    }
    const wc = walkCeilings(cost, 12)
    expect(nextStep(at(w15), at(w15 + 1n), wc)).toMatchObject({ kind: 'sidestep', source: 'local' })
  })
})
