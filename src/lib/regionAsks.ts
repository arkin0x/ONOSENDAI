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
  if (!lookupIds) { shared.clear(); return }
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
