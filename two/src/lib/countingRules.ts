/**
 * countingRules.ts: the counting rules Cyberspace's numbers share, in one
 * place, so a number means the same wherever it is shown: the TV ticker, the
 * CYBERSPACE STATS break (lib/tv/cyberspaceStats), and the badges, which are
 * these numbers with a threshold (onosendai/badges/ACHIEVEMENTS-PLAN.md; a
 * board is a badge's number ranked, tv-leaderboards-design.md 2.2).
 *
 * Pure: no relay, no store, no clock. Every rule takes the public events it
 * counts and the moment `t` (unix seconds) it counts as of; an event signed
 * after `t` does not exist for it.
 *
 * | Rule | Counts | Badge |
 * |---|---|---|
 * | chainLength | valid actions on the current chain, the spawn included; on the board, only up to where the relay's rules stop it (keyChains `relayList`) | the LONGEST CHAIN board and the ticker (not a badge) |
 * | chainDistance | gibsons the current chain moved: the straight lengths of its valid hops and sidesteps, summed (keyChains `chainDistance`, with the same relay stop) | LONGEST CHAIN by distance (D2, see below) |
 * | bestChainLength | valid actions on the best (longest) of all the key's chains, the spawn included | CHAIN, before 2026-12-18 (chainBadgeTier keeps what it earned) |
 * | bestChainDistance | gibsons the best of all the key's chains moved | CHAIN (chainBadgeTier, CHAIN_BADGE_GIBSONS) |
 * | respawnCount | spawns after the first whose chain went on to a valid hop | PHOENIX |
 * | activeKeys | keys with a valid action in a window | REGULAR's "valid action" |
 * | bagsHidden | live sealed bags, distinct d, at most 5 a UTC day | STASH |
 * | objectsPublished | live public objects, distinct shape, 8+ vertices, at most 10 a UTC day | BUILDER |
 * | arrivalTimes | each key's first v2 spawn, or for a tagged spawn its chain's first untagged action | the ticker's AVATARS, NEW ARRIVALS |
 *
 * Two owner rulings (arkinox, 2026-10-31), both raised in the review of
 * #537: the LONGEST CHAIN board counts the current chain (chainLength), and
 * the CHAIN badge counts the best chain the key ever reached
 * (bestChainLength), two separate rules; and a respawn counts for PHOENIX
 * and MOST RESPAWNS only when its chain goes on to a valid hop, as the badge
 * catalog says, not to any valid action (respawnCount).
 *
 * These rules check no proof (lib/events: this client is a viewer). A caller
 * that wants a verifier's answer about old hops passes its events through
 * dropUnlistedV1Hops first; CYBERSPACE STATS does.
 *
 * What these rules never read or return: a place. No coordinate, sector,
 * height, hint or lookup id is part of any answer here, only keys and counts
 * (design 3.3 L1, L2; the standing rule never to infer bag locations).
 *
 * What these rules never count: an event its publisher asked not to be
 * broadcast (spec §8.13, lib/noBroadcast: a tutorial's events; owner,
 * 2026-11-14: TV "will simply not broadcast any event carrying that tag").
 * The tag never changes validity, so a chain is built and judged with every
 * event, tagged or not, and only the counting leaves the tagged ones out: a
 * chain's length is its untagged valid actions, a tagged spawn is no respawn
 * and a tagged hop no hop for PHOENIX, a tagged action makes no key active,
 * a tagged bag or object is not counted, and a key whose spawn is tagged
 * arrives with its first untagged action on that chain (arrivalTimes).
 * Cyberspace TV is the only caller today. The badges are not built yet:
 * whether a badge, the player's own record, counts tutorial actions is a
 * question for when they are (spec §8.13 lets a reader that is not a
 * broadcaster count them), and such a caller would need these rules to take
 * the tagged events as an option.
 */

import type { Position } from './space'
import { canonicalGeometryText } from 'sno-core/fingerprint'
import { fromPayload } from 'sno-core/shards'
import { countsThrough } from './chainStop'
import { ACTION_KIND, buildChain, firstBreak, type ActionEvent, type NostrEvent } from './events'
import { HIDDEN_KIND, OBJECT_KIND } from './hidden'
import { noBroadcast } from './noBroadcast'

/** One UTC day, seconds. */
export const DAY_S = 24 * 60 * 60
/** One week, seconds: a rolling seven days. */
export const WEEK_S = 7 * DAY_S
/** STASH: at most this many bags a UTC day count. */
export const BAGS_PER_DAY = 5
/** BUILDER: at most this many objects a UTC day count, each with at least this many vertices. */
export const OBJECTS_PER_DAY = 10
export const OBJECT_MIN_VERTICES = 8
/** The deletion kind (NIP-09). */
export const DELETION_KIND = 5

const hasTag = (e: { tags: string[][] }, name: string): boolean => e.tags.some((t) => t[0] === name)
const tagOf = (e: { tags: string[][] }, name: string): string | undefined => e.tags.find((t) => t[0] === name)?.[1]
const utcDay = (t: number): number => Math.floor(t / DAY_S)

/** A v2 movement event: kind 3333 with no `version` tag (v1 carried one; the ticker's own test, lib/tv/stats). */
export function isV2Action(e: NostrEvent): boolean {
  return e.kind === ACTION_KIND && !hasTag(e, 'version')
}

/** The genesis and previous an event names: the link a fork shares. */
const linkOf = (e: NostrEvent): string =>
  `${e.tags.find((t) => t[0] === 'e' && t[3] === 'genesis')?.[1]}:${e.tags.find((t) => t[0] === 'e' && t[3] === 'previous')?.[1]}`

/**
 * The events without the hops a verifier rejects on sight: a version 1 hop (no
 * `mn` and no `mp`) whose id is not on the list (spec 5.13). Taking one away
 * ends its chain at the event before it (spec 8.7.3), so nothing after it
 * counts and the identity stands where the chain ended, its spawn included.
 * This checks no proof: a hop that carries `mn` and `mp` is not looked at.
 *
 * Taking an event away treats it as if it never existed, and the spec says that
 * only of an inauthentic event (8.7.3). An unlisted hop is signed, so it still
 * counts where its being there decides the chain, and stays in those two cases:
 * - it carries `A spawn` too: it is a spawn, and a newest spawn with a second
 *   `A` tag leaves the chain invalid from it (8.7.3 rule 1, 8.8);
 * - another event names the same genesis and previous: that is a fork, and a
 *   fork kills the chain whichever branch is valid (8.7.3 rule 4).
 */
export function dropUnlistedV1Hops(events: NostrEvent[], listed: ReadonlySet<string>): NostrEvent[] {
  const named = new Map<string, number>()
  for (const e of events) if (e.kind === ACTION_KIND) named.set(linkOf(e), (named.get(linkOf(e)) ?? 0) + 1)
  return events.filter((e) => {
    if (e.kind !== ACTION_KIND || listed.has(e.id) || hasTag(e, 'mn') || hasTag(e, 'mp')) return true
    const actions = e.tags.filter((t) => t[0] === 'A').map((t) => t[1])
    return !actions.includes('hop') || actions.includes('spawn') || named.get(linkOf(e))! > 1
  })
}

/** A v2 spawn: a v2 action carrying `["A", "spawn"]`. */
export function isV2Spawn(e: NostrEvent): boolean {
  return isV2Action(e) && e.tags.some((t) => t[0] === 'A' && t[1] === 'spawn')
}

/** Every v2 action, by its author: what each key's chains are built from. */
export function actionsByAuthor(events: Iterable<NostrEvent>): Map<string, NostrEvent[]> {
  const out = new Map<string, NostrEvent[]>()
  for (const e of events) {
    if (!isV2Action(e)) continue
    const list = out.get(e.pubkey)
    if (list) list.push(e)
    else out.set(e.pubkey, [e])
  }
  return out
}

/**
 * How many entries of a built chain are valid, the spawn included: none when
 * the chain forked (a fork ends the whole chain, ruling 2026-10-08) or its
 * spawn is broken, else every entry before the first that breaks a rule
 * (lib/events firstBreak). A gap needs no rule of its own: buildChain's walk
 * cannot cross an event it does not have, so the chain ends at the event
 * before the gap.
 */
export function validPrefixLength(chain: ActionEvent[]): number {
  if (chain.length === 0 || chain[0].fork) return 0
  const broken = firstBreak(chain)
  return broken ? broken.index : chain.length
}

/** The ids of the events that carry the no-broadcast tag (spec §8.13): never counted, though their chains stand. */
export function taggedIds(events: Iterable<NostrEvent>): Set<string> {
  const out = new Set<string>()
  for (const e of events) if (noBroadcast(e)) out.add(e.id)
  return out
}

/** How many of a chain's first `upTo` entries count: those not tagged no-broadcast. */
export function shownCount(chain: ActionEvent[], upTo: number, tagged: ReadonlySet<string>): number {
  if (tagged.size === 0) return Math.min(upTo, chain.length)
  let n = 0
  for (let i = 0; i < upTo && i < chain.length; i++) if (!tagged.has(chain[i].id)) n++
  return n
}

/** The events signed at or before `t`. */
function asOf(events: NostrEvent[], t: number): NostrEvent[] {
  return t === Infinity ? events : events.filter((e) => e.created_at <= t)
}

/**
 * LONGEST CHAIN, the board: the valid actions on `pubkey`'s CURRENT chain as
 * of `t` (ruling 2026-10-31: the board is the current chain; the CHAIN
 * badge's best chain is bestChainLength). The current chain is the newest
 * spawn by the key itself, followed forward by `previous` links through
 * every event whose genesis names it, whatever its `A` (spec 8.7.3,
 * lib/events buildChain). The board and the ticker's CHAIN OF n ACTIONS
 * count by this rule without reading whole chains (lib/tv/chainTally,
 * lib/tv/tickerChain), checked against this function. A respawn starts it
 * again from 1.
 *
 * Only untagged actions count (spec §8.13): a tutorial's moves stay on the
 * chain and keep it valid, and the board counts what came after.
 */
export function chainLength(events: NostrEvent[], pubkey: string, t: number = Infinity): number {
  const own = asOf(events, t).filter(isV2Action)
  const chain = buildChain(own, pubkey)
  return shownCount(chain, validPrefixLength(chain), taggedIds(own))
}

/** A key's v2 spawns as of `t`, oldest first (ties by id, the larger later, as NIP-01 orders them newest first). */
export function spawnsOf(events: NostrEvent[], pubkey: string, t: number = Infinity): NostrEvent[] {
  return asOf(events, t)
    .filter((e) => e.pubkey === pubkey && isV2Spawn(e))
    .sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/** The genesis an event's `e` tag marks, if any. */
function genesisOf(e: NostrEvent): string | undefined {
  return e.tags.find((t) => t[0] === 'e' && t[3] === 'genesis')?.[1]
}

/**
 * The chain one spawn starts, as of `t`, whether or not it is the key's
 * newest: built from that spawn and the events naming it as their genesis
 * alone, so buildChain's newest spawn is this one.
 */
export function chainFrom(events: NostrEvent[], spawn: NostrEvent, t: number = Infinity): ActionEvent[] {
  const own = asOf(events, t).filter((e) => e.pubkey === spawn.pubkey && isV2Action(e) && (e.id === spawn.id || genesisOf(e) === spawn.id))
  return buildChain(own, spawn.pubkey)
}

/**
 * The CHAIN badge's number: the valid actions on the BEST chain `pubkey`
 * ever reached as of `t`, the longest valid prefix of any of its chains, the
 * spawn included (badge catalog: "any one chain of the identity"; ruling
 * 2026-10-31). Unlike chainLength (the board's current chain), a respawn
 * never lowers it: a chain left behind keeps the length it reached. Each
 * chain is counted as chainLength counts one: a fork ends it, a gap stops
 * it, only its valid prefix counts.
 */
export function bestChainLength(events: NostrEvent[], pubkey: string, t: number = Infinity): number {
  const tagged = taggedIds(events)
  let best = 0
  for (const s of spawnsOf(events, pubkey, t)) {
    const chain = chainFrom(events, s, t)
    best = Math.max(best, shownCount(chain, validPrefixLength(chain), tagged))
  }
  return best
}

// ---------------------------------------------------------------------------
// CHAIN BY DISTANCE (movement anchoring D2, arkinox, RULED 2026-12-18)
//
// A walk publishes a movement action when it stops, every 10 s while it keeps
// moving and at walls (store/useWalk.ts, lib/walkAnchor.ts), where it
// published one every 1.3 to 1.8 s before. Counted by actions, the same walk
// would now be worth about a sixth of what it was, so the CHAIN badge and the
// LONGEST CHAIN board count the DISTANCE a chain moved instead: the sum of
// its hops' straight lengths, in gibsons, which a walk is worth however it is
// published.
//
// | What | Counts | Not counted |
// |---|---|---|
// | a hop, a sidestep | the straight length from where the chain stood to its `C` (hopGibsons) | one past the valid prefix, or tagged no-broadcast (spec §8.13) |
// | a spawn, an enter-hyperspace, a hyperjump, a virtual bracket | nothing: they move no one along the chain by walking | |
// | a hop that changes plane | nothing (no straight line joins two planes) | |
//
// The CHAIN badge's tiers, converted once (CHAIN_BADGE_GIBSONS): the action
// tiers of the badge catalog (10, 100, 1,000 actions) times the median hop,
// 2 gibsons (movement-rate FINDINGS, 2026-12-18), so 20, 200 and 2,000
// gibsons, and a chain earns a tier by either measure (chainBadgeTier), so a
// level reached by actions before anchoring is never lost. No CHAIN badge has
// been issued yet (badges are planned, not built), so nothing on record moves.
//
// Like every rule here, a distance is a number, never a place: no coordinate
// is returned.

/** The median hop of the walks counted before anchoring, gibsons (movement-rate FINDINGS, 2026-12-18): what one action was worth. */
export const MEDIAN_HOP_GIBSONS = 2
/** The CHAIN badge's tiers as the badge catalog had them, in valid actions on one chain. */
export const CHAIN_BADGE_ACTIONS: readonly number[] = [10, 100, 1000]
/** The CHAIN badge's tiers by distance, gibsons along one chain: each action tier times MEDIAN_HOP_GIBSONS. */
export const CHAIN_BADGE_GIBSONS: readonly number[] = CHAIN_BADGE_ACTIONS.map((n) => n * MEDIAN_HOP_GIBSONS)

/**
 * The CHAIN tier a key has reached, 0 for none, 1 to 3: the highest reached
 * by distance (`gibsons`, bestChainDistance) or by actions (`actions`,
 * bestChainLength), so a tier earned by actions before anchoring stays.
 */
export function chainBadgeTier(gibsons: number, actions: number): number {
  let tier = 0
  for (let i = 0; i < CHAIN_BADGE_GIBSONS.length; i++) if (gibsons >= CHAIN_BADGE_GIBSONS[i] || actions >= CHAIN_BADGE_ACTIONS[i]) tier = i + 1
  return tier
}

/** The straight length from `a` to `b`, gibsons. Exact differences first (coordinates are 85-bit), then a float length. */
export function hopGibsons(a: Position, b: Position): number {
  return Math.hypot(Number(b.x - a.x), Number(b.y - a.y), Number(b.z - a.z))
}

/** The gibsons a built chain moved in its first `upTo` entries, its tagged ones left out (the table above). */
export function distanceOf(chain: ActionEvent[], upTo: number, tagged: ReadonlySet<string>): number {
  let d = 0
  for (let i = 1; i < upTo && i < chain.length; i++) {
    const e = chain[i]
    if (e.role !== 'base' || (e.type !== 'hop' && e.type !== 'sidestep') || tagged.has(e.id)) continue
    const was = chain[i - 1]
    if (was.plane !== e.plane) continue
    d += hopGibsons(was.position, e.position)
  }
  return d
}

/** LONGEST CHAIN by distance: the gibsons `pubkey`'s CURRENT chain moved as of `t`, along its valid prefix (chainLength's chain). */
export function chainDistance(events: NostrEvent[], pubkey: string, t: number = Infinity): number {
  const own = asOf(events, t).filter(isV2Action)
  const chain = buildChain(own, pubkey)
  return distanceOf(chain, validPrefixLength(chain), taggedIds(own))
}

/** The CHAIN badge's distance: the gibsons the BEST of `pubkey`'s chains moved as of `t` (bestChainLength's chains). */
export function bestChainDistance(events: NostrEvent[], pubkey: string, t: number = Infinity): number {
  const tagged = taggedIds(events)
  let best = 0
  for (const s of spawnsOf(events, pubkey, t)) {
    const chain = chainFrom(events, s, t)
    best = Math.max(best, distanceOf(chain, validPrefixLength(chain), tagged))
  }
  return best
}

/**
 * Whether a chain goes on, within its first `valid` entries (its valid
 * prefix), to a valid hop after its spawn: what PHOENIX asks of a respawn. On
 * the valid prefix a hop is always a base action (a hop inside a bracket
 * breaks the chain), so a hop there is a valid hop.
 */
export function goesOnToHop(chain: ActionEvent[], valid: number, tagged: ReadonlySet<string> = new Set()): boolean {
  // A tagged spawn is no respawn to count, and a tagged hop no hop (spec §8.13).
  if (chain.length > 0 && tagged.has(chain[0].id)) return false
  for (let i = 1; i < valid; i++) if (chain[i].type === 'hop' && chain[i].role === 'base' && !tagged.has(chain[i].id)) return true
  return false
}

/**
 * MOST RESPAWNS and PHOENIX, "respawned and kept going": the key's spawns
 * after its first, as of `t`, counting a spawn only when its own chain's
 * valid prefix goes on to a valid HOP (ruling 2026-10-31, as the badge
 * catalog says: "a valid hop after the newest one"). A spawn with nothing
 * after it, or with only other actions after it (an enter-hyperspace, a
 * sidestep), counts for nothing.
 */
export function respawnCount(events: NostrEvent[], pubkey: string, t: number = Infinity): number {
  const spawns = spawnsOf(events, pubkey, t)
  const tagged = taggedIds(events)
  let n = 0
  for (const s of spawns.slice(1)) {
    const chain = chainFrom(events, s, t)
    if (goesOnToHop(chain, validPrefixLength(chain), tagged)) n++
  }
  return n
}

/**
 * Whether `pubkey` made a valid action in the window (`from`, `to`]: an
 * action on the valid prefix of any of its chains, those chains as they
 * stood at `to`. A spawn is an action; a broken one is not valid.
 */
export function activeIn(events: NostrEvent[], pubkey: string, from: number, to: number): boolean {
  const tagged = taggedIds(events)
  for (const s of spawnsOf(events, pubkey, to)) {
    // A chain whose events all predate the window cannot be active in it.
    const chain = chainFrom(events, s, to)
    const valid = validPrefixLength(chain)
    // A tagged action (spec §8.13) makes no one active.
    for (let i = 0; i < valid; i++) if (chain[i].createdAt > from && chain[i].createdAt <= to && !tagged.has(chain[i].id)) return true
  }
  return false
}

/** Every key with a valid action in the window (`from`, `to`] (activeIn), from every v2 action by author. */
export function activeKeys(byAuthor: Map<string, NostrEvent[]>, from: number, to: number): string[] {
  const out: string[] = []
  for (const [pk, evs] of byAuthor) {
    // Cheap first: nothing signed in the window, nothing to check.
    if (!evs.some((e) => e.created_at > from && e.created_at <= to)) continue
    if (activeIn(evs, pk, from, to)) out.push(pk)
  }
  return out
}

/**
 * Everything the chain rules say of one key as of `t`, each of its chains
 * built once: chainLength, respawnCount, and whether it was active in the
 * week before `t` (activeIn). The same answers as the three functions,
 * which the tests hold it to; this is the one a whole board's worth of keys
 * goes through.
 */
export interface KeyChains {
  /**
   * The CURRENT chain's valid actions (chainLength, the LONGEST CHAIN board);
   * never the best chain (bestChainLength). With `relayList` given, only
   * those up to where the relay's rules stop the chain too (keyChains).
   */
  chainLength: number
  /** The gibsons the same stretch of the current chain moved (chainDistance; with `relayList`, to the same stop). */
  chainDistance: number
  /** Respawns whose chain went on to a valid hop (respawnCount). */
  respawns: number
  /** A valid action in (`t` - WEEK_S, `t`]. */
  activeWeek: boolean
}

/**
 * `relayList`, when given (null included), counts the current chain the way
 * ONOSENDAI's own chain checks do since 2026-11-12 (lib/chainStop.ts
 * countsThrough, the owner's 2026-11-13 follow-up for LONGEST CHAIN): only
 * up to its first structural break or proof the relay's rules reject (a hop
 * with one of mn and mp, a version 1 sidestep or ride off its list, a
 * version 1 hop off the 5.13 list, which is `relayList`; null when it could
 * not load, and then such a hop is taken as it stands). A linear scan more
 * over the current chain, none over the others. Respawns and the active week
 * count as before.
 */
export function keyChains(events: NostrEvent[], pubkey: string, t: number = Infinity, relayList?: ReadonlySet<string> | null): KeyChains {
  const mine = asOf(events, t).filter((e) => e.pubkey === pubkey && isV2Action(e))
  const tagged = taggedIds(mine)
  const spawns = mine.filter(isV2Spawn).sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  // Each event under the spawn it names, once.
  const under = new Map<string, NostrEvent[]>()
  for (const e of mine) {
    const g = genesisOf(e)
    if (!g || isV2Spawn(e)) continue
    const list = under.get(g)
    if (list) list.push(e)
    else under.set(g, [e])
  }
  let respawns = 0
  let activeWeek = false
  let current = 0
  let distance = 0
  spawns.forEach((s, i) => {
    const chain = buildChain([s, ...(under.get(s.id) ?? [])], pubkey)
    const valid = validPrefixLength(chain)
    if (i > 0 && goesOnToHop(chain, valid, tagged)) respawns++
    // The newest spawn, in NIP-01's order (lib/events newestSpawn), is the last of the oldest-first list.
    // Its untagged actions only (spec §8.13): the chain is judged whole, then counted.
    if (i === spawns.length - 1) {
      const end = relayList === undefined ? valid : countsThrough(chain, relayList).end
      current = shownCount(chain, end, tagged)
      distance = distanceOf(chain, end, tagged)
    }
    if (!activeWeek) for (let k = 0; k < valid; k++) if (chain[k].createdAt > t - WEEK_S && chain[k].createdAt <= t && !tagged.has(chain[k].id)) { activeWeek = true; break }
  })
  return { chainLength: current, chainDistance: distance, respawns, activeWeek }
}

/**
 * Each key's first v2 spawn time (the ticker's AVATARS IN CYBERSPACE and NEW
 * ARRIVAL). A spawn tagged no-broadcast (spec §8.13: a first arrival's
 * tutorial) is not an arrival to show; such a key arrives with its first
 * untagged action on that spawn's chain, any v2 action naming the spawn as
 * its genesis, so a new player is counted once the tutorial is behind them,
 * or at the first move made with its card folded (owner, 2026-11-14: the tag
 * pauses while the card is minimized; TV shows that move, so it arrives).
 * Only what `events` holds can say so: a key with nothing untagged in hand
 * has not arrived.
 */
export function arrivalTimes(events: Iterable<NostrEvent>, alsoHeld?: ReadonlyMap<string, string>): Map<string, number> {
  const list = [...events]
  // `alsoHeld`: tagged spawns already known (by id, with their keys) that `events` may not hold, only their chains' actions (lib/tv/stats loadCensus).
  const held = new Map([...(alsoHeld ?? []), ...taggedSpawns(list)])
  const first = new Map<string, number>()
  const arrive = (e: NostrEvent): void => { first.set(e.pubkey, Math.min(first.get(e.pubkey) ?? Infinity, e.created_at)) }
  for (const e of list) {
    if (!isV2Action(e) || noBroadcast(e)) continue
    if (isV2Spawn(e)) { arrive(e); continue }
    const g = genesisOf(e)
    if (g !== undefined && held.get(g) === e.pubkey) arrive(e)
  }
  return first
}

/** The tagged v2 spawns among `events` (spec §8.13), by id, with their keys: the ones arrivalTimes cannot count from themselves. */
export function taggedSpawns(events: Iterable<NostrEvent>): Map<string, string> {
  const out = new Map<string, string>()
  for (const e of events) if (isV2Spawn(e) && noBroadcast(e)) out.set(e.id, e.pubkey)
  return out
}

/** How many keys first spawned in the window (`from`, `to`]. */
export function arrivalsIn(arrivals: Map<string, number>, from: number, to: number): number {
  let n = 0
  for (const at of arrivals.values()) if (at > from && at <= to) n++
  return n
}

/** What a deletion (NIP-09 kind 5) names: its author, when, and the ids and addresses it deletes. */
export interface Deletion {
  id: string
  pubkey: string
  createdAt: number
  ids: string[]
  addresses: string[]
}

/** A kind 5 as a Deletion, or null for any other kind. */
export function deletionOf(e: NostrEvent): Deletion | null {
  if (e.kind !== DELETION_KIND) return null
  return {
    id: e.id,
    pubkey: e.pubkey,
    createdAt: e.created_at,
    ids: e.tags.filter((t) => t[0] === 'e' && t[1]).map((t) => t[1]),
    addresses: e.tags.filter((t) => t[0] === 'a' && t[1]).map((t) => t[1]),
  }
}

/** An addressable event as the rules need it: whose, which `d`, when, and its id. */
export interface Addressed {
  id: string
  kind: number
  pubkey: string
  d: string
  createdAt: number
  /** It carries the no-broadcast tag (spec §8.13): it stands as the newest of its address, and is never counted. */
  noBroadcast?: boolean
}

/**
 * Whether one of the author's own deletions, signed at or before `t`, takes
 * `e` away: by its id, or by its address when the deletion is no older than
 * it (NIP-09: an address deletes every version up to the deletion's time).
 */
export function deleted(e: Addressed, deletions: Deletion[], t: number = Infinity): boolean {
  const address = `${e.kind}:${e.pubkey}:${e.d}`
  return deletions.some((x) => x.pubkey === e.pubkey && x.createdAt <= t && (x.ids.includes(e.id) || (x.addresses.includes(address) && x.createdAt >= e.createdAt)))
}

/** The newest of each (pubkey, d) as of `t`, ties to the larger id: what a relay keeps of an addressable event. */
export function newestPerAddress<T extends Addressed>(list: Iterable<T>, t: number = Infinity): T[] {
  const best = new Map<string, T>()
  for (const e of list) {
    if (e.createdAt > t) continue
    const k = `${e.pubkey}:${e.d}`
    const have = best.get(k)
    if (!have || e.createdAt > have.createdAt || (e.createdAt === have.createdAt && e.id > have.id)) best.set(k, e)
  }
  return [...best.values()]
}

/** How many of `times` count when at most `cap` a UTC day do. */
export function cappedPerDay(times: number[], cap: number): number {
  const perDay = new Map<number, number>()
  for (const t of times) perDay.set(utcDay(t), (perDay.get(utcDay(t)) ?? 0) + 1)
  let n = 0
  for (const k of perDay.values()) n += Math.min(cap, k)
  return n
}

/** A bag (kind 33330) as STASH reads it: no place, no hint, no height, only that it is sealed. */
export interface BagRecord extends Addressed {
  /** It carries an `encrypted` tag: a sealed bag. */
  sealed: boolean
}

/** A kind 33330 as a BagRecord, or null. */
export function bagRecord(e: NostrEvent): BagRecord | null {
  if (e.kind !== HIDDEN_KIND) return null
  return { id: e.id, kind: e.kind, pubkey: e.pubkey, d: tagOf(e, 'd') ?? '', createdAt: e.created_at, sealed: hasTag(e, 'encrypted'), ...(noBroadcast(e) ? { noBroadcast: true } : {}) }
}

/**
 * MOST BAGS HIDDEN, the STASH badge's number, per author: live sealed bags
 * (the newest version of each `d`, not deleted, carrying `encrypted`), so
 * distinct `d`, and at most BAGS_PER_DAY a UTC day count.
 */
export function bagsHidden(bags: Iterable<BagRecord>, deletions: Deletion[], t: number = Infinity): Map<string, number> {
  const times = new Map<string, number[]>()
  for (const b of newestPerAddress(bags, t)) {
    if (!b.sealed || b.noBroadcast || deleted(b, deletions, t)) continue
    times.set(b.pubkey, [...(times.get(b.pubkey) ?? []), b.createdAt])
  }
  return new Map([...times].map(([pk, ts]) => [pk, cappedPerDay(ts, BAGS_PER_DAY)]))
}

/** An object (kind 33331) as BUILDER reads it: public or not, how many vertices, and its shape's canonical hash. */
export interface ObjectRecord extends Addressed {
  /** No `encrypted` tag: published in the open. */
  open: boolean
  /** Its vertex count, or 0 when its payload does not read. */
  vertices: number
  /** A hash of sno-core's canonical geometry text, or null when it does not read. */
  shape: string | null
}

/** A 53-bit hash of a string (cyrb53), hex: enough to tell shapes apart without keeping their text. */
export function shapeHash(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)
}

/** A kind 33331 as an ObjectRecord, or null. Its payload is read once, here, and not kept. */
export function objectRecord(e: NostrEvent): ObjectRecord | null {
  if (e.kind !== OBJECT_KIND) return null
  const d = tagOf(e, 'd') ?? ''
  const base = { id: e.id, kind: e.kind, pubkey: e.pubkey, d, createdAt: e.created_at, open: !hasTag(e, 'encrypted'), ...(noBroadcast(e) ? { noBroadcast: true } : {}) }
  if (!base.open) return { ...base, vertices: 0, shape: null }
  try {
    const model = fromPayload(JSON.parse(e.content), `${e.pubkey}:${d}`)
    if (!model) return { ...base, vertices: 0, shape: null }
    return { ...base, vertices: model.vertices.length, shape: shapeHash(canonicalGeometryText(model)) }
  } catch {
    return { ...base, vertices: 0, shape: null }
  }
}

/**
 * MOST OBJECTS PUBLISHED, the BUILDER badge's number, per author: live public
 * objects (the newest version of each `d`, not deleted, no `encrypted`, not
 * the old `avatar` slot), each a new shape (distinct canonical geometry, the
 * earliest of a shape counting) with at least OBJECT_MIN_VERTICES vertices,
 * and at most OBJECTS_PER_DAY a UTC day.
 */
export function objectsPublished(objects: Iterable<ObjectRecord>, deletions: Deletion[], t: number = Infinity): Map<string, number> {
  const kept = newestPerAddress(objects, t)
    .filter((o) => o.open && !o.noBroadcast && o.d !== 'avatar' && o.shape !== null && o.vertices >= OBJECT_MIN_VERTICES && !deleted(o, deletions, t))
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
  const shapes = new Map<string, Set<string>>()
  const times = new Map<string, number[]>()
  for (const o of kept) {
    const seen = shapes.get(o.pubkey) ?? new Set<string>()
    if (seen.has(o.shape!)) continue
    seen.add(o.shape!)
    shapes.set(o.pubkey, seen)
    times.set(o.pubkey, [...(times.get(o.pubkey) ?? []), o.createdAt])
  }
  return new Map([...times].map(([pk, ts]) => [pk, cappedPerDay(ts, OBJECTS_PER_DAY)]))
}
