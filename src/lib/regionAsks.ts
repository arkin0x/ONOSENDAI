/**
 * regionAsks.ts: the questions about regions' bags asked lately, running or
 * answered, that a discovery scan shares rather than asks again
 * (hooks/useDiscovery.ts askShared). Here and not in the hook, so a single
 * region asked for by name (store/useShards.ts rescan) can put its newer
 * answer above a shared older one, and the hook's resets can let them all go.
 */

import { troubleOf } from './relay'
import type { RelayAnswer } from './relayOutcome'

/**
 * How long a region the relays answered for stays answered while you are
 * still in it. A scan runs at every crossing of the smallest cube, which in
 * WALK is every landed step, and it asked the relays again for every bag in
 * all thirteen cubes around you: the twelve larger ones unchanged, so the
 * same bags came back over and over (arkinox, 2026-11-21: WALK stutters on
 * his phone; his capture shows 200 questions and 5 to 7 MB in every 5 s).
 * Now a scan asks only about the cubes it has not had an answer for in
 * this long, whether you stayed in them or stepped out and back (forgetStale);
 * one you stay in is asked again after it, for what was hidden there
 * meanwhile.
 */
export const ANSWER_FRESH_MS = 60_000

/** A question about some regions, asked once: its answer (one copy of each event), and when it was asked. */
export interface SharedAsk { answers: Promise<RelayAnswer[]>; at: number }

/** The shared questions by region, for one identity and set of relays. */
const shared = new Map<string, SharedAsk>()
let sharedFor = ''

/** The shared questions for these relays (and identity): another set starts with none. */
export function sharedAsksFor(relays: string): Map<string, SharedAsk> {
  if (relays !== sharedFor) { shared.clear(); sharedFor = relays }
  return shared
}

/** Let go of the shared questions about these regions, or of all of them: the next scan asks the relays again. */
export function forgetRegionAsks(lookupIds?: Iterable<string>): void {
  if (!lookupIds) { shared.clear(); forgetRescans(); return }
  for (const id of lookupIds) shared.delete(id)
}

/** Each event once across the relays' answers, in the first answer that has it: every relay sends the same bags. */
function onePerEvent(answers: RelayAnswer[]): RelayAnswer[] {
  const seen = new Set<string>()
  return answers.map((a) => ({ ...a, events: a.events.filter((e) => !seen.has(e.id) && !!seen.add(e.id)) }))
}

/**
 * Ask the relays about these regions, sharing a question already asked about
 * any of them in the last ANSWER_FRESH_MS, still running or answered, instead
 * of asking again. A scan is superseded by the next step's long before the
 * relays answer it, and a superseded scan never counted its regions as
 * answered, so every step of a walk asked about all thirteen cubes again: the
 * same bags, up to 230 KB each, back from every relay, a question per step
 * queued behind the last (owner's phone diag, 2026-12-03: 30 to 150 copies of
 * bags already seen and 5 to 19 MB in every 5 s, the heap growing by about
 * 100 MB in each until a collection of 0.7 to 1.4 s). A question the canonical
 * relay did not answer is not shared: the next scan asks again. A question is
 * let go ANSWER_FRESH_MS after it was asked, whether or not a scan runs, so
 * its answer is not held once you stop. `heard`: every question this scan
 * relies on was answered by the canonical relay; `atOf`: when each region's
 * question was asked, which is how old its answer is.
 */
export function askShared(map: Map<string, SharedAsk>, regions: readonly string[], ask: (lookupIds: string[]) => Promise<RelayAnswer[]>, now: number): Promise<{ answers: RelayAnswer[]; heard: boolean; atOf: Map<string, number> }> {
  for (const [id, q] of map) if (now - q.at >= ANSWER_FRESH_MS) map.delete(id)
  const asks = new Set<SharedAsk>()
  const atOf = new Map<string, number>()
  const fresh: string[] = []
  for (const id of regions) {
    const q = map.get(id)
    if (q) { asks.add(q); atOf.set(id, q.at) } else fresh.push(id)
  }
  if (fresh.length > 0) {
    const q: SharedAsk = { answers: ask(fresh).then(onePerEvent), at: now }
    for (const id of fresh) { map.set(id, q); atOf.set(id, now) }
    const drop = (): void => { for (const id of fresh) if (map.get(id) === q) map.delete(id) }
    q.answers.then((answers) => { if (troubleOf(answers) !== null) drop() }, drop)
    setTimeout(drop, ANSWER_FRESH_MS)
    asks.add(q)
  }
  return Promise.all([...asks].map((q) => q.answers)).then((each) => ({ answers: each.flat(), heard: each.every((a) => troubleOf(a) === null), atOf }))
}

/**
 * How long a single region asked for by name after a hop (store/useShards.ts rescan with `reuseFresh`) stays answered.
 * Every landed hop asks about the region it crossed, and with the LOOT profile about each cube at its destination,
 * one question per key: on the owner's phone at block 101 that was 13 to 61 of them in every 5 s of walking
 * (`k33330-#d1`, diag of 2026-12-06), mostly the same regions again, since a walk stays among a few small regions
 * and every destination cube above the scan's height is the same one for step after step.
 *
 * Three minutes, three times the discovery scan's ANSWER_FRESH_MS. A region a hop crossed is asked again only for a
 * bag someone else hid there since the last answer, and nothing opens such a bag with a held key in between (the
 * LOOT list's live subscription only lists it). Three minutes bounds that wait well inside a visit, while a walk that
 * goes to and fro over the same ground (most of a session at a build site) asks about each region about once in
 * that time instead of at every pass. An answer that was not whole is never reused.
 */
export const RESCAN_FRESH_MS = 3 * 60_000

/**
 * The most regions kept at once: past it the oldest asked goes first. A walk at three steps a second meets at most
 * about 540 new regions in RESCAN_FRESH_MS, and answers past the TTL are let go as each new question is noted, so this
 * only bounds the map should something ask far faster than a walk.
 */
export const RESCAN_KEPT_MAX = 1_024

/** A region asked for by name: the question while it runs, then when a whole answer came back. */
interface Rescan { keyHex: string; running: Promise<number> | null; answeredAt: number }
const rescans = new Map<string, Rescan>()
let rescansFor = ''

function rescansOf(scope: string): Map<string, Rescan> {
  if (scope !== rescansFor) { rescans.clear(); rescansFor = scope }
  return rescans
}

/**
 * A question about this region already running, or answered whole within RESCAN_FRESH_MS, for this identity and
 * set of relays (`scope`), with the same key: what to give back instead of asking again. Null: ask.
 */
export function freshRescan(scope: string, lookupId: string, keyHex: string, now: number): Promise<number> | null {
  const r = rescansOf(scope).get(lookupId)
  if (!r || r.keyHex !== keyHex) return null
  if (r.running) return r.running
  // Nothing new to say: the region was read whole a moment ago, and what it held was filed then.
  if (now - r.answeredAt < RESCAN_FRESH_MS) return Promise.resolve(0)
  rescans.delete(lookupId)
  return null
}

/**
 * A question about this region, asked now: shared while it runs, kept as answered once `whole` says so, and let go
 * otherwise (a refusal, a relay not heard from, an error), so the next hop asks again.
 */
export function noteRescan(scope: string, lookupId: string, keyHex: string, asked: Promise<{ found: number; whole: boolean }>, now: () => number = Date.now): Promise<number> {
  const map = rescansOf(scope)
  // Answers past the TTL are let go here, not only when their region is asked again: a walk that never comes back
  // would otherwise keep every region it crossed for the whole visit.
  const at = now()
  for (const [id, r] of map) if (!r.running && at - r.answeredAt >= RESCAN_FRESH_MS) map.delete(id)
  // Newest last: a region asked again moves to the end, so the first is always the oldest asked.
  map.delete(lookupId)
  while (map.size >= RESCAN_KEPT_MAX) map.delete(map.keys().next().value as string)
  const entry: Rescan = { keyHex, running: null, answeredAt: 0 }
  entry.running = asked.then((r) => {
    if (map.get(lookupId) === entry) {
      if (r.whole) { entry.running = null; entry.answeredAt = now() } else map.delete(lookupId)
    }
    return r.found
  }, (err: unknown) => {
    if (map.get(lookupId) === entry) map.delete(lookupId)
    throw err
  })
  map.set(lookupId, entry)
  return entry.running
}

/** How many regions are kept now, for tests. */
export function rescansKept(): number {
  return rescans.size
}

/** Let go of every region asked for by name: the next hop asks again (an identity switched, the relays changed, a reset). */
export function forgetRescans(): void {
  rescans.clear()
}
