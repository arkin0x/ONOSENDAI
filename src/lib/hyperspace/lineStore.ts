/**
 * lineStore.ts: where the line's big copies live, and that there is one of them.
 *
 * Two things could hold the whole line on a device: the raw header files in the
 * Cache API (about 47 MB, what headers.worker.ts downloads) and the built stop
 * index's snapshot in IndexedDB (about 125 MB, snapshotRecord). Once a snapshot is
 * stored and read back, the files are only a second copy of the same heights: a
 * boot that adopts the snapshot skips every file it covers. So the files are kept
 * only while no snapshot is, as the way back if a snapshot write fails, and are
 * dropped the moment one is confirmed (anchors.ts).
 *
 * On a preview host neither is kept: the line is built in memory each visit, so a
 * preview never leaves 171 MB behind per deployment address.
 *
 * Worker-safe: no imports, so the header and seeds workers can name the cache here.
 */

/** The Cache API store of raw header files (headers.worker.ts, seeds.worker.ts). */
export const HEADERS_CACHE_NAME = 'onosendai:headers-v1'

/**
 * Whether this page keeps the line in memory only: a Vercel preview deployment.
 * Never the production host, and never a production deployment's own
 * *.vercel.app address (its build says 'production'). Localhost and the dev
 * server keep the line as production does, so a local build measures like live.
 */
export function lineInMemory(): boolean {
  try {
    const env = (import.meta.env as Record<string, unknown>).VITE_VERCEL_ENV
    // The production hosts never end in .vercel.app, so the address rules them out.
    return location.hostname.toLowerCase().endsWith('.vercel.app') && env === 'preview'
  } catch {
    return false
  }
}

/** Drop the raw header files. Resolves whether or not there were any; never rejects. */
export async function dropHeaderCache(): Promise<boolean> {
  if (typeof caches === 'undefined') return false
  try {
    return await caches.delete(HEADERS_CACHE_NAME)
  } catch {
    return false
  }
}
