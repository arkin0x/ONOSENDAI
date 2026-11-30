/**
 * stats.ts: the numbers on Cyberspace TV's ticker, as of the moment on tape.
 *
 * "a marquee that had stuff like the currently shown sector, user count,
 * shard count, this user's chain length, this user's hidden bags, and other
 * stats" (arkinox, 2026-10-18). Every one of them is as of the tape's time,
 * not today's: the ticker under a shot from September says what September
 * looked like.
 *
 * v2 is small enough to hold whole (census 2026-10-18: 648 spawns, 82 bags,
 * 73 objects, the longest chain 703 actions), so the counts are kept as lists
 * of times and counted by binary search: three questions when TV starts, and
 * one per avatar the first time it is on screen, for its chain, each paged
 * back in time while a relay's answer may have been capped (tape.ts askAll).
 *
 * Bags and objects are addressable: relays keep only each one's newest
 * version, so a bag counts from when it was last changed, not from when it
 * was first hidden. The ticker says BAGS for exactly what the relays still
 * hold.
 */

import { ACTION_KIND, type NostrEvent } from '../events'
import { HIDDEN_KIND, OBJECT_KIND } from '../hidden'
import { DELETION_KIND, newestPerAddress, arrivalTimes, bagRecord, bagsHidden, chainIndex, chainLengthIndexed, deletionOf, isV2Action, isV2Spawn, objectRecord, type BagRecord, type ChainIndex, type Deletion, type ObjectRecord } from '../countingRules'
import type { Filter } from 'nostr-tools'
import { V2_EPOCH, askAll, type Ask } from './tape'
import { noBroadcast } from '../noBroadcast'

/** Times in ascending order, and how many are at or before `t`. */
export function countTo(times: number[], t: number): number {
  let lo = 0
  let hi = times.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

const sorted = (xs: number[]): number[] => xs.sort((a, b) => a - b)

export interface Census {
  /** When each identity first spawned. */
  arrivals: number[]
  /** When each bag on the relays was last sealed. */
  bags: number[]
  /** When each public object was last published. */
  objects: number[]
  /**
   * The bags and objects as the shared counting rules read them (lib/countingRules
   * bagsHidden, objectsPublished), for the CYBERSPACE STATS break: who, which
   * `d`, when, sealed or open, an object's vertex count and shape hash. Never
   * a place.
   */
  bagRecords: BagRecord[]
  objectRecords: ObjectRecord[]
  /** The bag and object deletions (kind 5, scoped by `k`), which those rules apply. */
  deletions: Deletion[]
  /** Each key's first v2 spawn (lib/countingRules arrivalTimes). */
  firstSpawn: Map<string, number>
  /**
   * Every v2 spawn the relays hold (about 600 bytes each, 832 on 2026-11-30):
   * who has a chain, each key's current one and its respawns, for the
   * CYBERSPACE STATS boards (lib/tv/chainTally). Absent in a census made
   * before they were kept.
   */
  spawns?: NostrEvent[]
  /**
   * Spawns tagged no-broadcast (spec §8.13: a first arrival's tutorial) whose
   * key has not arrived yet, by id, with the key and when it was signed: it
   * arrives with its first untagged action on that chain, which the census
   * asks for (HELD_BATCH ids a question) until it comes, or until the spawn
   * is HELD_MAX_AGE_S old. Absent: none.
   */
  heldSpawns?: Map<string, { pubkey: string; at: number }>
  /** When it was read, and last read whole, unix s: a later read asks only for what is new (loadCensus). */
  readAt: number
  wholeAt: number
}

/** How far back a read after the first starts, s, before the last one: a move signed offline is published later than it was signed (review of #537). */
export const READ_OVERLAP_S = 24 * 60 * 60
/** How often everything is read whole again, s: for one signed earlier than READ_OVERLAP_S before it was published. */
export const READ_WHOLE_S = 24 * 60 * 60
/** How many tagged spawns' chains one question asks after (by `#e`). */
export const HELD_BATCH = 100
/**
 * How long a tagged spawn's chain is asked after, s: two weeks, NEW ARRIVALS'
 * window and the week before it. A key that has done nothing untagged by
 * then (left during the tutorial without a move made with its card folded,
 * which goes out untagged) is not asked after again, and so is never
 * counted, unless it spawns again untagged.
 */
export const HELD_MAX_AGE_S = 14 * 24 * 60 * 60

const byId = <T extends { id: string }>(...lists: T[][]): T[] => [...new Map(lists.flat().map((x) => [x.id, x])).values()]

/**
 * The census: whole the first time (or with no `prev`) and once a
 * READ_WHOLE_S, otherwise only what is new since `prev` was read, less
 * READ_OVERLAP_S, merged into it by id (review of #537: every count read it
 * all again). Spawns from V2_EPOCH. Bags and objects are addressable, so the
 * counts are of the newest of each address, as the relays keep them.
 */
export async function loadCensus(ask: Ask, prev: Census | null = null, nowS: number = Math.floor(Date.now() / 1000)): Promise<Census> {
  const whole = !prev || nowS - prev.wholeAt >= READ_WHOLE_S
  const since = whole ? undefined : prev.readAt - READ_OVERLAP_S
  const at = (f: Filter): Filter => (since === undefined ? f : { ...f, since })
  const [spawns, bags, objects, deletions] = await Promise.all([
    askAll(ask, at({ kinds: [ACTION_KIND], '#A': ['spawn'], since: since ?? V2_EPOCH })),
    askAll(ask, at({ kinds: [HIDDEN_KIND] })),
    askAll(ask, at({ kinds: [OBJECT_KIND] })),
    // Scoped by `k`: a bare kind 5 read pages through all of nostr (tv-leaderboards-design 1.1).
    askAll(ask, at({ kinds: [DELETION_KIND], '#k': [String(HIDDEN_KIND), String(OBJECT_KIND)] })),
  ])
  const keep = whole ? null : prev
  // An arrival once seen stands, a whole read included: a key that arrived
  // after a tagged spawn has no untagged spawn to be found by again.
  const first = new Map(prev?.firstSpawn ?? [])
  // A key whose spawn is tagged arrives with its first untagged action on
  // that chain (lib/countingRules arrivalTimes): those chains are asked for,
  // by the spawn ids they name, only while their key has not arrived and the
  // spawn is under HELD_MAX_AGE_S old.
  const arrive = (got: Map<string, number>): void => { for (const [pk, t] of got) first.set(pk, Math.min(first.get(pk) ?? Infinity, t)) }
  arrive(arrivalTimes(spawns))
  const tagged = new Map(spawns.filter((e) => isV2Spawn(e) && noBroadcast(e)).map((e) => [e.id, { pubkey: e.pubkey, at: e.created_at }]))
  const held = new Map([...(prev?.heldSpawns ?? []), ...tagged].filter(([, h]) => !first.has(h.pubkey) && nowS - h.at < HELD_MAX_AGE_S))
  const ids = [...held.keys()]
  const batches: string[][] = []
  for (let i = 0; i < ids.length; i += HELD_BATCH) batches.push(ids.slice(i, i + HELD_BATCH))
  const followers = (await Promise.all(batches.map((b) => askAll(ask, at({ kinds: [ACTION_KIND], '#e': b }))))).flat()
  arrive(arrivalTimes(followers, new Map([...held].map(([id, h]) => [id, h.pubkey]))))
  for (const [id, h] of held) if (first.has(h.pubkey)) held.delete(id)
  const bagRecords = byId(keep?.bagRecords ?? [], bags.map(bagRecord).filter((b): b is BagRecord => b !== null))
  const objectRecords = byId(keep?.objectRecords ?? [], objects.map(objectRecord).filter((o): o is ObjectRecord => o !== null))
  return {
    arrivals: sorted([...first.values()]),
    // Never one tagged no-broadcast (spec §8.13): it stands as the newest of its address, and is not counted.
    bags: sorted(newestPerAddress(bagRecords).filter((b) => !b.noBroadcast).map((b) => b.createdAt)),
    // A public object carries its payload in content; a hidden one is sealed.
    objects: sorted(newestPerAddress(objectRecords).filter((o) => o.open && !o.noBroadcast).map((o) => o.createdAt)),
    bagRecords,
    objectRecords,
    deletions: byId(keep?.deletions ?? [], deletions.map(deletionOf).filter((d): d is Deletion => d !== null)),
    firstSpawn: first,
    spawns: byId(keep?.spawns ?? [], spawns.filter(isV2Spawn)),
    heldSpawns: held,
    readAt: nowS,
    wholeAt: whole ? nowS : prev.wholeAt,
  }
}

/** The last count per census, for the marquee, which asks again each time round at the same moment on tape. */
const lastBags = new WeakMap<Census, { t: number; by: Map<string, number> }>()

/**
 * A key's bags hidden as of `t`: MOST BAGS HIDDEN's rule (lib/countingRules
 * bagsHidden, the STASH badge's number), so the ticker's "n BAGS HIDDEN" for
 * the avatar on screen and the CYBERSPACE STATS board count by one rule, each
 * at its own moment. Until 2026-10-30 it counted every bag event the relays
 * held, uncapped.
 */
export function bagsHiddenAt(c: Census, pubkey: string, t: number): number {
  let last = lastBags.get(c)
  if (!last || last.t !== t) {
    last = { t, by: bagsHidden(c.bagRecords, c.deletions, t) }
    lastBags.set(c, last)
  }
  return last.by.get(pubkey) ?? 0
}

/**
 * An identity's v2 actions, as the ticker's CHAIN OF n ACTIONS counts them:
 * every one it signed, read once the first time it is on screen, so its
 * chain length at any moment on tape is one rule away (chainLengthAt).
 */
export interface ChainHistory {
  pubkey: string
  events: NostrEvent[]
  /** Its chains, each walked once (lib/countingRules chainIndex): made as it loads, never in a paint. */
  index?: ChainIndex
}

export async function loadChainHistory(pubkey: string, ask: Ask): Promise<ChainHistory> {
  const events = (await askAll(ask, { kinds: [ACTION_KIND], authors: [pubkey] })).filter((e) => e.pubkey === pubkey && isV2Action(e))
  return { pubkey, events, index: chainIndex(events, pubkey) }
}

/** The last answer per history, for the marquee, which asks again each time round at the same moment on tape. */
const lastLength = new WeakMap<ChainHistory, { t: number; n: number }>()

/**
 * The valid actions on the chain standing at `t`: LONGEST CHAIN's rule
 * (lib/countingRules chainLength), the rule of the CYBERSPACE STATS board too.
 * They can still disagree: the board leaves out version 1 hops not on the list
 * (dropUnlistedV1Hops) and the ticker does not, because that would make every
 * TV viewer fetch the list. The chain is followed by its `previous` links, not
 * counted by time: a fork counts nothing and a gap ends it (until
 * 2026-10-30 this counted every action signed since the latest spawn). From
 * the history's index, a binary search: the marquee asks in a paint frame.
 */
export function chainLengthAt(c: ChainHistory, t: number): number {
  const last = lastLength.get(c)
  if (last && last.t === t) return last.n
  c.index ??= chainIndex(c.events, c.pubkey)
  const n = chainLengthIndexed(c.index, c.events, t)
  lastLength.set(c, { t, n })
  return n
}
