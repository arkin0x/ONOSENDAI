/**
 * chunkCacheStats.ts: for the diagnostics (lib/diag.ts, ?diag=1), how the
 * device's copy of other builders' TERRAIN layers (lib/terrain/layerCache.ts)
 * serves the chunks you come to. The same row shape as `task` and `walk`:
 *
 * | Label | What |
 * |---|---|
 * | hit | chunks coming into the ring that this device held (a count) |
 * | miss | chunks coming into the ring that it did not (a count) |
 * | load | ms to read them from the device and check their signatures |
 * | first:cache | ms from a chunk coming into the ring to its blocks handed to the field, drawn from the device's copy |
 * | first:relay | the same, drawn from the relay's answer (nothing kept, or no verdict kept for its key) |
 * | full / delta | relay batches asked in full, or for what is newer than the last read (`since`) (a count) |
 * | pulled | layers taken out of the device's copy because their builder key turned out void (a count) |
 * | evicted | chunks let go to stay within the bounds (a count) |
 * | evicted:verdicts | builder-key verdicts let go to stay within theirs (a count) |
 *
 * Nothing is kept until a capture asks (countChunkCache), and then only
 * counts and sums: never a coordinate, an id or a key.
 */

export interface ChunkCacheStat { n: number; ms: number; max: number }

let stats: Map<string, ChunkCacheStat> | null = null

/** Start counting, and get the window's counts with `take` (each take starts a fresh window). */
export function countChunkCache(): { take: () => Map<string, ChunkCacheStat> } {
  stats ??= new Map()
  return { take: () => { const out = stats ?? new Map(); stats = new Map(); return out } }
}

/** One measurement under `label`: ms for a time, or a count. Nothing while no capture counts. */
export function chunkCacheRecord(label: string, v: number): void {
  if (!stats || !Number.isFinite(v)) return
  let s = stats.get(label)
  if (!s) { s = { n: 0, ms: 0, max: 0 }; stats.set(label, s) }
  s.n++
  s.ms += v
  if (v > s.max) s.max = v
}

/** For tests: stop counting. */
export function stopChunkCacheStats(): void {
  stats = null
}
