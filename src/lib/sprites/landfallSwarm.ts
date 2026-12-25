/**
 * landfallSwarm.ts - the landfall swarm (DECK-0011 §3.10, draft): one swarm in all of cyberspace, gathered at the
 * newest landfall.
 *
 * Every Bitcoin block is a landfall or a port: its merkle root's plane bit says (DECK-0001 v3 §1; seeds/headerBook.ts
 * landfall). A landfall's place is landfallCoord(its hash), on Earth's surface in dataspace. The swarm is at the newest
 * landfall at or below the sprites' clock: the block a resident's glide heads to (engine.ts), so it moves with the same
 * clock every other sprite keeps, six hours behind the chain. When the next block that comes in is a landfall, the swarm
 * leaves the old one and gathers at the new; a port leaves it where it is.
 *
 * Its id is `<landfall coord hex>:L<height>`: its genome hashes from that alone, so an id read back names the same
 * swarm whether or not the page holds that block's header. Nothing is rolled: there is always exactly one.
 *
 * No position math: it sits on its landfall's gibson. How it moves within its body is look (scene/sprites).
 */

import { sha256 } from '@noble/hashes/sha2.js'
import type { Plane } from 'cyberspace-core'
import { xyzOfHex } from '../coordFast'
import { landfallCoord } from '../hyperspace/landfall'
import { hardness as hardnessOf, kAt } from '../terrain/generate'
import { SWARM_CLASS, SWARM_DOMAIN, SWARM_LOOK_BACK, SWARM_SIGHT } from './constants'
import { kindOf } from './kinds'
import { lookOf, sideOf, type KReader, type SpriteBase } from './resident'
import type { Position } from '../space'

export interface Swarm extends SpriteBase {
  kind: 'swarm'
  /** The landfall's block height. */
  height: number
}

/** The landfall's plane: dataspace (DECK-0001 §1). */
const LANDFALL_PLANE: Plane = 0
const ID = /^([0-9a-f]{64}):L(0|[1-9][0-9]{0,9})$/

/** The 256-bit coordinate as 32 bytes, big-endian. */
function coordBytes(coord: bigint): Uint8Array {
  const out = new Uint8Array(32)
  let v = coord
  for (let i = 31; i >= 0; i--) { out[i] = Number(v & 0xffn); v >>= 8n }
  return out
}

/** coord_bytes(landfall) || u32(height): 36 bytes, so never a resident's (33), a traveller's (34) or a visitor's (38). */
export function swarmBytes(coord: bigint, height: number): Uint8Array {
  const out = new Uint8Array(36)
  out.set(coordBytes(coord), 0)
  new DataView(out.buffer).setUint32(32, height >>> 0, false)
  return out
}

/** SHA256(SWARM_DOMAIN || swarmBytes): the swarm's genome. */
export function swarmDigest(idBytes: Uint8Array): Uint8Array {
  const pre = new Uint8Array(SWARM_DOMAIN.length + idBytes.length)
  pre.set(SWARM_DOMAIN, 0)
  pre.set(idBytes, SWARM_DOMAIN.length)
  return sha256(pre)
}

export const swarmId = (coord: bigint, height: number): string => `${coord.toString(16).padStart(64, '0')}:L${height}`

/** Whether a text is a swarm's id. */
export const isSwarmId = (id: string): boolean => ID.test(id)

/**
 * The swarm of the landfall at `coord`, block `height`. The coordinate must be in dataspace (its plane bit 0); a
 * landfall's always is. Null for one that is not.
 */
export function swarmOf(coord: bigint, height: number, k: KReader = kAt): Swarm | null {
  if (!Number.isInteger(height) || height < 0 || height >= 2 ** 32 || coord < 0n || coord >= 1n << 256n) return null
  const hex = coord.toString(16).padStart(64, '0')
  const at = xyzOfHex(hex)
  if (!at || at.plane !== LANDFALL_PLANE) return null
  const { x, y, z, plane } = at
  const idBytes = swarmBytes(coord, height)
  const d = swarmDigest(idBytes)
  const habitatK = k(x, y, z, plane)
  const hard = hardnessOf(habitatK)
  const side = sideOf(habitatK, hard)
  return {
    kind: 'swarm',
    id: `${hex}:L${height}`,
    n: SWARM_CLASS, bx: x, by: y, bz: z, plane, idBytes, digest: d, roll: 0, threshold: 2 ** 32, habitatK, hardness: hard,
    ...lookOf(d, habitatK, hard, SWARM_CLASS),
    // Every swarm is a full flock: as many lights as any sprite has.
    lights: 21,
    family: 'swarm',
    kindId: kindOf('swarm', d[24], { hardness: hard, side, n: SWARM_CLASS }).id,
    height,
  }
}

/** The swarm an id names, or null. */
export function swarmOfId(id: string, k: KReader = kAt): Swarm | null {
  const m = ID.exec(id)
  return m ? swarmOf(BigInt(`0x${m[1]}`), Number(m[2]), k) : null
}

/**
 * The newest landfall at or below `k`: its height, the heights whose plane bit this page still needs (asked for, then
 * looked for again), or null when none is in the SWARM_LOOK_BACK blocks below `k` (2^-48 at even odds).
 */
export function newestLandfall(k: number, landfall: (h: number) => boolean | undefined): { height: number } | { missing: number[] } | null {
  const missing: number[] = []
  for (let h = k; h > k - SWARM_LOOK_BACK && h >= 0; h--) {
    const l = landfall(h)
    if (l === undefined) { missing.push(h); continue }
    if (l && missing.length === 0) return { height: h }
    if (l) return { missing }
  }
  return missing.length > 0 ? { missing } : null
}

/**
 * Whether the swarm is at its landfall at sprite clock block `k`: 'before' its block, 'here' while no newer landfall is
 * at or below `k`, 'left' once one is; null while a plane bit between is not known.
 */
export function swarmStateAt(s: Pick<Swarm, 'height'>, k: number, landfall: (h: number) => boolean | undefined): 'before' | 'here' | 'left' | null {
  if (k < s.height) return 'before'
  let unknown = false
  for (let h = s.height + 1; h <= k; h++) {
    const l = landfall(h)
    if (l === true) return 'left'
    if (l === undefined) unknown = true
  }
  return unknown ? null : 'here'
}

/** A block hash's landfall place as 64 hex, kept: a card asks again every second, and the exact place costs a few ms. */
const places = new Map<string, string>()
function realPlace(hash: string): string {
  let v = places.get(hash)
  if (v === undefined) {
    v = landfallCoord(hash).toString(16).padStart(64, '0')
    if (places.size >= 64) places.clear()
    places.set(hash, v)
  }
  return v
}

/**
 * Whether a swarm's id names a real one: its block a landfall, and its place the landfall that block's hash names.
 * Undefined while the block's hash (or whether it is a landfall) is not known here: a reader says nothing yet.
 */
export function swarmIsReal(s: Pick<Swarm, 'height' | 'id'>, hash: (h: number) => string | undefined, landfall?: (h: number) => boolean | undefined): boolean | undefined {
  if (landfall && landfall(s.height) === false) return false
  const h = hash(s.height)
  if (h === undefined) return undefined
  if (realPlace(h) !== s.id.slice(0, 64)) return false
  return landfall ? landfall(s.height) : undefined
}

/** Whether `at` (in `plane`) is within sight of the swarm: SWARM_SIGHT on every axis, in dataspace. */
export function swarmInSight(s: Pick<Swarm, 'bx' | 'by' | 'bz' | 'plane'>, at: Position, plane: Plane): boolean {
  if (plane !== s.plane) return false
  const far = BigInt(SWARM_SIGHT)
  const d = (a: bigint, b: bigint): bigint => (a > b ? a - b : b - a)
  return d(at.x, s.bx) <= far && d(at.y, s.by) <= far && d(at.z, s.bz) <= far
}

/**
 * The landfall coordinates worked out, by block hash: the exact one (DECK-0001 v3 §1.2) is decimal arithmetic, a few
 * milliseconds, and one block's is asked every frame its swarm is near.
 */
export class LandfallPlaces {
  private got = new Map<string, bigint>()

  coord(hash: string): bigint {
    let c = this.got.get(hash)
    if (c === undefined) {
      c = landfallCoord(hash)
      if (this.got.size >= 64) this.got.clear()
      this.got.set(hash, c)
    }
    return c
  }
}

