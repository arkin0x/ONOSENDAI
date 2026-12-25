/**
 * references.ts - fetching the events a bag's reference entries name (spec §7.6).
 *
 * A reference is `["a", "<kind>:<pubkey>:<d>", relay, coord]`, which follows
 * its author's edits, or `["e", id, relay, coord]`, which pins one version.
 * Only the user's relays are asked; a hint among them goes first. Discovery rescans
 * often, so each answer is kept for a minute; a miss is kept too, so a
 * missing object costs one query a minute rather than one per scan.
 *
 * Batched (spec §7.6 Reading, rule 2): every reference asked for in the same
 * turn of the event loop is fetched together, one query per kind and author
 * (`{"kinds": [k], "authors": [pk], "#d": [d, ...]}`) and one per set of ids,
 * in chunks of REFERENCE_BATCH. A bag of sealed entries, which share a kind and
 * an author, opens with a handful of queries rather than one per entry, so a
 * full bag (some 850 references) is not 850 round trips.
 *
 * A miss is kept for the minute only when the read that missed was whole (relay.ts answersWhole: the
 * canonical relay answered). One whose relay ran out of time stands only UNSURE_MISS_MS for the
 * discovery scan's next try (tallyingResolver, hooks/useDiscovery.ts), which asks again for just the
 * ids still missing, the found ones answered from
 * here; and what that relay sends after the deadline is kept as it lands (relay.ts LateWindow), for
 * that next ask to find (owner item #46, 2026-12-10: the Cyber City's 390 objects).
 */

import { queryAny } from './relay'
import { readRelays } from '../store/useRelays'
import { entryKey, type Reference } from './hidden'
import type { Arrivals } from './arrivals'
import type { NostrEvent } from './events'
import { READ_RETRY_MS } from './readRetry'

/** What a reference came to: its event or null, and whether a null is sure (the read that missed it was whole); `cut`: it was asked for no longer, for want of room (lib/arrivals.ts), so it is not kept. */
export interface Resolved { event: NostrEvent | null; sure: boolean; cut?: boolean }

/** How long a chunk whose relay ran out of time listens on for the rest (relay.ts LateWindow): until a scan's next try. */
export const REFERENCE_LATE_MS = READ_RETRY_MS[0]

const TTL_MS = 60_000
/**
 * The answers kept, oldest first (an answer asked again goes last). Bounded
 * two ways: an answer past TTL_MS goes at the next ask, whoever asks; and the
 * events kept take at most REFERENCES_KEPT_BYTES (UTF-8, as signed), oldest
 * first out, as lib/hidden.ts bounds what it parses. A full bag names some
 * 850 sealed entries, each up to one event in size, and Cyberspace TV scans
 * without pause, so a cache that only ever replaced a key grew without end.
 */
/** A kept answer; `missAt`: a miss that is not sure came back then (UNSURE_MISS_MS). */
interface Kept { at: number; event: Promise<Resolved>; size: number; unsure?: boolean; missAt?: number }
const cache = new Map<string, Kept>()
/**
 * How long a miss that is not sure stands in for an answer for the discovery scan's tries
 * (tallyingResolver): a few seconds, so its next try asks the relays again for just the missing
 * ones. Everyone else (Cyberspace TV, rooms, a rescan, sealed looks) keeps every miss the minute,
 * as before: they have no retry of their own to pace it (review of #1222).
 */
export const UNSURE_MISS_MS = READ_RETRY_MS[0]
export const REFERENCES_KEPT_BYTES = 8 * 1024 * 1024
let budget = REFERENCES_KEPT_BYTES
let keptBytes = 0
const encoder = new TextEncoder()

function drop(key: string): void {
  const was = cache.get(key)
  if (!was) return
  cache.delete(key)
  keptBytes -= was.size
}

/** Answers past their minute go, and the oldest go while the rest take more than the budget. The map is oldest first, so this stops at the first that stays. */
function sweep(now: number): void {
  for (const [k, v] of cache) {
    if (now - v.at < TTL_MS && keptBytes <= budget) break
    drop(k)
  }
}

/** The most `d` values or ids one query carries: small enough that a relay's own result limit never cuts an answer short. */
export const REFERENCE_BATCH = 100

/**
 * The relays to ask: the user's own, with the hint first only when it is one
 * of them. A hint anywhere else is ignored (spec §7.6 References: a reader
 * SHOULD NOT open a connection to a hinted relay it does not already use
 * without its user's consent). Asking a relay the bag's author chose would
 * tell that relay who found the bag and when, which a hider could use as a
 * beacon on people moving in LOCAL mode, and every new relay may ask the
 * finder to sign in. A reference whose event lives only on such a relay is a
 * missing entry here.
 */
function relaysFor(ref: Reference): string[] {
  const hint = ref[2]
  const all = readRelays()
  return hint && all.includes(hint) ? [hint, ...all.filter((r) => r !== hint)] : all
}

/** One reference waiting for its batch. */
interface Waiting { ref: Reference; done: (r: Resolved) => void; arrivals?: Arrivals }
/** The references asked for this turn, by the query they share. */
let pending = new Map<string, Waiting[]>()
let flushing = false

/** One number for each reading whose questions are counted together. */
const readings = new WeakMap<Arrivals, number>()
let readingsMade = 0
function readingOf(a: Arrivals): number {
  let n = readings.get(a)
  if (n === undefined) { n = ++readingsMade; readings.set(a, n) }
  return n
}

/** The query a reference joins: its relays and, for an address, its kind and author; null for one that names nothing fetchable. */
function groupOf(ref: Reference): string | null {
  const relays = relaysFor(ref).join(' ')
  if (ref[0] === 'e') return /^[0-9a-f]{64}$/.test(ref[1]) ? `e|${relays}` : null
  const [kind, pubkey] = ref[1].split(':')
  const k = Number(kind)
  if (!Number.isInteger(k) || !/^[0-9a-f]{64}$/.test(pubkey ?? '')) return null
  return `a|${k}|${pubkey}|${relays}`
}

/** The newest event for an address among `found`, as a relay keeps it. */
function newestAt(found: NostrEvent[], ref: Reference): NostrEvent | null {
  const [kind, pubkey, ...rest] = ref[1].split(':')
  const d = rest.join(':')
  return found.filter((e) => String(e.kind) === kind && e.pubkey === pubkey && (e.tags.find((t) => t[0] === 'd')?.[1] ?? '') === d)
    .sort((a, b) => b.created_at - a.created_at)[0] ?? null
}

/**
 * How a reference's answer is checked: each relay's answer in the kept worker
 * (relay.ts queryAny offThread), however few, with the fields of each event
 * that holds kept, so unbag's own check of it (lib/hidden.ts fromReference)
 * compares fields rather than running a Schnorr check, or a hash of the whole
 * object, on the main thread. A city is mostly references (perf findings of
 * 2026-12-06: kind 33331, 192 Schnorr checks in 774 ms on the owner's phone).
 */
const CHECKED_OFF_THREAD = { offThread: true, check: { workerFrom: 1, keepBodies: true } } as const

/** The event a reference names among `found`: by id, or the newest at its address. */
function pick(found: NostrEvent[], ref: Reference): NostrEvent | null {
  return ref[0] === 'e' ? found.find((e) => e.id === ref[1]) ?? null : newestAt(found, ref)
}

/**
 * What a relay that ran out of time sent afterwards (relay.ts LateWindow), kept for the references of
 * this chunk that went unanswered, as if they had been answered then: the next ask finds them here.
 * Never over an answer kept since.
 */
function keepLate(chunk: Waiting[], late: NostrEvent[]): void {
  if (late.length === 0) return
  const now = Date.now()
  for (const w of chunk) {
    const ev = pick(late, w.ref)
    if (!ev) continue
    const key = entryKey(w.ref)
    // Over a miss that was not sure, never over an answer.
    const was = cache.get(key)
    if (was && !was.unsure) continue
    drop(key)
    const size = encoder.encode(JSON.stringify(ev)).length
    cache.set(key, { at: now, event: Promise.resolve({ event: ev, sure: true }), size })
    keptBytes += size
  }
  sweep(now)
}

/**
 * How many chunks of one group are asked at once. One after another, a relay that ran out of time
 * on each made a city of 390 objects (4 chunks) wait 4 times 8 s before any of it opened, the 107
 * inline pieces with it (owner item #46 probe, 2026-12-10). A few at once wait about one deadline,
 * well inside the relay's limits (grain: 50 subscriptions and REQ burst 80 per connection).
 */
export const REFERENCE_CHUNKS_AT_ONCE = 4

async function fetchGroup(group: string, waiting: Waiting[]): Promise<void> {
  const relays = relaysFor(waiting[0].ref)
  const chunks: Waiting[][] = []
  for (let i = 0; i < waiting.length; i += REFERENCE_BATCH) chunks.push(waiting.slice(i, i + REFERENCE_BATCH))
  let next = 0
  const lane = async (): Promise<void> => {
    while (next < chunks.length) await fetchChunk(group, relays, chunks[next++])
  }
  await Promise.all(Array.from({ length: Math.min(REFERENCE_CHUNKS_AT_ONCE, chunks.length) }, lane))
}

async function fetchChunk(group: string, relays: string[], chunk: Waiting[]): Promise<void> {
  // The references of one group carry the same one (groupOf).
  const { arrivals } = chunk[0]
  if (arrivals?.spent) { for (const w of chunk) w.done({ event: null, sure: false, cut: true }); return }
  let found: NostrEvent[] = []
  // Whole unless a relay said otherwise: a relay mocked or faked that reports nothing is taken at its word, as before.
  let whole = true
  const opts = {
    ...CHECKED_OFF_THREAD,
    onAnswers: (_answers: unknown, w: boolean) => { whole = w },
    ...(arrivals ? { arrivals } : {}),
    late: { ms: REFERENCE_LATE_MS, onLate: (a: { events: NostrEvent[] } | null) => { if (a) keepLate(chunk, a.events) } },
  }
  try {
    if (group.startsWith('e|')) {
      found = await queryAny(relays, { ids: [...new Set(chunk.map((w) => w.ref[1]))] }, undefined, opts)
    } else {
      const [kind, pubkey] = chunk[0].ref[1].split(':')
      const ds = [...new Set(chunk.map((w) => w.ref[1].split(':').slice(2).join(':')))]
      found = await queryAny(relays, { kinds: [Number(kind)], authors: [pubkey], '#d': ds }, undefined, opts)
    }
  } catch { found = []; whole = false }
  for (const w of chunk) {
    const event = pick(found, w.ref)
    // Closed early, a newer version of an object may not have landed yet: only one named by its id is sure.
    const cut = !!arrivals?.spent && !(event && w.ref[0] === 'e')
    w.done({ event, sure: !cut && (event !== null || whole), ...(cut ? { cut: true } : {}) })
  }
}

function flush(): void {
  flushing = false
  const groups = pending
  pending = new Map()
  for (const [group, waiting] of groups) void fetchGroup(group, waiting).catch(() => { for (const w of waiting) w.done({ event: null, sure: false }) })
}

function fetchReference(ref: Reference, arrivals?: Arrivals): Promise<Resolved> {
  const named = groupOf(ref)
  if (!named) return Promise.resolve({ event: null, sure: true })
  // What one reading may bring back is its own (lib/arrivals.ts): not asked for together with another's.
  const group = arrivals ? `${named}|${readingOf(arrivals)}` : named
  return new Promise((done) => {
    pending.set(group, [...(pending.get(group) ?? []), { ref, done, ...(arrivals ? { arrivals } : {}) }])
    if (!flushing) {
      flushing = true
      setTimeout(flush, 0)
    }
  })
}

/**
 * The event a reference names, or null, and whether a null is sure: false when the read that missed
 * it was not whole (a relay ran out of time). Such a miss is kept the minute like any answer, but a
 * caller that asks again on its own schedule may let it stand only `unsureMs` (tallyingResolver).
 */
export function resolveReferenceSure(ref: Reference, unsureMs: number = TTL_MS, arrivals?: Arrivals): Promise<Resolved> {
  const key = entryKey(ref)
  const now = Date.now()
  sweep(now)
  const hit = cache.get(key)
  if (hit && now - hit.at < TTL_MS && !(hit.unsure && now - (hit.missAt ?? hit.at) >= unsureMs)) return hit.event
  drop(key)
  const event = fetchReference(ref, arrivals).catch((): Resolved => ({ event: null, sure: false }))
  const entry: Kept = { at: now, event, size: 0 }
  cache.set(key, entry)
  // Its size is known once it lands: counted then, if it is still the one kept. A miss that is not
  // sure is marked, with when it came back.
  void event.then((r) => {
    if (cache.get(key) !== entry) return
    // Not a miss, nor the newest for sure: nobody waited for the rest to come.
    if (r.cut) { drop(key); return }
    if (!r.event) { if (!r.sure) { entry.unsure = true; entry.missAt = Date.now() } return }
    entry.size = encoder.encode(JSON.stringify(r.event)).length
    keptBytes += entry.size
    sweep(Date.now())
  })
  return event
}

/** The event a reference names, or null. Pass to unbag as its resolver. */
export function resolveReference(ref: Reference, arrivals?: Arrivals): Promise<NostrEvent | null> {
  return resolveReferenceSure(ref, TTL_MS, arrivals).then((r) => r.event)
}

/**
 * A resolver for unbag that counts, in `tally.unsure`, the references it gave null for without a whole read:
 * a bag opened with it and `unsure > 0` is missing entries a later ask may find (hooks/useDiscovery.ts).
 */
export function tallyingResolver(tally: { unsure: number }): (ref: Reference, arrivals?: Arrivals) => Promise<NostrEvent | null> {
  return (ref, arrivals) => resolveReferenceSure(ref, UNSURE_MISS_MS, arrivals).then((r) => {
    // Cut off by this reading's own limit, it is left out, not missing.
    if (!r.event && !r.sure && !(r.cut && arrivals?.spent)) tally.unsure++
    return r.event
  })
}

/** Forget a cached answer, for example after publishing the object it names. */
export function forgetReference(ref: Reference): void {
  drop(entryKey(ref))
}

/** Forget every cached answer, and say how many there were: in tests, where `bytes` sets the bound. */
export function forgetReferences(bytes: number = REFERENCES_KEPT_BYTES): number {
  const n = cache.size
  cache.clear()
  keptBytes = 0
  budget = bytes
  return n
}

/** How much the cache holds, for tests: how many answers, and the bytes of the events among them. */
export function referencesKept(): { count: number; bytes: number } {
  return { count: cache.size, bytes: keptBytes }
}
