/**
 * resident.ts - DECK-0011 §3 and §4: which aligned regions hold a resident,
 * and what it is. (The other population, travellers, is traveller.ts.)
 *
 * Every aligned region of height n, 3 or 4, in each plane, rolls once: the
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
import { kindFamilyOf, kindOf } from './kinds'
import type { Traveller } from './traveller'
import type { Swarm } from './landfallSwarm'
import type { WallDweller } from './wallDweller'
import type { TrailFollower } from './trailFollower'

/** Terrain K at a gibson: kAt by default, a cached reader where one is at hand. */
export type KReader = (x: bigint, y: bigint, z: bigint, plane: Plane) => number

/** What a sprite of either population has: who it is, and its look (§3.5, §3.8). */
export interface SpriteBase {
  /** Its text id (§4): `<base hex>:<n>` for a resident, `<base hex>:<n>.<lane>` for a traveller. */
  id: string
  /** Its class n, the height of its range (§3.1). */
  n: number
  /** The base of its home, gibsons: a resident's region (a multiple of 2^n on each axis), a traveller's home cell (of 128). */
  bx: bigint
  by: bigint
  bz: bigint
  plane: Plane
  /** The id as bytes (§4): 33 for a resident, 34 for a traveller. */
  idBytes: Uint8Array
  /** Its digest, its genome (§3.2, §3.5, §3.8). */
  digest: Uint8Array
  roll: number
  /** The odds its roll is under (§3.3, §3.8). */
  threshold: number
  /** Terrain K at the middle of its home (§3.4). */
  habitatK: number
  /** |habitatK - 8|. */
  hardness: number
  side: SpriteSide
  family: SpriteFamily
  /** LIGHTS[D[4] >> 5]: 1 to 21 (look). */
  lights: number
  /** 128 + (D[5] >> 1). A resident's: how far each block's vector reaches, in 256ths (position). A traveller's: its flock's speed only (look). */
  reachQ: number
  /** D[7], how large it is drawn (look). */
  size: number
  /** D[18], reserved for reactions (look). */
  shy: number
  /** D[19], a shade within its side (look). */
  hue: number
  /** D[20..23], the start of its lights (look). */
  boidSeed: Uint8Array
  /** D[24], the pick of its kind within its family (look; kinds.ts). */
  lineage: number
  /** Its kind's id (kinds.ts kindOf): what the CODEX lists it as and the body it is drawn with. A visitor's is its season's. */
  kindId: string
}

/** A resident: the sprite of one aligned region (§3.2), which it never leaves. */
export interface Resident extends SpriteBase {
  kind: 'resident'
  /** The hardness it grazes toward, within one of its habitat's (position). */
  pref: number
  /** Home amplitude per axis, D[8..10] (position). */
  amp: readonly [number, number, number]
  /** Home phase per axis, D[11..16] as 16-bit words, mod 2016 (position). */
  phase: readonly [number, number, number]
  /** Home frequencies per axis, from D[17] (position). */
  freq: readonly [number, number, number]
}

/** A sprite of either population. */
export type Sprite = Resident | Traveller | Swarm | WallDweller | TrailFollower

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

/** HABITAT[hardness] << (32 - n - ODDS_SHIFT), as an exact number (at most 2^20, at class 3 in a core; base odds 2^-(n + 17)). */
export const thresholdOf = (n: number, hardness: number): number => HABITAT[hardness] * 2 ** (32 - n - ODDS_SHIFT)

/** The largest threshold at class n: a roll at or above it has no resident at any hardness, and no K is computed (§3.3). */
export const maxThreshold = (n: number): number => thresholdOf(n, 8)

export const sideOf = (k: number, hard: number): SpriteSide => (hard >= 5 ? (k < 8 ? 'blue' : 'red') : 'pale')
export const familyOf = (hard: number): SpriteFamily => (hard >= 8 ? 'core' : hard >= 5 ? 'nebula' : 'drifter')

/** Whether n is a resident's class. */
export const isClass = (n: number): boolean => Number.isInteger(n) && n >= CLASS_MIN && n <= CLASS_MAX

/**
 * The class-n resident of the region at base (bx, by, bz) in `plane`, or null
 * for none. Throws on a base that is not aligned to 2^n, or a class that is not a resident's.
 */
export function residentOf(n: number, bx: bigint, by: bigint, bz: bigint, plane: Plane, k: KReader = kAt): Resident | null {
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
    kind: 'resident',
    id: `${bytesToHex(idBytes.subarray(1))}:${n}`,
    n, bx, by, bz, plane, idBytes, digest: d, roll, threshold, habitatK, hardness: hard,
    ...lookOf(d, habitatK, hard, n),
    pref: Math.min(8, Math.max(0, hard + (d[6] % 3) - 1)),
    amp: [d[8], d[9], d[10]],
    phase: [((d[11] << 8) | d[12]) % SEASON, ((d[13] << 8) | d[14]) % SEASON, ((d[15] << 8) | d[16]) % SEASON],
    freq: [1, 1 + (d[17] & 1), 1 + ((d[17] >> 1) & 1)],
  }
}

/** The traits every genome reads the same way, whichever population it is of (§3.5, §3.8). */
export function lookOf(d: Uint8Array, habitatK: number, hard: number, n: number): Pick<SpriteBase, 'side' | 'family' | 'lights' | 'reachQ' | 'size' | 'shy' | 'hue' | 'boidSeed' | 'lineage' | 'kindId'> {
  const side = sideOf(habitatK, hard)
  const family = familyOf(hard)
  return {
    side,
    family,
    lights: LIGHTS[d[4] >> 5],
    reachQ: 128 + (d[5] >> 1),
    size: d[7],
    shy: d[18],
    hue: d[19],
    boidSeed: d.slice(20, 24),
    lineage: d[24],
    kindId: kindOf(kindFamilyOf(family, n), d[24], { hardness: hard, side, n }).id,
  }
}

/**
 * Body radius in gibsons (§6, look): a resident's `2^(n - 3) x (128 + size) / 384`, a third of a gibson to two; a
 * traveller's `(128 + size) / 64`, 2 to 6 whatever its class, since its speed and its tail tell the class; a landfall
 * swarm's `(128 + size) / 16`, 8 to 24, a cloud over its landfall; a wall dweller's a traveller's, half as large again for
 * every height its wall stands above 8, to five times at 16.
 */
export const rhoOf = (s: Pick<Sprite, 'kind' | 'n' | 'size'> & { height?: number }): number =>
  s.kind === 'swarm' ? (128 + s.size) / 16 : s.kind === 'trail' ? (128 + s.size) / 96 : s.kind === 'wall' ? ((128 + s.size) / 64) * (1 + Math.min(8, (s.height ?? 8) - 8) / 2) : s.kind === 'traveller' ? (128 + s.size) / 64 : (2 ** (s.n - 3) * (128 + s.size)) / 384
