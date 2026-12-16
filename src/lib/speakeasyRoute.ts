/**
 * speakeasyRoute.ts - SPEAKEASY MODE, step 2: where an event goes and where a
 * read is asked while a speakeasy is active (owner, 2026-12-12, rules 3.1 and
 * 3.3; decisions 2 and 3, ruled 12-12).
 *
 * With no speakeasy active (store/speakeasyMode.ts activeSpeakeasy() null)
 * nothing here changes anything: every route below answers with exactly the
 * relays and the filter it was given, and normal cyberspace is as before.
 *
 * While one is active, every kind ONOSENDAI publishes or reads is in one of
 * five classes (KIND_ROUTES, the one table):
 *
 * | Class | Published to | Read from |
 * |---|---|---|
 * | chain (3333) | the main relays, as before (rule 3.1) | the main relays (rule 3.3) |
 * | account | the main relays, so it never goes stale (decision 2) | the main relays |
 * | global | the main relays: no place in cyberspace, not anyone's account (TV, releases, Bitcoin anchors) | the main relays |
 * | flare (13334) | the speakeasy only: its flares stay inside (decision 3) | the speakeasy AND the main relays: outside flares are seen too (decision 3) |
 * | spatial | the speakeasy only (decision 2: "anything with spatial meaning ... bags and their references, etc") | the speakeasy only (rule 3.3) |
 *
 * A kind not in the table is spatial: a private room is the safe side
 * (kindRoute). A deletion (kind 5) goes where what it deletes went: by its
 * `k` tags, and spatial when it names none or any spatial kind.
 *
 * The main relays are whatever the caller asked (relaySet, the canonical
 * relay, a hint): the account, chain and global part of a publish or a read is
 * left exactly as asked. The speakeasy stands in for them for the spatial part.
 *
 * NEVER TO MAIN. A spatial event published while a speakeasy is active is
 * bound to that speakeasy, by id, for good (bindings kept on this device, so
 * a queue that sends it again after a reload still finds it bound): it is
 * only ever sent there, and refused (SPEAKEASY_KEPT) anywhere else, after an
 * EXIT, a switch, a refusal or a reload. Nothing made inside ever reaches the
 * main relays by a retry.
 *
 * REFUSED. The speakeasy relay refuses a pubkey whose chain it does not place
 * inside its region (cyberspace-relay regiongate: "restricted: your
 * cyberspace position is outside this relay's region", or no chain, or a chain
 * it cannot verify), on AUTH'd reads (CLOSED) and writes (OK false); its
 * placement is the last point of the chain it accepts, which can differ from
 * the head (lib/relayPlacement.ts). Such a refusal returns you to normal
 * cyberspace quietly (decision 1, no modal); a refused publish also says, with
 * the standard toast, that nothing was published there (noteSpeakeasyRefusal).
 * "restricted: ... try again" (busy, a lookup that timed out) is no verdict:
 * the event is not sent, and stays bound.
 */

import type { Filter } from 'nostr-tools/filter'
import { normalizeURL } from 'nostr-tools/utils'
import { activeSpeakeasy, exitSpeakeasy, stillInside, useSpeakeasyMode, type ActiveSpeakeasy } from '../store/speakeasyMode'
import { DEFAULT_RELAY } from '../store/useRelays'
import { BRIEF_TOAST_MS, useToast } from '../store/useToast'

/** How a kind travels while a speakeasy is active. */
export type KindClass = 'chain' | 'account' | 'global' | 'flare' | 'spatial'

export interface KindRoute {
  kind: number
  cls: KindClass
  /** What it is, for the table in the PR and for whoever reads this. */
  what: string
  /** Where the owner should look again: a kind whose class is a judgement call. */
  unsure?: string
}

/**
 * Every kind ONOSENDAI publishes or reads, and its class. The test
 * (speakeasyRoute.test.ts) holds every publish path to it: a kind sent
 * anywhere in src that is not here fails it.
 */
export const KIND_ROUTES: readonly KindRoute[] = [
  // The movement chain: always the main relays (rule 3.1, rule 3.3).
  { kind: 3333, cls: 'chain', what: 'movement chain (ACTION_KIND)' },

  // Your account: the main relays, so it never goes stale (decision 2).
  { kind: 0, cls: 'account', what: 'profile' },
  { kind: 3, cls: 'account', what: 'follows (contacts)' },
  { kind: 10000, cls: 'account', what: 'mute list' },
  { kind: 10002, cls: 'account', what: 'relay list (NIP-65)' },
  { kind: 10019, cls: 'account', what: 'payment targets (NIP-A3)' },
  { kind: 10050, cls: 'account', what: 'DM inbox relays' },
  { kind: 10063, cls: 'account', what: 'Blossom server list' },
  { kind: 1059, cls: 'account', what: 'DM gift wrap (NIP-17, agent talk)' },
  { kind: 13, cls: 'account', what: 'DM seal (inside a gift wrap, never sent alone)' },
  { kind: 14, cls: 'account', what: 'DM (inside a gift wrap, never sent alone)' },
  { kind: 24133, cls: 'account', what: 'remote signer (NIP-46), on the signer pool, never routed' },
  { kind: 22242, cls: 'account', what: 'relay sign-in (NIP-42 AUTH), never published' },
  { kind: 24242, cls: 'account', what: 'Blossom upload auth (an HTTP header, never sent to a relay)' },
  { kind: 30078, cls: 'account', what: 'app data: inventory, hides, mining stats, starred places (sealed to yourself)' },
  { kind: 11333, cls: 'account', what: 'avatar look', unsure: 'your one look, replaceable: kept on main so it never goes stale, so the room sees the same avatar as outside' },
  { kind: 3367, cls: 'account', what: 'palette (workshop colours, DECK-0003)', unsure: 'a palette has no place in space; kept on main with your account' },

  // Not a place, not an account: the main relays.
  { kind: 23334, cls: 'global', what: 'Cyberspace TV watching ping (anonymous)', unsure: 'TV is one channel for everyone; the count would read 1 inside otherwise' },
  { kind: 33338, cls: 'global', what: 'TV upgrade announcement (read only)' },
  { kind: 30063, cls: 'global', what: 'app release (read only)' },
  { kind: 32267, cls: 'global', what: 'app listing (read only)' },
  { kind: 31990, cls: 'global', what: 'app handler (NIP-89, read only)' },
  { kind: 321, cls: 'global', what: 'Bitcoin block anchor (read only, hyperspace)' },

  // Flares: lit inside stay inside, seen from inside both ways (decision 3).
  { kind: 13334, cls: 'flare', what: 'flare' },

  // Anything with spatial meaning: the speakeasy only (decision 2, rule 3.3).
  { kind: 5, cls: 'spatial', what: 'deletion (NIP-09): published where what it deletes went, by its k tags (eventClass); read with the spatial content', unsure: 'a deletion of something published outside, made inside, reaches only the speakeasy' },
  { kind: 33331, cls: 'spatial', what: 'object, shard model, part (SNO)' },
  { kind: 33330, cls: 'spatial', what: 'hidden bag (and its references)' },
  { kind: 33335, cls: 'spatial', what: 'sealed entry' },
  { kind: 33339, cls: 'spatial', what: 'terrain layer (blocks)' },
  { kind: 3330, cls: 'spatial', what: 'shard (inside a bag)' },
  { kind: 3340, cls: 'spatial', what: 'key item (inside a bag)' },
  { kind: 3341, cls: 'spatial', what: 'chest (inside a bag)' },
  { kind: 3343, cls: 'spatial', what: 'blueprint card (only inside a bag)' },
  { kind: 33343, cls: 'spatial', what: 'blueprint record', unsure: 'not published yet (BLUEPRINT_RELAY_READY false); a smash prize found at a place' },
  { kind: 1, cls: 'spatial', what: 'note (inside a bag)' },
  { kind: 1063, cls: 'spatial', what: 'audio item (inside a bag)' },
  { kind: 23330, cls: 'spatial', what: 'chat (bag)' },
  { kind: 23333, cls: 'spatial', what: 'chat message' },
  { kind: 1111, cls: 'spatial', what: 'comment' },
  { kind: 7, cls: 'spatial', what: 'reaction' },
  { kind: 3350, cls: 'spatial', what: 'seed DNA' },
  { kind: 3351, cls: 'spatial', what: 'seed planted' },
  { kind: 3352, cls: 'spatial', what: 'seed tended' },
  { kind: 33340, cls: 'spatial', what: 'item listing (ITEM FEED)', unsure: 'a catalog of key items with no place; spatial, so a listing made inside stays inside, and the feed inside lists only those' },
]

const BY_KIND = new Map(KIND_ROUTES.map((r) => [r.kind, r]))

/** Deletions (NIP-09) go where what they delete went. */
export const DELETION_KIND = 5

/** The class of a kind; one not in the table is spatial (the private room is the safe side). */
export function kindClass(kind: number): KindClass {
  return BY_KIND.get(kind)?.cls ?? 'spatial'
}

/** The class an event travels as: its kind's, or for a deletion, what it deletes (its `k` tags). */
export function eventClass(event: { kind: number; tags?: string[][] }): KindClass {
  if (event.kind !== DELETION_KIND) return kindClass(event.kind)
  // A deletion: what it deletes, by its `k` tags.
  const ks = (event.tags ?? []).filter((t) => t[0] === 'k').map((t) => Number(t[1]))
  if (ks.length === 0) return 'spatial'
  const classes = ks.map((k) => (Number.isInteger(k) ? kindClass(k) : 'spatial'))
  if (classes.some((c) => c === 'spatial' || c === 'flare')) return 'spatial'
  return classes[0]
}

/** Whether a class stays on the main relays while a speakeasy is active. */
const MAIN = (cls: KindClass): boolean => cls === 'chain' || cls === 'account' || cls === 'global'

/** The reason a spatial event made inside a speakeasy is not sent elsewhere: a refusal (lib/relay.ts REFUSED), so nothing retries it. */
export const SPEAKEASY_KEPT = 'restricted: made inside a speakeasy, sent nowhere else'

const norm = (url: string): string => {
  try { return normalizeURL(url) } catch { return url }
}

// ---- Bindings: a spatial event made inside, by id, to its speakeasy, for good.

const BOUND_KEY = 'onosendai:speakeasy:bound'
/** How many bindings are kept; the oldest go first. A binding outlives any queue that could send its event again. */
const BOUND_MAX = 5000
let bound: Map<string, string> | null = null

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

function bindings(): Map<string, string> {
  if (bound) return bound
  bound = new Map()
  try {
    const raw = storage()?.getItem(BOUND_KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : null
    if (Array.isArray(list)) for (const e of list) if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string') bound.set(e[0], e[1])
  } catch { /* none kept */ }
  return bound
}

function bind(id: string, relay: string): void {
  const map = bindings()
  if (map.get(id) === relay) return
  map.delete(id)
  map.set(id, relay)
  while (map.size > BOUND_MAX) map.delete(map.keys().next().value as string)
  try { storage()?.setItem(BOUND_KEY, JSON.stringify([...map])) } catch { /* in memory still */ }
}

/** The speakeasy an event was made inside, or null. */
export function boundTo(id: string | undefined): string | null {
  return id ? bindings().get(id) ?? null : null
}

/** Forget every binding (tests). */
export function forgetBindings(): void {
  bound = new Map()
  try { storage()?.removeItem(BOUND_KEY) } catch { /* nothing kept */ }
}

// ---- Old speakeasy addresses in a relay list.

/**
 * Whether `url` is a speakeasy: the canonical relay's host with a path
 * (/C/<region> or /<name>, lib/speakeasy.ts). Players who pressed the old
 * ADD RELAY (#646, gone since decision 4) may have one in their relay list.
 */
export function isSpeakeasyRelay(url: string): boolean {
  try {
    const u = new URL(url)
    return u.host === new URL(DEFAULT_RELAY).host && u.pathname.replace(/\/+$/, '') !== ''
  } catch {
    return false
  }
}

/**
 * `relays` without any speakeasy: the main pool's reads and writes never go
 * to one, so its content never mixes in and nothing spatial lands there by
 * accident. The saved and published relay lists are left as they are; this
 * filters at the moment of use. The same array when there is none to take
 * out, so normal cyberspace is untouched for everyone else.
 */
export function withoutSpeakeasies(relays: string[]): string[] {
  return relays.some(isSpeakeasyRelay) ? relays.filter((url) => !isSpeakeasyRelay(url)) : relays
}

// ---- Writes.

/**
 * Whether the relay places you inside `active` now: the store's `place`, the
 * last point of your published chain the relay accepts (store/
 * speakeasyMode.ts, hooks/useRelayPlacement.ts). Asked at the moment of
 * publishing, so an exit that has not landed yet (it runs a render late)
 * cannot let a spatial event out to the main relays: fail closed.
 */
function placedInside(active: ActiveSpeakeasy): boolean {
  if (!stillInside(active, useSpeakeasyMode.getState().place)) return false
  // The ack window: a hop out of the region this device made, not yet
  // acknowledged by the relays, leaves the published place inside while the
  // relay would refuse you once it lands. The head with its unsent moves
  // must be inside too.
  const head = headSource()
  return head === null || stillInside(active, head)
}

let headSource: () => string | null = () => null

/**
 * Where this device has your chain's head, unsent moves included (the
 * store, store/useCyberspace.ts), or null when there is none or it is not
 * LIVE. Set once by the store, so this module need not import it.
 */
export function setSpeakeasyHeadSource(fn: () => string | null): void {
  headSource = fn
}

/** Ids already told as not published, so a queue sending one again does not say it again. */
const toldDropped = new Set<string>()

/** The standard toast: nothing was published there. Once per event, and once for a burst (a bag and its references). */
function tellNotPublished(label: string, id: string | undefined): void {
  if (id) {
    if (toldDropped.has(id)) return
    toldDropped.add(id)
    if (toldDropped.size > 1000) toldDropped.delete(toldDropped.values().next().value as string)
  }
  // A burst (a bag and its references) says it once: the same words still up from a moment ago are not said again.
  const words = refusedToast(label)
  const up = useToast.getState().toast
  if (up && up.label === words.label && up.meta === words.meta && Date.now() - up.at < 2000) return
  useToast.getState().show({ ...words, mark: 'block', ms: BRIEF_TOAST_MS })
}

/** Where a publish goes: these relays, or refused with this reason, sending nothing. `speakeasy`: the speakeasy it goes to, when it does. */
export type WriteRoute = { relays: string[]; speakeasy: ActiveSpeakeasy | null } | { refused: string }

/**
 * Where `event` goes when asked of `relays`. With no speakeasy active and the
 * event not made inside one, `relays` itself, untouched (less any speakeasy
 * in it, withoutSpeakeasies).
 *
 * Fails closed: a spatial event made inside (bound) goes only to that
 * speakeasy, and only while it is active and the relay places you inside it;
 * otherwise it is dropped, never sent to the main relays, and the standard
 * toast says nothing was published there. Placed outside at the moment of
 * publishing also returns you to normal cyberspace (decision 1).
 */
export function routeWrite(event: { id?: string; kind: number; tags?: string[][] }, relays: string[]): WriteRoute {
  const active = activeSpeakeasy()
  const was = boundTo(event.id)
  if (was) {
    // Made inside a speakeasy: there, or nowhere.
    if (active && norm(active.relay) === was) {
      if (placedInside(active)) return { relays: [active.relay], speakeasy: active }
      exitSpeakeasy()
      tellNotPublished(active.label, event.id)
      return { refused: SPEAKEASY_KEPT }
    }
    tellNotPublished(labelOf(was), event.id)
    return { refused: SPEAKEASY_KEPT }
  }
  if (!active || MAIN(eventClass(event))) return { relays: withoutSpeakeasies(relays), speakeasy: null }
  if (event.id) bind(event.id, norm(active.relay))
  if (!placedInside(active)) {
    exitSpeakeasy()
    tellNotPublished(active.label, event.id)
    return { refused: SPEAKEASY_KEPT }
  }
  return { relays: [active.relay], speakeasy: active }
}

/** What a speakeasy is called in the toast, from its address: its name, or C/ and the region shortened. */
function labelOf(relay: string): string {
  try {
    const path = new URL(relay).pathname.replace(/\/+$/, '')
    const m = /^\/C\/([0-9a-f]+)$/i.exec(path)
    if (m) return `C/${m[1].length > 12 ? `${m[1].slice(0, 6)}…${m[1].slice(-4)}` : m[1]}`
    return path.replace(/^\//, '') || relay
  } catch {
    return relay
  }
}

/**
 * The speakeasy an event is composed in: taken when signing starts (the
 * store's signEvent), so the target is fixed before anything can change it.
 */
export function composedIn(): ActiveSpeakeasy | null {
  return activeSpeakeasy()
}

/**
 * Bind `event`, just signed, to the speakeasy it was composed in (composedIn),
 * when it is spatial: it then goes there or nowhere (routeWrite), even when
 * EXIT lands between signing and sending. The event itself, unchanged.
 */
export function bindComposed<E extends { id: string; kind: number; tags?: string[][] }>(event: E, room: ActiveSpeakeasy | null): E {
  if (room && !boundTo(event.id) && !MAIN(eventClass(event))) bind(event.id, norm(room.relay))
  return event
}

// ---- Reads.

/** One relay of a read and what it is asked. */
export interface ReadAsk { url: string; filter: Filter | Filter[] }

/** A filter's part for the main relays and its part for the speakeasy (either null: nothing to ask there). */
function splitFilter(f: Filter): { main: Filter | null; speak: Filter | null } {
  // A filter naming no kind (by id, by tag) is asked where it was, and of the speakeasy too: what it names may be either side.
  if (!f.kinds || f.kinds.length === 0) return { main: f, speak: f }
  const mainKinds: number[] = []
  const speakKinds: number[] = []
  for (const k of f.kinds) {
    const cls = kindClass(k)
    if (MAIN(cls)) mainKinds.push(k)
    else if (cls === 'flare') { mainKinds.push(k); speakKinds.push(k) } else speakKinds.push(k)
  }
  const part = (kinds: number[]): Filter | null => (kinds.length === 0 ? null : kinds.length === f.kinds!.length ? f : { ...f, kinds })
  return { main: part(mainKinds), speak: part(speakKinds) }
}

const asList = (filter: Filter | Filter[]): Filter[] => (Array.isArray(filter) ? filter : [filter])
const asGiven = (parts: Filter[], wasList: boolean): Filter | Filter[] => (wasList || parts.length > 1 ? parts : parts[0])

/**
 * Who a read asks, and what: with no speakeasy active, each of `relays` the
 * filter as given (the same objects). While one is, each of `relays` only the
 * main part of the filter (chain, account, global, flares), and the
 * speakeasy, once, the spatial part and the flares. A relay with nothing left
 * to ask is not asked. The speakeasy keeps its place in `relays` when it is
 * there already, and otherwise comes after them.
 */
export function routeRead(relays: readonly string[], filter: Filter | Filter[]): ReadAsk[] {
  const active = activeSpeakeasy()
  if (!active) return relays.map((url) => ({ url, filter }))
  const wasList = Array.isArray(filter)
  const mains: Filter[] = []
  const speaks: Filter[] = []
  let changed = false
  for (const f of asList(filter)) {
    const { main, speak } = splitFilter(f)
    if (main) mains.push(main)
    if (speak) speaks.push(speak)
    if (main !== f) changed = true
  }
  const speakUrl = norm(active.relay)
  const out: ReadAsk[] = []
  let speakPlaced = false
  for (const url of relays) {
    if (norm(url) === speakUrl) {
      if (!speakPlaced && speaks.length) out.push({ url, filter: asGiven(speaks, wasList) })
      speakPlaced = true
      continue
    }
    if (mains.length) out.push({ url, filter: changed ? asGiven(mains, wasList) : filter })
  }
  if (!speakPlaced && speaks.length) out.push({ url: active.relay, filter: asGiven(speaks, wasList) })
  return out
}

/**
 * The same for a read of ONE relay (a feed's, a catch-up's, a count's): the
 * relay itself for the main part, and the speakeasy for the spatial part
 * only when `url` is the canonical relay, where everyone meets, which the
 * speakeasy stands in for. Another relay asked alone for spatial content is
 * not asked it at all. A filter naming no kind is asked of `url` alone, as
 * before: a probe of that one socket (lib/ownWatch.ts) stays its own.
 */
export function routeReadOne(url: string, filter: Filter | Filter[], canonical: string): ReadAsk[] {
  const active = activeSpeakeasy()
  if (!active) return [{ url, filter }]
  if (norm(url) === norm(active.relay)) return routeRead([url], filter)
  const wasList = Array.isArray(filter)
  const mains: Filter[] = []
  const speaks: Filter[] = []
  let changed = false
  for (const f of asList(filter)) {
    if (!f.kinds || f.kinds.length === 0) { mains.push(f); continue }
    const { main, speak } = splitFilter(f)
    if (main) mains.push(main)
    if (speak) speaks.push(speak)
    if (main !== f) changed = true
  }
  const out: ReadAsk[] = []
  if (mains.length) out.push({ url, filter: changed ? asGiven(mains, wasList) : filter })
  if (speaks.length && norm(url) === norm(canonical)) out.push({ url: active.relay, filter: asGiven(speaks, wasList) })
  return out
}

// ---- Refusal.

/**
 * The speakeasy's verdict that it does not place you inside (regiongate
 * judge): outside the region, no chain, a chain it cannot verify, or a
 * region it cannot serve. Not "restricted: ... try again" (busy, timed out,
 * could not fetch): no verdict, asked again later.
 */
export function refusesYou(reason: string | null | undefined): boolean {
  if (!reason || reason === SPEAKEASY_KEPT) return false
  // Still asking for AUTH after it was given (nostr-tools signs in and sends again once): it will not take you either.
  // Not "blocked:": a speakeasy says that of a kind it does not take, which is no verdict on you.
  if (/^auth-required:/i.test(reason)) return true
  return /^restricted:/i.test(reason) && !/try again/i.test(reason)
}

/** The toast's words for a publish the speakeasy turned away: short, nothing to do. */
export function refusedToast(label: string): { label: string; meta: string } {
  return { label: 'NOTHING PUBLISHED', meta: `Outside ${label}` }
}

/**
 * The speakeasy at `url` turned you away (refusesYou). When it is the active
 * one: back to normal cyberspace, quietly (decision 1); when what it refused
 * was a publish, the standard toast says nothing was published there. Nothing
 * refused is ever sent anywhere else (routeWrite).
 */
export function noteSpeakeasyRefusal(url: string, reason: string, what: 'publish' | 'read'): void {
  if (!refusesYou(reason)) return
  const active = activeSpeakeasy()
  if (!active || norm(active.relay) !== norm(url)) return
  exitSpeakeasy()
  if (what === 'publish') useToast.getState().show({ ...refusedToast(active.label), mark: 'block', ms: BRIEF_TOAST_MS })
}

/**
 * The active speakeasy's relay turned your AUTH down (the relay's own
 * answer, not the signer's): it will not place you, whatever it says why.
 * Back to normal cyberspace, quietly (decision 1). A speakeasy deleted or
 * expired since it was entered ends here too, or at its first refused write.
 */
export function noteSpeakeasyAuthRefused(url: string): void {
  const active = activeSpeakeasy()
  if (active && norm(active.relay) === norm(url)) exitSpeakeasy()
}

/**
 * The active speakeasy's relay could not be reached (its socket would not
 * open: a speakeasy deleted or expired answers its address with 404). While
 * discovery still lists it where you are, a network blip: it stays active,
 * and nothing spatial is sent anywhere meanwhile. Once discovery no longer
 * lists it, it is gone: back to normal cyberspace, quietly.
 */
export function noteSpeakeasyUnreachable(url: string): void {
  const active = activeSpeakeasy()
  if (!active || norm(active.relay) !== norm(url)) return
  if (useSpeakeasyMode.getState().here.some((s) => norm(s.url) === norm(url))) return
  exitSpeakeasy()
}

// ---- Switching.

/**
 * Hear each change of where content comes from: entering a speakeasy,
 * switching to another, or EXIT (and the quiet return of decision 1). Given
 * the speakeasy now active, or null. The return stops it.
 */
export function onSpeakeasySwitch(fn: (active: ActiveSpeakeasy | null) => void): () => void {
  let was = activeSpeakeasy()?.relay ?? null
  return useSpeakeasyMode.subscribe((s) => {
    const now = s.active?.relay ?? null
    if (now === was) return
    was = now
    try { fn(s.active) } catch { /* one listener's failure is not the others' */ }
  })
}
