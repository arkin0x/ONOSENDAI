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
 *
 * A TRAVELLER (§5.7 to §5.9) moves the same way with two differences: T(h) is
 * its home point plus its current's offset O(h) (currents.ts), and its glides
 * are timed by the steady clock, the mean of 13 medians (BeatBook), so a class
 * 15 does not flash by on a quick block. targetAt and positionAt answer both
 * kinds, so whoever asks where a sprite is (a card, WATCH, a trail) never has
 * to know which it is.
 */

import { sha256 } from '@noble/hashes/sha2.js'
import { hexToBytes } from '@noble/hashes/utils.js'
import { hardness, kAt } from '../terrain/generate'
import { BEAT, CANDIDATES, FRAC, LAG, SEASON, STEP_DOMAIN } from './constants'
import { offsetOf } from './currents'
import { ease, fdiv, fineSin } from './fixed'
import type { KReader, Resident, Sprite } from './resident'
import { wallTargetAt } from './wallDweller'

/** A position or target: sprite units from the base of the sprite's home (its region, or its home cell), per axis. */
export type Units = [number, number, number]

/** The region's centre C = 2^(n + 15) and a quarter of its side Q = 2^(n + 14), sprite units (§5.1). */
export const centreOf = (n: number): number => 2 ** (n + FRAC - 1)
export const quarterOf = (n: number): number => 2 ** (n + FRAC - 2)

/** The home at block height h (§5.2), written into `out`. */
export function homeAt(s: Pick<Resident, 'n' | 'amp' | 'phase' | 'freq'>, h: number, out: Units = [0, 0, 0]): Units {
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
export function targetWork(s: Resident, h: number, blockHashHex: string, k: KReader = kAt): TargetWork {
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
 * T(h) alone (§5.3): where block h sends the sprite. For class 3 the region is
 * one cube of 8 with one K, so every candidate scores the same and candidate 0
 * is the target: no K is read. A traveller's is its home point plus its
 * current's offset (§5.7), and reads no ground at all.
 */
export function targetAt(s: Sprite, h: number, blockHashHex: string, k: KReader = kAt): Units {
  // A landfall swarm sits on its landfall's gibson (landfallSwarm.ts): no block moves it.
  if (s.kind === 'swarm') return [0, 0, 0]
  // A wall dweller goes to a point of its patch on its wall's plane (wallDweller.ts).
  if (s.kind === 'wall') return wallTargetAt(s, blockHashHex)
  // A trail follower keeps the wall clock, not the chain's (trailFollower.ts trailPointAt): no block moves it.
  if (s.kind === 'trail') return [0, 0, 0]
  if (s.kind === 'traveller') {
    const O = offsetOf(s.n, s.lane, h, blockHashHex)
    return [s.home[0] + O[0], s.home[1] + O[1], s.home[2] + O[2]]
  }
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

/** What a glide is timed by (§5.4, §5.8): a time by height that never decreases, in ms of sprite time. */
export interface GlideClock {
  /** The time of a height, ms, or undefined when a header it needs is missing (`missing` says which). */
  ms(h: number): number | undefined
  missing: number
  /** The lowest height there can be a time for. */
  readonly lowest: number
}

/** MTP by height, as a reader that asks often keeps them: a settled block's MTP never changes (a reorg past the clock is out of scope, §12). */
export class MtpBook implements GlideClock {
  private cache = new Map<number, number>()
  private scratch = new Array<number>(11)
  /** The lowest height whose MTP was missing on the last call, for asking. */
  missing = -1
  readonly lowest = 10
  /** The travellers' clock over the same headers (§5.8). */
  readonly beats: BeatBook = new BeatBook(this)
  constructor(public time: HeaderTime) {}

  ms(h: number): number | undefined {
    const m = this.get(h)
    return m === undefined ? undefined : 1000 * m
  }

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
  clear(): void { this.cache.clear(); this.beats.clear() }
}

/**
 * The travellers' steady clock (§5.8): beat(h) = fdiv(1000 x (MTP(h) + ... + MTP(h - 12)), 13), integer ms. It reads the
 * headers of blocks h - 22 to h, and like MTP it never decreases with height.
 */
export class BeatBook implements GlideClock {
  private cache = new Map<number, number>()
  missing = -1
  readonly lowest = 10 + BEAT - 1
  constructor(private mtp: MtpBook) {}

  ms(h: number): number | undefined {
    const known = this.cache.get(h)
    if (known !== undefined) return known
    let sum = 0
    for (let i = 0; i < BEAT; i++) {
      const m = this.mtp.get(h - i)
      if (m === undefined) { this.missing = this.mtp.missing; return undefined }
      sum += m
    }
    const b = fdiv(1000 * sum, BEAT)
    if (this.cache.size > 4096) this.cache.clear()
    this.cache.set(h, b)
    return b
  }

  clear(): void { this.cache.clear() }
}

/** The clock a sprite's glides are timed by: a resident's is median time past, a traveller's the steady one. */
export const clockOf = (s: Pick<Sprite, 'kind'>, mtp: MtpBook): GlideClock => (s.kind === 'traveller' ? mtp.beats : mtp)

/**
 * Find the glide at sprite time `sMs` for a reader at clock height `clock`
 * (§5.4), on a resident's clock (an MtpBook) or a traveller's (its `beats`,
 * §5.8). k is the highest height at or below the clock whose time is at or
 * below s, found by galloping down from the clock and bisecting (a glide clock
 * never decreases); k_lo is the lowest height with k's own time.
 * `floor` is the lowest height the search may read (a reader's oldest header).
 */
export function findGlide(sMs: number, clock: number, times: GlideClock, floor = times.lowest): Glide {
  const bottom = Math.max(times.lowest, floor)
  const at = (h: number): number | null | undefined => (h < bottom ? null : times.ms(h))
  const top = at(clock)
  if (top === undefined) return { state: 'missing', height: times.missing }
  if (top === null) return { state: 'before' }
  let k: number
  if (top <= sMs) k = clock
  else {
    // Gallop down: hi is too late, lo the first probe at or below s.
    let hi = clock
    let lo = -1
    for (let step = 1; ; step *= 2) {
      const h = clock - step
      const m = at(h)
      if (m === undefined) return { state: 'missing', height: times.missing }
      if (m === null) {
        if (bottom >= hi) return { state: 'before' }
        const mb = at(bottom)
        if (mb === undefined) return { state: 'missing', height: times.missing }
        if (mb === null || mb > sMs) return { state: 'before' }
        lo = bottom
        break
      }
      if (m <= sMs) { lo = h; break }
      hi = h
    }
    while (hi - lo > 1) {
      const mid = lo + Math.floor((hi - lo) / 2)
      const m = at(mid)
      if (m === undefined) return { state: 'missing', height: times.missing }
      if (m !== null && m <= sMs) lo = mid
      else hi = mid
    }
    k = lo
  }
  const mk = at(k) as number
  let kLo = k
  for (;;) {
    const m = at(kLo - 1)
    if (m === undefined) return { state: 'missing', height: times.missing }
    if (m === null || m !== mk) break
    kLo--
  }
  if (k === clock) return { state: 'hold', k, kLo, m0: mk }
  const m1 = at(k + 1)
  if (m1 === undefined || m1 === null) return { state: 'missing', height: times.missing }
  return { state: 'glide', k, kLo, m0: mk, m1: m1 }
}

/** The glide's fraction f, 0 to 65535, at sprite time s (§5.5). */
export const glideF = (sMs: number, m0: number, m1: number): number => fdiv((sMs - m0) * 65536, m1 - m0)

/** P = A + fdiv((B - A) * e, 65536) on every axis (§5.5), into `out`. (B - A) * e is below 2^47. */
export function glideInto(A: ArrayLike<number>, B: ArrayLike<number>, e: number, out: Units): Units {
  for (let a = 0; a < 3; a++) out[a] = A[a] + Math.floor(((B[a] - A[a]) * e) / 65536)
  return out
}

/** A sprite's centre at a wall time, with the working (§5.6, §5.9). */
export interface Position {
  k: number
  kLo: number
  hold: boolean
  f16: number
  e16: number
  A: Units
  B: Units | null
  P: Units
  /** The glide's ends on the sprite's own clock, sprite time ms; m1 null when resting. */
  m0: number
  m1: number | null
}

/**
 * The centre of a sprite at wall time `tMs` for a reader at clock height
 * `clock`, in one step (§5.6; a traveller's §5.9), or null when a header or block hash it needs
 * is missing, or the time is before every block the reader holds. No sprite
 * rather than a wrong one.
 */
export function positionAt(s: Sprite, tMs: number, clock: number, time: HeaderTime, hash: BlockHash, k: KReader = kAt, mtp: MtpBook = new MtpBook(time), floor = 10): Position | null {
  const sMs = spriteTimeMs(tMs)
  // `floor` is the oldest header window held; a traveller's clock needs twelve medians more.
  const g = s.kind === 'traveller' ? findGlide(sMs, clock, mtp.beats, floor + BEAT - 1) : findGlide(sMs, clock, mtp, floor)
  if (g.state === 'missing' || g.state === 'before') return null
  const ha = hash(g.kLo - 1)
  if (ha === undefined) return null
  const A = targetAt(s, g.kLo - 1, ha, k)
  if (g.state === 'hold') return { k: g.k, kLo: g.kLo, hold: true, f16: 0, e16: 0, A, B: null, P: [A[0], A[1], A[2]], m0: g.m0, m1: null }
  const hb = hash(g.k)
  if (hb === undefined) return null
  const B = targetAt(s, g.k, hb, k)
  const f16 = glideF(sMs, g.m0, g.m1)
  const e16 = ease(f16)
  return { k: g.k, kLo: g.kLo, hold: false, f16, e16, A, B, P: glideInto(A, B, e16, [0, 0, 0]), m0: g.m0, m1: g.m1 }
}
