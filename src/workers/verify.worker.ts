/**
 * verify.worker.ts - checks a cloud proof off the main thread.
 *
 * Verification is cheap next to the proof itself, but not free: a cloud hop's
 * Level 1 recomputes 16 residues of each root, seconds at h28 and more on a
 * phone (cloudVerify.ts CLOUD_VERIFY_MAX_HEIGHT), and a sidestep rebuilds a
 * temporal root of up to 65,536 pairings. The main thread would freeze
 * through the VERIFYING state it is trying to show, so it runs here.
 * One message in, one message out; the caller terminates the worker.
 *
 * A HOSAKA ride is checked here too (arkinox, 2026-10-11): Level 1
 * recomputes 32 sampled leaves, each a Cantor tree of up to 2^22 pairings,
 * which is seconds of work. The caller looks up the sampled blocks' hashes
 * first and sends them along, since the stop index lives on the main thread.
 *
 * Where BigInt is capped (Safari, iPhone, Firefox) those trees are WebAssembly's
 * (lib/hyperspace/wideRide.ts), so two more questions are answered here: whether
 * this device can check a ride at all, asked before one is paid for, and which
 * blocks a proof samples, which is one tree of its own.
 *
 * And a sidestep this machine computed, after it is signed and before it is
 * kept (lib/sidestepCheck.ts): its temporal root alone is up to 65,536
 * pairings, a few hundred ms here and more on a phone.
 */

import type { SidestepClaim } from 'cyberspace-core'
import { verifyCloud, type CloudMove } from '../lib/cloudVerify'
import { checkSidestepClaim } from '../lib/sidestepLevel1'
import type { HosakaAction } from '../lib/hosaka'
import { rideSampleHeights, verifyRideLevel1, type RideVerifyResult } from '../lib/hyperspace/ride'
import { loadRideKernel, proveRideKernel } from '../lib/hyperspace/wideRide'
import { setKnownBigintCap } from '../lib/proofCapability'

export interface MoveVerifyRequest {
  id: number
  kind?: 'move'
  action: HosakaAction
  result: unknown
  move: CloudMove
}

/** A ride proof's Level 1 check, with the hashes of the blocks it samples. */
export interface RideVerifyRequest {
  id: number
  kind: 'ride'
  ride: { previousEventIdHex: string; fromHeight: number; toHeight: number; rootHex: string; mp: string; mn: string }
  hashes: Record<number, string>
}

/** Prove the WebAssembly kernel here, before a ride that needs it is paid for. */
export interface RideKernelRequest {
  id: number
  kind: 'ride-kernel'
}

/** Which blocks a ride proof samples (rideSampleHeights), so the page can look up their hashes. */
export interface RideSamplesRequest {
  id: number
  kind: 'ride-samples'
  ride: { previousEventIdHex: string; fromHeight: number; toHeight: number; rootHex: string; mn: string }
}

/** A sidestep this client just signed, checked at Level 1 under its own tags (lib/sidestepCheck.ts). */
export interface SidestepVerifyRequest {
  id: number
  kind: 'sidestep'
  claim: SidestepClaim
}

/** A ride's requests carry the page's BigInt cap (bigintBitLimit), so this worker never probes for it. */
export type VerifyRequest = (MoveVerifyRequest | RideVerifyRequest | RideKernelRequest | RideSamplesRequest | SidestepVerifyRequest) & { bigintBits?: number }

export type VerifyResponse =
  | { id: number; failed: string[] }
  | { id: number; ride: RideVerifyResult }
  | { id: number; proven: true }
  | { id: number; heights: number[] | null }
  | { id: number; error: string }

self.onmessage = async (event: MessageEvent<VerifyRequest>) => {
  const req = event.data
  if (typeof req.bigintBits === 'number') setKnownBigintCap(req.bigintBits)
  let response: VerifyResponse
  try {
    if (req.kind === 'ride') {
      const { hashes } = req
      const ride = await verifyRideLevel1({
        ...req.ride,
        blockHashFor: (h) => {
          const hash = hashes[h]
          if (!hash) throw new Error(`no hash for block ${h}`)
          return hash
        },
      })
      response = { id: req.id, ride }
    } else if (req.kind === 'ride-kernel') {
      await proveRideKernel()
      response = { id: req.id, proven: true }
    } else if (req.kind === 'ride-samples') {
      await loadRideKernel()
      const { previousEventIdHex, fromHeight, toHeight, rootHex, mn } = req.ride
      response = { id: req.id, heights: rideSampleHeights(previousEventIdHex, fromHeight, toHeight, rootHex, mn) }
    } else if (req.kind === 'sidestep') {
      response = { id: req.id, failed: checkSidestepClaim(req.claim) }
    } else {
      response = { id: req.id, failed: verifyCloud(req.action, req.result, req.move) }
    }
  } catch (err) {
    response = { id: req.id, error: err instanceof Error ? err.message : String(err) }
  }
  self.postMessage(response)
}
