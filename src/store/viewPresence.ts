/**
 * viewPresence.ts - the people where VIEW rests, to draw them there (owner, 2026-12-25: "draw people where view? yes").
 *
 * The presence feed (store/usePresence.ts) follows your avatar: the 27 sectors round where you stand. VIEW moves the
 * camera, not you, so a VIEW anywhere else had nobody to draw, however many people stood there ("why dont i see other
 * avatars in view mode when i know they are there?"). This is a second feed, read-only and only for drawing:
 *
 * - It opens when the view's centre (`anchor`) has rested for VIEW_PRESENCE_REST_MS in a sector other than the one you
 *   stand in, at a zoom where avatars are drawn at all (below AVATAR_SCALE_LIMIT). One subscription, the same
 *   neighborhood filter presence uses (the 27 sectors round the view's sector), its newest VIEW_PRESENCE_LIMIT actions
 *   and then live ones; after its first EOSE one read by author drops anyone whose newest action stands elsewhere.
 * - It closes the moment the view leaves that sector, zooms out past the limit, or VIEW ends, and forgets everyone.
 * - Never on Cyberspace TV: its shots are views too (useTv frames each with a focus), but the TV scene never mounts
 *   PresenceAvatars (scene/Scene.tsx), so a feed there would ask the relay for people nobody draws, shot after shot.
 * - It never counts: the sector chip, the arrivals chime and the crew prompts read usePresence only. PresenceAvatars
 *   draws these people beside presence's own, presence winning for anyone in both, within the same reach and zoom.
 * - Their chains are checked as everyone else's are (owner's D8 of 12-25, trust then verify): drawn at once where their
 *   newest action here stands (or where a verdict already reached puts them), each chain is then read by presence's
 *   one-at-a-time reader once the people round you are read (store/usePresence.ts queueLaterCheck), with the same
 *   background check of its proofs of work. A proven break sends them to their spawn as it does near you, fading out
 *   and in, or out of this feed when their spawn is not here; a gap leaves them where they are drawn.
 */

import { create } from 'zustand'
import type { NostrEvent } from '../lib/events'
import { parseAction } from '../lib/events'
import { cachedVerdict } from '../lib/neighborChains'
import { queryEach, subscribe } from '../lib/relay'
import type { Position } from '../lib/space'
import { useCyberspace, type CyberspaceState } from './useCyberspace'
import { useTv } from './useTv'
import { WATCH_MAX, dropLaterChecks, fadeFrom, inNeighborhood, markBroken, neighborhoodFilter, peopleFilter, queueLaterCheck, sectorKey, spawnPlaceOf, underBrokenSpawn, usePresence, type Person } from './usePresence'
import type { ChainVerdict } from '../lib/neighborChains'

/** No avatar is drawn at this zoom and above (scene/PresenceAvatars.tsx, since #117): no feed either. */
export const AVATAR_SCALE_LIMIT = 10
/** How long the view's centre stays in one sector before its people are asked for. */
export const VIEW_PRESENCE_REST_MS = 1000
/** The newest actions the view's subscription asks for before going live. */
export const VIEW_PRESENCE_LIMIT = 500
/** Most events the read by author after the first answer asks for. */
export const VIEW_CONFIRM_LIMIT = 200

interface ViewPresenceState {
  /** The sector the feed is open on, or null with none open. */
  sector: string | null
  /** The people there, newest action per author: for drawing only. */
  people: Record<string, Person>
}

export const useViewPresence = create<ViewPresenceState>(() => ({ sector: null, people: {} }))

/**
 * The sector VIEW rests in when it needs its own feed: a view up (VIEW, a look, watching someone), its centre in a
 * sector other than the one you stand in, at a zoom avatars are drawn at, and not on Cyberspace TV (`tv`), where nothing
 * draws them. Null otherwise.
 */
export function viewFeedSector(s: Pick<CyberspaceState, 'focus' | 'spectate' | 'scaleExp' | 'anchor' | 'position'>, tv = useTv.getState().on): string | null {
  if (tv) return null
  if (s.focus === null && s.spectate === null) return null
  if (s.scaleExp >= AVATAR_SCALE_LIMIT) return null
  const key = sectorKey(s.anchor)
  return key === sectorKey(s.position) ? null : key
}

/** The open feed: its sector, a position in it, its closer, and the newest action known elsewhere per author. */
let feed: { key: string; at: Position; close: () => void; gone: Map<string, number> } | null = null
let restHandle: ReturnType<typeof setTimeout> | null = null
let restKey: string | null = null
let stopFollowing: (() => void) | null = null
let stopTv: (() => void) | null = null

/** Take one action in for the feed on `key`: the newest per author, kept only while it stands in the view's neighborhood. */
function take(ev: NostrEvent, key: string): void {
  if (!feed || feed.key !== key) return
  const action = parseAction(ev)
  if (!action) return
  if (action.pubkey === useCyberspace.getState().identity.pubkey) return
  const gone = feed.gone.get(action.pubkey)
  if (gone !== undefined && gone >= action.createdAt) return
  const people = useViewPresence.getState().people
  const have = people[action.pubkey]
  if (have && have.lastActive >= action.createdAt) return
  const v = cachedVerdict(action.pubkey, action.id)
  if (v?.frozen) markBroken(action.pubkey, v.spawnId)
  // As near you (store/usePresence.ts standing): a proven break anywhere under this spawn stands at their spawn.
  const broken = !!v?.frozen || underBrokenSpawn(action)
  const stand = broken ? spawnPlaceOf(action.pubkey) : v ? v.stand : { position: action.position, plane: action.plane }
  if (!inNeighborhood(stand.position, feed.at)) {
    feed.gone.set(action.pubkey, action.createdAt)
    if (have) { const next = { ...people }; delete next[action.pubkey]; useViewPresence.setState({ people: next }) }
    return
  }
  useViewPresence.setState({ people: { ...people, [action.pubkey]: {
    pubkey: action.pubkey, position: stand.position, plane: stand.plane, lastActive: action.createdAt, type: action.type,
    checkedAt: Math.floor(Date.now() / 1000), actionId: action.id, frozen: broken || undefined,
    ...(have?.verdictAt !== undefined && broken ? { verdictAt: have.verdictAt } : {}),
  } } })
  // Not yet checked at this action: read after the people round you. Someone presence holds is read by presence.
  if (!v && !broken && !usePresence.getState().people[action.pubkey]) queueLaterCheck(action.pubkey, action.id, verdictFor(key, action.pubkey), proofBrokeFor(key, action.pubkey))
}

/** Out of the feed: drawn here no more, and none of their older actions puts them back. */
function drop(pubkey: string, createdAt: number): void {
  if (!feed) return
  feed.gone.set(pubkey, createdAt)
  const people = useViewPresence.getState().people
  if (!people[pubkey]) return
  const next = { ...people }
  delete next[pubkey]
  useViewPresence.setState({ people: next })
}

/** A proven break: back to their spawn, fading out where they were and in there, or out of the feed when it is not here. */
function toSpawn(person: Person): void {
  if (!feed) return
  const home = spawnPlaceOf(person.pubkey)
  const same = person.plane === home.plane && person.position.x === home.position.x && person.position.y === home.position.y && person.position.z === home.position.z
  if (person.frozen && same) return
  if (!same) fadeFrom(person)
  if (!inNeighborhood(home.position, feed.at)) { drop(person.pubkey, person.lastActive); return }
  useViewPresence.setState((s) => ({ people: { ...s.people, [person.pubkey]: { ...s.people[person.pubkey], ...home, frozen: true, ...(same ? {} : { verdictAt: Date.now() }) } } }))
}

/** What a read of `pubkey`'s chain for the feed on `key` does: places them by it, if the feed is open and they still show that action. */
function verdictFor(key: string, pubkey: string): (v: ChainVerdict) => void {
  return (v) => {
    if (v.frozen) markBroken(pubkey, v.spawnId)
    if (feed?.key !== key) return
    const person = useViewPresence.getState().people[pubkey]
    if (!person || person.actionId !== v.actionId) return
    if (v.frozen) { toSpawn(person); return }
    if (!inNeighborhood(v.stand.position, feed.at)) { drop(person.pubkey, person.lastActive); return }
    useViewPresence.setState((s) => ({ people: { ...s.people, [person.pubkey]: { ...s.people[person.pubkey], position: v.stand.position, plane: v.stand.plane, frozen: undefined } } }))
  }
}

/**
 * A proof of `pubkey`'s that fails after the read, for the feed on `key`: their spawn is marked broken; home now if they
 * still show that action, and if they have moved on since, their newest is read again, which the kept failure answers.
 */
function proofBrokeFor(key: string, pubkey: string): (v: ChainVerdict) => void {
  return (v) => {
    markBroken(pubkey, v.spawnId)
    if (feed?.key !== key) return
    const person = useViewPresence.getState().people[pubkey]
    if (!person) return
    if (person.actionId === v.actionId) toSpawn(person)
    else queueLaterCheck(pubkey, person.actionId, verdictFor(key, pubkey), proofBrokeFor(key, pubkey))
  }
}

/**
 * Once, after the first answer: the people found, by author (the WATCH_MAX most recently active), their placing actions
 * since the oldest newest action among them, newest first. Someone whose newest action stands elsewhere has left.
 */
async function confirm(key: string): Promise<void> {
  const people = Object.values(useViewPresence.getState().people).sort((a, b) => b.lastActive - a.lastActive).slice(0, WATCH_MAX)
  if (people.length === 0) return
  let since = Infinity
  for (const p of people) since = Math.min(since, p.lastActive)
  let answers
  try {
    answers = await queryEach({ ...peopleFilter(people.map((p) => p.pubkey).sort(), since), limit: VIEW_CONFIRM_LIMIT })
  } catch { return }
  if (feed?.key !== key) return
  const seen = new Set<string>()
  const events = answers.filter((a) => a.outcome === 'answered').flatMap((a) => a.events)
    .filter((e) => !seen.has(e.id) && seen.add(e.id))
    .sort((a, b) => b.created_at - a.created_at)
  for (const ev of events) take(ev, key)
}

function open(key: string, at: Position): void {
  closeFeed()
  const gone = new Map<string, number>()
  feed = { key, at, close: () => {}, gone }
  useViewPresence.setState({ sector: key, people: {} })
  let confirmed = false
  const close = subscribe({ ...neighborhoodFilter(at), limit: VIEW_PRESENCE_LIMIT }, (ev) => take(ev, key), () => {
    if (confirmed) return
    confirmed = true
    void confirm(key)
  })
  if (feed?.key === key) feed.close = close
  else close()
}

function closeFeed(): void {
  if (!feed) return
  const f = feed
  feed = null
  f.close()
  dropLaterChecks()
  useViewPresence.setState({ sector: null, people: {} })
}

function clearRest(): void {
  if (restHandle) clearTimeout(restHandle)
  restHandle = null
  restKey = null
}

/** The view moved, zoomed, began or ended: close a feed it left, and open one where it comes to rest. */
function follow(s: CyberspaceState): void {
  const key = viewFeedSector(s)
  if (feed && feed.key !== key) closeFeed()
  if (key === null) { clearRest(); return }
  if (feed?.key === key) { clearRest(); return }
  if (restKey === key) return
  clearRest()
  restKey = key
  restHandle = setTimeout(() => {
    restHandle = null
    restKey = null
    const now = useCyberspace.getState()
    if (viewFeedSector(now) === key) open(key, { ...now.anchor })
  }, VIEW_PRESENCE_REST_MS)
}

/** Idempotent; started with presence (store/usePresence.ts startPresence). */
export function startViewPresence(): void {
  if (stopFollowing) return
  stopFollowing = useCyberspace.subscribe((s, prev) => {
    if (s.anchor === prev.anchor && s.focus === prev.focus && s.spectate === prev.spectate && s.scaleExp === prev.scaleExp && s.position === prev.position) return
    follow(s)
  })
  // TV on closes the feed at once; TV off lets the view that is left ask again.
  stopTv = useTv.subscribe((t, prev) => { if (t.on !== prev.on) follow(useCyberspace.getState()) })
  follow(useCyberspace.getState())
}

/** Stopped with presence: the feed closed and everyone forgotten. */
export function stopViewPresence(): void {
  stopFollowing?.()
  stopFollowing = null
  stopTv?.()
  stopTv = null
  clearRest()
  closeFeed()
}
