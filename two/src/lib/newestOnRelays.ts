/**
 * newestOnRelays.ts - the newest event of a chain the relays already hold:
 * the largest created_at among the events marked 'ok', and of several in
 * that second the first in chain order. What every head look asks the
 * relays from (useCyberspace confirmHead, the publisher's look before it
 * sends, the self-check).
 *
 * Read from the head back, it is usually found among the last few events:
 * the scan stops once no earlier event can be as new, which the largest
 * created_at up to each place says. That running maximum is kept for the
 * chain array asked last, and a chain that is that one plus events at its
 * end only adds theirs (lib/unsent.ts grownFrom). Read from the spawn on,
 * as this used to be, it was a status lookup for every event of the chain
 * twice a WALK step (the move's look and the publisher's), about 2.4 ms a
 * look on a 10,000-move chain in node; the owner's chain is three times
 * that, on a phone, inside the event database's answers (diag of
 * 2026-12-06: about 60 ms an answer).
 *
 * The answer is exactly the forward pass's, whatever the statuses and
 * however created_at runs. A chain with a created_at that is not a finite
 * number is read the old way.
 */

import type { NostrEvent } from './events'
import { statusReader } from './publishMap'
import { grownFrom } from './unsent'

/** The running maximum of created_at for one chain array; null when one is not a finite number. */
let kept: { events: readonly NostrEvent[]; max: number[] | null } | null = null

function runningMax(events: readonly NostrEvent[]): number[] | null {
  if (kept?.events === events) return kept.max
  let max: number[] | null
  let from: number
  // Extended in place: the kept chain's places all still hold, and only places below a chain's length are ever read.
  if (kept?.max && grownFrom(kept.events, events)) { max = kept.max; from = kept.events.length; max.length = from }
  else { max = []; from = 0 }
  let top = from > 0 ? max[from - 1] : -Infinity
  for (let i = from; i < events.length; i++) {
    const at = events[i]?.created_at
    if (typeof at !== 'number' || !Number.isFinite(at)) { max = null; break }
    if (at > top) top = at
    max.push(top)
  }
  kept = { events, max }
  return max
}

/** The forward pass, as it always was: for a chain the running maximum cannot speak for. */
function forward(events: readonly NostrEvent[], status: (id: string) => string | undefined): NostrEvent | undefined {
  let newest: NostrEvent | undefined
  for (const e of events) if ((newest === undefined || e.created_at > newest.created_at) && status(e.id) === 'ok') newest = e
  return newest
}

export function newestEventOnRelays(events: readonly NostrEvent[], published: Readonly<Record<string, string>>): NostrEvent | undefined {
  const status = statusReader(published)
  const max = runningMax(events)
  if (!max) return forward(events, status)
  let newest: NostrEvent | undefined
  for (let i = events.length - 1; i >= 0; i--) {
    // Nothing at or before i is as new as the one found: the forward pass would keep it.
    if (newest !== undefined && max[i] < newest.created_at) break
    const e = events[i]
    // At least as new: an earlier event of the same second is the one the forward pass keeps.
    if ((newest === undefined || e.created_at >= newest.created_at) && status(e.id) === 'ok') newest = e
  }
  return newest
}

/** For tests: the forward pass alone. */
export function newestEventOnRelaysForward(events: readonly NostrEvent[], published: Readonly<Record<string, string>>): NostrEvent | undefined {
  return forward(events, statusReader(published))
}
