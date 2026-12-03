/**
 * fakeActionRelay.ts - a relay over a list of events, answering as NIP-01
 * says and as relay.onosendai.tech does: kinds, authors, single-letter tag
 * filters (AND across tags, OR within one), since, until, newest first, and
 * at most `cap` events however large the `limit` (500 there).
 */

import type { Filter } from 'nostr-tools/filter'
import type { NostrEvent } from '../events'
import type { RelayAnswer } from '../relayOutcome'

export function matches(e: NostrEvent, f: Filter): boolean {
  if (f.kinds && !f.kinds.includes(e.kind)) return false
  if (f.authors && !f.authors.includes(e.pubkey)) return false
  if (f.since !== undefined && e.created_at < f.since) return false
  if (f.until !== undefined && e.created_at > f.until) return false
  for (const [k, v] of Object.entries(f)) {
    if (!k.startsWith('#')) continue
    const name = k.slice(1)
    const want = v as string[]
    if (!e.tags.some((t) => t[0] === name && want.includes(t[1]))) return false
  }
  return true
}

export interface FakeRelay {
  events: NostrEvent[]
  /** Every filter asked, in order. */
  asked: Filter[]
  /** false: unreachable, as before a socket opens. */
  answering: boolean
  ask: (f: Filter) => Promise<RelayAnswer[]>
}

export function fakeRelay(events: NostrEvent[] = [], cap = 500): FakeRelay {
  const r: FakeRelay = {
    events,
    asked: [],
    answering: true,
    ask: async (f) => {
      r.asked.push(f)
      if (!r.answering) return [{ url: 'wss://relay.test/', outcome: 'unreachable', reason: 'connection closed', events: [] }]
      const got = r.events.filter((e) => matches(e, f))
        .sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
        .slice(0, Math.min(cap, f.limit ?? cap))
      return [{ url: 'wss://relay.test/', outcome: 'answered', events: got }]
    },
  }
  return r
}
