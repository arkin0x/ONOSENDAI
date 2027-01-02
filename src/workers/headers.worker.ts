/**
 * headers.worker.ts - downloads, verifies and derives the header blobs.
 *
 * Roughly two million sha256 evaluations for the full chain plus a landfall
 * derivation for every plane-0 block: seconds of work that must never touch
 * the main thread. The worker walks the manifest's blobs in order, carrying
 * the chain state (prev hash + bits window) across blob boundaries, and posts
 * each verified blob back as flat columns with transferred buffers, so the
 * handoff is a pointer move rather than a million-object structured clone.
 *
 * Raw blob bytes are kept in the Cache API keyed by URL while the page has no
 * stored snapshot of the built index (lib/hyperspace/lineStore.ts): a reload then
 * skips the network but still re-verifies, which is cheap here and means the
 * cache is never trusted, only reused. Once a snapshot was adopted the cache is
 * only read (`cache: 'read'`), and on a preview host not touched (`'off'`). Every browser-only
 * API is feature checked so importing this module under node (tests, SSR
 * tooling) is safe.
 */

import { sha256Hex } from 'cyberspace-core'
import { EMBEDDED_CHECKPOINTS } from '../lib/hyperspace/checkpoints'
import {
  checkpointState,
  genesisState,
  verifyAndDerive,
  type BlobColumns,
  type ChainState,
} from '../lib/hyperspace/headers'
import { shouldSkipBlob, type HeadersManifest } from '../lib/hyperspace/headerSync'
import { fetchBytes, type DownloadLimits } from '../lib/hyperspace/download'
import { HEADERS_CACHE_NAME } from '../lib/hyperspace/lineStore'

export interface HeadersRequest {
  type: 'sync'
  manifest: HeadersManifest
  manifestUrl: string
  /**
   * Inclusive height ranges the page already holds (its cache). A blob that
   * touches one is not downloaded or verified; the chain state is dropped
   * across it and the next blob re-seeds from its checkpoint, exactly as
   * after a discarded blob. This is what turns a warm boot from two million
   * hashes into none.
   */
  skip?: Array<[number, number]>
  /**
   * What to do with the Cache API (lib/hyperspace/lineStore.ts: one copy, or
   * none). Absent means 'use'.
   */
  cache?: HeaderCacheUse
}

/**
 * 'use': look there first and keep each download (no snapshot stored yet).
 * 'read': look there, keep nothing (a snapshot holds the line; the page drops
 * the cache after this sync). 'off': neither (a preview host).
 */
export type HeaderCacheUse = 'use' | 'read' | 'off'

export type HeadersResponse =
  | { type: 'progress'; startHeight: number; verified: number; count: number }
  | { type: 'blob'; columns: BlobColumns }
  | { type: 'blob-skipped'; startHeight: number; count: number }
  | { type: 'blob-failed'; startHeight: number; count: number; reason: string }
  | { type: 'done' }

const CACHE_NAME = HEADERS_CACHE_NAME

/** Throttle progress posts; per-record reporting would flood the channel. */
const PROGRESS_INTERVAL_MS = 120

/**
 * A blob is 50,000 records of 48 bytes, 2.4 MB: about 50 s on a slow 3G link
 * and two minutes on EDGE. The deadline allows five (an 8 KB/s floor); the
 * stall timer is what catches a dead transfer, after 30 s with no bytes. A
 * blob that trips either is discarded like any other failed blob, and its
 * heights go to the relay.
 */
export const BLOB_LIMITS: DownloadLimits = { deadlineMs: 5 * 60_000, stallMs: 30_000 }

/** Digest bytes with the platform's native hash when present (the blobs are
 * megabytes); the pure-JS fallback keeps node imports working. */
async function digestHex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (subtle) {
    const digest = await subtle.digest('SHA-256', bytes as BufferSource)
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  return sha256Hex(bytes)
}

async function openCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null
  try {
    return await caches.open(CACHE_NAME)
  } catch {
    return null
  }
}

/**
 * The blob's bytes, from cache when the digest still matches, else the
 * network. Throws with a human reason; the caller turns that into a
 * blob-failed message.
 */
async function loadBlobBytes(url: string, expectedSha256: string, use: HeaderCacheUse): Promise<Uint8Array> {
  // 'read' must not make the store again once it is gone: has() before open().
  const kept = use === 'use' || (use === 'read' && typeof caches !== 'undefined' && await caches.has(CACHE_NAME).catch(() => false))
  const cache = kept ? await openCache() : null
  if (cache) {
    try {
      const hit = await cache.match(url)
      if (hit) {
        const bytes = new Uint8Array(await hit.arrayBuffer())
        if ((await digestHex(bytes)) === expectedSha256) return bytes
        // Stale or corrupt cache entry (e.g. the release was re-cut): drop it
        // and fall through to the network.
        await cache.delete(url)
      }
    } catch { /* a broken cache read is just a cache miss */ }
  }
  // Whole or nothing: a timed-out or failed transfer throws before a byte of
  // it can be verified or cached.
  const bytes = await fetchBytes(url, BLOB_LIMITS)
  if ((await digestHex(bytes)) !== expectedSha256) {
    throw new Error('blob bytes do not match the manifest sha256')
  }
  if (cache && use === 'use') {
    try {
      await cache.put(url, new Response(bytes))
    } catch { /* cache write is best effort */ }
  }
  return bytes
}

/**
 * Downloads in flight at once: the blob being verified's and the next one's.
 * Verifying a blob takes about half as long as downloading it on a phone, and
 * the two used to take turns, so the link sat idle for every verify (about a
 * third of a first visit's header phase). Two, not more: each transfer's
 * deadline is sized for a slow link carrying it alone (BLOB_LIMITS).
 */
export const BLOB_LOOKAHEAD = 2

/** Whether a blob will be downloaded: not skipped, and its checkpoint is there and agrees with the embedded one. */
function wanted(blob: HeadersManifest['blobs'][number], skip: Array<[number, number]>, manifestCp: Map<number, string>, embedded: Map<number, string>): boolean {
  if (shouldSkipBlob(blob, skip)) return false
  const finalHeight = blob.startHeight + blob.count - 1
  const cp = manifestCp.get(finalHeight)
  const pinned = embedded.get(finalHeight)
  return cp !== undefined && (pinned === undefined || pinned === cp)
}

function post(msg: HeadersResponse, transfer?: Transferable[]): void {
  if (transfer) self.postMessage(msg, { transfer })
  else self.postMessage(msg)
}

self.onmessage = async (event: MessageEvent<HeadersRequest>) => {
  const { manifest, manifestUrl, skip = [], cache = 'use' } = event.data
  const embedded = new Map(EMBEDDED_CHECKPOINTS.map((c) => [c.height, c.blockHash]))
  const manifestCp = new Map(manifest.checkpoints.map((c) => [c.height, c.blockHash]))

  // Chain state carried blob to blob; null after a discarded blob, until the
  // next one can be re-seeded from a checkpoint.
  let state: ChainState | null = genesisState()

  // Bytes by blob ordinal, fetched up to BLOB_LOOKAHEAD ahead of the verify.
  // Verification still walks the blobs in order; only the waiting overlaps.
  const urlOf = (blob: HeadersManifest['blobs'][number]): string => new URL(blob.file, manifestUrl).toString()
  const queue = manifest.blobs.filter((b) => wanted(b, skip, manifestCp, embedded))
  const loads = new Map<number, Promise<Uint8Array>>()
  let next = 0
  // `limit` counts the downloads waited on here: all of them before one is
  // taken, the rest once it is (so the taken one plus these stay at the lookahead).
  const topUp = (limit: number): void => {
    while (next < queue.length && loads.size < limit) {
      const blob = queue[next++]
      const load = loadBlobBytes(urlOf(blob), blob.sha256, cache)
      load.catch(() => { /* reported when its blob's turn comes */ })
      loads.set(blob.ordinal, load)
    }
  }
  const bytesOf = (blob: HeadersManifest['blobs'][number]): Promise<Uint8Array> => {
    // A blob discarded before its bytes were asked for (no linkage seed) gives up its place.
    for (const ordinal of loads.keys()) if (ordinal < blob.ordinal) loads.delete(ordinal)
    topUp(BLOB_LOOKAHEAD)
    const load = loads.get(blob.ordinal) ?? loadBlobBytes(urlOf(blob), blob.sha256, cache)
    loads.delete(blob.ordinal)
    // The next download is under way while this one is awaited and verified.
    topUp(BLOB_LOOKAHEAD - 1)
    return load
  }

  for (const blob of manifest.blobs) {
    const fail = (reason: string): void => {
      post({ type: 'blob-failed', startHeight: blob.startHeight, count: blob.count, reason })
      state = null
    }
    if (shouldSkipBlob(blob, skip)) {
      // Already held: nothing to download or verify. Its final hash cannot
      // seed the next blob's linkage, so that one re-seeds from a checkpoint.
      post({ type: 'blob-skipped', startHeight: blob.startHeight, count: blob.count })
      state = null
      continue
    }
    const finalHeight = blob.startHeight + blob.count - 1
    const finalHashHex = manifestCp.get(finalHeight)
    if (finalHashHex === undefined) {
      fail('manifest has no checkpoint for this blob')
      continue
    }
    // The embedded list is the stronger opinion: a manifest checkpoint that
    // disagrees with it means the manifest host is wrong (or hostile).
    const pinned = embedded.get(finalHeight)
    if (pinned !== undefined && pinned !== finalHashHex) {
      fail('manifest checkpoint disagrees with the embedded checkpoint')
      continue
    }
    if (state === null) {
      // The previous blob was discarded, so its final hash cannot seed the
      // linkage. Re-seed from the previous blob's checkpoint, cross-checked
      // against the embedded copy when we have one.
      const prevCp = manifestCp.get(blob.startHeight - 1)
      const prevPinned = embedded.get(blob.startHeight - 1)
      if (prevCp === undefined || (prevPinned !== undefined && prevPinned !== prevCp)) {
        fail('no trustworthy linkage seed after a discarded blob')
        continue
      }
      state = checkpointState(prevCp)
    }

    let bytes: Uint8Array
    try {
      bytes = await bytesOf(blob)
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err))
      continue
    }

    let lastProgress = 0
    const verdict = verifyAndDerive(
      bytes,
      blob.startHeight,
      blob.count,
      state,
      { finalHashHex, embedded },
      (verified) => {
        const now = performance.now()
        if (now - lastProgress < PROGRESS_INTERVAL_MS) return
        lastProgress = now
        post({ type: 'progress', startHeight: blob.startHeight, verified, count: blob.count })
      },
    )
    if (!verdict.ok) {
      fail(verdict.reason)
      continue
    }
    state = verdict.state
    const c = verdict.columns
    post({ type: 'blob', columns: c }, [
      c.keys.buffer,
      c.kinds.buffer,
      c.merkles.buffer,
      c.hashes.buffer,
      c.coords.buffer,
      c.order.buffer,
    ])
  }

  post({ type: 'done' })
}
