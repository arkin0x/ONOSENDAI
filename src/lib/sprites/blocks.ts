/**
 * blocks.ts - the block data sprites read, from the page's own sources:
 * the seeds' header book and clock (seeds/seedSources.ts, seeds/seedClock.ts).
 *
 * Sprites use the 6-block clock seeds use (DECK-0011 ruling 2): the clock
 * height is NTH's newest verified anchor this page holds (clockAtAnchor), and
 * header times and block hashes are the verified ones in the header book,
 * from the header blobs or NTH's anchors (DECK-0001 §2.5). Missing heights
 * are fetched the way seeds fetch theirs (fetchSeedHeaders). No new network
 * source.
 */

import { clockAtAnchor } from '../seeds/seedClock'
import { fetchLandfalls, fetchSeedHeaders, headerBook, headersReady, refreshTrustedTip, trustedTip } from '../seeds/seedSources'
import type { SpriteBlocks } from './engine'

/** How often the trusted tip is nudged from a frame (refreshTrustedTip keeps its own, longer, pace). */
const TIP_NUDGE_MS = 5_000

export function seedBlocks(now: () => number = Date.now): SpriteBlocks {
  let started = false
  let nudged = -Infinity
  return {
    clock() {
      if (!started) { started = true; void headersReady() }
      const t = now()
      if (t - nudged > TIP_NUDGE_MS) { nudged = t; void refreshTrustedTip() }
      const tip = trustedTip()
      return tip === null ? null : clockAtAnchor(tip)
    },
    time: (h) => headerBook.time(h),
    hash: (h) => headerBook.hash(h),
    version: () => headerBook.version,
    want(heights) { void fetchSeedHeaders(heights) },
    landfall: (h) => headerBook.landfall(h),
    wantLandfalls(heights) { void fetchLandfalls(heights) },
  }
}
