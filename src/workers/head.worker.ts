/**
 * head.worker.ts - the head check's proofs off the main thread (lib/headCheck.ts): another player's newest hop or
 * sidestep, checked at Level 1 under its own tags. Kept for the page, one message in and one out per check, in order.
 * The version 1 exemption list (spec 5.13) is loaded here, only when a hop fails without it.
 */

import { checkHeadClaim, type HeadClaim } from '../lib/headCheck'
import { loadV1HopList } from '../lib/v1HopList'

self.onmessage = async (event: MessageEvent<{ id: number; claim: HeadClaim }>) => {
  const { id, claim } = event.data
  const verdict = await checkHeadClaim(claim, loadV1HopList).catch(() => 'unknown' as const)
  self.postMessage({ id, verdict })
}
