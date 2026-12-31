/**
 * Every test of a ride bought from HOSAKA again, the tampered proofs included,
 * as Safari and Firefox run it: BigInt capped at 2^20 bits, the check's Cantor
 * trees in WebAssembly (hyperspace/wideRide.ts).
 */
import { afterAll, expect, it } from 'vitest'
import { forceBigintCap } from '../proofCapability'
import { loadRideKernel, rideNeedsWide } from '../hyperspace/wideRide'

forceBigintCap(true)
await loadRideKernel()
await import('./cloudRide.test')
afterAll(() => forceBigintCap(false))

it('runs under the cap', () => expect(rideNeedsWide()).toBe(true))
