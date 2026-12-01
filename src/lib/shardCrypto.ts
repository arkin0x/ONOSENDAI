/**
 * shardCrypto.ts — hiding a shard at a place.
 *
 * Spec §7: a region's Cantor root is a secret you can only get by doing the
 * work of computing it, and the same work whether you walked there or computed
 * the coordinate directly. So a shard encrypted to a region is chalk on the
 * sidewalk: published in the open, readable only once you have paid the cost of
 * being (or computing) where it is.
 *
 * The derivation is spec §7.2 exactly, via cyberspace-core, so a shard this
 * client hides is one the reference CLI can find and open, and the reverse:
 * `key = sha256(int_to_bytes_be_min(region_n))`, `lookup_id = sha256(key)`.
 * The cipher is the CLI's: AES-256-GCM, a fresh 12-byte nonce prepended to the
 * ciphertext, the whole thing base64, in an `["encrypted","aes-256-gcm",…]`
 * tag. Only the lookup and the key are normative; the cipher is a convention
 * this shares with the CLI so the two interoperate.
 */

import { alignedBase, computeSubtreeCantor, deriveRegionKeys, deriveRegionN, sha256 } from 'cyberspace-core'
import { bytesToHex } from './events'
import type { Position } from './space'
import { bigintBitLimit, cantorTreeBits, pairBits } from './proofCapability'
import { cantorPairWide, toWide, wideToBytesBE } from './wideCantor'

/** The algorithm string in the `encrypted` tag; the CLI rejects any other. */
export const ALGO = 'aes-256-gcm'

/** What actually gets encrypted: the shard, where it sits, and in which plane. */
export interface DeployedPayload {
  shard: import('sno-core/shards').ShardPayload
  at: { x: string; y: string; z: string }
  plane: 0 | 1
}

export interface RegionKey {
  /** region_n itself, when this browser can hold it as one number (regionKeyAt): absent where it was paired in pieces. */
  regionN?: bigint
  key: Uint8Array
  lookupId: string
}

/**
 * Whether region_n at this height fits in one BigInt under `limit` bits: the
 * three axis roots, then the two pairings that join them, each counted with
 * the product it makes before halving (lib/proofCapability.ts cantorTreeBits).
 * Chrome's limit is 2^30 bits; Safari's and Firefox's 2^20, which height 12,
 * the top of every discovery scan, passes.
 */
export function regionFitsNatively(height: number, limit: number = bigintBitLimit()): boolean {
  if (!Number.isFinite(limit)) return true
  const axis = cantorTreeBits(height)
  return pairBits(pairBits(axis, axis), axis) <= limit
}

/**
 * The region key at a coordinate and height (spec §7.2, §7.4). Where
 * region_n is too big for this browser's BigInts (Safari and Firefox at
 * height 12 and 13: regionFitsNatively), the axis roots are computed as
 * always and the two pairings that join them are done in pieces
 * (lib/wideCantor.ts), which gives the same key. Past height 13 an axis root
 * alone is too big there, and this throws, as it always did.
 */
export function regionKeyAt(pos: Position, height: number, maxComputeHeight: number, limit: number = bigintBitLimit()): RegionKey {
  if (regionFitsNatively(height, limit)) {
    const regionN = deriveRegionN(pos.x, pos.y, pos.z, height, maxComputeHeight)
    const { locationDecryptionKey, lookupIdHex } = deriveRegionKeys(regionN)
    return { regionN, key: locationDecryptionKey, lookupId: lookupIdHex }
  }
  if (height < 0) throw new Error('height must be >= 0')
  if (cantorTreeBits(height) > limit) throw new Error(`This browser cannot compute a region key at height ${height} (BigInt limit): use Chrome.`)
  const [rx, ry, rz] = [pos.x, pos.y, pos.z].map((v) => toWide(computeSubtreeCantor(alignedBase(v, height), height, maxComputeHeight)))
  const key = sha256(wideToBytesBE(cantorPairWide(cantorPairWide(rx, ry), rz)))
  return { key, lookupId: bytesToHex(sha256(key)) }
}

function b64encode(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}

function b64decode(s: string): Uint8Array {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

const subtle = (): SubtleCrypto => {
  const c = (globalThis as unknown as { crypto?: Crypto }).crypto
  if (!c?.subtle) throw new Error('WebCrypto unavailable')
  return c.subtle
}

/** Encrypt with a region key; returns the base64 `nonce||ciphertext||tag`. */
export async function encryptForRegion(key: Uint8Array, plaintext: string): Promise<string> {
  const cryptoKey = await subtle().importKey('raw', key as BufferSource, 'AES-GCM', false, ['encrypt'])
  const nonce = new Uint8Array(12)
  ;(globalThis.crypto as Crypto).getRandomValues(nonce)
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: nonce }, cryptoKey, new TextEncoder().encode(plaintext)))
  const payload = new Uint8Array(nonce.length + ct.length)
  payload.set(nonce, 0)
  payload.set(ct, nonce.length)
  return b64encode(payload)
}

/** Decrypt what encryptForRegion produced; null on any failure, including the
 * wrong key, which is the common case when a lookup_id happens to collide. */
export async function decryptForRegion(key: Uint8Array, b64: string): Promise<string | null> {
  try {
    const payload = b64decode(b64)
    if (payload.length < 12 + 16) return null
    const nonce = payload.slice(0, 12)
    const ct = payload.slice(12)
    const cryptoKey = await subtle().importKey('raw', key as BufferSource, 'AES-GCM', false, ['decrypt'])
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: nonce }, cryptoKey, ct as BufferSource)
    return new TextDecoder().decode(pt)
  } catch {
    return null
  }
}

/** For a lookup_id tag, lowercase hex. Re-exported so callers need one import. */
export { bytesToHex }
