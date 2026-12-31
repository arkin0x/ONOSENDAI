/**
 * Every ride test again, golden vectors of decks/hyperjump-reference.py
 * included, as Safari and Firefox run it: BigInt capped at 2^20 bits, the
 * Cantor trees in WebAssembly (wideRide.ts).
 */
import { afterAll, expect, it } from 'vitest'
import { bigintBitLimit, forceBigintCap } from '../../proofCapability'
import { loadRideKernel, rideNeedsWide } from '../wideRide'

forceBigintCap(true)
await loadRideKernel()
await import('./ride.test')
afterAll(() => forceBigintCap(false))

it('runs under the cap', () => {
  expect(rideNeedsWide()).toBe(true)
  expect(bigintBitLimit()).toBe(2 ** 20)
})
