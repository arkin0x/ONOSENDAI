/**
 * cairnLookup.ts: find the cairns whose id starts with a prefix
 * (lib/cairn.ts).
 *
 * FIRST, THE PREFIX. Each relay is asked `{kinds: [1738], ids: [<prefix>]}`.
 * relay.onosendai.tech answers id prefixes (cyberspace-relay #56), as grain
 * does. nostr-tools would drop its answer: it checks every event against the
 * REQ's filters and compares `ids` whole, so a prefix match goes to the
 * subscription's `oninvalidevent`, unchecked, and that is where it is taken
 * here (lib/relay.ts subscribeOne). So every event that comes back this way
 * is checked here: its id and signature (`verify`), then kind 1738, the id
 * starting with the prefix and the cairn's own rules (matchCairns).
 *
 * THEN, WHERE THAT FOUND NOTHING, EVERY CAIRN. A relay that refuses id
 * prefixes (strfry: CLOSED, "filter item too small"), ignores them (an empty
 * answer, as khatru gives), or found no match or did not answer in time is
 * asked for kind 1738 alone, and the ids that start with the prefix are kept
 * here, on the page. An empty answer cannot tell "no match" from "prefixes
 * ignored", so it is read this way too. Cairns are few (17 on the canonical
 * relay on 2026-12-19, all since 2026-11-08), so the newest PAGE_SIZE come in
 * one answer; a relay holding more is read page by page, newest first, by
 * `until`, up to MAX_PAGES pages. `#r` cannot narrow it: it needs the whole
 * URL, which is what is being looked for.
 */

import { verifyEvent } from 'nostr-tools'
import type { NostrEvent } from './events'
import { CAIRN_KIND, matchCairns, type CairnMatch } from './cairn'

/** Events per page of a relay's cairns. */
export const PAGE_SIZE = 500
/** Pages read from one relay at most: its newest PAGE_SIZE x MAX_PAGES cairns. */
export const MAX_PAGES = 20

/** One relay's answer to the prefix: what it sent, unchecked, and how it ended. */
export interface PrefixAnswer {
  url: string
  /** `answered`: its EOSE came; `refused`: it closed the question; `silent`: neither in time. */
  outcome: 'answered' | 'refused' | 'silent'
  events: unknown[]
}

export interface LookupDeps {
  /** The relays to ask. */
  relays: () => string[]
  /** The prefix in `ids`, asked of each relay, its answer taken before any filter check. */
  byPrefix: (urls: string[], prefix: string) => Promise<PrefixAnswer[]>
  /** One page of one relay's cairns (kind 1738 alone): `answered` false when it did not answer in time or refused. */
  page: (url: string, filter: { kinds: number[]; limit: number; until?: number }) => Promise<{ answered: boolean; events: NostrEvent[] }>
  /** An event's id is its hash and its signature holds. */
  verify: (ev: NostrEvent) => boolean
}

export interface LookupResult {
  prefix: string
  matches: CairnMatch[]
  /** Relays that found it by the prefix. */
  byPrefix: string[]
  /** Relays read in full (the fallback). */
  scannedOn: string[]
  /** Distinct cairns read in full, valid or not, matching or not. */
  scanned: number
  /** Relays that answered, one way or the other. */
  answered: string[]
  /** Relays that answered neither way. */
  silent: string[]
  /** A relay still had more past MAX_PAGES pages, so older cairns there were not read. */
  capped: boolean
}


/**
 * nostr-tools' verifyEvent on a fresh copy of the event's own fields: it
 * caches its verdict on the object under a symbol, which a spread copies, so
 * an object marked verified once and then changed would pass unchecked.
 */
export function verifyFresh(ev: NostrEvent): boolean {
  try {
    const { id, pubkey, created_at, kind, tags, content, sig } = ev
    return verifyEvent({ id, pubkey, created_at, kind, tags: tags.map((t) => [...t]), content, sig })
  } catch {
    return false
  }
}

/** Shaped like a nostr event, so it can be checked at all. */
function eventShaped(v: unknown): v is NostrEvent {
  const e = v as Partial<NostrEvent> | null
  return !!e && typeof e === 'object' && typeof e.id === 'string' && typeof e.pubkey === 'string' && typeof e.sig === 'string'
    && typeof e.kind === 'number' && typeof e.created_at === 'number' && typeof e.content === 'string' && Array.isArray(e.tags)
}

/** Every cairn one relay holds, newest first, page by page. */
async function readRelay(url: string, deps: LookupDeps, into: Map<string, NostrEvent>, pageSize: number, maxPages: number): Promise<{ answered: boolean; capped: boolean }> {
  let until: number | undefined
  for (let p = 0; p < maxPages; p++) {
    const res = await deps.page(url, until === undefined ? { kinds: [CAIRN_KIND], limit: pageSize } : { kinds: [CAIRN_KIND], limit: pageSize, until })
    if (!res.answered) return { answered: p > 0, capped: false }
    let fresh = 0
    let oldest = Infinity
    for (const ev of res.events) {
      if (ev.kind !== CAIRN_KIND) continue
      if (ev.created_at < oldest) oldest = ev.created_at
      if (!into.has(ev.id)) { into.set(ev.id, ev); fresh++ }
    }
    // A short page is the end; so is a page with nothing new (every event at
    // the boundary second already read), which would otherwise repeat.
    if (res.events.length < pageSize || fresh === 0 || !Number.isFinite(oldest)) return { answered: true, capped: false }
    // `until` is inclusive: the boundary second is read again, and what was
    // already read is passed over, so cairns sharing it are not skipped.
    until = oldest
  }
  return { answered: true, capped: true }
}

/** Look `prefix` (lowercase hex, 12 or more) up on every relay: by the prefix, then in full where that found nothing. */
export async function lookupCairns(prefix: string, deps: LookupDeps, opts: { pageSize?: number; maxPages?: number } = {}): Promise<LookupResult> {
  const p = prefix.toLowerCase()
  const relays = [...new Set(deps.relays())]

  // The prefix: every event checked here, signature first.
  const answers = await deps.byPrefix(relays, p).catch(() => [] as PrefixAnswer[])
  const fromPrefix = new Map<string, NostrEvent>()
  const foundOn = new Set<string>()
  const heard = new Set<string>()
  for (const a of answers) {
    if (a.outcome !== 'silent') heard.add(a.url)
    const checked = a.events.filter(eventShaped).filter((ev) => ev.kind === CAIRN_KIND && ev.id.toLowerCase().startsWith(p) && deps.verify(ev))
    if (matchCairns(checked, p).length > 0) foundOn.add(a.url)
    for (const ev of checked) if (!fromPrefix.has(ev.id)) fromPrefix.set(ev.id, ev)
  }

  // Every cairn, on the relays the prefix found nothing on.
  const rest = relays.filter((url) => !foundOn.has(url))
  const scannedEvents = new Map<string, NostrEvent>()
  const reads = await Promise.all(rest.map(async (url) => ({ url, ...(await readRelay(url, deps, scannedEvents, opts.pageSize ?? PAGE_SIZE, opts.maxPages ?? MAX_PAGES).catch(() => ({ answered: false, capped: false }))) })))
  for (const r of reads) if (r.answered) heard.add(r.url)

  return {
    prefix: p,
    matches: matchCairns([...fromPrefix.values(), ...scannedEvents.values()], p),
    byPrefix: relays.filter((u) => foundOn.has(u)),
    scannedOn: reads.filter((r) => r.answered).map((r) => r.url),
    scanned: scannedEvents.size,
    answered: relays.filter((u) => heard.has(u)),
    silent: relays.filter((u) => !heard.has(u)),
    capped: reads.some((r) => r.capped),
  }
}
