/**
 * cloudRide.ts - a hyperjump whose ride proof is bought from HOSAKA
 * (onosendai-launch #35, phase P5; arkinox, 2026-10-11).
 *
 * A ride passes hundreds of thousands of blocks, each a seeded Cantor tree
 * (DECK-0001 v3 §5.3): hours on a desktop, days on a phone. HOSAKA computes
 * the same proof on many machines at once in minutes. This module is what
 * sits between HOSAKA's answer and the store that signs: whether the
 * provider sells rides and whether one fits, the quote read and checked, the
 * finished result read and checked, and the choice the panel highlights.
 *
 * Nothing HOSAKA returns is believed. A completed job's root, `mp` and `mn`
 * go through the very Level 1 check (lib/hyperspace/ride.ts
 * verifyRideLevel1) every verifier runs on a published hyperjump: the
 * re-roll price from one attempt, then the 32 sampled leaves recomputed here
 * from the block hashes this client synced itself and carried up their
 * paths. A proof that fails is never signed.
 *
 * Pure apart from the worker hand off, which falls back inline (tests, or a
 * browser that cannot start the worker): a frozen frame is better than an
 * unverified proof.
 */

import type { HosakaJob, HosakaProvider, HosakaRideQuote, CloudRideResult } from './hosaka'
import { lineTerrainK, PAIR_NS_BY_K, rideBlocks, rideSampleHeights, verifyRideLevel1, type RideVerifyResult } from './hyperspace/ride'
import { loadRideKernel, proveRideKernel, RIDE_NO_MEMORY, RIDE_NOT_LOADED, RIDE_WRONG_ANSWER, rideNeedsWide } from './hyperspace/wideRide'
import { bigintBitLimit, rideCapabilityIssue } from './proofCapability'
import type { RouteProfile } from './movePlan'
import type { RideSamplesRequest, VerifyRequest, VerifyResponse } from '../workers/verify.worker'

/** What a provider's `ride` service allows. */
export interface RideService {
  /** The most blocks one ride may pass; null when the provider does not say. */
  maxBlocks: number | null
  /** The newest block HOSAKA can verify headers up to; null when unsaid. */
  maxBlockHeight: number | null
  minMsats: number | null
}

/** The provider's ride service, or null when it does not sell rides. */
export function rideServiceOf(provider: HosakaProvider | null | undefined): RideService | null {
  const s = provider?.services?.find((x) => x?.type === 'ride')
  if (!s) return null
  const positive = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null)
  return { maxBlocks: positive(s.max_blocks), maxBlockHeight: positive(s.max_block_height), minMsats: positive(s.min_msats) }
}

/**
 * Whether HOSAKA can take a ride between these blocks: not a zero-length
 * ride, no more blocks than it sells, and both ends at or under the newest
 * block whose header it can verify (it fetches and checks the headers itself
 * and never takes block hashes from a client).
 */
export function rideFits(service: RideService | null, fromHeight: number, toHeight: number): boolean {
  if (!service || fromHeight === toHeight || fromHeight < 0 || toHeight < 0) return false
  const blocks = rideBlocks(fromHeight, toHeight).length
  if (service.maxBlocks !== null && blocks > service.maxBlocks) return false
  if (service.maxBlockHeight !== null && Math.max(fromHeight, toHeight) > service.maxBlockHeight) return false
  return true
}

/** A quote the panel may show and act on: the price, the wait, for the ride asked about. */
export interface RideOffer {
  fromHeight: number
  toHeight: number
  costMsats: number
  /** Seconds HOSAKA expects; null when it did not say. */
  estSeconds: number | null
  estTime: string | null
}

/**
 * An answer from /api/v1/ride/quote as an offer for the ride asked about, or
 * null: not an object, a quote for another ride, a refusal, over the cap, or
 * no readable price. Only an offer is ever shown as a price.
 */
export function rideOfferOf(raw: unknown, fromHeight: number, toHeight: number): RideOffer | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const q = raw as Partial<HosakaRideQuote>
  if (q.within_cap !== true || q.refusal) return null
  if ((typeof q.from_height === 'number' && q.from_height !== fromHeight) || (typeof q.to_height === 'number' && q.to_height !== toHeight)) return null
  if (!(typeof q.cost_msats === 'number' && Number.isFinite(q.cost_msats) && q.cost_msats >= 0)) return null
  const est = typeof q.est_seconds === 'number' && Number.isFinite(q.est_seconds) && q.est_seconds > 0 ? q.est_seconds : null
  return { fromHeight, toHeight, costMsats: q.cost_msats, estSeconds: est, estTime: typeof q.est_time === 'string' ? q.est_time : null }
}

/**
 * Which of the two ways to ride the panel highlights. Never a payment: the
 * person still taps one. COST never pays for what this device can do, so it
 * is RIDE HERE. TIME and LOOT both take the quicker one (arkinox,
 * 2026-10-11: "faster = better user experience"; a ride holds no region
 * keys, so LOOT has nothing more to buy here than TIME): HOSAKA's wait plus
 * the payment round trip, against this device's own estimate. An unknown
 * local estimate (still calibrating) is a long one, since rides are long.
 * A browser that cannot ride (proofCapability rideCapabilityIssue) gets no
 * highlight at all: it cannot compute a ride, nor check one HOSAKA sells.
 */
export function rideChoice(profile: RouteProfile, localSeconds: number | null, offer: RideOffer | null, paymentSeconds = 30, canRide = true): 'local' | 'hosaka' | null {
  if (!canRide) return null
  if (!offer || profile === 'cost') return 'local'
  if (offer.estSeconds === null) return 'local'
  if (localSeconds === null) return 'hosaka'
  return offer.estSeconds + paymentSeconds < localSeconds ? 'hosaka' : 'local'
}

/** A completed job's result as a ride proof, or the reason it is not one. */
export function rideResultOf(job: HosakaJob): CloudRideResult | string {
  const r = job.result as Partial<CloudRideResult> | null
  if (!r || typeof r !== 'object') return 'the job carries no result'
  if (typeof r.root !== 'string' || typeof r.mp !== 'string' || typeof r.mn !== 'string') return 'the result has no root, mp and mn'
  if (typeof r.previous_event_id !== 'string' || typeof r.from_height !== 'number' || typeof r.to_height !== 'number') return 'the result does not say which ride it proves'
  return r as CloudRideResult
}

/** The ride a job was bought for: what its result must prove. */
export interface RideAsked {
  previousId: string
  fromHeight: number
  toHeight: number
}

/** The block hash for a height, from the line this client synced; may wait for the sync, may throw. */
export type BlockHashFor = (height: number) => string | Promise<string>

export { rideSampleHeights }

let verifyId = 0

export const VERIFIER_STOPPED = 'The ride check stopped on this device. Close other tabs or apps and try again.'
export const VERIFIER_TIMEOUT = 'The ride check took too long on this device. Close other tabs or apps and try again.'
/** Before anything is bought, a kernel that gives a wrong answer: no ride here at all. */
export const RIDE_UNSOUND = 'This device cannot compute a ride correctly: use Chrome, Edge or Brave on a computer or an Android phone.'

/**
 * How long a check in the verify worker may take before it is given up, so a
 * worker the browser stalled never holds a paid ride forever. From WebKit's
 * real engine on our server (scripts/wide-rides-probe.mjs, 2026-12-31): a
 * K = 16 block took 33.2 s with its worker's start, the rest scaled by their
 * pairings and PAIR_NS_BY_K. One second more a block for the rest, then six
 * times that for a slower phone, and a minute on top. A check of 32 typical
 * blocks gets about three minutes; 32 tallest blocks, which never happens, an
 * hour and three quarters. `ks` are the sampled blocks' line terrain, repeats
 * included (each is recomputed).
 */
const K16_MS = 33_200
const CHECK_MARGIN = 6
const CHECK_BASE_MS = 60_000
export function rideCheckTimeoutMs(ks: number[]): number {
  // The re-roll attempt, one height-16 tree, is well inside the base.
  let ms = 0
  for (const k of ks) ms += 1_000 + K16_MS * 2 ** (k - 16) * (PAIR_NS_BY_K[k] / PAIR_NS_BY_K[16])
  return CHECK_BASE_MS + CHECK_MARGIN * ms
}

/** One question to a verify worker of its own, which ends with the answer, or the timeout, and gives its memory back. */
function askVerifier(request: VerifyRequest, timeoutMs: number = CHECK_BASE_MS): Promise<VerifyResponse> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/verify.worker.ts', import.meta.url), { type: 'module' })
    const end = (fn: () => void): void => {
      clearTimeout(timer)
      worker.terminate()
      fn()
    }
    const timer = setTimeout(() => end(() => reject(new Error(VERIFIER_TIMEOUT))), timeoutMs)
    worker.onmessage = (event: MessageEvent<VerifyResponse>) => end(() => {
      if ('error' in event.data) reject(new Error(event.data.error))
      else resolve(event.data)
    })
    worker.onerror = () => end(() => reject(new Error(VERIFIER_STOPPED)))
    // With the cap this page found: the worker builds no probe number of its own.
    worker.postMessage({ ...request, bigintBits: bigintBitLimit() })
  })
}

/**
 * Why a paid HOSAKA proof was not checked, when the reason is this device
 * rather than the line it synced, in words for the person; null otherwise.
 */
export function deviceCheckCause(message: string): string | null {
  switch (message) {
    case RIDE_NO_MEMORY:
    case VERIFIER_STOPPED: return 'this device ran out of free memory. Close other tabs or apps first.'
    case VERIFIER_TIMEOUT: return 'the check took too long on this device. Close other tabs or apps first.'
    case RIDE_WRONG_ANSWER: return 'this device computed part of it wrongly.'
    case RIDE_NOT_LOADED: return 'the ride code did not load. Check your connection first.'
    default: return null
  }
}

/**
 * Why a ride's proof cannot be checked on this device, or null. Asked before
 * any sats are spent on one. Where BigInt does the work the probe has already
 * answered; where WebAssembly does (Safari, iPhone, Firefox) the module is
 * loaded, given a known tree, and given the memory of the tallest block, in
 * the worker the check itself runs in. Not remembered: a phone short of memory
 * or offline a moment ago may be neither now.
 */
export async function rideReadiness(): Promise<string | null> {
  const issue = rideCapabilityIssue()
  if (issue !== null || !rideNeedsWide()) return issue
  try {
    if (typeof Worker === 'undefined') await proveRideKernel()
    else await askVerifier({ id: ++verifyId, kind: 'ride-kernel' })
    return null
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    // Asked before a ride is bought or computed: there is no ride yet to keep.
    return message === RIDE_WRONG_ANSWER ? RIDE_UNSOUND : message
  }
}

/** rideSampleHeights: here, or in the verify worker where the one tree it takes is WebAssembly's. */
async function sampleHeights(ride: RideSamplesRequest['ride']): Promise<number[] | null> {
  if (!rideNeedsWide() || typeof Worker === 'undefined') {
    if (rideNeedsWide()) await loadRideKernel()
    return rideSampleHeights(ride.previousEventIdHex, ride.fromHeight, ride.toHeight, ride.rootHex, ride.mn)
  }
  const answer = await askVerifier({ id: ++verifyId, kind: 'ride-samples', ride })
  if (!('heights' in answer)) throw new Error('the verifier answered for something else')
  return answer.heights
}

/** verifyRideLevel1 over a table of hashes, in the verify worker when there is one. */
function level1(input: { previousEventIdHex: string; fromHeight: number; toHeight: number; rootHex: string; mp: string; mn: string }, hashes: Record<number, string>, heights: number[]): Promise<RideVerifyResult> {
  const inline = (): Promise<RideVerifyResult> => verifyRideLevel1({
    ...input,
    blockHashFor: (h) => {
      const hash = hashes[h]
      if (!hash) throw new Error(`no hash for block ${h}`)
      return hash
    },
  })
  if (typeof Worker === 'undefined') return inline()
  // Never on the page itself: the trees would hold it still, and a check that stopped is asked again with RESUME.
  if (rideNeedsWide()) {
    const timeout = rideCheckTimeoutMs(heights.map((h) => lineTerrainK(hashes[h])))
    return askVerifier({ id: ++verifyId, kind: 'ride', ride: input, hashes }, timeout).then((answer) => {
      if (!('ride' in answer)) throw new Error('the verifier answered for something else')
      return answer.ride
    })
  }
  const request: VerifyRequest = { id: ++verifyId, kind: 'ride', ride: input, hashes, bigintBits: bigintBitLimit() }
  return new Promise<RideVerifyResult>((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('../workers/verify.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      inline().then(resolve, reject)
      return
    }
    worker.onmessage = (event: MessageEvent<VerifyResponse>) => {
      worker.terminate()
      const msg = event.data
      if (msg.id !== request.id) return
      if ('error' in msg) reject(new Error(msg.error))
      else if ('ride' in msg) resolve(msg.ride)
      else reject(new Error('the verifier answered for something else'))
    }
    worker.onerror = () => {
      worker.terminate()
      inline().then(resolve, reject)
    }
    worker.postMessage(request)
  })
}

/**
 * Check a completed ride job before anything is signed. Returns what failed,
 * empty when the proof is good:
 *
 *   - the result is a ride proof at all, for this head and these two blocks
 *     (a proof for another head or other blocks is worthless here, however
 *     valid it is);
 *   - Level 1 (§5.5 steps 3 to 6), exactly as a reader checks a published
 *     hyperjump: the mn nonce meets the price, and every sampled leaf,
 *     recomputed here from this client's own block hashes, lies under the
 *     root along its opening.
 *
 * `blockHashFor` throwing (the line has not synced a sampled block yet)
 * rejects instead of returning a failure: the proof was not judged, so the
 * caller keeps it for RESUME rather than refusing it.
 */
export async function verifyCloudRide(job: HosakaJob, asked: RideAsked, blockHashFor: BlockHashFor): Promise<string[]> {
  return (await checkCloudRide(job, asked, blockHashFor)).failed
}

/** What a check of a finished ride found. */
export interface CloudRideCheck {
  /** What failed, empty when the proof is good. */
  failed: string[]
  /**
   * The block whose opening disagreed with this device's own hash for it, or null.
   * This device's line may be what is wrong, and the proof was paid for, so the
   * record is kept. A check run again reads the same stored copy (line rows are
   * append-only) and fails the same way until that copy is corrected. Whatever
   * else fails does not depend on this device's line: the proof is wrong as it
   * stands.
   */
  disagreesAt: number | null
}

/** verifyCloudRide, saying whether what failed could be this device's own line. */
export async function checkCloudRide(job: HosakaJob, asked: RideAsked, blockHashFor: BlockHashFor): Promise<CloudRideCheck> {
  const proofOnly = (failed: string[]): CloudRideCheck => ({ failed, disagreesAt: null })
  const r = rideResultOf(job)
  if (typeof r === 'string') return proofOnly([r])
  const failed: string[] = []
  if (r.previous_event_id !== asked.previousId) failed.push('the proof is bound to another chain head')
  if (r.from_height !== asked.fromHeight || r.to_height !== asked.toHeight) failed.push(`the proof is for a ride from block ${r.from_height} to block ${r.to_height}`)
  if (failed.length > 0) return proofOnly(failed)
  const heights = await sampleHeights({ previousEventIdHex: asked.previousId, fromHeight: asked.fromHeight, toHeight: asked.toHeight, rootHex: r.root, mn: r.mn }) ?? []
  const hashes: Record<number, string> = {}
  for (const h of heights) {
    const hash = await blockHashFor(h)
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error(`block ${h} has no usable hash on this device yet`)
    hashes[h] = hash
  }
  const result = await level1({ previousEventIdHex: asked.previousId, fromHeight: asked.fromHeight, toHeight: asked.toHeight, rootHex: r.root, mp: r.mp, mn: r.mn }, hashes, heights)
  if (result.ok) return proofOnly([])
  return { failed: [result.reason ?? 'Level 1 verification failed'], disagreesAt: result.openingHeight ?? null }
}
