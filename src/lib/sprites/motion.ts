/**
 * motion.ts - DECK-0011 §5: where a sprite is, in one step.
 *
 * Positions are integers in sprite units, 2^-16 of a gibson, from the home
 * region's base (§5.1). Every value is an integer below 2^53, so plain
 * numbers are exact; nothing here is floating point except where a power of
 * two divides exactly.
 *
 *   home(h)   the home's Lissajous loop, one lap per 2,016 blocks (§5.2);
 *   T(h)      block h's target: home plus the best of three vectors from
 *             the step digest, grazing toward the preferred hardness (§5.3);
 *   the glide from T(k_lo - 1) to T(k), timed by median time past in sprite
 *             time, six hours behind the wall clock (§5.4, §5.5).
 *
 * Nothing depends on an earlier target, so nothing is folded or replayed:
 * position at any time reads two block hashes and about a dozen headers.
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { hexToBytes } from '@noble/hashes/utils.js'
import { hardness, kAt } from '../terrain/generate'
import { CANDIDATES, FRAC, LAG, SEASON, STEP_DOMAIN } from './constants'
import { ease, fdiv, fineSin } from './fixed'
import type { KReader, Sprite } from './resident'

/** A position or target: sprite units from the home region's base, per axis. */
export type Units = [number, number, number]

/** The region's centre C = 2^(n + 15) and a quarter of its side Q = 2^(n + 14), sprite units (§5.1). */
export const centreOf = (n: number): number => 2 ** (n + FRAC - 1)
export const quarterOf = (n: number): number => 2 ** (n + FRAC - 2)

/** The home at block height h (§5.2), written into `out`. */
export function homeAt(s: Pick<Sprite, 'n' | 'amp' | 'phase' | 'freq'>, h: number, out: Units = [0, 0, 0]): Units {
  const C = centreOf(s.n)
  const Q = quarterOf(s.n)
  const hm = ((h % SEASON) + SEASON) % SEASON
  for (let a = 0; a < 3; a++) {
    const q = (hm * s.freq[a] + s.phase[a]) % SEASON
    const A = fdiv(Q * (s.amp[a] + 1), 256)
    out[a] = C + fdiv(A * fineSin(q), 16384)
  }
  return out
}

/** The step digest S = SHA256(STEP_DOMAIN || id_bytes || block_hash), the hash in its displayed order (§5.3). */
export function stepDigest(s: Pick<Sprite, 'idBytes'>, blockHashHex: string): Uint8Array {
  const msg = new Uint8Array(STEP_DOMAIN.length + 33 + 32)
  msg.set(STEP_DOMAIN, 0)
  msg.set(s.idBytes, STEP_DOMAIN.length)
  msg.set(hexToBytes(blockHashHex), STEP_DOMAIN.length + 33)
  return sha256(msg)
}

/** One candidate of a block's target: its vector, where it lands, the K there and its score. */
export interface Candidate { v: Units; t: Units; K: number; score: number }

/** T(h) with the working the vectors show: the home, the step digest, the three candidates and which was chosen. */
export interface TargetWork { T: Units; chosen: number; candidates: Candidate[]; step: Uint8Array; home: Units }

/**
 * T(h), block h's target, with its working (§5.3). The sprite draws three
 * vectors from the step digest; each lands in a gibson whose K scores
 * | |K - 8| - pref |; the lowest score wins, the lowest index among equal
 * ones. Every candidate is inside the region by construction: never clamped.
 */
export function targetWork(s: Sprite, h: number, blockHashHex: string, k: KReader = kAt): TargetWork {
  const S = stepDigest(s, blockHashHex)
  const home = homeAt(s, h)
  const Q = quarterOf(s.n)
  const candidates: Candidate[] = []
  let chosen = 0
  for (let i = 0; i < CANDIDATES; i++) {
    const v: Units = [0, 0, 0]
    const t: Units = [0, 0, 0]
    for (let a = 0; a < 3; a++) {
      const u = (S[6 * i + 2 * a] << 8) | S[6 * i + 2 * a + 1]
      // (u - 32768) * Q * reach_q is below 2^52; the divisor is 2^23.
      v[a] = fdiv((u - 32768) * Q * s.reachQ, 8388608)
      t[a] = home[a] + v[a]
    }
    const K = k(s.bx + BigInt(Math.floor(t[0] / 65536)), s.by + BigInt(Math.floor(t[1] / 65536)), s.bz + BigInt(Math.floor(t[2] / 65536)), s.plane)
    const score = Math.abs(hardness(K) - s.pref)
    candidates.push({ v, t, K, score })
    if (score < candidates[chosen].score) chosen = i
  }
  return { T: candidates[chosen].t, chosen, candidates, step: S, home }
}

/**
 * T(h) alone (§5.3). For class 3 the region is one cube of 8 with one K, so
 * every candidate scores the same and candidate 0 is the target: no K is read.
 */
export function targetAt(s: Sprite, h: number, blockHashHex: string, k: KReader = kAt): Units {
  if (s.n === 3) {
    const S = stepDigest(s, blockHashHex)
    const home = homeAt(s, h)
    const Q = quarterOf(s.n)
    for (let a = 0; a < 3; a++) home[a] += fdiv((((S[2 * a] << 8) | S[2 * a + 1]) - 32768) * Q * s.reachQ, 8388608)
    return home
  }
  return targetWork(s, h, blockHashHex, k).T
}

// ---- time ----------------------------------------------------------------------------

/** A block's header time by height, Unix seconds; undefined when this reader lacks it. */
export type HeaderTime = (height: number) => number | undefined
/** A block's hash by height, 64 hex in displayed order; undefined when this reader lacks it. */
export type BlockHash = (height: number) => string | undefined

/** Sprite time, ms: the wall clock less LAG (§5.4). */
export const spriteTimeMs = (wallMs: number): number => wallMs - 1000 * LAG

/**
 * Median time past of block h, the median of the header times of h - 10 to h
 * (BIP-113), or undefined when one of them is missing. `scratch` (11 slots)
 * keeps a caller that asks often from allocating.
 */
export function mtpOf(h: number, time: HeaderTime, scratch: number[] = new Array<number>(11)): number | undefined {
  if (h < 10) return undefined
  for (let i = 0; i < 11; i++) {
    const t = time(h - 10 + i)
    if (t === undefined) return undefined
    // Insertion sort: 11 numbers, no allocation.
    let j = i
    while (j > 0 && scratch[j - 1] > t) { scratch[j] = scratch[j - 1]; j-- }
    scratch[j] = t
  }
  return scratch[5]
}

/**
 * The glide in progress at sprite time s (§5.4), or why there is none:
 *
 * - `glide`: from T(kLo - 1) to T(k), over sprite time m0 to m1 (ms);
 * - `hold`: k is the clock height itself, so MTP(k + 1) cannot be read: the
 *   sprite rests at T(kLo - 1) until the clock rises;
 * - `missing`: a header this needs is not here (draw no sprite, ask for it);
 * - `before`: no block at or below the clock has MTP at or below s.
 */
export type Glide =
  | { state: 'glide'; k: number; kLo: number; m0: number; m1: number }
  | { state: 'hold'; k: number; kLo: number; m0: number }
  | { state: 'missing'; height: number }
  | { state: 'before' }

/** MTP by height, as a reader that asks often keeps them: a settled block's MTP never changes (a reorg past the clock is out of scope, §12). */
export class MtpBook {
  private cache = new Map<number, number>()
  private scratch = new Array<number>(11)
  /** The lowest height whose MTP was missing on the last call, for asking. */
  missing = -1
  constructor(public time: HeaderTime) {}

  get(h: number): number | undefined {
    const known = this.cache.get(h)
    if (known !== undefined) return known
    const m = mtpOf(h, this.time, this.scratch)
    if (m === undefined) {
      // The first header of its window that is missing, for asking.
      for (let i = h - 10; i <= h; i++) if (this.time(i) === undefined) { this.missing = i; break }
      return undefined
    }
    if (this.cache.size > 4096) this.cache.clear()
    this.cache.set(h, m)
    return m
  }

  /** Forget everything: headers changed under the cache (a replaced header for a height). */
  clear(): void { this.cache.clear() }
}

/**
 * Find the glide at sprite time `sMs` for a reader at clock height `clock`
 * (§5.4). k is the highest height at or below the clock with
 * 1000 x MTP(k) <= s, found by galloping down from the clock and bisecting
 * (MTP never decreases); k_lo is the lowest height with MTP(k_lo) = MTP(k).
 * `floor` is the lowest height the search may read (a reader's oldest header).
 */
export function findGlide(sMs: number, clock: number, mtp: MtpBook, floor = 10): Glide {
  const at = (h: number): number | null | undefined => (h < Math.max(10, floor) ? null : mtp.get(h))
  const top = at(clock)
  if (top === undefined) return { state: 'missing', height: mtp.missing }
  if (top === null) return { state: 'before' }
  let k: number
  if (1000 * top <= sMs) k = clock
  else {
    // Gallop down: hi is too late, lo the first probe at or below s.
    let hi = clock
    let lo = -1
    for (let step = 1; ; step *= 2) {
      const h = clock - step
      const m = at(h)
      if (m === undefined) return { state: 'missing', height: mtp.missing }
      if (m === null) {
        const bottom = Math.max(10, floor)
        if (bottom >= hi) return { state: 'before' }
        const mb = at(bottom)
        if (mb === undefined) return { state: 'missing', height: mtp.missing }
        if (mb === null || 1000 * mb > sMs) return { state: 'before' }
        lo = bottom
        break
      }
      if (1000 * m <= sMs) { lo = h; break }
      hi = h
    }
    while (hi - lo > 1) {
      const mid = lo + Math.floor((hi - lo) / 2)
      const m = at(mid)
      if (m === undefined) return { state: 'missing', height: mtp.missing }
      if (m !== null && 1000 * m <= sMs) lo = mid
      else hi = mid
    }
    k = lo
  }
  const mk = at(k) as number
  let kLo = k
  for (;;) {
    const m = at(kLo - 1)
    if (m === undefined) return { state: 'missing', height: mtp.missing }
    if (m === null || m !== mk) break
    kLo--
  }
  if (k === clock) return { state: 'hold', k, kLo, m0: 1000 * mk }
  const m1 = at(k + 1)
  if (m1 === undefined || m1 === null) return { state: 'missing', height: mtp.missing }
  return { state: 'glide', k, kLo, m0: 1000 * mk, m1: 1000 * m1 }
}

/** The glide's fraction f, 0 to 65535, at sprite time s (§5.5). */
export const glideF = (sMs: number, m0: number, m1: number): number => fdiv((sMs - m0) * 65536, m1 - m0)

/** P = A + fdiv((B - A) * e, 65536) on every axis (§5.5), into `out`. (B - A) * e is below 2^47. */
export function glideInto(A: ArrayLike<number>, B: ArrayLike<number>, e: number, out: Units): Units {
  for (let a = 0; a < 3; a++) out[a] = A[a] + Math.floor(((B[a] - A[a]) * e) / 65536)
  return out
}

/** A sprite's centre at a wall time, with the working (§5.6). */
export interface Position {
  k: number
  kLo: number
  hold: boolean
  f16: number
  e16: number
  A: Units
  B: Units | null
  P: Units
  mtpK: number
  mtpK1: number | null
}

/**
 * The centre of a sprite at wall time `tMs` for a reader at clock height
 * `clock`, in one step (§5.6), or null when a header or block hash it needs
 * is missing, or the time is before every block the reader holds. No sprite
 * rather than a wrong one.
 */
export function positionAt(s: Sprite, tMs: number, clock: number, time: HeaderTime, hash: BlockHash, k: KReader = kAt, mtp: MtpBook = new MtpBook(time), floor = 10): Position | null {
  const sMs = spriteTimeMs(tMs)
  const g = findGlide(sMs, clock, mtp, floor)
  if (g.state === 'missing' || g.state === 'before') return null
  const ha = hash(g.kLo - 1)
  if (ha === undefined) return null
  const A = targetAt(s, g.kLo - 1, ha, k)
  if (g.state === 'hold') return { k: g.k, kLo: g.kLo, hold: true, f16: 0, e16: 0, A, B: null, P: [A[0], A[1], A[2]], mtpK: g.m0 / 1000, mtpK1: null }
  const hb = hash(g.k)
  if (hb === undefined) return null
  const B = targetAt(s, g.k, hb, k)
  const f16 = glideF(sMs, g.m0, g.m1)
  const e16 = ease(f16)
  return { k: g.k, kLo: g.kLo, hold: false, f16, e16, A, B, P: glideInto(A, B, e16, [0, 0, 0]), mtpK: g.m0 / 1000, mtpK1: g.m1 / 1000 }
}
