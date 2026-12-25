/**
 * wallDweller.ts - wall dwellers (DECK-0011 §3.11, draft): sprites that live on the tall walls of cyberspace.
 *
 * Space is cut by walls (the LCA walls): the wall between x and x + 1 on an axis is as tall as the trailing zeros of
 * x + 1, plus one. Every wall of height WALL_MIN_HEIGHT or more stands at a multiple of 2^PATCH_BITS on its axis, and
 * each is cut into square patches 2^PATCH_BITS on a side. Every patch rolls once: SHA256(WALL_DOMAIN || byte(64 + axis)
 * || coord(patch base)), its first four bytes under the threshold. A taller wall holds no more of them per patch, but
 * there are half as many walls at each height up, and a dweller on a taller wall is larger and has more lights.
 *
 * A dweller never leaves its wall: each block moves it to a point of its patch drawn from the block's hash, gliding there
 * on the residents' clock (motion.ts), always on the wall's plane. Its id is `<patch base hex>:W<axis>`.
 */

import { AXIS_MAX } from 'cyberspace-core'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Plane } from 'cyberspace-core'
import { xyzOfHex } from '../coordFast'
import { fastCoordBytes } from '../terrain/coords'
import { hardness as hardnessOf, kAt } from '../terrain/generate'
import { LIGHTS, PATCH_BITS, W_ODDS_SHIFT, WALL_CLASS, WALL_DOMAIN, WALL_MIN_HEIGHT } from './constants'
import { kindOf } from './kinds'
import { lookOf, rollOf, sideOf, type KReader, type SpriteBase } from './resident'
import type { Units } from './motion'
import type { Position } from '../space'

export interface WallDweller extends SpriteBase {
  kind: 'wall'
  /** The axis the wall is square to: 0 x, 1 y, 2 z. */
  axis: number
  /** The wall's height (the LCA wall's): the trailing zeros of its place on its axis, plus one. */
  height: number
}

/** How rare a dweller is: a patch holds one with odds 2^-W_ODDS_SHIFT, on a wall of any height. */
export const W_THRESHOLD = 2 ** (32 - W_ODDS_SHIFT)
const PATCH = 1n << BigInt(PATCH_BITS)
const MASK = PATCH - 1n
const ID = /^([0-9a-f]{64}):W([0-2])$/

/** The height of the wall standing at `x` on its axis (between x - 1 and x): trailing zeros of x, plus one. None at 0. */
export function wallHeight(x: bigint): number {
  if (x <= 0n) return 0
  let n = 0
  let v = x
  while ((v & 1n) === 0n) { v >>= 1n; n++ }
  return n + 1
}

/** byte(64 + axis) || coord_bytes(base, plane): 33 bytes. */
export function wallBytes(axis: number, bx: bigint, by: bigint, bz: bigint, plane: Plane): Uint8Array {
  const out = new Uint8Array(33)
  out[0] = 64 + axis
  out.set(fastCoordBytes(bx, by, bz, plane), 1)
  return out
}

export function wallDigest(idBytes: Uint8Array): Uint8Array {
  const pre = new Uint8Array(WALL_DOMAIN.length + idBytes.length)
  pre.set(WALL_DOMAIN, 0)
  pre.set(idBytes, WALL_DOMAIN.length)
  return sha256(pre)
}

const at3 = (axis: number, b: [bigint, bigint, bigint]): bigint => b[axis]

/**
 * The dweller of the patch at base (bx, by, bz) on the wall square to `axis`, or null when it rolled none. The base's
 * coordinate on `axis` is the wall's place, a multiple of 2^PATCH_BITS (so its height is WALL_MIN_HEIGHT or more); its
 * others are the patch's low corner, multiples of 2^PATCH_BITS too.
 */
export function wallDwellerOf(axis: number, bx: bigint, by: bigint, bz: bigint, plane: Plane, k: KReader = kAt): WallDweller | null {
  if (!(axis === 0 || axis === 1 || axis === 2)) throw new RangeError(`${axis} is not an axis`)
  if (((bx | by | bz) & MASK) !== 0n || bx < 0n || by < 0n || bz < 0n) throw new RangeError('a patch base must be a non-negative multiple of 2^PATCH_BITS on each axis')
  // Past the end of an axis there is no wall and no patch: a base there would alias one on the near side in its id.
  if (bx > AXIS_MAX || by > AXIS_MAX || bz > AXIS_MAX) return null
  const height = wallHeight(at3(axis, [bx, by, bz]))
  if (height < WALL_MIN_HEIGHT) return null
  const idBytes = wallBytes(axis, bx, by, bz, plane)
  const d = wallDigest(idBytes)
  const roll = rollOf(d)
  if (roll >= W_THRESHOLD) return null
  const half = PATCH / 2n
  const mid: [bigint, bigint, bigint] = [bx + half, by + half, bz + half]
  mid[axis] = at3(axis, [bx, by, bz])
  const habitatK = k(mid[0], mid[1], mid[2], plane)
  const hard = hardnessOf(habitatK)
  const side = sideOf(habitatK, hard)
  const look = lookOf(d, habitatK, hard, WALL_CLASS)
  return {
    kind: 'wall',
    id: `${bytesToHex(idBytes.subarray(1))}:W${axis}`,
    n: WALL_CLASS, axis, height, bx, by, bz, plane, idBytes, digest: d, roll, threshold: W_THRESHOLD, habitatK, hardness: hard,
    ...look,
    // A taller wall's dweller has more lights: one more a height, to 21.
    lights: Math.min(21, LIGHTS[d[4] >> 5] + (height - WALL_MIN_HEIGHT)),
    family: 'wall',
    kindId: kindOf('wall', d[24], { hardness: hard, side, n: WALL_CLASS }).id,
  }
}

/** The dweller an id names, or null: not a dweller's id, or a patch that rolled none. */
export function wallDwellerOfId(id: string, k: KReader = kAt): WallDweller | null {
  const m = ID.exec(id)
  if (!m) return null
  const at = xyzOfHex(m[1])
  if (!at) return null
  try { return wallDwellerOf(Number(m[2]), at.x, at.y, at.z, at.plane, k) } catch { return null }
}

export const isWallId = (id: string): boolean => ID.test(id)

/**
 * T(h) for a dweller (§3.11): where block h sends it, sprite units from its patch base. On its axis, 0: the wall's
 * plane. On the other two, a point of its patch from SHA256(WALL_DOMAIN || idBytes || block hash), a 16-bit fraction
 * of the patch on each.
 */
export function wallTargetAt(s: Pick<WallDweller, 'axis' | 'idBytes'>, blockHashHex: string): Units {
  const hash = new Uint8Array(32)
  for (let i = 0; i < 32; i++) hash[i] = parseInt(blockHashHex.slice(2 * i, 2 * i + 2), 16)
  const pre = new Uint8Array(WALL_DOMAIN.length + s.idBytes.length + 32)
  pre.set(WALL_DOMAIN, 0)
  pre.set(s.idBytes, WALL_DOMAIN.length)
  pre.set(hash, WALL_DOMAIN.length + s.idBytes.length)
  const S = sha256(pre)
  const out: Units = [0, 0, 0]
  let j = 0
  for (let a = 0; a < 3; a++) {
    if (a === s.axis) continue
    // A 16-bit fraction of the patch's 2^PATCH_BITS gibsons, in sprite units of 2^-16 gibson: exact integers.
    out[a] = ((S[2 * j] << 8) | S[2 * j + 1]) * 2 ** PATCH_BITS
    j++
  }
  return out
}

/**
 * The patches of every wall of height WALL_MIN_HEIGHT or more within `reach` gibsons of `at` on every axis, as
 * [axis, bx, by, bz]: each wall's place in reach on its axis, and each patch of it that comes within reach.
 */
export function wallPatchesNear(at: Position, reach: number): Array<[number, bigint, bigint, bigint]> {
  const r = BigInt(Math.max(0, Math.ceil(reach)))
  const c: [bigint, bigint, bigint] = [at.x, at.y, at.z]
  const lo = (v: bigint): bigint => { const x = v - r; return x <= 0n ? 0n : x & ~MASK }
  const out: Array<[number, bigint, bigint, bigint]> = []
  for (let axis = 0; axis < 3; axis++) {
    const [u, v] = [0, 1, 2].filter((a) => a !== axis)
    // The walls in reach on this axis: every multiple of the patch from c - r (at least 1) to c + r.
    const from = c[axis] - r < 1n ? 1n : c[axis] - r
    // Never past the end of an axis (AXIS_MAX): no wall stands there.
    const hi = (v: bigint): bigint => (v + r > AXIS_MAX ? AXIS_MAX : v + r)
    for (let w = (from + MASK) & ~MASK; w <= hi(c[axis]); w += PATCH) {
      for (let pu = lo(c[u]); pu <= hi(c[u]); pu += PATCH) {
        for (let pv = lo(c[v]); pv <= hi(c[v]); pv += PATCH) {
          const b: [bigint, bigint, bigint] = [0n, 0n, 0n]
          b[axis] = w; b[u] = pu; b[v] = pv
          out.push([axis, b[0], b[1], b[2]])
        }
      }
    }
  }
  return out
}

/** Every dweller within `reach` gibsons of `at` (wallPatchesNear), in `plane`. */
export function wallDwellersNear(at: Position, plane: Plane, reach: number, k: KReader = kAt): WallDweller[] {
  const out: WallDweller[] = []
  for (const [axis, bx, by, bz] of wallPatchesNear(at, reach)) {
    const s = wallDwellerOf(axis, bx, by, bz, plane, k)
    if (s) out.push(s)
  }
  return out
}

/**
 * A dweller's wall as the game names it elsewhere (its card; owner, 2026-12-25: "why don't you just list the hX's size
 * of the wall?"): the hX of the hX boxes it is a face of, the number the first-person hX wall shows on it
 * (lib/hxWall.ts lineHeight): how many times 2 divides its place on its axis, one less than `height` (its LCA height).
 */
export function wallHx(height: number): number {
  return height - 1
}
