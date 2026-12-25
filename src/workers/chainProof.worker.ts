/**
 * chainProof.worker.ts - another player's chain proofs off the main thread (lib/chainProofs.ts): one slice of hops and
 * sidesteps checked at Level 1, in order, until one fails or the slice's time is up. Kept for the page, one message in
 * and one out per slice. The version 1 exemption list (spec 5.13) is loaded here, only when a hop fails without it.
 */

import { checkSlice } from '../lib/chainProofs'
import type { HeadClaim } from '../lib/headCheck'
import { loadV1HopList } from '../lib/v1HopList'

self.onmessage = async (event: MessageEvent<{ id: number; items: Array<{ id: string; claim: HeadClaim }>; budgetMs: number }>) => {
  const { id, items, budgetMs } = event.data
  const verdicts = await checkSlice(items, budgetMs, loadV1HopList).catch(() => [])
  self.postMessage({ id, verdicts })
}
