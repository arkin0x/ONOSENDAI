/**
 * wideCantor.ts: the last two Cantor pairings of a region key (spec §7.2),
 * done in pieces small enough for Safari and Firefox.
 *
 * A region key at height h is sha256 of region_n = pair(pair(rx, ry), rz),
 * where rx, ry and rz are the axes' Cantor roots. Each pairing about doubles
 * the size of the number, so at height 12 region_n is about 1.39 million
 * bits. Chrome holds BigInts up to 2^30 bits; JavaScriptCore (every iPhone
 * browser, Safari on a Mac) and SpiderMonkey (Firefox) stop at 2^20 bits
 * (lib/proofCapability.ts) and throw "Out of memory: BigInt generated from
 * this operation is too big". Discovery scans heights 0 to 12, so on those
 * engines the height-12 key threw in the region worker, and the scan threw
 * away every key it had: nothing hidden anywhere was found, the tutorial's
 * chest included (arkinox, 2026-12-01: "the chest never appears" on the
 * latest iPhone and Mac).
 *
 * Here a number too big to hold is a list of BigInt limbs of LIMB_BITS bits,
 * least significant first, and the pairing is done limb by limb: no BigInt
 * made along the way is much over twice LIMB_BITS. The answer is the same
 * bytes, so the same key and lookup id, as the native pairing gives where it
 * fits (tested against it).
 */

import { intToBytesBE } from 'cyberspace-core'

/** The size of one limb. A product of two limbs is twice this, a quarter of the 2^20-bit cap, with room for the sums. */
export const LIMB_BITS = 1 << 17
const SHIFT = BigInt(LIMB_BITS)
const MASK = (1n << SHIFT) - 1n
const LIMB_BYTES = LIMB_BITS / 8

/** A non-negative integer as limbs, least significant first, with no zero limb on top (zero is []). */
export type Wide = bigint[]

/** A native BigInt as limbs. */
export function toWide(n: bigint): Wide {
  if (n < 0n) throw new Error('expected a non-negative number')
  const out: Wide = []
  for (let rest = n; rest > 0n; rest >>= SHIFT) out.push(rest & MASK)
  return out
}

/** Limbs back to one native BigInt: only for tests, and only where the engine can hold it. */
export function fromWide(a: Wide): bigint {
  let n = 0n
  for (let i = a.length - 1; i >= 0; i--) n = (n << SHIFT) | a[i]
  return n
}

/** Carry every limb over LIMB_BITS into the next one, and drop zero limbs on top. */
function normalize(acc: bigint[]): Wide {
  const out: Wide = []
  let carry = 0n
  for (let i = 0; i < acc.length || carry > 0n; i++) {
    const v = (acc[i] ?? 0n) + carry
    out.push(v & MASK)
    carry = v >> SHIFT
  }
  while (out.length > 0 && out[out.length - 1] === 0n) out.pop()
  return out
}

export function addWide(a: Wide, b: Wide): Wide {
  const acc: bigint[] = []
  for (let i = 0; i < Math.max(a.length, b.length); i++) acc.push((a[i] ?? 0n) + (b[i] ?? 0n))
  return normalize(acc)
}

/** Schoolbook over limbs; each limb product is BigInt multiplication, which is fast within the cap. */
export function mulWide(a: Wide, b: Wide): Wide {
  if (a.length === 0 || b.length === 0) return []
  const acc: bigint[] = new Array(a.length + b.length).fill(0n)
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      // Carried as it goes, so no sum grows past a little over two limbs.
      const v = acc[i + j] + a[i] * b[j]
      acc[i + j] = v & MASK
      acc[i + j + 1] += v >> SHIFT
    }
  }
  return normalize(acc)
}

/** Half, rounded down. */
export function halfWide(a: Wide): Wide {
  const out: Wide = []
  for (let i = 0; i < a.length; i++) out.push((a[i] >> 1n) | (((a[i + 1] ?? 0n) & 1n) << (SHIFT - 1n)))
  while (out.length > 0 && out[out.length - 1] === 0n) out.pop()
  return out
}

/** Cantor pairing (cyberspace-core cantorPair): (a + b)(a + b + 1) / 2 + b. */
export function cantorPairWide(a: Wide, b: Wide): Wide {
  const s = addWide(a, b)
  return addWide(halfWide(mulWide(s, addWide(s, [1n]))), b)
}

/** Minimal big-endian bytes, as cyberspace-core intToBytesBE gives for the same number (zero is one zero byte). */
export function wideToBytesBE(a: Wide): Uint8Array {
  if (a.length === 0) return new Uint8Array([0])
  const top = intToBytesBE(a[a.length - 1])
  const out = new Uint8Array(top.length + (a.length - 1) * LIMB_BYTES)
  out.set(top, 0)
  for (let i = a.length - 2, at = top.length; i >= 0; i--, at += LIMB_BYTES) {
    const limb = a[i] === 0n ? new Uint8Array(0) : intToBytesBE(a[i])
    // Each lower limb fills exactly LIMB_BYTES, its leading zero bytes included.
    out.set(limb, at + LIMB_BYTES - limb.length)
  }
  return out
}
