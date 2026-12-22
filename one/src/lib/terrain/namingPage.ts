/**
 * namingPage.ts - a page of an author's movement actions, read for a builder
 * key's naming walk (builderStatus.ts keyStatusOn), cut down to what the walk
 * reads of it. The walk decides only on the actions by the author that name
 * or retire a key (builder, builder-retire), checking each signature; of
 * every other action it reads only the id (to skip what it has seen) and the
 * created_at (where the next page starts, how new the walk is). A page is 500
 * actions of about 8 KB, nearly all proof (`mp`), and 25 of the owner's
 * 39,195 carry such a tag. Run in workers/namingPage.worker.ts on the relay's
 * frames (lib/relay.ts queryAnyFrames), so the rest are never parsed on the
 * main thread (perf findings of 2026-12-06, #1B).
 *
 * No imports beyond nostr-tools' filter: this runs in a worker.
 */

import { matchFilters, type Filter } from 'nostr-tools/filter'
import type { NostrEvent } from '../events'

/** The movement action kind (builderStatus.ts ACTION). */
const ACTION = 3333

/** Whether an event names or retires a builder key (the same test as builderStatus.ts namesOrRetires). */
function namesOrRetires(e: NostrEvent): boolean {
  if (!Array.isArray(e.tags)) return false
  for (const t of e.tags) if (Array.isArray(t) && (t[0] === 'builder' || t[0] === 'builder-retire')) return true
  return false
}

/**
 * What the walk needs of one action: the whole of one by `author` that names
 * or retires a key, as it came (its signature is checked by the walk, on the
 * main thread, as before); of any other, only its id and created_at, which
 * the walk's own test for the first kind (builderStatus.ts `own`) never takes.
 */
export function thinAction(e: NostrEvent, author: string): NostrEvent {
  if (e.pubkey === author && e.kind === ACTION && namesOrRetires(e)) return e
  return { id: e.id, created_at: e.created_at } as NostrEvent
}

/**
 * One relay's event frames read as nostr-tools reads them (lib/relay.ts
 * askOne): each parsed, held to the question's filters (one that does not
 * match is dropped, as nostr-tools drops it), each id once (the first copy
 * that matches, as askOne keeps it), in the order they came; then thinned
 * (thinAction). A frame that does not parse is dropped, as nostr-tools drops it.
 */
export function thinFrames(frames: readonly string[], filters: Filter[], author: string): NostrEvent[] {
  const out: NostrEvent[] = []
  const seen = new Set<string>()
  for (const frame of frames) {
    let e: NostrEvent
    try {
      const data = JSON.parse(frame) as unknown
      if (!Array.isArray(data) || data[0] !== 'EVENT') continue
      e = data[2] as NostrEvent
      if (!matchFilters(filters, e)) continue
    } catch { continue }
    if (seen.has(e.id)) continue
    seen.add(e.id)
    out.push(thinAction(e, author))
  }
  return out
}

/** Whether a question is one of the walk's reads of `author`'s movement actions, and so may be read thinned. */
export function isActionRead(filter: Filter, author: string): boolean {
  return filter.kinds?.length === 1 && filter.kinds[0] === ACTION && filter.authors?.length === 1 && filter.authors[0] === author
}
