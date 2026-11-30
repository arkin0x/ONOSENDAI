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
 * - a relay that has not once answered a COUNT this session and has failed
 *   COUNT_GIVE_UP in a row is not asked again this session. One that has
 *   answered before is always asked (a refusal for a rate limit is not a
 *   relay without COUNT).
 *
 * Pure but for the clock: the per-relay count is passed in.
 */

/** How long after the first number the others have, ms. */
export const COUNT_GRACE_MS = 1_000
/** How many failures in a row, with no answer ever, before a relay is not asked to COUNT again this session. */
export const COUNT_GIVE_UP = 3

/** What is known of each relay's COUNT this session, by URL. */
export interface CountRecord {
  answered: Set<string>
  failed: Map<string, number>
}

export function newCountRecord(): CountRecord {
  return { answered: new Set(), failed: new Map() }
}

/** Whether a relay is still asked to COUNT. */
export function stillCounts(rec: CountRecord, url: string): boolean {
  return rec.answered.has(url) || (rec.failed.get(url) ?? 0) < COUNT_GIVE_UP
}

/** The most `one` counts over `urls` (those still asked), as soon as the grace after the first number is over; null when none could. */
export function countAcross(urls: string[], one: (url: string) => Promise<number | null>, rec: CountRecord, graceMs = COUNT_GRACE_MS): Promise<number | null> {
  const asked = urls.filter((u) => stillCounts(rec, u))
  if (asked.length === 0) return Promise.resolve(null)
  return new Promise((resolve) => {
    let best: number | null = null
    let left = asked.length
    let grace: ReturnType<typeof setTimeout> | undefined
    let over = false
    const finish = (): void => { if (over) return; over = true; clearTimeout(grace); resolve(best) }
    for (const url of asked) {
      one(url).then((n) => n, () => null).then((n) => {
        if (n === null) rec.failed.set(url, (rec.failed.get(url) ?? 0) + 1)
        else {
          rec.answered.add(url)
          rec.failed.delete(url)
          best = best === null ? n : Math.max(best, n)
          grace ??= setTimeout(finish, graceMs)
        }
        if (--left === 0) finish()
      })
    }
  })
}
