/**
 * cairnLookup.ts: find the cairns whose id starts with a prefix
 * (lib/cairn.ts).
 *
 * FIRST, THE PREFIX. Each relay is asked `{kinds: [1738], ids: [<prefix>]}`.
 * relay.onosendai.tech answers id prefixes (cyberspace-relay #56), as grain
 * does. nostr-tools would drop its answer: it checks every event against the
 * REQ's filters and compares `ids` whole, so a prefix match goes to the
 * subscription's `oninvalidevent`, unchecked, and that is where it is taken
 * (lib/anonRelay.ts, connections of the cairn's own that never sign in). So
 * every event that comes back this way
 * is checked here: its id and signature (`verify`), then kind 1738, the id
 * starting with the prefix and the cairn's own rules (matchCairns).
 *
 * THEN, WHERE THE PREFIX FOUND NOTHING, EVERY CAIRN. A relay that refuses
 * id prefixes (strfry: CLOSED, "filter item too small"), did not answer in
 * time, or answered with no match is asked for kind 1738 alone, and the ids
 * that start with the prefix are kept here, on the page. An empty answer is
 * not taken at its word: one that compares `ids` whole (khatru) answers
 * nothing too. Only a relay that sent a match that checks out, or one known
 * to honour prefixes (`honoursPrefix`: relay.onosendai.tech's grain build)
 * that answered, is not read in full. The pages come unchecked (lib/anonRelay.ts),
 * and only an event whose id starts with the prefix
 * has its signature checked, so reading them is cheap.
 * Cairns are few (17 on the canonical relay on 2026-12-19, all since
 * 2026-11-08), so the newest PAGE_SIZE usually come in one answer; a relay
 * is read page by page, newest first, by `until`, until a page brings
 * nothing new or MAX_PAGES pages, since a relay may answer fewer than it was
 * asked for (its own cap on `limit`) with more behind them. `#r` cannot
 * narrow it: it needs the whole URL, which is what is being looked for.
 *
 * A lookup can be stopped (`signal`): it ends at once with what it has, the
 * relays still being read counted as not heard from, and says it was cut.
 */

import { verifyEvent } from 'nostr-tools'
import type { NostrEvent } from './events'
import { CAIRN_KIND, matchCairns, type CairnMatch } from './cairn'

/** Events asked for per page of a relay's cairns. */
export const PAGE_SIZE = 500
/** Pages read from one relay at most. */
export const MAX_PAGES = 10

/** One relay's answer to the prefix: what it sent, unchecked, and how it ended. */
export interface PrefixAnswer {
  url: string
  /** `answered`: its EOSE came; `refused`: it closed the question; `silent`: neither in time. */
  outcome: 'answered' | 'refused' | 'silent'
  events: unknown[]
}

export type PageFilter = { kinds: number[]; limit: number; until?: number }

export interface LookupDeps {
  /** The relays to ask. */
  relays: () => string[]
  /** The prefix in `ids`, asked of each relay, its answer taken before any filter check. Ends early, each relay `silent`, once `signal` fires. */
  byPrefix: (urls: string[], prefix: string, signal?: AbortSignal) => Promise<PrefixAnswer[]>
  /** One page of one relay's cairns (kind 1738 alone), unchecked: `answered` false when it did not answer in time or refused. */
  page: (url: string, filter: PageFilter) => Promise<{ answered: boolean; events: unknown[] }>
  /** An event's id is its hash and its signature holds. */
  verify: (ev: NostrEvent) => boolean
  /** A relay known to honour id prefixes: its empty answer to the prefix means no match. None when not given. */
  honoursPrefix?: (url: string) => boolean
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
  /** Relays that answered neither way, or were still being read when the lookup was stopped. */
  silent: string[]
  /** A relay still sent new cairns on its last page at MAX_PAGES, so older cairns there were not read. */
  capped: boolean
  /** The lookup was stopped before every relay was done. */
  cut: boolean
}

export interface LookupOptions { pageSize?: number; maxPages?: number; signal?: AbortSignal }

/**
 * nostr-tools' verifyEvent on a fresh copy of the event's own fields: it
 * caches its verdict on the object under a symbol, which a spread copies, so
 * an object marked verified once and then changed would pass unchecked. The
 * pool marks an event whose check was deferred as verified, too.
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
export function eventShaped(v: unknown): v is NostrEvent {
  const e = v as Partial<NostrEvent> | null
  return !!e && typeof e === 'object' && typeof e.id === 'string' && typeof e.pubkey === 'string' && typeof e.sig === 'string'
    && typeof e.kind === 'number' && typeof e.created_at === 'number' && typeof e.content === 'string' && Array.isArray(e.tags)
}

/** A cairn whose id starts with `p` and whose signature holds: checked only once the cheap tests pass. */
function candidate(v: unknown, p: string, deps: LookupDeps): v is NostrEvent {
  return eventShaped(v) && v.kind === CAIRN_KIND && v.id.toLowerCase().startsWith(p) && deps.verify(v)
}

interface ScanState {
  /** Every cairn id read in full, matching or not. */
  seen: Set<string>
  /** The ones that start with the prefix and check out. */
  hits: Map<string, NostrEvent>
}

/** Every cairn one relay holds, newest first, page by page, until a page brings nothing new or the cap. */
async function readRelay(url: string, p: string, deps: LookupDeps, into: ScanState, pageSize: number, maxPages: number, signal: AbortSignal | undefined): Promise<{ answered: boolean; capped: boolean }> {
  let until: number | undefined
  const mine = new Set<string>()
  for (let n = 0; n < maxPages; n++) {
    if (signal?.aborted) return { answered: n > 0, capped: false }
    const res = await deps.page(url, until === undefined ? { kinds: [CAIRN_KIND], limit: pageSize } : { kinds: [CAIRN_KIND], limit: pageSize, until })
    if (signal?.aborted) return { answered: n > 0, capped: false }
    if (!res.answered) return { answered: n > 0, capped: false }
    let fresh = 0
    let oldest = Infinity
    for (const ev of res.events) {
      if (!eventShaped(ev) || ev.kind !== CAIRN_KIND) continue
      if (ev.created_at < oldest) oldest = ev.created_at
      if (mine.has(ev.id)) continue
      mine.add(ev.id)
      fresh++
      into.seen.add(ev.id)
      if (!into.hits.has(ev.id) && candidate(ev, p, deps)) into.hits.set(ev.id, ev)
    }
    // The end: an empty page, or one with nothing new (every event at the
    // boundary second already read), which would otherwise repeat. A short
    // page is not: a relay may cap `limit` below what was asked.
    if (fresh === 0 || !Number.isFinite(oldest)) return { answered: true, capped: false }
    // `until` is inclusive: the boundary second is read again, and what was
    // already read is passed over, so cairns sharing it are not skipped.
    until = oldest
  }
  return { answered: true, capped: true }
}

/** Look `prefix` (lowercase hex, 12 or more) up on every relay: by the prefix, then in full where that found nothing. */
export async function lookupCairns(prefix: string, deps: LookupDeps, opts: LookupOptions = {}): Promise<LookupResult> {
  const p = prefix.toLowerCase()
  const relays = [...new Set(deps.relays())]
  const signal = opts.signal
  const fromPrefix = new Map<string, NostrEvent>()
  const foundOn = new Set<string>()
  const answeredPrefix = new Set<string>()
  const heard = new Set<string>()
  const scan: ScanState = { seen: new Set(), hits: new Map() }
  const scannedOn = new Set<string>()
  let rest: string[] = []
  let capped = false
  let done = false

  const work = async (): Promise<void> => {
    // The prefix: every event checked here, signature last.
    const answers = await deps.byPrefix(relays, p, signal).catch(() => [] as PrefixAnswer[])
    if (signal?.aborted) return
    for (const a of answers) {
      if (a.outcome !== 'silent') heard.add(a.url)
      if (a.outcome === 'answered') answeredPrefix.add(a.url)
      const checked = a.events.filter((ev): ev is NostrEvent => candidate(ev, p, deps))
      if (matchCairns(checked, p).length > 0) foundOn.add(a.url)
      for (const ev of checked) if (!fromPrefix.has(ev.id)) fromPrefix.set(ev.id, ev)
    }
    // Every cairn, on the relays where the prefix found nothing, unless one known to honour prefixes answered.
    rest = relays.filter((url) => !foundOn.has(url) && !(answeredPrefix.has(url) && deps.honoursPrefix?.(url) === true))
    await Promise.all(rest.map(async (url) => {
      const r = await readRelay(url, p, deps, scan, opts.pageSize ?? PAGE_SIZE, opts.maxPages ?? MAX_PAGES, signal).catch(() => ({ answered: false, capped: false }))
      if (signal?.aborted) return
      if (r.answered) { heard.add(url); scannedOn.add(url) }
      if (r.capped) capped = true
    }))
    done = true
  }

  if (signal) {
    let onAbort = (): void => {}
    const stopped = new Promise<void>((resolve) => { onAbort = resolve; if (signal.aborted) resolve() })
    signal.addEventListener('abort', onAbort, { once: true })
    try { await Promise.race([work(), stopped]) } finally { signal.removeEventListener('abort', onAbort) }
  } else {
    await work()
  }
  const cut = !done
  // Cut short: a relay still being read is not counted as heard from, whatever it said first.
  if (cut) for (const url of rest) if (!scannedOn.has(url)) heard.delete(url)

  return {
    prefix: p,
    matches: matchCairns([...fromPrefix.values(), ...scan.hits.values()], p),
    byPrefix: relays.filter((u) => foundOn.has(u)),
    scannedOn: relays.filter((u) => scannedOn.has(u)),
    scanned: scan.seen.size,
    answered: relays.filter((u) => heard.has(u)),
    silent: relays.filter((u) => !heard.has(u)),
    capped,
    cut,
  }
}
