/**
 * wideCantor.test.ts - the pairing in pieces gives the same numbers, bytes
 * and region keys as the native pairing, and regionKeyAt takes it exactly
 * where Safari and Firefox (2^20-bit BigInts) cannot hold region_n.
 *
 * Node's BigInts are V8's (2^30 bits), so every native answer here is the
 * reference the pieces must match. That no piece passes the cap is shown in
 * a real capped engine by the WebKit run on the PR.
 */

import { describe, expect, it } from 'vitest'
import { cantorPair, deriveRegionKeys, deriveRegionN, intToBytesBE } from 'cyberspace-core'
import { LIMB_BITS, addWide, cantorPairWide, fromWide, halfWide, mulWide, toWide, wideToBytesBE } from '../wideCantor'
import { regionFitsNatively, regionKeyAt } from '../shardCrypto'
import { FIREFOX_BIGINT_BITS } from '../proofCapability'
import { bytesToHex } from '../events'

const L = BigInt(LIMB_BITS)
/** A deterministic number of exactly `bits` bits (a multiple of 4), from a small linear congruential stream of hex digits. */
const big = (bits: number, seed: number): bigint => {
  let s = seed >>> 0
  let hex = '8'
  for (let i = 1; i < bits / 4; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; hex += (s >>> 28).toString(16) }
  return BigInt(`0x${hex}`)
}

describe('wide numbers', () => {
  // Node has no 2^20 cap, so nothing else here would notice a limb too big for Safari.
  it('keeps every limb product and its sums well under the 2^20-bit cap, in whole bytes', () => {
    expect(2 * LIMB_BITS + 64).toBeLessThanOrEqual(FIREFOX_BIGINT_BITS)
    expect(LIMB_BITS % 8).toBe(0)
  })

  const cases: bigint[] = [
    0n, 1n, 2n, (1n << L) - 1n, 1n << L, (1n << L) + 1n,
    // A zero limb in the middle, and zero bytes leading a lower limb.
    (5n << (3n * L)) + 7n,
    (1n << (2n * L + 8n)) | 0xffn,
    big(300_000, 3), big(700_000, 11),
  ]

  it('round-trips through limbs, and every limb is under LIMB_BITS', () => {
    for (const n of cases) {
      const w = toWide(n)
      expect(fromWide(w)).toBe(n)
      for (const limb of w) expect(limb >> L).toBe(0n)
      if (w.length > 0) expect(w[w.length - 1]).not.toBe(0n)
    }
  })

  it('adds, multiplies and halves as BigInt does', () => {
    for (const a of cases) {
      for (const b of cases) {
        expect(fromWide(addWide(toWide(a), toWide(b)))).toBe(a + b)
        expect(fromWide(mulWide(toWide(a), toWide(b)))).toBe(a * b)
      }
      expect(fromWide(halfWide(toWide(a)))).toBe(a / 2n)
    }
  })

  it('pairs as cyberspace-core cantorPair does', () => {
    for (const a of cases) for (const b of cases.slice(0, 6)) expect(fromWide(cantorPairWide(toWide(a), toWide(b)))).toBe(cantorPair(a, b))
    expect(fromWide(cantorPairWide(toWide(big(350_000, 5)), toWide(big(340_000, 9))))).toBe(cantorPair(big(350_000, 5), big(340_000, 9)))
  })

  it('writes the same minimal big-endian bytes as intToBytesBE', () => {
    for (const n of cases) expect(bytesToHex(wideToBytesBE(toWide(n)))).toBe(bytesToHex(intToBytesBE(n)))
  })
})

describe('regionKeyAt under a 2^20-bit engine', () => {
  // The tutorial spawn the WebKit run used, and a corner case near zero.
  const places = [
    { x: 19898194142013029408465786n, y: 7269277890805184168884344n, z: 2430293517060223218919113n },
    { x: 123456n, y: 654321n, z: 999n },
  ]

  it('pairs in pieces from height 12, the top of every discovery scan, and natively below', () => {
    expect(regionFitsNatively(11, FIREFOX_BIGINT_BITS)).toBe(true)
    expect(regionFitsNatively(12, FIREFOX_BIGINT_BITS)).toBe(false)
    expect(regionFitsNatively(12, Infinity)).toBe(true)
    expect(regionKeyAt(places[1], 11, 20, FIREFOX_BIGINT_BITS).regionN).toBeDefined()
    expect(regionKeyAt(places[1], 12, 20, FIREFOX_BIGINT_BITS).regionN).toBeUndefined()
  })

  it('gives the spec key and lookup id at heights 12 and 13', () => {
    for (const at of places) {
      for (const h of [12, 13]) {
        const capped = regionKeyAt(at, h, 20, FIREFOX_BIGINT_BITS)
        const spec = deriveRegionKeys(deriveRegionN(at.x, at.y, at.z, h, 20))
        expect(bytesToHex(capped.key)).toBe(bytesToHex(spec.locationDecryptionKey))
        expect(capped.lookupId).toBe(spec.lookupIdHex)
      }
    }
  }, 60_000)

  it('refuses past height 13, where one axis root alone is over the cap', () => {
    expect(() => regionKeyAt(places[1], 14, 20, FIREFOX_BIGINT_BITS)).toThrow(/height 14 \(BigInt limit\)/)
  })
})
