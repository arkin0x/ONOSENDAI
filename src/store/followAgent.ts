/**
 * followAgent.ts: ACTIVATE in the AGENTS panel (arkinox, 2026-11-11, D5).
 *
 * The agent replies to its operator with its npub; the operator pastes it
 * into the AGENTS panel and taps ACTIVATE. That adds the agent to the
 * operator's own kind 3 follow list, which is what MY AGENTS keeps to
 * (lib/agentInvite.ts followedAgents). The agent never reads the list.
 *
 * The list is edited, never rebuilt: every tag and the content of the newest
 * kind 3 found stay as they are, and one `p` tag is added at the end, dated
 * after the newest seen so it supersedes it.
 *
 * Best effort (the owner, 2026-12-18): "onosendai shouldnt always check a
 * relay because if that relay is down itll break this for everyone ... why
 * cant we just publish the new list best effort and accept 1 or more
 * confirmations?", then "we always always check onosendai's relay, but we
 * shouldnt depend on damus, nos or primal". So:
 *
 * - Read: ONOSENDAI's relay, always, then the write relays its 10002 names
 *   (NIP-65). The general relays (FALLBACK_RELAYS) only when no 10002 names a
 *   write relay, or when nothing found a list while this session knows you
 *   follow people. No relay is required: the newest kind 3 any of them sent,
 *   beside the one this device last published, is the one edited.
 * - Refused only when no relay answered at all (each is asked once more
 *   first), or when no list was found though this session has read that you
 *   follow people (lib/contacts.ts heldFollows): a list made from nothing
 *   then would wipe them. A relay that answered with no list is a new person.
 * - Publish: ONOSENDAI's relay and the write relays, or the general relays
 *   when there are none. One OK is done.
 * - Both are a person's tap (relay.ts `deliberate`): a relay that wants a
 *   sign-in is signed in to and asked again, even where the signer refused
 *   or ran out of time earlier this visit. One that still will not answer is
 *   left out, with nothing said.
 *
 * Until #1330's ruling was replaced, every relay had to answer or nothing was
 * signed, and one dead relay refused ACTIVATE for everyone; and a relay whose
 * sign-in had failed once this visit was never asked again by a read (heldBack),
 * so ACTIVATE named it as wanting a sign-in it was never asked for.
 * One ACTIVATE runs at a time. Nothing here runs untapped.
 */

import type { EventTemplate, NostrEvent } from '../lib/events'
import type { RelayAnswer } from '../lib/relayOutcome'
import { parsePubkey } from '../lib/chains'
import { heldFollows, parseContacts } from '../lib/contacts'
import { RELAY_LIST_KIND } from '../lib/inbox'
import { writeRelaysOf } from '../lib/muteList'
import { normalizeURL } from 'nostr-tools/utils'
import { CYBERSPACE_RELAY, publishMany, queryEachAt, type PublishResult } from '../lib/relay'
import { useCyberspace } from './useCyberspace'

export const CONTACTS_KIND = 3
/** How long the fetch waits on each relay: a phone's cold sockets, and the canonical relay busy just after a spawn. */
export const FETCH_MS = 12_000
/** A person is reading the signer's prompt. */
const SIGN_PATIENCE_MS = 120_000

/**
 * ACTIVATE's own general relays, asked only when no 10002 names a write relay (the owner, 2026-12-18: "we shouldnt
 * depend on damus, nos or primal"). Never required. Not lib/contacts.ts GENERAL_RELAYS, which the rest of the app reads.
 */
export const FALLBACK_RELAYS: readonly string[] = ['wss://relay.primal.net', 'wss://relay.damus.io', 'wss://nos.lol']

/** What ACTIVATE says when it does not go. Short and plain, naming nothing to fix elsewhere. */
export const ACTIVATE_WORDS = {
  empty: "Paste your agent's npub first.",
  invalid: 'That is not an npub.',
  self: "That is your own npub. Paste your agent's.",
  already: 'You already follow that agent.',
  noAnswer: 'No relay answered. Check your connection and try again.',
  notLoaded: 'Your follow list did not load. Try again.',
  unsaved: 'No relay took it. Nothing changed. Try again.',
  switched: 'Your account changed. Nothing changed.',
  busy: 'One moment.',
} as const

/** The pasted text as a pubkey to follow, or why not. Trims; takes an npub (or nprofile) or 64 hex. */
export function checkAgentKey(input: string, me: string, follows: Iterable<string> = []): { pubkey: string } | { error: string } {
  if (!input.trim()) return { error: ACTIVATE_WORDS.empty }
  const pubkey = parsePubkey(input)
  if (!pubkey) return { error: ACTIVATE_WORDS.invalid }
  if (pubkey === me) return { error: ACTIVATE_WORDS.self }
  for (const f of follows) if (f === pubkey) return { error: ACTIVATE_WORDS.already }
  return { pubkey }
}

/** The newest kind 3 by `me` among events, or null. Ties go to the lower id (NIP-01). */
export function newestContacts(events: readonly NostrEvent[], me: string): NostrEvent | null {
  let best: NostrEvent | null = null
  for (const ev of events) {
    if (ev.pubkey !== me || ev.kind !== CONTACTS_KIND) continue
    if (!best || ev.created_at > best.created_at || (ev.created_at === best.created_at && ev.id < best.id)) best = ev
  }
  return best
}

/** `prev` with one more follow: every tag and the content kept as they were; a new list when `prev` is null. */
export function followTemplate(prev: NostrEvent | null, pubkey: string, now: number): EventTemplate {
  return {
    kind: CONTACTS_KIND,
    created_at: Math.max(now, (prev?.created_at ?? 0) + 1),
    tags: [...(prev?.tags ?? []).map((t) => [...t]), ['p', pubkey]],
    content: prev?.content ?? '',
  }
}

/** What ACTIVATE needs from the outside world; replaced in tests (setFollowDeps). */
export interface FollowDeps {
  /** Each relay's answer to "this person's kind 3 and 10002", asked of exactly `relays`. */
  fetch: (pubkey: string, relays: string[]) => Promise<RelayAnswer[]>
  /** Publish to exactly `to`, fixed before the signer was asked: ok once any relay took it. */
  publish: (event: NostrEvent, to: string[]) => Promise<PublishResult>
  /** The pubkeys this session has read that `pubkey` follows, if any read landed (lib/contacts.ts heldFollows). */
  held: (pubkey: string) => readonly string[] | undefined
  sign: (template: EventTemplate) => Promise<NostrEvent>
  self: () => string
  now: () => number
  /** Milliseconds, for the fetch's whole-time cap (FETCH_TOTAL_MS). */
  clock: () => number
}

/**
 * A relay URL as the reads report it (relay.ts queryRelays: nostr-tools normalizeURL), so a 10002's
 * `wss://relay.example:443` or `wss://x//` is the relay that answered, not one never asked (review of #1330).
 */
const norm = (url: string): string => {
  try { return normalizeURL(url.trim()) } catch { return url.trim().toLowerCase().replace(/\/+$/, '') }
}

/** `urls` once each, in order. */
function once(urls: readonly string[]): string[] {
  const out: string[] = []
  for (const r of urls) if (!out.some((x) => norm(x) === norm(r))) out.push(r)
  return out
}

const liveDeps: FollowDeps = {
  // evenHung: a relay this visit counted as hung is dialled anyway: a tap is worth one more try.
  // perRelay: a relay that challenges and answers a reader it does not know with an empty EOSE is signed in to and
  // asked again, so its "nothing" is never taken for "none".
  // deliberate: a tap. A relay that wants a sign-in is signed in to even if the signer refused or ran out of time there
  // earlier this visit; without it that sign-in was refused unasked, and the relay never read.
  fetch: (pubkey, relays) => queryEachAt(relays, { kinds: [CONTACTS_KIND, RELAY_LIST_KIND], authors: [pubkey] }, FETCH_MS, { evenHung: true, perRelay: true, deliberate: true }),
  publish: (event, to) => publishMany(to, event, undefined, { deliberate: true }),
  held: (pubkey) => heldFollows(pubkey),
  sign: (template) => useCyberspace.getState().signEvent(template, SIGN_PATIENCE_MS),
  self: () => useCyberspace.getState().identity.pubkey,
  now: () => Math.floor(Date.now() / 1000),
  clock: () => Date.now(),
}

let deps: FollowDeps = liveDeps
/** The kind 3 this device last published, by pubkey: laid beside the relays' answers. */
const lastPublished = new Map<string, NostrEvent>()

/** Tests only: swap the relays and the signer. Returns the previous deps. */
export function setFollowDeps(next: Partial<FollowDeps> | null): FollowDeps {
  const prev = deps
  deps = next ? { ...liveDeps, ...next } : liveDeps
  lastPublished.clear()
  return prev
}

let running = false

/** `answers` with each relay's answer replaced by its answer in `again`, where that one answered. */
function laterAnswers(answers: readonly RelayAnswer[], again: readonly RelayAnswer[]): RelayAnswer[] {
  return answers.map((a) => again.find((b) => norm(b.url) === norm(a.url) && b.outcome === 'answered') ?? a)
}

/** The write relays the newest kind 10002 by `me` among the answers names. */
function writeRelaysIn(answers: readonly RelayAnswer[], me: string): string[] {
  const lists = answers.flatMap((a) => a.events).filter((e) => e.kind === RELAY_LIST_KIND && e.pubkey === me)
  return writeRelaysOf(lists.sort((a, b) => b.created_at - a.created_at)[0])
}

/** Rounds of "a write relay names a newer 10002 naming more write relays": past it, the rest are written to unread. */
const WRITE_ROUNDS = 3
/** The whole fetch, every asking together: past it, what answered is what there is. */
export const FETCH_TOTAL_MS = 45_000
/** The reason a relay carries when the fetch ran out of its whole time before it answered. */
const OUT_OF_TIME = 'out of time'

const answered = (a: RelayAnswer): boolean => a.outcome === 'answered'

/**
 * Every relay's answer, best effort: ONOSENDAI's relay, then the write relays its 10002 names (and those a newer 10002
 * on them names, round after round, at most WRITE_ROUNDS), then the general relays when no write relay is known or no
 * list was found while this session knows of follows. With no answer at all, every relay is asked once more. All
 * within FETCH_TOTAL_MS.
 */
async function fetchAll(me: string): Promise<{ answers: RelayAnswer[]; writeRelays: string[] }> {
  const endAt = deps.clock() + FETCH_TOTAL_MS
  const outOfTime = (relays: string[]): RelayAnswer[] => relays.map((url) => ({ url, outcome: 'unreachable', reason: OUT_OF_TIME, events: [] }))
  /** `relays` asked, within what is left of FETCH_TOTAL_MS: past it, each is out of time, unasked or unanswered. */
  const ask = async (relays: string[]): Promise<RelayAnswer[]> => {
    const left = endAt - deps.clock()
    if (left <= 0) return outOfTime(relays)
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<RelayAnswer[]>((resolve) => { timer = setTimeout(() => resolve(outOfTime(relays)), left) })
    try { return await Promise.race([deps.fetch(me, relays), late]) } finally { clearTimeout(timer) }
  }
  let answers: RelayAnswer[] = []
  /** The relays in `relays` not asked yet, asked. */
  const askNew = async (relays: readonly string[]): Promise<void> => {
    const fresh = once(relays).filter((r) => !answers.some((a) => norm(a.url) === norm(r)))
    if (fresh.length > 0) answers = [...answers, ...await ask(fresh)]
  }
  const askWriteRelays = async (): Promise<void> => {
    for (let round = 0; round < WRITE_ROUNDS; round++) {
      const before = answers.length
      await askNew(writeRelaysIn(answers, me))
      if (answers.length === before) return
    }
  }
  const listFound = (): boolean => !!lastPublished.get(me) || answers.some((a) => a.events.some((e) => e.kind === CONTACTS_KIND && e.pubkey === me))
  await askNew([CYBERSPACE_RELAY])
  await askWriteRelays()
  if (writeRelaysIn(answers, me).length === 0 || (!listFound() && (deps.held(me)?.length ?? 0) > 0)) {
    await askNew(FALLBACK_RELAYS)
    await askWriteRelays()
  }
  if (!answers.some(answered)) {
    answers = laterAnswers(answers, await ask(answers.map((a) => a.url)))
    await askWriteRelays()
  }
  return { answers, writeRelays: writeRelaysIn(answers, me) }
}

/**
 * ACTIVATE: follow the agent whose npub was pasted. Reads the newest kind 3 best effort, then signs and publishes
 * the list with the agent added. The pubkey on success, or the words for why not.
 */
export async function activateAgent(input: string): Promise<{ ok: true; pubkey: string } | { ok: false; error: string }> {
  const me = deps.self()
  const first = checkAgentKey(input, me)
  if ('error' in first) return { ok: false, error: first.error }
  if (running) return { ok: false, error: ACTIVATE_WORDS.busy }
  running = true
  try {
    let fetched: Awaited<ReturnType<typeof fetchAll>>
    try { fetched = await fetchAll(me) } catch { return { ok: false, error: ACTIVATE_WORDS.noAnswer } }
    // Not one relay answered: nothing is known, and a list made now could wipe every follow.
    if (!fetched.answers.some(answered)) return { ok: false, error: ACTIVATE_WORDS.noAnswer }
    // Every event heard, and the list this device last published, so the newest list is the one edited.
    const kept = lastPublished.get(me)
    const prev = newestContacts([...fetched.answers.flatMap((a) => a.events), ...(kept ? [kept] : [])], me)
    // No list anywhere asked, though this session read that you follow people: one made from nothing would wipe them.
    if (!prev && (deps.held(me)?.length ?? 0) > 0) return { ok: false, error: ACTIVATE_WORDS.notLoaded }
    // Where it goes, fixed now, before the signer: ONOSENDAI's relay always, and the write relays, or the general
    // relays when there are none.
    const to = once([CYBERSPACE_RELAY, ...(fetched.writeRelays.length > 0 ? fetched.writeRelays : FALLBACK_RELAYS)])
    if (deps.self() !== me) return { ok: false, error: ACTIVATE_WORDS.switched }
    const checked = checkAgentKey(input, me, prev ? parseContacts(prev).map((c) => c.pubkey) : [])
    if ('error' in checked) return { ok: false, error: checked.error }
    const signed = await deps.sign(followTemplate(prev, checked.pubkey, deps.now()))
    if (signed.pubkey !== me || deps.self() !== me) return { ok: false, error: ACTIVATE_WORDS.switched }
    // One OK is done; the relays that did not take it are left as they are, with nothing said.
    const result = await deps.publish(signed, to)
    if (!result.ok) { console.warn('[activate] not published:', result.reason); return { ok: false, error: ACTIVATE_WORDS.unsaved } }
    lastPublished.set(me, signed)
    return { ok: true, pubkey: checked.pubkey }
  } catch (err) {
    // A signer's own words (declined, timed out) say what happened; anything else is said plainly.
    console.warn('[activate] failed:', err)
    return { ok: false, error: err instanceof Error && err.message.length <= 80 ? err.message : 'That did not work. Nothing changed. Try again.' }
  } finally {
    running = false
  }
}
