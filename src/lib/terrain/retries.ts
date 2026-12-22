/**
 * retries.ts - when a chunk's mesh or light that failed is asked for again: at once after the first failure, then after
 * waits that double, two seconds up to five minutes, so one that cannot be made never keeps the worker from the rest. A chunk that has changed
 * since it was asked for (its `stamp`) is another chunk, and waits for nothing.
 */

export const FIRST_WAIT_MS = 2000
export const LONGEST_WAIT_MS = 300_000

export class Retries<K> {
  private readonly missed = new Map<K, { times: number; until: number; stamp: number }>()

  failed(key: K, now: number, stamp = 0): void {
    const times = (this.missed.get(key)?.times ?? 0) + 1
    this.missed.set(key, { times, until: times < 2 ? now : now + Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** (times - 2)), stamp })
  }
  /** How many times running it has failed. */
  times(key: K): number { return this.missed.get(key)?.times ?? 0 }
  /** Whether it may be asked for now. `stamp` is worked out only for one that waits. */
  ready(key: K, now: number, stamp?: (key: K) => number): boolean {
    const m = this.missed.get(key)
    return !m || now >= m.until || (stamp !== undefined && stamp(key) !== m.stamp)
  }
  /** When the soonest one still waiting may be asked for again, or null. */
  next(now: number): number | null {
    let at: number | null = null
    for (const m of this.missed.values()) if (m.until > now && (at === null || m.until < at)) at = m.until
    return at
  }
  done(key: K): void { this.missed.delete(key) }
  clear(): void { this.missed.clear() }
}
