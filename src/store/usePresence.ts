/**
 * usePresence.ts — who is in this part of cyberspace, targeted or not.
 *
 * Until now the only people ever drawn were your targets. Cyberspace is
 * 2^85 gibsons on a side; passing an avatar without knowing is the normal
 * case, and the first meeting in it happened only because both people
 * targeted each other by hand. This is the feed that makes the meeting
 * happen on its own.
 *
 * Every action carries its destination's sector on four tags: X, Y and Z per
 * axis and S combined, a sector being 2^30 gibsons on a side (spec §10). A
 * relay indexes single-letter tags, and tag filters combine with AND across
 * tags and OR within one, so one subscription on the three axis tags, each
 * listing your sector and its two neighbors, returns every action landing in
 * the 27 sectors around you. One filter, reissued when you cross a sector.
 * Its answer is only the newest matches, and one busy person (most often
 * you) can fill it, so a full answer is asked again by author
 * (lib/presenceScan.ts), and a search no relay finished is asked again
 * until one does (runScan).
 *
 * Each author's newest action says where they are: the position it leaves
 * them at, which for an enter-virtual is where they entered a game from
 * (spec §8.11). Someone who leaves does not announce it on the
 * neighborhood's filter: their next action lands outside it. So the people
 * here are also watched by author (watchPeople, one live filter over all of
 * them), which hears a hop, a sidestep or a hyperjump out the moment it is
 * published, and someone whose newest action stands elsewhere is dropped
 * (arkinox, 2026-10-21: "I told XOR to go to a different block location,
 * but his avatar stays in its last local position near me"). A backfill
 * only says what someone last did HERE, not that it is still their newest
 * action, so everyone present after one is confirmed by one read by author
 * (confirmPresent). The sweep still asks about anyone quiet for a while, in
 * case a feed missed something.
 *
 * A newest action says where someone is only if their chain is valid up to
 * it. An invalid chain stands at its last valid position, frozen until a
 * respawn (arkinox, 2026-10-07), so each person's chain is read after each
 * newest action, one person at a time, through lib/neighborChains.ts, which
 * keeps each chain and asks only for what is newer. Someone whose chain is
 * broken is placed where it froze, or dropped if that is not here. Until a
 * read comes back, the newest action places them, except that someone known
 * to be frozen stays where they froze unless the new action is a spawn. A
 * read is applied only while it is still about the action the person shows
 * (`actionId`), so a slow read never overrides a newer action or a respawn.
 *
 * Drawing never waits, but counting does (trust then verify, design step 2,
 * ruled 12-25): the sector chip and the arrival chime count someone only once
 * their newest action holds up on its own, its signature and its own proof
 * (lib/headCheck.ts, `head`). A fresh key that posts a forged hop beside you
 * is drawn and never counted or chimed for. Someone already counted stays
 * counted while a new action of theirs is checked, and drops out of the count
 * if it does not hold. A check that hangs or cannot answer yet never leaves
 * anyone uncounted for long: after HEAD_FALLBACK_MS they count as before.
 */

import { create } from 'zustand'
import { coordToXyz, hexToCoord, xyzToSectorId } from 'cyberspace-core'
import type { Filter } from 'nostr-tools/filter'
import { ACTION_KIND, parseAction, type NostrEvent, type ActionType, type ActionEvent } from '../lib/events'
import type { Plane } from 'cyberspace-core'
import { PLACING_ACTIONS, newestActionFilter } from '../lib/chains'
import { cachedVerdict, forgetNeighborChains, forgetNeighborEvents, readChain, type ChainVerdict } from '../lib/neighborChains'
import { onResume, queryEach, subscribe } from '../lib/relay'
import { forgetActors, knownActors, scanNeighborhood, type ScanResult } from '../lib/presenceScan'
import type { Position } from '../lib/space'
import { useCyberspace, type SpectateState } from './useCyberspace'
import { useChat } from './useChat'
import { chime } from '../lib/chime'
import { useMutes } from './useMutes'
import { startViewPresence, stopViewPresence } from './viewPresence'
import { VERDICT_FADE_MS } from '../lib/verdictFade'
import { headCheck, headCheckState, onHeadQueueIdle, type HeadAnswer, type HeadVerdict } from '../lib/headCheck'
import { addSkull } from '../lib/chainSkulls'

export interface Person {
  pubkey: string
  position: Position
  plane: Plane
  /** created_at of the action that put them here. */
  lastActive: number
  type: ActionType
  /** When the relay last confirmed this is still their newest action. */
  checkedAt: number
  /** The id of that newest action: what a chain read must still be about to be applied. */
  actionId: string
  /**
   * Their chain is proven broken by a chain read: `position` is their own
   * key's spawn coordinate, where they stand until they post a new spawn,
   * whatever their newer actions say (ruling 1 of 12-25, back to spawn;
   * checkChain). A newest action whose own proof fails alone moves no one:
   * it leaves them uncounted (`head`), as before.
   */
  frozen?: boolean
  /** When a proven break moved them to their spawn, ms since the epoch: they fade in there after VERDICT_FADE_MS. */
  verdictAt?: number
  /**
   * The head check of their newest action (lib/headCheck.ts): `pass`, and
   * `unknown` (no verdict after HEAD_FALLBACK_MS: counted as before), are
   * counted. Absent while the first check runs. A new action keeps the last
   * verdict until its own check settles.
   */
  head?: HeadVerdict
}

/** A person not heard from for this long is asked about before being kept. */
export const CONFIRM_AFTER_S = 10 * 60
/** How often the sweep that confirms quiet people runs. */
export const SWEEP_EVERY_MS = 5 * 60 * 1000

/** The sector a position is in, as the string the S tag carries. */
export function sectorKey(p: Position): string {
  const s = xyzToSectorId(p.x, p.y, p.z)
  return `${s.sx}-${s.sy}-${s.sz}`
}

/**
 * Most tag filters a relay accepts in one filter. The cyberspace relay
 * (strfry) refuses a filter with more, answering CLOSED "bad req: too many
 * tags in filter", so a query that asks for four never gets an answer
 * (arkinox, 2026-10-08: presence sat on SCANNING everywhere).
 */
export const MAX_TAG_FILTERS = 3

/**
 * The 27 sectors around a position, as one relay filter. Only the three
 * sector tags go to the relay: the action name is checked on arrival
 * instead (ingest drops anything that is not a recognized action), which
 * loses nothing, since an event without sector tags never matches anyway.
 */
export function neighborhoodFilter(p: Position): Filter {
  const s = xyzToSectorId(p.x, p.y, p.z)
  const around = (v: bigint): string[] => [v - 1n, v, v + 1n].map(String)
  return { kinds: [ACTION_KIND], '#X': around(s.sx), '#Y': around(s.sy), '#Z': around(s.sz) }
}

/** Whether a position's sector is within one of the given sector on every axis. */
export function inNeighborhood(p: Position, of: Position): boolean {
  const a = xyzToSectorId(p.x, p.y, p.z)
  const b = xyzToSectorId(of.x, of.y, of.z)
  const near = (u: bigint, v: bigint): boolean => u >= v - 1n && u <= v + 1n
  return near(a.sx, b.sx) && near(a.sy, b.sy) && near(a.sz, b.sz)
}

/**
 * The people PresenceAvatars draws: everyone here in your plane except the
 * avatars something else already draws. You are scene/Avatar's; a target is
 * TargetAvatars'; and the avatar you spectate is scene/Avatar's too, since
 * spectating draws them in your place (useCyberspace focusPubkey).
 *
 * That last one was missing (arkinox, 2026-10-12: "if I spectate XOR while
 * he's sweeping an area, when his new move lands, his avatar appears at the
 * new coordinate AND the previous coordinate, and the previous coordinate
 * LERPS to the new coordinate"). An untargeted XOR was drawn twice: once by
 * Avatar, gliding from his old place, and once here, from the presence feed,
 * which had already put him at his new one. At rest the two sat on the same
 * cell and looked like one; every move pulled them apart.
 */
export function presenceDrawn(
  people: Record<string, Person>,
  skip: { me: string; focus: string; targets: Record<string, unknown>; plane: Plane; muted?: ReadonlySet<string> },
): Person[] {
  // Nor anyone blocked (store/useMutes): still tracked, so an UNBLOCK draws them at once.
  return Object.values(people).filter((p) =>
    p.pubkey !== skip.me && p.pubkey !== skip.focus && !skip.targets[p.pubkey] && p.plane === skip.plane && !skip.muted?.has(p.pubkey))
}

/**
 * The people last seen here, kept on the device per identity, so a reload
 * draws them at once where they last stood instead of after the relay
 * answers (arkinox, 2026-10-12: "when I refresh the page XOR disappears until
 * it loads. then he's next to me again. his should be cached. shouldn't need
 * to reload every time"). localStorage, as the profile cache is: it is read
 * synchronously when the neighborhood is entered, so the first frame has
 * them. The relay then refreshes them as before; a newer position glides
 * there (lib/avatarLerp.ts), and anyone gone is dropped by the sweep, which
 * runs on the seeded people as soon as the backfill is in.
 */
export const PRESENCE_CACHE_PREFIX = 'onosendai:presence:'
/** Someone the relay has not confirmed for this long is not drawn from the cache. */
export const PRESENCE_CACHE_MAX_AGE_S = 24 * 60 * 60
/** The most people kept per identity, the most recently confirmed first. */
export const PRESENCE_CACHE_KEPT = 200

interface KeptPerson extends Omit<Person, 'position'> { position: { x: string; y: string; z: string } }

/** Keep `people` as `me`'s neighbors; quota and private mode are not errors. */
export function savePresenceCache(me: string, people: Record<string, Person>): void {
  if (!me) return
  const kept: KeptPerson[] = Object.values(people)
    .sort((a, b) => b.checkedAt - a.checkedAt)
    .slice(0, PRESENCE_CACHE_KEPT)
    .map((p) => ({ ...p, position: { x: p.position.x.toString(), y: p.position.y.toString(), z: p.position.z.toString() } }))
  try { localStorage.setItem(PRESENCE_CACHE_PREFIX + me, JSON.stringify(kept)) } catch { /* quota or private mode */ }
}

/**
 * `me`'s kept neighbors who can still be here: confirmed within
 * PRESENCE_CACHE_MAX_AGE_S of `nowS`, inside the 27 sectors around `at`,
 * and not `me`.
 */
export function loadPresenceCache(me: string, at: Position, nowS = Math.floor(Date.now() / 1000)): Record<string, Person> {
  if (!me) return {}
  try {
    const raw = localStorage.getItem(PRESENCE_CACHE_PREFIX + me)
    const list = raw ? (JSON.parse(raw) as KeptPerson[]) : []
    const out: Record<string, Person> = {}
    for (const k of Array.isArray(list) ? list : []) {
      if (!k || typeof k.pubkey !== 'string' || k.pubkey === me || !k.position) continue
      if (!(nowS - k.checkedAt <= PRESENCE_CACHE_MAX_AGE_S)) continue
      const position = { x: BigInt(k.position.x), y: BigInt(k.position.y), z: BigInt(k.position.z) }
      if (!inNeighborhood(position, at)) continue
      out[k.pubkey] = { ...k, position }
    }
    return out
  } catch { return {} }
}

interface PresenceState {
  people: Record<string, Person>
  /** The sector the feed is anchored to, or null before the first. */
  sector: string | null
  /** True until the neighborhood's search has finished: SCANNING, not NOBODY. */
  loading: boolean
  /** The search stopped after MAX_FAILURES without finishing: the list says so, not NOBODY. */
  searchStopped: boolean
  /** People first seen after the backfill finished: arrivals, not history. */
  arrivals: number
  /** When the last arrival was noticed, ms since the epoch, or null. */
  lastArrivalAt: number | null
  /**
   * Where someone a proven break just moved was drawn, and when (ms since the
   * epoch): drawn there fading out for VERDICT_FADE_MS, then gone.
   */
  fading: Record<string, { position: Position; plane: Plane; at: number }>
  /**
   * Take an action event in: the newest per author wins. `quiet`: someone
   * first seen this way is not an arrival (a spectated chain's head).
   */
  ingest: (ev: NostrEvent, now?: number, opts?: { quiet?: boolean }) => void
  /** Drop someone; the sweep does this when their newest action is elsewhere. */
  forget: (pubkey: string) => void
  /**
   * Everyone here who is not you, nor blocked: your targets too, since who is
   * nearby is a different question from who you follow (arkinox, 2026-11-14).
   */
  others: () => Person[]
}

/**
 * Who "N IN THIS SECTOR" counts and lists: everyone here but you and anyone
 * blocked. Targets stay in (arkinox, 2026-11-14: "even if I'm targeting them
 * I still want to know which avatars are nearby -- it serves a different
 * purpose"); the row says TARGETED instead. Drawing still leaves them out
 * (presenceDrawn): TargetAvatars draws a target, so the scene shows each once.
 */
export function sectorPeople(people: Record<string, Person>, me: string, blocked: ReadonlySet<string>): Person[] {
  return Object.values(people).filter((p) => p.pubkey !== me && !blocked.has(p.pubkey))
}

/**
 * Whom the sector chip counts and lists: sectorPeople whose newest action
 * holds up on its own (lib/headCheck.ts `pass`), or whose check found no
 * verdict in time (`unknown`, counted as before). Drawing never waits for it;
 * the crew prompt and live terrain sharing come under it with the background
 * verifier (trust then verify, design step 7).
 */
export function countedPeople(people: Record<string, Person>, me: string, blocked: ReadonlySet<string>): Person[] {
  return sectorPeople(people, me, blocked).filter((p) => p.head === 'pass' || p.head === 'unknown')
}

export const usePresence = create<PresenceState>((set, get) => ({
  people: {},
  sector: null,
  loading: false,
  searchStopped: false,
  arrivals: 0,
  lastArrivalAt: null,
  fading: {},

  ingest: (ev, now = Math.floor(Date.now() / 1000), opts = {}) => {
    const action = parseAction(ev)
    if (!action) return
    // An enter-virtual's sector tags are where it appears inside the game,
    // and its position is where the identity entered from, which it keeps
    // for the whole game (spec §8.11.4 rule 1). A game played here by
    // someone whose position is elsewhere does not put them here.
    if (action.declared && !inNeighborhood(action.position, useCyberspace.getState().position)) return
    const me = useCyberspace.getState().identity.pubkey
    if (action.pubkey === me) return
    // An action no newer than the one that took them away is not news: a
    // read by author answers newest first, so their hyperjump out comes
    // before the hop they made here, and that hop must not bring them back.
    const gone = departed.get(action.pubkey)
    if (gone !== undefined && gone.createdAt >= action.createdAt) return
    const have = get().people[action.pubkey]
    if (have && have.lastActive >= action.createdAt) {
      // The same action again for someone not checked yet (kept on the device from before the head check): checked now.
      if (have.actionId === action.id && have.head === undefined) checkHead(action.pubkey, ev)
      return
    }
    const at = standing(action, have)
    // One rule for where anyone stands (lib/neighborChains.ts): where their
    // chain puts the action they show, and not here when that is not in the
    // neighborhood. Checked for every action, whatever feed brought it: the
    // watch on the people here (watchPeople), the confirmation after a
    // backfill and a spectated chain all carry actions that land elsewhere,
    // and such an action is how someone leaves (arkinox, 2026-10-21: XOR
    // hyperjumped away and stayed drawn where he boarded).
    // A proven break already known for this spawn: they go back to it, fading.
    if (at.frozen && have && !have.frozen && !samePlace(have, at)) fadeFrom(have)
    if (!inNeighborhood(at.position, useCyberspace.getState().position)) {
      // Their chain says so: they have gone.
      if (at.known) { leave(action.pubkey, action.createdAt, at.position); return }
      // Not read there yet. A chain that broke before this action stands
      // frozen where it broke, which may be here, so the read decides
      // (applyVerdict): they stay where they are, showing this action,
      // until it says they left or froze. Someone not here is not added.
      // `checkedAt` stays as it was: should the read fail, the sweep still
      // settles them when it is due, not ten minutes from now.
      if (!have) return
      set({ people: { ...get().people, [action.pubkey]: {
        ...have, lastActive: action.createdAt, type: action.type, actionId: action.id,
      } } })
      checkHead(action.pubkey, ev)
      queueChainCheck(action.pubkey, action.id, true)
      return
    }
    // Someone new, after the backfill: an arrival. During the backfill every
    // person is new and none of them just arrived. Your targets are not
    // arrivals either; you already know where they are.
    // Nor is anyone blocked: no count, no chime (store/useMutes).
    // Counted and chimed for only once their newest action holds up (checkHead).
    const arrived = !have && !opts.quiet && !get().loading && !useCyberspace.getState().targets[action.pubkey] && !useMutes.getState().muted.pubkeys.has(action.pubkey)
    set({
      people: { ...get().people, [action.pubkey]: {
        pubkey: action.pubkey, position: at.position, plane: at.plane,
        lastActive: action.createdAt, type: action.type, checkedAt: now, actionId: action.id, frozen: at.frozen,
        ...(have?.head !== undefined ? { head: have.head } : {}),
        ...(at.frozen && have && !have.frozen && !samePlace(have, at) ? { verdictAt: Date.now() } : at.frozen && have?.verdictAt !== undefined ? { verdictAt: have.verdictAt } : {}),
      } },
    })
    if (arrived) pendingArrivals.add(action.pubkey)
    checkHead(action.pubkey, ev)
    if (!at.known) queueChainCheck(action.pubkey, action.id)
  },

  forget: (pubkey) => {
    const people = { ...get().people }
    delete people[pubkey]
    set({ people })
    pendingArrivals.delete(pubkey)
    endHeadWait(pubkey)
    forgetNeighborEvents(pubkey)
  },

  others: () => sectorPeople(get().people, useCyberspace.getState().identity.pubkey, useMutes.getState().muted.pubkeys),
}))

/** People first seen after the backfill whose head check has not settled yet: an arrival once it passes, or falls back. */
const pendingArrivals = new Set<string>()

/**
 * How long a check may go without a verdict, ms, before its player is counted
 * as before: a check that hangs, or keeps answering "not known yet", never
 * leaves a real player uncounted. Only a move that fails does. A check still
 * waiting its turn in the queue (lib/headCheck.ts), or let go from a full one,
 * has not failed to answer: its own verdict decides, so a crowd of fresh keys
 * that fills the queue is never counted by waiting it out.
 */
export const HEAD_FALLBACK_MS = 8_000
/** When a check that answered "not known yet" is asked again, ms after each answer, while it is still their newest action. */
export const HEAD_RETRY_MS: readonly number[] = [5_000, 30_000, 120_000]

/** Per person, the check of their newest action still without a verdict: its timers and how often it was asked. */
const headWaits = new Map<string, {
  id: string
  /** The action itself, to ask about again. */
  ev: NostrEvent
  fallback: ReturnType<typeof setTimeout> | null
  retry: ReturnType<typeof setTimeout> | null
  tries: number
  /** The check's last answer, if any. */
  last?: HeadAnswer
  /** Past HEAD_FALLBACK_MS while the check still waited or ran: a "not known yet" from it counts them at once. */
  late: boolean
}>()

function endHeadWait(pubkey: string): void {
  const w = headWaits.get(pubkey)
  if (!w) return
  if (w.fallback) clearTimeout(w.fallback)
  if (w.retry) clearTimeout(w.retry)
  headWaits.delete(pubkey)
}

/** A waiting arrival announced: counted with the chime, unless they became a target or were blocked since. */
function announce(pubkey: string): void {
  if (!pendingArrivals.delete(pubkey)) return
  // Nor a target or anyone blocked since: no count, no chime (store/useMutes).
  if (useCyberspace.getState().targets[pubkey] || useMutes.getState().muted.pubkeys.has(pubkey)) return
  usePresence.setState((s) => ({ arrivals: s.arrivals + 1, lastArrivalAt: Date.now() }))
  // The chat's mute is the one switch for sounds about other people.
  if (!useChat.getState().muted) chime(() => !useChat.getState().muted)
}

function setHead(pubkey: string, head: HeadVerdict): void {
  usePresence.setState((s) => (s.people[pubkey] ? { people: { ...s.people, [pubkey]: { ...s.people[pubkey], head } } } : {}))
}

/**
 * The head check of `pubkey`'s newest action `ev` (lib/headCheck.ts), applied
 * only while that is still the action they show; a newer one has its own.
 * Until it answers they are not counted (milliseconds for a hop), so a forged
 * move is never chimed for. A pass counts them, with the chime if they just
 * arrived; a move that fails leaves them uncounted. "Not known yet" is asked
 * again (HEAD_RETRY_MS), and a check with no verdict after HEAD_FALLBACK_MS,
 * hung or not known, counts them as before (`head` 'unknown'), with the chime;
 * a later verdict still applies. A check waiting its turn, or let go from a
 * full queue ('busy', asked again like "not known yet"), is not hung: no
 * fallback for it.
 */
function checkHead(pubkey: string, ev: NostrEvent): void {
  const w = headWaits.get(pubkey)
  if (!w || w.id !== ev.id) {
    endHeadWait(pubkey)
    const gen = generation
    headWaits.set(pubkey, {
      id: ev.id,
      ev,
      retry: null,
      tries: 0,
      late: false,
      fallback: setTimeout(() => {
        const now = headWaits.get(pubkey)
        if (gen !== generation || !now || now.id !== ev.id) return
        now.fallback = null
        if (usePresence.getState().people[pubkey]?.actionId !== ev.id) return
        // Still waiting its turn or running (a run is let go at its own time limit), or let go from a full queue.
        if (headCheckState(ev.id) || now.last === 'busy') { now.late = true; return }
        fallBack(pubkey)
      }, HEAD_FALLBACK_MS),
    })
  }
  askHead(pubkey, ev)
}

// When the queue drains, a check it let go while full is asked again, retries used up or not: a crowd that outlasted
// them no longer leaves a real player uncounted until they move.
onHeadQueueIdle(() => {
  for (const [pubkey, w] of [...headWaits]) if (w.last === 'busy' && !w.retry) askHead(pubkey, w.ev)
})

/** Counted as before: no verdict came in time. */
function fallBack(pubkey: string): void {
  setHead(pubkey, 'unknown')
  announce(pubkey)
}

function askHead(pubkey: string, ev: NostrEvent): void {
  const gen = generation
  void headCheck(ev).then((verdict) => {
    if (gen !== generation) return
    const w = headWaits.get(pubkey)
    const person = usePresence.getState().people[pubkey]
    if (!w || w.id !== ev.id || !person || person.actionId !== ev.id) return
    w.last = verdict
    if (verdict === 'unknown' || verdict === 'busy') {
      // A check that ran and could not answer, past the fallback: counted as before.
      if (verdict === 'unknown' && w.late) { w.late = false; fallBack(pubkey) }
      // Asked again while it is still their newest action; meanwhile the fallback stands.
      const wait = HEAD_RETRY_MS[w.tries]
      w.tries++
      if (wait !== undefined && !w.retry) w.retry = setTimeout(() => { w.retry = null; askHead(pubkey, ev) }, wait)
      return
    }
    endHeadWait(pubkey)
    setHead(pubkey, verdict)
    if (verdict === 'pass') {
      announce(pubkey)
      // A chain read that proved the break before this check answered: its skull now (lib/chainSkulls.ts).
      const v = cachedVerdict(pubkey, ev.id)
      const now = usePresence.getState().people[pubkey]
      if (v?.frozen && now) leaveSkull(now, v)
    } else pendingArrivals.delete(pubkey)
  })
}

let stopLive: (() => void) | null = null
let started = false
/** Bumped when presence stops, so a read still in flight is not applied to what comes after. */
let generation = 0
let sweepHandle: ReturnType<typeof setInterval> | null = null

/** Most departures remembered, the most recent kept. */
export const DEPARTED_KEPT = 500
/**
 * Per pubkey, the newest action known to stand outside the neighborhood:
 * when, and where it stands. Entering another neighborhood forgets those
 * whose place is inside it, since that same action may put them beside you.
 */
const departed = new Map<string, { createdAt: number; position: Position }>()

/**
 * `pubkey`'s action of `createdAt` stands at `position`, outside the
 * neighborhood: drop them, and remember it, so none of their older actions
 * puts them back.
 */
function leave(pubkey: string, createdAt: number, position: Position): void {
  const was = departed.get(pubkey)
  departed.delete(pubkey)
  departed.set(pubkey, was && was.createdAt > createdAt ? was : { createdAt, position })
  while (departed.size > DEPARTED_KEPT) departed.delete(departed.keys().next().value as string)
  if (usePresence.getState().people[pubkey]) usePresence.getState().forget(pubkey)
}

export { VERDICT_FADE_MS }

/** Per person, the spawn their chain is proven broken under: every action under it stands at their spawn. */
const brokenSpawn = new Map<string, string>()
/** Most broken spawns remembered, the most recent kept: a crowd of fresh keys adds one each. */
export const BROKEN_KEPT = 500

export function markBroken(pubkey: string, spawnId: string): void {
  brokenSpawn.delete(pubkey)
  brokenSpawn.set(pubkey, spawnId)
  while (brokenSpawn.size > BROKEN_KEPT) brokenSpawn.delete(brokenSpawn.keys().next().value as string)
}
const fadeTimers = new Map<string, ReturnType<typeof setTimeout>>()

/** Whether `action` stands under a spawn already proven broken (markBroken): it stands at their spawn until a new one. */
export function underBrokenSpawn(action: Pick<ActionEvent, 'pubkey' | 'type' | 'genesisId'>): boolean {
  return action.type !== 'spawn' && action.genesisId !== null && brokenSpawn.get(action.pubkey) === action.genesisId
}

/** Their own key's spawn coordinate (ruling 1 of 12-25: back to spawn). */
export function spawnPlaceOf(pubkey: string): { position: Position; plane: Plane } {
  const c = coordToXyz(hexToCoord(pubkey))
  return { position: { x: c.x, y: c.y, z: c.z }, plane: c.plane as Plane }
}

function samePlace(a: { position: Position; plane: Plane }, b: { position: Position; plane: Plane }): boolean {
  return a.plane === b.plane && a.position.x === b.position.x && a.position.y === b.position.y && a.position.z === b.position.z
}

/** Drawn fading out where `was` stands, for VERDICT_FADE_MS (store/viewPresence.ts uses it for VIEW's people too). */
export function fadeFrom(was: Person): void {
  const at = Date.now()
  usePresence.setState((s) => ({ fading: { ...s.fading, [was.pubkey]: { position: was.position, plane: was.plane, at } } }))
  const old = fadeTimers.get(was.pubkey)
  if (old) clearTimeout(old)
  fadeTimers.set(was.pubkey, setTimeout(() => {
    fadeTimers.delete(was.pubkey)
    usePresence.setState((s) => {
      if (s.fading[was.pubkey]?.at !== at) return {}
      const fading = { ...s.fading }
      delete fading[was.pubkey]
      return { fading }
    })
  }, VERDICT_FADE_MS))
}

/**
 * A proven break: `pubkey` goes back to their spawn, fading out where they
 * were drawn and in there, or leaving when their spawn is not near you.
 */
function toSpawn(pubkey: string): void {
  const person = usePresence.getState().people[pubkey]
  if (!person) return
  const home = spawnPlaceOf(pubkey)
  const same = samePlace(person, home)
  if (person.frozen && same) return
  if (!same) fadeFrom(person)
  if (!inNeighborhood(home.position, useCyberspace.getState().position)) { leave(pubkey, person.lastActive, home.position); return }
  usePresence.setState((s) => ({ people: { ...s.people, [pubkey]: { ...s.people[pubkey], ...home, frozen: true, ...(same ? {} : { verdictAt: Date.now() }) } } }))
}

/**
 * Where someone stands on their newest action, before or without a chain
 * read: the cached verdict for that action if there is one (`known`); else,
 * for someone known to be frozen, still where they froze unless the action
 * is a spawn, which starts a new chain; else where the action says.
 */
function standing(action: ActionEvent, have: Person | undefined): { position: Position; plane: Plane; frozen: boolean; known: boolean } {
  const v = cachedVerdict(action.pubkey, action.id)
  if (v?.frozen) markBroken(action.pubkey, v.spawnId)
  // A proven break anywhere under this action's spawn: at their spawn until a new one (ruling 1 of 12-25).
  if (v?.frozen || underBrokenSpawn(action)) {
    return { ...spawnPlaceOf(action.pubkey), frozen: true, known: true }
  }
  if (v) return { position: v.stand.position, plane: v.stand.plane, frozen: false, known: true }
  if (have?.frozen && action.type !== 'spawn') return { position: have.position, plane: have.plane, frozen: true, known: false }
  return { position: action.position, plane: action.plane, frozen: false, known: false }
}

/** Chains waiting to be read: the newest action id each person was last seen at. */
const chainChecks = new Map<string, string>()
/** Of those, the people whose action lands elsewhere: read first, since they may have left. */
const urgentChecks = new Set<string>()
/**
 * Chains read after every one above, by the same one-at-a-time reader: the people where VIEW rests (store/viewPresence.ts;
 * owner's D8 of 12-25, trust then verify: VIEW players come after the people round you). Each with what to do with
 * the verdict, and with a proof that fails later.
 */
const laterChecks = new Map<string, { actionId: string; apply: (v: ChainVerdict) => void; onBreak: (v: ChainVerdict) => void }>()
let checking = false

/**
 * Read someone's chain after a newest action of theirs that has no verdict
 * yet. `urgent`: the action lands outside the neighborhood, so the read
 * says whether they are still drawn here at all, and it goes ahead of the
 * reads a backfill queued.
 */
function queueChainCheck(pubkey: string, actionId: string, urgent = false): void {
  chainChecks.set(pubkey, actionId)
  if (urgent) urgentChecks.add(pubkey)
  else urgentChecks.delete(pubkey)
  if (started) void drainChainChecks()
}

/**
 * Read `pubkey`'s chain at `actionId` once presence's own reads are done; the verdict goes to `apply`, a later proof failure to `onBreak`.
 * Read only while presence runs: VIEW's feed, the one caller, opens and closes with it (store/viewPresence.ts startViewPresence).
 */
export function queueLaterCheck(pubkey: string, actionId: string, apply: (v: ChainVerdict) => void, onBreak: (v: ChainVerdict) => void): void {
  laterChecks.set(pubkey, { actionId, apply, onBreak })
  if (started) void drainChainChecks()
}

/** Forget every later read still waiting (VIEW's feed closed). */
export function dropLaterChecks(): void {
  laterChecks.clear()
}

/** For tests: the later reads waiting, as [pubkey, actionId]. */
export function pendingLaterChecks(): Array<[string, string]> {
  return [...laterChecks].map(([pk, c]) => [pk, c.actionId])
}

/** For tests: the reads waiting, as [pubkey, actionId]. */
export function pendingChainChecks(): Array<[string, string]> {
  return [...chainChecks]
}

/** One chain at a time, so a busy neighborhood does not ask the relays for every chain at once. */
export async function drainChainChecks(): Promise<void> {
  if (checking) return
  checking = true
  try {
    while (chainChecks.size > 0 || laterChecks.size > 0) {
      if (chainChecks.size === 0) {
        const [pubkey, later] = laterChecks.entries().next().value as [string, { actionId: string; apply: (v: ChainVerdict) => void; onBreak: (v: ChainVerdict) => void }]
        laterChecks.delete(pubkey)
        try {
          const v = await readChain(pubkey, later.actionId, later.onBreak)
          if (v) later.apply(v)
        } catch { /* the newest action still places them */ }
        continue
      }
      const first = urgentChecks.values().next()
      const pubkey = first.done ? (chainChecks.keys().next().value as string) : first.value
      const actionId = chainChecks.get(pubkey)
      chainChecks.delete(pubkey)
      urgentChecks.delete(pubkey)
      if (actionId === undefined) continue
      try {
        const v = await readChain(pubkey, actionId, proofBroke(pubkey))
        if (v) applyVerdict(pubkey, v)
      } catch { /* the newest action still places them */ }
    }
  } finally {
    checking = false
  }
}

/**
 * Place someone by what their chain said, if it is still about the action
 * they show: where their chain puts that action (frozen or not), and off the
 * neighborhood when that is not here, the same rule ingest and the sweep
 * use. A read for an action they have since moved past, or respawned past,
 * is dropped.
 */
function applyVerdict(pubkey: string, v: ChainVerdict): void {
  const person = usePresence.getState().people[pubkey]
  if (!person || person.actionId !== v.actionId) return
  // Only a chain read sends anyone home (coordinator, 12-25): a newest action whose own proof fails leaves them drawn
  // and uncounted (`head` 'broken'), so a version mismatch or a one-off bad check never moves a real player.
  if (v.frozen) { markBroken(pubkey, v.spawnId); leaveSkull(person, v); toSpawn(pubkey); return }
  if (!inNeighborhood(v.stand.position, useCyberspace.getState().position)) { leave(pubkey, person.lastActive, v.stand.position); return }
  usePresence.setState((s) => ({ people: { ...s.people, [pubkey]: { ...s.people[pubkey], position: v.stand.position, plane: v.stand.plane, frozen: v.frozen } } }))
}

/**
 * A skull where their chain broke (lib/chainSkulls.ts; owner's D7): where it last held, or a fork's last shared step.
 * Only for someone whose newest action passed its own check, so fresh keys posting junk never leave any; and never for a
 * chain stopped only by a rule that came after the action was signed (coordinator's ruling of 12-25 on #1582).
 */
function leaveSkull(person: Person, v: ChainVerdict): void {
  if (person.head !== 'pass' || v.laterRule) return
  const at = v.brokeAt ?? v.stand
  addSkull({ spawnId: v.spawnId, pubkey: person.pubkey, position: at.position, plane: at.plane, at: Date.now(), why: v.why ?? 'step' })
}

/** Read one person's chain now, at the action they show, and place them by it. */
export async function checkChain(pubkey: string): Promise<void> {
  const person = usePresence.getState().people[pubkey]
  if (!person) return
  const v = await readChain(pubkey, person.actionId, proofBroke(pubkey))
  if (v) applyVerdict(pubkey, v)
}

/**
 * Told when the background check of a chain read's proofs of work finds a step that fails (lib/neighborChains.ts,
 * trust then verify step 5): a proven break, found after the read. Their spawn is marked broken; if they still show the
 * action the read was at they go home now, and if they have moved on since, their newest action is read again, which
 * the kept failure answers at once.
 */
function proofBroke(pubkey: string): (v: ChainVerdict) => void {
  const gen = generation
  return (v) => {
    if (gen !== generation) return
    markBroken(pubkey, v.spawnId)
    const person = usePresence.getState().people[pubkey]
    if (!person) return
    if (person.actionId === v.actionId) { leaveSkull(person, v); toSpawn(pubkey) }
    else queueChainCheck(pubkey, person.actionId)
  }
}

/**
 * Enter the neighborhood around `at`: keep whoever is still in it, fetch,
 * then listen. Someone already here who is still within the 27 sectors
 * after a crossing stays, as do the people kept on the device; the search
 * only adds to them (ingest takes the newest action per person), so a later
 * answer that is partial or empty never takes anyone away. Only an action
 * that stands elsewhere does (ingest, the confirmation, the sweep).
 */
async function enter(at: Position): Promise<void> {
  const key = sectorKey(at)
  if (usePresence.getState().sector === key) return
  stopLive?.()
  stopLive = null
  for (const [pk, d] of departed) if (inNeighborhood(d.position, at)) departed.delete(pk)
  // Seeded from the device, so the people last seen here are drawn before
  // the relay answers; the search and the live feed refresh them.
  const people: Record<string, Person> = loadPresenceCache(useCyberspace.getState().identity.pubkey, at)
  for (const p of Object.values(usePresence.getState().people)) {
    if (!inNeighborhood(p.position, at)) continue
    if (!people[p.pubkey] || people[p.pubkey].lastActive <= p.lastActive) people[p.pubkey] = p
  }
  usePresence.setState({ sector: key, people, loading: true })
  // The watch on them starts now, not when the set of people next changes:
  // after a reload that finds the same people, it never would.
  watchPeople()
  const filter = neighborhoodFilter(at)
  // Listen from a minute back before the fetch, so nothing lands in the gap.
  const since = Math.floor(Date.now() / 1000) - 60
  stopLive = subscribe({ ...filter, since }, (ev) => {
    if (usePresence.getState().sector !== key) return
    usePresence.getState().ingest(ev)
  })
  scanned = null
  pending = null
  failures = 0
  usePresence.setState({ searchStopped: false })
  await runScan(key)
}

/** Wait before asking again after a search that did not finish, by failure in a row; the last one repeats. */
export const RETRY_MS = [2_000, 5_000, 10_000, 20_000, 40_000]
/**
 * Failures in a row after which the search stops asking until something
 * starts it again (opening the list, a sector crossing, a return from the
 * background), and the list says it could not finish (`searchStopped`).
 */
export const MAX_FAILURES = 10
/** How often the open list takes its quick look (the newest actions only). */
export const REFRESH_MS = 60_000
/** Seconds a catch-up reaches back past the last finished search. */
const CATCH_UP_OVERLAP_S = 60

/** The sector whose search last finished, and when it started (seconds). */
let scanned: { key: string; at: number } | null = null
/** Bumped by each search, so one overtaken by a newer search or a crossing stops applying what it reads. */
let scanToken = 0
let scanning = false
/** Searches in a row that did not finish and got no further. */
let failures = 0
/** An unfinished search's names still to ask about by author, with its `since` and when it started: the next search carries it on. */
let pending: { key: string; names: string[]; since?: number; startedAt: number } | null = null
let retryHandle: ReturnType<typeof setTimeout> | null = null
let stopResume: (() => void) | null = null

/**
 * Search the neighborhood `key` (lib/presenceScan.ts): everyone whose newest
 * action here is in hand, however many actions one busy person made. A
 * catch-up after a finished search asks only from that search on.
 *
 * Not finished (no relay answered, a question went unanswered, the spawns
 * could not be read, or a group was still full after its rounds), it is
 * asked again after RETRY_MS, carrying on with the names it had not
 * settled (`pending`), and `loading` stays on, so the list says SCANNING
 * rather than NOBODY. A search that settled more names is progress and is
 * asked again soon; MAX_FAILURES in a row with no progress stop it until
 * the list is opened, a sector crossed or the page comes back
 * (`searchStopped`).
 *
 * `quick` (the open list's periodic look): only the newest actions since
 * the last finished search, never by author, since the live feed on the
 * neighborhood already carries every new action; it leaves the search's
 * state alone.
 */
async function runScan(key: string, quick = false): Promise<void> {
  const me = useCyberspace.getState().identity.pubkey
  const filter = neighborhoodFilter(useCyberspace.getState().position)
  if (quick) {
    if (scanned?.key !== key || scanning) return
    const since = scanned.at - CATCH_UP_OVERLAP_S
    try {
      await scanNeighborhood({
        filter, since, me, skip: new Set(), byAuthor: false,
        actors: async () => null,
        ask: (f) => queryEach(f),
        onEvents: (events) => { if (usePresence.getState().sector === key) for (const ev of events) usePresence.getState().ingest(ev) },
      })
    } catch { /* the live feed still stands */ }
    return
  }
  if (retryHandle) { clearTimeout(retryHandle); retryHandle = null }
  const token = ++scanToken
  scanning = true
  const gen = generation
  const live = (): boolean => token === scanToken && gen === generation && usePresence.getState().sector === key
  const carry = pending?.key === key ? pending : null
  const startedAt = carry ? carry.startedAt : Math.floor(Date.now() / 1000)
  const since = carry ? carry.since : scanned?.key === key ? scanned.at - CATCH_UP_OVERLAP_S : undefined
  let res: ScanResult | null = null
  try {
    res = await scanNeighborhood({
      filter,
      since,
      me,
      skip: new Set(Object.keys(usePresence.getState().people)),
      actors: () => knownActors((f) => queryEach(f)),
      ask: (f) => queryEach(f),
      onEvents: (events) => { if (live()) for (const ev of events) usePresence.getState().ingest(ev) },
      // Overtaken (a crossing, the provisional spawn giving way to the real chain head): no more questions.
      stopped: () => !live(),
      ...(carry ? { resume: carry.names } : {}),
    })
  } catch {
    /* the live feed still stands; asked again below */
  } finally {
    if (token === scanToken) scanning = false
  }
  if (!live()) return
  if (!res?.complete) {
    // Got further: fewer names left than the search it carried on.
    const progress = !!res && res.rest.length > 0 && res.rest.length < (carry ? carry.names.length : Infinity)
    if (res && res.rest.length > 0) pending = { key, names: res.rest, since, startedAt }
    else if (res?.answered && !carry) pending = null
    failures = progress ? 0 : failures + 1
    if (failures >= MAX_FAILURES) {
      usePresence.setState({ loading: false, searchStopped: true })
      return
    }
    const wait = progress ? RETRY_MS[0] : RETRY_MS[Math.min(failures - 1, RETRY_MS.length - 1)]
    retryHandle = setTimeout(() => { retryHandle = null; if (live()) void runScan(key) }, wait)
    return
  }
  failures = 0
  pending = null
  const first = scanned?.key !== key
  scanned = { key, at: startedAt }
  usePresence.setState({ loading: false, searchStopped: false })
  // Everyone here now came from the device or from the search, and
  // neither says their action is still their newest: someone who left
  // since would be drawn where they last stood until the sweep reached
  // them, minutes later, on every reload (arkinox, 2026-10-21).
  if (first) await confirmPresent()
}

/**
 * Search again now: when the open SECTOR list opens, and on a return from
 * the background. The whole search if none finished here (the list back on
 * SCANNING, a stopped one started again), else a catch-up from the last
 * one, by author too. Nothing while a search is already out.
 */
export function refreshPresence(): void {
  const key = usePresence.getState().sector
  if (!started || key === null || scanning) return
  failures = 0
  usePresence.setState({ searchStopped: false, ...(scanned?.key !== key ? { loading: true } : {}) })
  void runScan(key)
}

/**
 * The open list's periodic look: the newest actions since the last finished
 * search, one question, never by author. Skipped while a search is out or
 * none has finished here (that one is retrying on its own).
 */
export function lookAgain(): void {
  const key = usePresence.getState().sector
  if (!started || key === null) return
  void runScan(key, true)
}

/** Most events the confirmation after a backfill asks for. */
export const CONFIRM_LIMIT = 200

/**
 * The people here by author, from `since` on: each one's own placing
 * actions, wherever they land. One tag filter (`#A`), so the relay takes it
 * (MAX_TAG_FILTERS).
 */
export function peopleFilter(pubkeys: string[], since: number): Filter {
  return { kinds: [ACTION_KIND], authors: pubkeys, '#A': PLACING_ACTIONS, since }
}

/** Most people the watch and the confirmation name in one filter, the most recently active first. */
export const WATCH_MAX = 200

/** Who the watch covers: everyone here but you, the most recently active first, at most WATCH_MAX, sorted. */
export function watchedPubkeys(people: Record<string, Person>, me: string): string[] {
  return Object.values(people)
    .filter((p) => p.pubkey !== me)
    .sort((a, b) => b.lastActive - a.lastActive)
    .slice(0, WATCH_MAX)
    .map((p) => p.pubkey)
    .sort()
}

/** Most batched reads one confirmation makes before asking about the rest one at a time. */
export const CONFIRM_PAGES = 4

/**
 * Confirm everyone here by author, in batched reads: their placing actions
 * since the oldest newest action among them, newest first, up to
 * CONFIRM_LIMIT. A read that came back whole speaks for everyone it asked
 * about. One cut at the limit speaks only for the people it names (it holds
 * each one's newest action), so the people it did not name are asked again
 * in a read of their own, up to CONFIRM_PAGES reads; one busy neighbor
 * filling the limit costs one more read, not one per person. Whoever is
 * still unconfirmed after that is asked about alone, as the sweep asks.
 * Every newer action is then taken in, newest first across the relays, so
 * someone who moved within the neighborhood moves and someone who left is
 * dropped (ingest). With no relay answering, nobody is dropped and the
 * sweep asks again later.
 */
export async function confirmPresent(): Promise<void> {
  const gen = generation
  const me = useCyberspace.getState().identity.pubkey
  let remaining = watchedPubkeys(usePresence.getState().people, me)
  const events: NostrEvent[] = []
  const covered: string[] = []
  for (let page = 0; page < CONFIRM_PAGES && remaining.length > 0; page++) {
    const people = usePresence.getState().people
    remaining = remaining.filter((pk) => people[pk])
    if (remaining.length === 0) break
    let since = Infinity
    for (const pk of remaining) since = Math.min(since, people[pk].lastActive)
    let answers
    try {
      answers = await queryEach({ ...peopleFilter(remaining, since), limit: CONFIRM_LIMIT })
    } catch {
      break
    }
    if (gen !== generation) return
    const answered = answers.filter((a) => a.outcome === 'answered')
    if (answered.length === 0) break
    for (const a of answered) events.push(...a.events)
    // A relay that answered with fewer than the limit gave every one of
    // their actions since `since`: whoever it did not name has done nothing
    // since.
    if (answered.some((a) => a.events.length < CONFIRM_LIMIT)) { covered.push(...remaining); remaining = []; break }
    const named = new Set(answered.flatMap((a) => a.events.map((e) => e.pubkey)))
    covered.push(...remaining.filter((pk) => named.has(pk)))
    remaining = remaining.filter((pk) => !named.has(pk))
  }
  if (gen !== generation) return
  const now = Math.floor(Date.now() / 1000)
  // Newest first across every relay: one relay missing someone's newest
  // action must not have its older one taken first.
  const seen = new Set<string>()
  const ordered = events.filter((e) => !seen.has(e.id) && seen.add(e.id)).sort((a, b) => b.created_at - a.created_at)
  for (const ev of ordered) usePresence.getState().ingest(ev, now)
  // Confirmed unchanged is confirmed: the sweep need not ask about them.
  usePresence.setState((st) => {
    const people = { ...st.people }
    for (const pk of covered) if (people[pk]) people[pk] = { ...people[pk], checkedAt: now }
    return { people }
  })
  const left = remaining.map((pk) => usePresence.getState().people[pk]).filter((p): p is Person => !!p)
  if (left.length > 0) await confirmEach(left)
}

/**
 * Confirm the quiet ones. A person's newest action in the neighborhood is
 * where they are only until they act somewhere else, and that action never
 * arrives on the neighborhood's filter; the watch by author hears it, and
 * this is for anything a feed missed. Ask the relay for their newest action
 * of any kind; keep them if it is still in the neighborhood, at its
 * position, or drop them.
 */
export async function sweep(): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  await confirmEach(Object.values(usePresence.getState().people).filter((p) => now - p.checkedAt >= CONFIRM_AFTER_S))
}

/** Ask about each of `persons` alone, by their newest placing action. */
async function confirmEach(persons: Person[]): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  const here = useCyberspace.getState().position
  for (const person of persons) {
    try {
      // Only an answer can say someone has gone (arkinox, 2026-10-12: XOR
      // vanished after the app came back from the background and returned
      // only while spectated). Right after a resume the sockets are still
      // reconnecting, and query() hands back an empty list for "nobody
      // answered", which read as "no actions" and dropped him; idle, he
      // never came back. With no relay answering, he is kept for the next sweep.
      const answers = await queryEach(newestActionFilter(person.pubkey))
      if (!answers.some((a) => a.outcome === 'answered')) continue
      const newest = answers.flatMap((a) => a.events).sort((a, b) => b.created_at - a.created_at)[0]
      const action = newest ? parseAction(newest) : null
      if (!action) { usePresence.getState().forget(person.pubkey); continue }
      // Frozen on a broken chain: still there until a spawn says otherwise,
      // and the chain is read again at the new action all the same.
      const at = standing(action, person)
      if (at.frozen && !person.frozen && !samePlace(person, at)) fadeFrom(person)
      if (!inNeighborhood(at.position, here)) { leave(person.pubkey, action.createdAt, at.position); continue }
      usePresence.setState((s) => ({ people: { ...s.people, [person.pubkey]: {
        ...s.people[person.pubkey], position: at.position, plane: at.plane, lastActive: action.createdAt, type: action.type, checkedAt: now, actionId: action.id, frozen: at.frozen,
      } } }))
      if (!at.known) queueChainCheck(person.pubkey, action.id)
    } catch {
      /* ask again next sweep */
    }
  }
}

/** How long after the set of people changes the watch on them is reissued. */
export const WATCH_AFTER_MS = 250
/** Seconds back a reissued watch starts from, so nothing falls between the old one and the new. */
const WATCH_OVERLAP_S = 60
/** The watch on the people here: its closer, and the pubkeys it names, joined. */
let watch: { close: () => void; key: string } | null = null
let watchHandle: ReturnType<typeof setTimeout> | null = null

/**
 * Watch the people here by author, one live filter over all of them
 * (peopleFilter), so whatever they do next arrives wherever it lands: a
 * move within the neighborhood moves them, one out of it drops them
 * (ingest). Reissued only when the set of people changes, the new one
 * opened before the old one closes.
 */
function watchPeople(): void {
  const pubkeys = watchedPubkeys(usePresence.getState().people, useCyberspace.getState().identity.pubkey)
  const key = pubkeys.join(',')
  if (key === (watch?.key ?? '')) return
  const old = watch
  watch = null
  if (pubkeys.length > 0) {
    const since = Math.floor(Date.now() / 1000) - WATCH_OVERLAP_S
    const close = subscribe(peopleFilter(pubkeys, since), (ev) => {
      if (watch?.key !== key) return
      usePresence.getState().ingest(ev)
    })
    watch = { close, key }
  }
  old?.close()
}

/**
 * The newest action of the avatar you spectate, taken in as presence's own.
 * Spectating reads their chain by author, so it knows where they are even
 * when they left the neighborhood before the watch began; ending the
 * spectation must not draw them back where presence last saw them
 * (arkinox, 2026-10-21).
 */
function takeSpectated(sp: SpectateState): void {
  // Still being read: taking it in here reads their chain a second time beside the first (queueChainCheck).
  if (sp.stretch) return
  const head = sp.actions[sp.actions.length - 1]
  const ev = head ? sp.events.find((e) => e.id === head.id) : undefined
  if (ev) usePresence.getState().ingest(ev, undefined, { quiet: true })
}

let stopFollowing: (() => void) | null = null

/** Idempotent. Follows your avatar from sector to sector for the life of the page. */
export function startPresence(): void {
  if (started) return
  started = true
  stopFollowing = useCyberspace.subscribe((s, prev) => {
    if (s.position !== prev.position) void enter(s.position)
    if (s.spectate && s.spectate.actions !== prev.spectate?.actions) takeSpectated(s.spectate)
  })
  sweepHandle = setInterval(() => { void sweep() }, SWEEP_EVERY_MS)
  stopResume = onResume(refreshPresence)
  // Kept on the device a moment after each change, not on every ingest.
  stopSaving = usePresence.subscribe((st, prev) => {
    if (st.people === prev.people) return
    if (watchHandle === null) {
      watchHandle = setTimeout(() => { watchHandle = null; watchPeople() }, WATCH_AFTER_MS)
    }
    if (saveHandle !== null) return
    saveHandle = setTimeout(() => {
      saveHandle = null
      savePresenceCache(useCyberspace.getState().identity.pubkey, usePresence.getState().people)
    }, SAVE_AFTER_MS)
  })
  // Entered last, so every change it makes is heard by the listeners above.
  void enter(useCyberspace.getState().position)
  // The people where VIEW rests, drawn only (store/viewPresence.ts): never in this store, never counted.
  startViewPresence()
}

/** How long after a change the neighbors are written to the device. */
const SAVE_AFTER_MS = 1000
let saveHandle: ReturnType<typeof setTimeout> | null = null
let stopSaving: (() => void) | null = null

/** For tests: forget everything and stop listening. */
export function stopPresence(): void {
  stopViewPresence()
  stopLive?.()
  stopLive = null
  if (sweepHandle) { clearInterval(sweepHandle); sweepHandle = null }
  stopResume?.()
  stopResume = null
  if (retryHandle) { clearTimeout(retryHandle); retryHandle = null }
  scanned = null
  scanning = false
  failures = 0
  pending = null
  scanToken++
  forgetActors()
  stopSaving?.()
  stopSaving = null
  stopFollowing?.()
  stopFollowing = null
  if (saveHandle) { clearTimeout(saveHandle); saveHandle = null }
  if (watchHandle) { clearTimeout(watchHandle); watchHandle = null }
  watch?.close()
  watch = null
  started = false
  generation++
  pendingArrivals.clear()
  for (const pk of [...headWaits.keys()]) endHeadWait(pk)
  brokenSpawn.clear()
  for (const t of fadeTimers.values()) clearTimeout(t)
  fadeTimers.clear()
  chainChecks.clear()
  urgentChecks.clear()
  laterChecks.clear()
  departed.clear()
  forgetNeighborChains()
  usePresence.setState({ people: {}, sector: null, loading: false, searchStopped: false, arrivals: 0, lastArrivalAt: null, fading: {} })
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __presence: typeof usePresence }).__presence = usePresence
}
