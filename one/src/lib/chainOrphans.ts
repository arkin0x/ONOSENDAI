/**
 * chainOrphans.ts - which of your own incoming events can change the chain
 * in hand, decided by looking ids up, never by building the chain.
 *
 * The owner's tablet, 2026-11-27: about 3,800 moves made on the phone, and
 * the live watch on the tablet's own chain handed over the newest 500 of
 * them. None named a move the tablet had as its previous one, so none could
 * change anything, but each was folded on its own, and each fold built the
 * whole 11,000-event chain twice (the divergence check and the merge) before
 * deciding so: about 197 ms apiece on a server, minutes on a tablet, with the
 * page frozen and the self-check's replies waiting behind it.
 *
 * An event of the chain whose previous event is neither in hand nor among
 * the events arriving with it (an orphan here) cannot be reached from the
 * spawn, so building the chain with it gives the same chain as without it,
 * and it cannot fork the chain in hand either (a fork names an event in
 * hand). It is set aside, and the stretch it hangs from is fetched once, as
 * a whole (lib/selfSync.ts catch-up). A newer spawn always counts: it takes
 * over. A spawn the chain in hand's own spawn beats changes nothing
 * (withoutLosingSpawns). An event of a chain that neither the hand nor the
 * batch has the spawn of changes nothing.
 *
 * Pure, so every row is a test.
 */

import { actionLink, newestSpawn, type NostrEvent } from './events'
import { grownFrom } from './unsent'

/** The ids of `events`, kept per array: the store replaces its array on every change, so one Set serves every fold in between. */
const idSets = new WeakMap<readonly NostrEvent[], ReadonlySet<string>>()

/**
 * `incoming` without the spawns that lose to `spawn`, the first event of the
 * chain in hand (CYBERSPACE_V2.md §8.7.3 rule 1: the newest spawn wins, the
 * largest created_at, and of two in the same second the larger event id). Such a spawn starts a chain the identity has already left, so building
 * the chain with it gives the chain in hand. Every head look asked of the
 * relays hands back every spawn the identity ever signed (chains.ts
 * spawnsFilter), and before this each of those answers missed adoptChain's
 * early return and built the whole chain to learn that nothing changed: about
 * 0.5 s on the owner's 31,000-move chain, frozen mid-walk (owner's desktop
 * diag, 2026-12-04). The same array when nothing is taken out.
 */
export function withoutLosingSpawns(incoming: NostrEvent[], spawn: NostrEvent | undefined): NostrEvent[] {
  if (!spawn) return incoming
  const loses = (ev: NostrEvent): boolean => ev.id !== spawn.id && ev.kind === spawn.kind && ev.pubkey === spawn.pubkey && isSpawn(ev) && newestSpawn([spawn, ev]) === spawn
  return incoming.some(loses) ? incoming.filter((ev) => !loses(ev)) : incoming
}

/**
 * The ids of a chain that is an earlier chain plus a few events at its end: the earlier chain's ids, shared and never
 * changed, and the added ones beside them. Every WALK step makes a new chain array one event longer, and a whole new
 * Set of every id each time was a pass over the chain and a Set of its size left behind as garbage at every step
 * (about 1.8 ms a step on a 10,000-move chain in node; the owner's is 30,000 and more, on a phone). After GROWN_IDS_MAX
 * added ids the whole Set is built once again, so a lookup stays two at most.
 */
class GrownIds implements ReadonlySet<string> {
  constructor(private readonly base: ReadonlySet<string>, private readonly added: ReadonlySet<string>, readonly size: number) {}
  has(id: string): boolean { return this.base.has(id) || this.added.has(id) }
  /** Every id as one Set, built the first time something lists them (nothing on a WALK step does). */
  private whole(): ReadonlySet<string> {
    this.all ??= new Set([...this.base, ...this.added])
    return this.all
  }
  private all: ReadonlySet<string> | undefined
  values(): SetIterator<string> { return this.whole().values() }
  keys(): SetIterator<string> { return this.whole().keys() }
  entries(): SetIterator<[string, string]> { return this.whole().entries() }
  [Symbol.iterator](): SetIterator<string> { return this.whole().values() }
  forEach(fn: (value: string, key: string, set: ReadonlySet<string>) => void, thisArg?: unknown): void {
    for (const id of this.whole()) fn.call(thisArg, id, id, this)
  }
  /** These ids and those of `more`: a new set, this one unchanged. Null once the added ids would pass GROWN_IDS_MAX. */
  grown(more: readonly NostrEvent[]): GrownIds | null {
    if (this.added.size + more.length > GROWN_IDS_MAX) return null
    const added = new Set(this.added)
    let size = this.size
    for (const e of more) if (!this.base.has(e.id) && !added.has(e.id)) { added.add(e.id); size++ }
    return new GrownIds(this.base, added, size)
  }
}

/** How many ids a GrownIds holds beside its shared base before the whole Set is built again. */
export const GROWN_IDS_MAX = 512

/** The chain idsOf answered last, and its ids: the next chain is usually this one plus its newest move. */
let lastIds: { events: readonly NostrEvent[]; ids: ReadonlySet<string> } | null = null

export function idsOf(events: readonly NostrEvent[]): ReadonlySet<string> {
  let ids = idSets.get(events)
  if (!ids) {
    const prev = lastIds
    if (prev && events.length > prev.events.length && grownFrom(prev.events, events)) {
      const more = events.slice(prev.events.length)
      ids = (prev.ids instanceof GrownIds ? prev.ids : new GrownIds(prev.ids, new Set(), prev.ids.size)).grown(more) ?? undefined
    }
    ids ??= new Set(events.map((e) => e.id))
    idSets.set(events, ids)
  }
  lastIds = { events, ids }
  return ids
}

function isSpawn(ev: NostrEvent): boolean {
  return Array.isArray(ev.tags) && ev.tags.some((t) => t[0] === 'A' && t[1] === 'spawn')
}

export interface Sorted {
  /** What may change the chain: new spawns, and events that link to the hand or to another of these. */
  linked: NostrEvent[]
  /** Events of the chain in hand (or of a spawn in the batch) whose previous event is nowhere here. */
  orphans: NostrEvent[]
  /** New events of nothing here (another chain, no links): they change nothing. */
  other: NostrEvent[]
}

/**
 * Sort `incoming` (already only `pubkey`'s, and not in hand) by what it can
 * do to the chain in hand, whose spawn is `genesisId`. Linear in the batch:
 * the links are followed oldest first, so a run of moves that extends the
 * head is linked in one pass, and anything left over is looked at again
 * until nothing more links.
 */
export function sortIncoming(incoming: readonly NostrEvent[], inHand: ReadonlySet<string>, genesisId: string): Sorted {
  const out: Sorted = { linked: [], orphans: [], other: [] }
  const reached = new Set<string>()
  const geneses = new Set<string>(genesisId ? [genesisId] : [])
  let waiting: NostrEvent[] = []
  for (const ev of incoming) {
    if (isSpawn(ev)) {
      out.linked.push(ev)
      reached.add(ev.id)
      geneses.add(ev.id)
    } else {
      waiting.push(ev)
    }
  }
  waiting.sort((a, b) => a.created_at - b.created_at)
  for (;;) {
    const next: NostrEvent[] = []
    for (const ev of waiting) {
      const link = actionLink(ev)
      if (!link || !geneses.has(link.genesisId)) { out.other.push(ev); continue }
      if (inHand.has(link.previousId) || reached.has(link.previousId)) {
        out.linked.push(ev)
        reached.add(ev.id)
      } else {
        next.push(ev)
      }
    }
    if (next.length === waiting.length) { out.orphans.push(...next); break }
    waiting = next
    if (waiting.length === 0) break
  }
  return out
}

/**
 * The newest of `orphans` on the chain `genesisId` that none of the others
 * names as its previous move, if it is newer than the head in hand
 * (`headAt`, its created_at): where another device of yours
 * has got to, to show at once while the stretch before it is fetched.
 */
export function newestOrphan(orphans: readonly NostrEvent[], genesisId: string, headAt: number): NostrEvent | null {
  // By the chain's links first: a move another of them names as its previous
  // is not the head, whatever its second or id (the head and its previous
  // move can share a second: review of #1008).
  const named = new Set<string>()
  for (const ev of orphans) { const link = actionLink(ev); if (link && link.genesisId === genesisId) named.add(link.previousId) }
  let best: NostrEvent | null = null
  for (const ev of orphans) {
    const link = actionLink(ev)
    if (!link || link.genesisId !== genesisId || ev.created_at < headAt || named.has(ev.id)) continue
    if (!best || ev.created_at > best.created_at || (ev.created_at === best.created_at && ev.id > best.id)) best = ev
  }
  return best
}
