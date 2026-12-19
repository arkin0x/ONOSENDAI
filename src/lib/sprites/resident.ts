/**
 * resident.ts - DECK-0011 §3 and §4: which aligned regions hold a sprite,
 * and what it is.
 *
 * Every aligned region of height n, 3 to 15, in each plane, rolls once: the
 * resident digest D = SHA256(RESIDENT_DOMAIN || byte(n) || coord_bytes(base))
 * (§3.2). The region holds a sprite when the roll, D[0..3], is under
 * HABITAT[hardness] << (32 - n - ODDS_SHIFT), the hardness being that of terrain K at the
 * region's centre gibson (§3.3, §3.4). Nothing reads time, so a region holds
 * its sprite forever, and the id (class and base) is a bookmark that never
 * goes stale (§4).
 *
 * Terrain K is ONOSENDAI's own (terrain/generate.ts kAt, the spec's §5.2 on
 * the fast coordinate bytes); hardness is |K - 8| (terrain/generate.ts).
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Plane } from 'cyberspace-core'
import { fastCoordBytes } from '../terrain/coords'
import { hardness as hardnessOf, kAt } from '../terrain/generate'
import { CLASS_MAX, CLASS_MIN, HABITAT, LIGHTS, ODDS_SHIFT, RESIDENT_DOMAIN, SEASON, type SpriteFamily, type SpriteSide } from './constants'

/** Terrain K at a gibson: kAt by default, a cached reader where one is at hand. */
export type KReader = (x: bigint, y: bigint, z: bigint, plane: Plane) => number

/** A sprite: the resident of one aligned region (§3), with its genome read out (§3.5). */
export interface Sprite {
  /** Its text id, `<base hex>:<n>` (§4). */
  id: string
  /** Its class n, the height of its home region (§3.1). */
  n: number
  /** Its home region's base, gibsons, a multiple of 2^n on each axis. */
  bx: bigint
  by: bigint
  bz: bigint
  plane: Plane
  /** byte(n) || coord_bytes: the 33 bytes the step digest hashes (§4, §5.3). */
  idBytes: Uint8Array
  /** The resident digest, its genome (§3.2, §3.5). */
  digest: Uint8Array
  roll: number
  /** HABITAT[hardness] << (32 - n - ODDS_SHIFT), which the roll is under. */
  threshold: number
  /** Terrain K at the region's centre (§3.4). */
  habitatK: number
  /** |habitatK - 8|. */
  hardness: number
  side: SpriteSide
  family: SpriteFamily
  /** LIGHTS[D[4] >> 5]: 1 to 21 (look). */
  lights: number
  /** 128 + (D[5] >> 1): how far each block's vector reaches, in 256ths (position). */
  reachQ: number
  /** The hardness it grazes toward, within one of its habitat's (position). */
  pref: number
  /** D[7], how large it is drawn within its class (look). */
  size: number
  /** Home amplitude per axis, D[8..10] (position). */
  amp: readonly [number, number, number]
  /** Home phase per axis, D[11..16] as 16-bit words, mod 2016 (position). */
  phase: readonly [number, number, number]
  /** Home frequencies per axis, from D[17] (position). */
  freq: readonly [number, number, number]
  /** D[18], reserved for reactions (look). */
  shy: number
  /** D[19], a shade within its side (look). */
  hue: number
  /** D[20..23], the start of its lights (look). */
  boidSeed: Uint8Array
  /** D[24], reserved for subdividing families later (look). Today every lineage reads as its family. */
  lineage: number
}

/** byte(n) || coord_bytes(base, plane): 33 bytes (§3.2, §4). */
export function regionBytes(n: number, bx: bigint, by: bigint, bz: bigint, plane: Plane): Uint8Array {
  const out = new Uint8Array(33)
  out[0] = n
  out.set(fastCoordBytes(bx, by, bz, plane), 1)
  return out
}

/** The resident digest of a region (§3.2). The base must be aligned to 2^n; that is the caller's to keep. */
export function residentDigest(n: number, bx: bigint, by: bigint, bz: bigint, plane: Plane): Uint8Array {
  const msg = new Uint8Array(RESIDENT_DOMAIN.length + 33)
  msg.set(RESIDENT_DOMAIN, 0)
  msg.set(regionBytes(n, bx, by, bz, plane), RESIDENT_DOMAIN.length)
  return sha256(msg)
}

/** The roll: D[0..3] as an unsigned 32-bit big-endian integer (§3.3). */
export const rollOf = (d: Uint8Array): number => ((d[0] << 24) >>> 0) + (d[1] << 16) + (d[2] << 8) + d[3]

/** HABITAT[hardness] << (32 - n - ODDS_SHIFT), as an exact number (at most 2^25, at class 3 in a core; base odds 2^-(n + 6)). */
export const thresholdOf = (n: number, hardness: number): number => HABITAT[hardness] * 2 ** (32 - n - ODDS_SHIFT)

/** The largest threshold at class n: a roll at or above it has no resident at any hardness, and no K is computed (§3.3). */
export const maxThreshold = (n: number): number => thresholdOf(n, 8)

export const sideOf = (k: number, hard: number): SpriteSide => (hard >= 5 ? (k < 8 ? 'blue' : 'red') : 'pale')
export const familyOf = (hard: number): SpriteFamily => (hard >= 8 ? 'core' : hard >= 5 ? 'nebula' : 'drifter')

/** Whether n is a class of the ladder. */
export const isClass = (n: number): boolean => Number.isInteger(n) && n >= CLASS_MIN && n <= CLASS_MAX

/**
 * The class-n resident of the region at base (bx, by, bz) in `plane`, or null
 * for none. Throws on a base that is not aligned to 2^n, or a class off the ladder.
 */
export function residentOf(n: number, bx: bigint, by: bigint, bz: bigint, plane: Plane, k: KReader = kAt): Sprite | null {
  if (!isClass(n)) throw new RangeError(`sprite class ${n} is not from ${CLASS_MIN} to ${CLASS_MAX}`)
  const mask = (1n << BigInt(n)) - 1n
  if ((bx & mask) !== 0n || (by & mask) !== 0n || (bz & mask) !== 0n || bx < 0n || by < 0n || bz < 0n) throw new RangeError('a region base must be a non-negative multiple of 2^n on each axis')
  const d = residentDigest(n, bx, by, bz, plane)
  const roll = rollOf(d)
  if (roll >= maxThreshold(n)) return null
  const half = 1n << BigInt(n - 1)
  const habitatK = k(bx + half, by + half, bz + half, plane)
  const hard = hardnessOf(habitatK)
  const threshold = thresholdOf(n, hard)
  if (roll >= threshold) return null
  const idBytes = regionBytes(n, bx, by, bz, plane)
  return {
    id: `${bytesToHex(idBytes.subarray(1))}:${n}`,
    n, bx, by, bz, plane, idBytes, digest: d, roll, threshold, habitatK, hardness: hard,
    side: sideOf(habitatK, hard),
    family: familyOf(hard),
    lights: LIGHTS[d[4] >> 5],
    reachQ: 128 + (d[5] >> 1),
    pref: Math.min(8, Math.max(0, hard + (d[6] % 3) - 1)),
    size: d[7],
    amp: [d[8], d[9], d[10]],
    phase: [((d[11] << 8) | d[12]) % SEASON, ((d[13] << 8) | d[14]) % SEASON, ((d[15] << 8) | d[16]) % SEASON],
    freq: [1, 1 + (d[17] & 1), 1 + ((d[17] >> 1) & 1)],
    shy: d[18],
    hue: d[19],
    boidSeed: d.slice(20, 24),
    lineage: d[24],
  }
}

/** Body radius in gibsons, `2^(n - 3) x (128 + size) / 384` (§6, look). */
export const rhoOf = (s: Pick<Sprite, 'n' | 'size'>): number => (2 ** (s.n - 3) * (128 + s.size)) / 384
