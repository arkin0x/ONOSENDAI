import { describe, expect, it } from 'vitest'
import { AXIS_CENTER, computeHopProof, terrainK } from 'cyberspace-core'
import { axisComputeCeiling, canRide, cantorTreeBits, canRideBigints, FIREFOX_BIGINT_BITS, movementCapabilityIssue, RIDE_BIGINT_BITS, RIDE_CAPABILITY_ISSUE, RIDE_GRIND_HEIGHT, RIDE_TREE_HEIGHT, rideCapabilityIssue } from '../proofCapability'
import { GRIND_HEIGHT, RIDE_MAX_HEIGHT } from '../hyperspace/ride'

const limit = FIREFOX_BIGINT_BITS
const a = AXIS_CENTER
const from = { x: a + 123456n, y: a + 123456n, z: a + 123456n }

describe('browser proof allocation preflight', () => {
  it('checks the combined hop, not just the individual axis trees', () => {
    const to = { ...from, x: from.x + (1n << 9n) }
    expect(cantorTreeBits(11)).toBeLessThan(limit)
    expect(movementCapabilityIssue('hop', from, to, 0, 'local', limit)).toContain('cannot compute')
    expect(movementCapabilityIssue('hop', from, to, 0, 'local', Infinity)).toBeNull()
  })

  it('permits a small proof that the protocol can compute', () => {
    const to = { ...from, x: from.x + 1n }
    expect(movementCapabilityIssue('hop', from, to, 0, 'local', limit)).toBeNull()
    expect(computeHopProof(from.x, from.y, from.z, to.x, to.y, to.z, 0, 'ab'.repeat(32), 20).proofHash).toMatch(/^[a-f0-9]{64}$/)
  })

  it('blocks even a one-unit move with high terrain before cloud payment', () => {
    // Terrain is constant within its smallest (8-unit) cells. Search bounded
    // deterministic cells to exercise both local proving and cloud verification.
    let to = { x: a, y: a, z: a }
    for (let i = 0n; i < 100_000n; i += 8n) {
      to = { x: a + i, y: a, z: a }
      if (terrainK(to.x, to.y, to.z, 0) >= 14) break
    }
    expect(terrainK(to.x, to.y, to.z, 0)).toBeGreaterThanOrEqual(14)
    const start = { ...to, x: to.x - 1n }
    for (const mode of ['hop', 'sidestep'] as const) {
      expect(movementCapabilityIssue(mode, start, to, 0, 'local', limit)).toContain('BigInt')
    }
    // A cloud sidestep rebuilds the temporal root here; a cloud hop is
    // checked at Level 1, which needs no big numbers (hop proof version 2).
    expect(movementCapabilityIssue('sidestep', start, to, 0, 'cloud', limit)).toContain('cannot verify')
    expect(movementCapabilityIssue('hop', start, to, 0, 'cloud', limit)).toBeNull()
  })

  it('allows cloud hop envelopes when only spatial combination exceeds the limit', () => {
    const to = { ...from, x: from.x + (1n << 9n) }
    expect(movementCapabilityIssue('hop', from, to, 0, 'cloud', limit)).toBeNull()
    expect(axisComputeCeiling(20, limit)).toBe(13)
    expect(axisComputeCeiling(20, Infinity)).toBe(20)
  })
})

describe('ride capability', () => {
  it('uses the ride module\'s own heights', () => {
    expect(RIDE_TREE_HEIGHT).toBe(RIDE_MAX_HEIGHT)
    expect(RIDE_GRIND_HEIGHT).toBe(GRIND_HEIGHT)
  })

  it('a 2^20-bit engine holds no tree past height 13, so not even the re-roll attempt: BigInt makes no ride there', () => {
    expect(axisComputeCeiling(RIDE_TREE_HEIGHT, FIREFOX_BIGINT_BITS)).toBe(13)
    expect(cantorTreeBits(RIDE_GRIND_HEIGHT)).toBeGreaterThan(FIREFOX_BIGINT_BITS)
    // V8's cap, 2^30 bits, holds the largest number a ride makes (a K=16 block's top pairing).
    expect(RIDE_BIGINT_BITS).toBeGreaterThan(FIREFOX_BIGINT_BITS)
    expect(RIDE_BIGINT_BITS).toBeLessThan(2 ** 30)
  })

  it('the probe passes under V8, fails under a 2^20-bit cap, and the notice says what to do', () => {
    expect(canRideBigints()).toBe(true)
    expect(canRideBigints(FIREFOX_BIGINT_BITS)).toBe(false)
    expect(canRideBigints(2 ** 30)).toBe(true)
    expect(rideCapabilityIssue()).toBeNull()
    expect(rideCapabilityIssue(false)).toBe(RIDE_CAPABILITY_ISSUE)
    // Capped, a ride is WebAssembly's; only with that off too (Lockdown Mode) is there none.
    expect(canRide(false, true)).toBe(true)
    expect(canRide(false, false)).toBe(false)
    expect(RIDE_CAPABILITY_ISSUE).toMatch(/use Chrome/)
    expect(RIDE_CAPABILITY_ISSUE).not.toMatch(/WebAssembly|BigInt/)
    expect(RIDE_CAPABILITY_ISSUE).not.toMatch(/\u2014/)
  })
})
