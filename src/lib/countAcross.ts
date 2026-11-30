/**
 * countAcross.ts: one NIP-45 COUNT across several relays, without waiting on
 * the slowest (CYBERSPACE STATS, lib/tv/chainTally, asks over a thousand an
 * hour).
 *
 * Waiting for every relay made each COUNT as slow as the slowest relay's
 * deadline: cyberspace.nostr1.com never answers a COUNT, so each one took
 * the full 8 s, an hourly count about 35 minutes (review of #1029). So:
 *
 * - the answer is the most any relay counted among those in by
 *   COUNT_GRACE_MS after the first number came, or when every relay asked
 *   has answered;
 * - a relay that has stayed silent (no socket, or no answer by the
 *   deadline) COUNT_GIVE_UP times in a row, with no number from it in
 *   between, is not asked for COUNT_FORGET_MS; then it is asked again.
 *   A refusal (CLOSED: rate-limited, unsupported, auth-required) is an
 *   answer, never silence, so it never counts toward giving up: about 20 s
 *   of rate limiting at the start once left relay.onosendai.tech skipped
 *   until a reload, and the boards gone for days (re-review of #1029);
 * - a relay in `keep` (the canonical relay) is always asked.
 *
 * Pure but for the clock: the per-relay count is passed in.
 */

/** How long after the first number the others have, ms. */
export const COUNT_GRACE_MS = 1_000
/** How many silences in a row before a relay is not asked to COUNT, and for how long, ms. */
export const COUNT_GIVE_UP = 3
export const COUNT_FORGET_MS = 10 * 60_000

/** One relay's COUNT: a number, a refusal (CLOSED), or silence (no socket, or nothing by the deadline). */
export type CountOutcome = number | 'refused' | 'silent'

/** What is known of each relay's COUNT this session, by URL: its silences in a row, and when the last was. */
export interface CountRecord {
  silent: Map<string, { n: number; at: number }>
}

export function newCountRecord(): CountRecord {
  return { silent: new Map() }
}

/** Whether a relay is asked to COUNT now. */
export function stillCounts(rec: CountRecord, url: string, now: number, keep: readonly string[] = []): boolean {
  if (keep.includes(url)) return true
  const s = rec.silent.get(url)
  if (!s || s.n < COUNT_GIVE_UP) return true
  if (now - s.at >= COUNT_FORGET_MS) { rec.silent.delete(url); return true }
  return false
}

/** The most `one` counts over `urls` (those asked now), as soon as the grace after the first number is over; null when none gave a number. */
export function countAcross(urls: string[], one: (url: string) => Promise<CountOutcome>, rec: CountRecord, opts: { graceMs?: number; keep?: readonly string[]; now?: () => number } = {}): Promise<number | null> {
  const now = opts.now ?? (() => Date.now())
  const asked = urls.filter((u) => stillCounts(rec, u, now(), opts.keep))
  if (asked.length === 0) return Promise.resolve(null)
  return new Promise((resolve) => {
    let best: number | null = null
    let left = asked.length
    let grace: ReturnType<typeof setTimeout> | undefined
    let over = false
    const finish = (): void => { if (over) return; over = true; clearTimeout(grace); resolve(best) }
    for (const url of asked) {
      one(url).then((n) => n, (): CountOutcome => 'silent').then((n) => {
        if (n === 'silent') {
          const s = rec.silent.get(url)
          rec.silent.set(url, { n: (s?.n ?? 0) + 1, at: now() })
        } else {
          // Heard from, a refusal too: its silences are over.
          rec.silent.delete(url)
          if (n === 'refused') { if (--left === 0) finish(); return }
          best = best === null ? n : Math.max(best, n)
          grace ??= setTimeout(finish, opts.graceMs ?? COUNT_GRACE_MS)
        }
        if (--left === 0) finish()
      })
    }
  })
}
