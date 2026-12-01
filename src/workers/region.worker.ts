/**
 * region.worker.ts — the cost of looking, off the main thread.
 *
 * Deriving a region key at height h is O(2^h) Cantor pairings per axis (spec
 * §7.4), which is exactly the work the protocol says looking must cost. That
 * work must not be on the frame's critical path, so it runs here: given a
 * coordinate and a set of heights, it computes the lookup_id and key for each
 * and posts them back. The main thread then asks the relay for those lookup
 * ids and decrypts what comes back.
 */

import { regionKeyAt } from '../lib/shardCrypto'
import { bytesToHex } from '../lib/events'

export interface RegionRequest {
  id: number
  x: string
  y: string
  z: string
  heights: number[]
  maxComputeHeight: number
}

export interface RegionKeyOut {
  height: number
  lookupId: string
  keyHex: string
}

/**
 * `skip`: one height could not be computed (this browser's BigInt limit, a
 * height past maxComputeHeight); the others still come, then `done`. `error`:
 * the request itself could not be read, and nothing more comes for it.
 */
export type RegionResponse =
  | { type: 'key'; id: number; key: RegionKeyOut }
  | { type: 'skip'; id: number; height: number; message: string }
  | { type: 'done'; id: number }
  | { type: 'error'; id: number; message: string }

const words = (err: unknown): string => err instanceof Error ? err.message : String(err)

/**
 * Answer one request: a `key` for every height, lowest first, so the near,
 * cheap radii resolve while the wider, dearer ones grind; a `skip` for a
 * height that fails, never ending the rest (on Safari and Firefox height 12
 * once threw and took the whole scan with it, the tutorial's chest included);
 * then `done`.
 */
export function answer(req: RegionRequest, post: (msg: RegionResponse) => void, keyAt: typeof regionKeyAt = regionKeyAt): void {
  const { id, x, y, z, heights, maxComputeHeight } = req
  let pos: { x: bigint; y: bigint; z: bigint }
  try {
    pos = { x: BigInt(x), y: BigInt(y), z: BigInt(z) }
  } catch (err) {
    post({ type: 'error', id, message: words(err) })
    return
  }
  for (const h of [...heights].sort((a, b) => a - b)) {
    let msg: RegionResponse
    try {
      const rk = keyAt(pos, h, maxComputeHeight)
      msg = { type: 'key', id, key: { height: h, lookupId: rk.lookupId, keyHex: bytesToHex(rk.key) } }
    } catch (err) {
      msg = { type: 'skip', id, height: h, message: words(err) }
    }
    post(msg)
  }
  post({ type: 'done', id })
}

self.onmessage = (event: MessageEvent<RegionRequest>) => answer(event.data, (msg) => self.postMessage(msg))
