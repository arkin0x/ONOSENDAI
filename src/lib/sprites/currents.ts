/**
 * currents.ts - DECK-0011 §5.7: the movement travellers share.
 *
 * A current is a class n (10 to 15) and a lane j (0 to 7), 48 in all, the same
 * in both planes. Each settled block sends it to an offset O(h): a season, one
 * lap of a closed loop every 2,016 blocks, plus a vector from the block's hash.
 * Everyone on the current stands at their own home point plus that offset, and
 * between blocks the offset glides as a resident does, timed by the steady
 * clock (motion.ts BeatBook). So one computation places every traveller of a
 * current, and finding the ones near a place is taking the offset off the place
 * and looking at the few homes there (near.ts homeCells).
 *
 * All integers below 2^53, as everywhere in the DECK (§5.1).
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { hexToBytes } from '@noble/hashes/utils.js'
import { CURRENT_DOMAIN, CURRENTS, FRAC, LANES, SEASON, T_CLASS_MIN } from './constants'
import { fdiv, fineSin } from './fixed'

/** Which of the 48 a current is, 0 to 47: by class, then lane. */
export const currentIndex = (n: number, j: number): number => (n - T_CLASS_MIN) * LANES + j
/** A current's class and lane from its index. */
export const classOfCurrent = (i: number): number => T_CLASS_MIN + Math.floor(i / LANES)
export const laneOfCurrent = (i: number): number => i % LANES

/** A current's season: its digest's bytes 8 to 17, read as a resident's genome is (§5.7, §3.5). */
export interface Season {
  digest: Uint8Array
  amp: readonly [number, number, number]
  phase: readonly [number, number, number]
  freq: readonly [number, number, number]
}

const seasons = new Array<Season | undefined>(CURRENTS)

/** The season of current n.j, kept: C = SHA256(CURRENT_DOMAIN || byte(n) || byte(j)). */
export function seasonOf(n: number, j: number): Season {
  const i = currentIndex(n, j)
  const had = seasons[i]
  if (had) return had
  const msg = new Uint8Array(CURRENT_DOMAIN.length + 2)
  msg.set(CURRENT_DOMAIN, 0)
  msg[CURRENT_DOMAIN.length] = n
  msg[CURRENT_DOMAIN.length + 1] = j
  const c = sha256(msg)
  return (seasons[i] = {
    digest: c,
    amp: [c[8], c[9], c[10]],
    phase: [((c[11] << 8) | c[12]) % SEASON, ((c[13] << 8) | c[14]) % SEASON, ((c[15] << 8) | c[16]) % SEASON],
    freq: [1, 1 + (c[17] & 1), 1 + ((c[17] >> 1) & 1)],
  })
}

/** The step digest of a block for a current: S = SHA256(CURRENT_DOMAIN || byte(n) || byte(j) || block_hash), the hash in its displayed order. */
export function currentStep(n: number, j: number, blockHashHex: string): Uint8Array {
  const msg = new Uint8Array(CURRENT_DOMAIN.length + 34)
  msg.set(CURRENT_DOMAIN, 0)
  msg[CURRENT_DOMAIN.length] = n
  msg[CURRENT_DOMAIN.length + 1] = j
  msg.set(hexToBytes(blockHashHex), CURRENT_DOMAIN.length + 2)
  return sha256(msg)
}

/** O(h): how far block `h` sends everyone on current n.j from home, sprite units per axis, into `out` from `o` (§5.7). */
export function currentOffset(n: number, j: number, h: number, blockHashHex: string, out: { [i: number]: number } = [0, 0, 0], o = 0): void {
  const c = seasonOf(n, j)
  const S = currentStep(n, j, blockHashHex)
  const Q = 2 ** (n + FRAC - 2)
  const hm = ((h % SEASON) + SEASON) % SEASON
  for (let a = 0; a < 3; a++) {
    const q = (hm * c.freq[a] + c.phase[a]) % SEASON
    const A = fdiv(Q * (c.amp[a] + 1), 256)
    out[o + a] = fdiv(A * fineSin(q), 16384) + fdiv((((S[2 * a] << 8) | S[2 * a + 1]) - 32768) * Q, 32768)
  }
}

/** Offsets by block, kept: a settled block's never changes, and everyone on a current shares them. Keyed by the hash too, so a replaced header serves nothing stale. */
const MAX_BLOCKS = 256
const byBlock = new Map<string, Map<number, [number, number, number]>>()

/** O(h) of current n.j, kept by block. Read it, never write it. */
export function offsetOf(n: number, j: number, h: number, blockHashHex: string): readonly [number, number, number] {
  const key = `${h}:${blockHashHex}`
  let block = byBlock.get(key)
  if (!block) {
    // The oldest block goes, never all of them at once.
    if (byBlock.size >= MAX_BLOCKS) byBlock.delete(byBlock.keys().next().value as string)
    byBlock.set(key, (block = new Map()))
  }
  const i = currentIndex(n, j)
  let O = block.get(i)
  if (!O) { O = [0, 0, 0]; currentOffset(n, j, h, blockHashHex, O); block.set(i, O) }
  return O
}

/** Every current's O(h), three numbers each in the order of currentIndex: what a block moves (§5.7), 48 SHA-256 calls. */
export function allOffsets(h: number, blockHashHex: string): Float64Array {
  const out = new Float64Array(CURRENTS * 3)
  for (let i = 0; i < CURRENTS; i++) currentOffset(classOfCurrent(i), laneOfCurrent(i), h, blockHashHex, out, i * 3)
  return out
}
