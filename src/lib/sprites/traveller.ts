/**
 * traveller.ts - DECK-0011 §3.8: the travellers, which home cells hold one and
 * what it is.
 *
 * For each of the 48 currents (a class n from 10 to 15 and a lane j from 0 to
 * 7), every aligned cell of 128 gibsons in each plane rolls once: the traveller
 * digest D = SHA256(TRAVELLER_DOMAIN || byte(n) || byte(j) || coord_bytes(base)).
 * It is the home of a traveller of that current when D[0..3] is under
 * T_HABITAT[hardness] << (32 - T_ODDS_SHIFT), the hardness being terrain K's at
 * the cell's middle. Where the traveller is now is its home point, which the
 * digest gives too, plus its current's offset (currents.ts): its id names its
 * home and never the place it is.
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Plane } from 'cyberspace-core'
import { fastCoordBytes } from '../terrain/coords'
import { hardness as hardnessOf, kAt } from '../terrain/generate'
import { HOME_BITS, LANES, T_CLASS_MAX, T_CLASS_MIN, T_HABITAT, T_ODDS_SHIFT, TRAVELLER_DOMAIN } from './constants'
import type { Units } from './motion'
import { lookOf, rollOf, type KReader, type SpriteBase } from './resident'

/** A traveller: the sprite of one home cell and one current (§3.8). */
export interface Traveller extends SpriteBase {
  kind: 'traveller'
  /** The lane j of its current, 0 to 7; its class n is the current's. */
  lane: number
  /** Its home point H: sprite units from the home cell's base, 0 to 2^23 - 1 per axis (position). */
  home: Units
  /** A seasonal visitor's season (visitor.ts, §3.9): it is here only while its glide heads to a block of it. Absent for a traveller, which always is. */
  visit?: number
}

/** Whether (n, j) names a current. */
export const isCurrent = (n: number, j: number): boolean =>
  Number.isInteger(n) && n >= T_CLASS_MIN && n <= T_CLASS_MAX && Number.isInteger(j) && j >= 0 && j < LANES

/** T_HABITAT[hardness] << (32 - T_ODDS_SHIFT) (§3.8). */
export const travellerThreshold = (hardness: number): number => T_HABITAT[hardness] * 2 ** (32 - T_ODDS_SHIFT)
/** The largest there is, 2^22: a roll at or above it is nobody's at any hardness, and no K is computed. */
export const T_MAX_THRESHOLD = travellerThreshold(8)

/** byte(n) || byte(j) || coord_bytes(base, plane): 34 bytes, so never a resident's (§4.2). */
export function homeBytes(n: number, j: number, bx: bigint, by: bigint, bz: bigint, plane: Plane): Uint8Array {
  const out = new Uint8Array(34)
  out[0] = n
  out[1] = j
  out.set(fastCoordBytes(bx, by, bz, plane), 2)
  return out
}

/** The traveller digest of a home cell for a current (§3.8), from its id bytes. */
export function travellerDigest(idBytes: Uint8Array): Uint8Array {
  const msg = new Uint8Array(TRAVELLER_DOMAIN.length + 34)
  msg.set(TRAVELLER_DOMAIN, 0)
  msg.set(idBytes, TRAVELLER_DOMAIN.length)
  return sha256(msg)
}

/** The traveller of current n.j whose home is the cell at base (bx, by, bz) in `plane`, or null for none. Throws on what is not a home cell or a current. */
export function travellerOf(n: number, j: number, bx: bigint, by: bigint, bz: bigint, plane: Plane, k: KReader = kAt): Traveller | null {
  if (!isCurrent(n, j)) throw new RangeError(`${n}.${j} is not a current`)
  const mask = (1n << BigInt(HOME_BITS)) - 1n
  if (((bx | by | bz) & mask) !== 0n || bx < 0n || by < 0n || bz < 0n) throw new RangeError('a home cell base must be a non-negative multiple of 128 on each axis')
  const idBytes = homeBytes(n, j, bx, by, bz, plane)
  const d = travellerDigest(idBytes)
  const roll = rollOf(d)
  if (roll >= T_MAX_THRESHOLD) return null
  const half = 1n << BigInt(HOME_BITS - 1)
  const habitatK = k(bx + half, by + half, bz + half, plane)
  const hard = hardnessOf(habitatK)
  const threshold = travellerThreshold(hard)
  if (roll >= threshold) return null
  const u24 = (i: number): number => ((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]) >>> 1
  return {
    kind: 'traveller',
    id: `${bytesToHex(idBytes.subarray(2))}:${n}.${j}`,
    n, lane: j, bx, by, bz, plane, idBytes, digest: d, roll, threshold, habitatK, hardness: hard,
    ...lookOf(d, habitatK, hard, n),
    home: [u24(8), u24(11), u24(14)],
  }
}
