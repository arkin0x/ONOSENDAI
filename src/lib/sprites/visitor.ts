/**
 * visitor.ts - DECK-0011 §3.9 (draft): seasonal visitors, rare sprites that are here for one difficulty period, 2,016
 * blocks, and then leave.
 *
 * A SEASON is a difficulty period p: the blocks p x 2016 to p x 2016 + 2015. For each season and each of the eight
 * class-10 currents (the slowest), every home cell of 128 gibsons rolls once:
 *
 *   D = SHA256(VISITOR_DOMAIN || byte(j) || u32(p) || coord_bytes(base))
 *
 * It is the home of a visitor of that season on lane j when D[0..3] is under T_HABITAT[hardness] << (32 - V_ODDS_SHIFT),
 * the hardness that of the cell's middle as for a traveller. A visitor rides current 10.j like the travellers on it:
 * its home point from D[8..16], its centre that plus the current's offset (motion.ts targetAt, positionAt read it as a
 * traveller, which it is). It is THERE only while the block its glide is heading to (§5.8's k) is in its season;
 * before, nobody draws it, and after, it has left.
 *
 * The roll reads the season's number, not a block hash, so an id names its visitor with no header at all, as every
 * other sprite id does (§4). The cost is that next season's visitors can be worked out now: that is reading the weather
 * (§12), and where they will be still waits on blocks not yet mined.
 *
 * Every visitor of one season is of one kind, the season's: kinds.ts kindOf over the visitor family, picked by byte 0
 * of SHA256(VISITOR_DOMAIN || u32(p)).
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Plane } from 'cyberspace-core'
import { fastCoordBytes } from '../terrain/coords'
import { hardness as hardnessOf, kAt } from '../terrain/generate'
import { HOME_BITS, LANES, SEASON, T_HABITAT, V_CLASS, V_ODDS_SHIFT, VISITOR_DOMAIN } from './constants'
import { kindOf } from './kinds'
import { lookOf, rollOf, sideOf, type KReader } from './resident'
import type { Traveller } from './traveller'

/** A visitor: a traveller of one season (§3.9). */
export type Visitor = Traveller & { visit: number }

/** The season a block is in: its difficulty period. */
export const seasonAt = (h: number): number => Math.floor(h / SEASON)
/** A season's first and last blocks. */
export const seasonBlocks = (p: number): readonly [number, number] => [p * SEASON, p * SEASON + SEASON - 1]

/** Whether p names a season: a whole number from 0, under 2^32. */
export const isSeason = (p: number): boolean => Number.isInteger(p) && p >= 0 && p < 2 ** 32

/** T_HABITAT[hardness] << (32 - V_ODDS_SHIFT). */
export const visitorThreshold = (hardness: number): number => T_HABITAT[hardness] * 2 ** (32 - V_ODDS_SHIFT)
/** The largest there is: a roll at or above it is nobody's, and no K is computed. */
export const V_MAX_THRESHOLD = visitorThreshold(8)

const u32 = (out: Uint8Array, at: number, v: number): void => {
  out[at] = (v >>> 24) & 255; out[at + 1] = (v >>> 16) & 255; out[at + 2] = (v >>> 8) & 255; out[at + 3] = v & 255
}

/** byte(10) || byte(j) || u32(p) || coord_bytes(base, plane): 38 bytes, never a resident's or a traveller's (§4.4). */
export function visitorBytes(j: number, p: number, bx: bigint, by: bigint, bz: bigint, plane: Plane): Uint8Array {
  const out = new Uint8Array(38)
  out[0] = V_CLASS
  out[1] = j
  u32(out, 2, p)
  out.set(fastCoordBytes(bx, by, bz, plane), 6)
  return out
}

/** The visitor digest: the domain, then the id bytes without their class byte. */
export function visitorDigest(idBytes: Uint8Array): Uint8Array {
  const msg = new Uint8Array(VISITOR_DOMAIN.length + 37)
  msg.set(VISITOR_DOMAIN, 0)
  msg.set(idBytes.subarray(1), VISITOR_DOMAIN.length)
  return sha256(msg)
}

const picks = new Map<number, number>()

/** The pick byte of a season's kind: byte 0 of SHA256(VISITOR_DOMAIN || u32(p)). Kept. */
export function seasonPick(p: number): number {
  let v = picks.get(p)
  if (v === undefined) {
    const msg = new Uint8Array(VISITOR_DOMAIN.length + 4)
    msg.set(VISITOR_DOMAIN, 0)
    u32(msg, VISITOR_DOMAIN.length, p)
    v = sha256(msg)[0]
    if (picks.size > 256) picks.clear()
    picks.set(p, v)
  }
  return v
}

/** The id of season p's visitor on lane j whose home is the cell at `base`: `<base hex>:v<p>.<j>` (§4.4). */
export const visitorId = (j: number, p: number, baseHex: string): string => `${baseHex}:v${p}.${j}`

/** The visitor of season p on lane j whose home is the cell at base (bx, by, bz) in `plane`, or null for none. Throws on what is not a home cell, a lane or a season. */
export function visitorOf(j: number, p: number, bx: bigint, by: bigint, bz: bigint, plane: Plane, k: KReader = kAt): Visitor | null {
  if (!Number.isInteger(j) || j < 0 || j >= LANES) throw new RangeError(`${j} is not a lane`)
  if (!isSeason(p)) throw new RangeError(`${p} is not a season`)
  const mask = (1n << BigInt(HOME_BITS)) - 1n
  if (((bx | by | bz) & mask) !== 0n || bx < 0n || by < 0n || bz < 0n) throw new RangeError('a home cell base must be a non-negative multiple of 128 on each axis')
  const idBytes = visitorBytes(j, p, bx, by, bz, plane)
  const d = visitorDigest(idBytes)
  const roll = rollOf(d)
  if (roll >= V_MAX_THRESHOLD) return null
  const half = 1n << BigInt(HOME_BITS - 1)
  const habitatK = k(bx + half, by + half, bz + half, plane)
  const hard = hardnessOf(habitatK)
  const threshold = visitorThreshold(hard)
  if (roll >= threshold) return null
  const u24 = (i: number): number => ((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]) >>> 1
  const side = sideOf(habitatK, hard)
  return {
    kind: 'traveller',
    id: visitorId(j, p, bytesToHex(idBytes.subarray(6))),
    n: V_CLASS, lane: j, bx, by, bz, plane, idBytes, digest: d, roll, threshold, habitatK, hardness: hard,
    ...lookOf(d, habitatK, hard, V_CLASS),
    family: 'visitor',
    kindId: kindOf('visitor', seasonPick(p), { hardness: hard, side, n: V_CLASS }).id,
    home: [u24(8), u24(11), u24(14)],
    visit: p,
  }
}

/** Whether a sprite is a visitor (§3.9). */
export const isVisitor = (s: { visit?: number }): s is { visit: number } => s.visit !== undefined

/** Whether a visitor is here while its glide heads to block k: k is in its season. Any other sprite always is. */
export const hereAt = (s: { kind: string; visit?: number }, k: number): boolean => s.visit === undefined || seasonAt(k) === s.visit
