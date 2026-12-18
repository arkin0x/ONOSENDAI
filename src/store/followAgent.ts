/**
 * followAgent.ts: ACTIVATE in the AGENTS panel (arkinox, 2026-11-11, D5).
 *
 * The agent replies to its operator with its npub; the operator pastes it
 * into the AGENTS panel and taps ACTIVATE. That adds the agent to the
 * operator's own kind 3 follow list, which is what MY AGENTS keeps to
 * (lib/agentInvite.ts followedAgents). The agent never reads the list.
 *
 * The list is edited, never rebuilt: every tag and the content of the newest
 * kind 3 stay as they are, and one `p` tag is added at the end. A kind 3 is
 * replaceable, so one built from less than the whole list would wipe the
 * person's follows everywhere. So the edit is refused, and nothing is signed,
 * unless EVERY relay asked answered: the general relays, the canonical and
 * configured ones, and the person's own write relays (NIP-65). Only then is
 * the newest list known, and only then is "none" an answer and not silence,
 * so a new list is made only on that. A failed, timed-out or refused read
 * is never "none", and never a list to edit: a newer one may be on the relay
 * that did not answer, and an edit of an older one would wipe every follow
 * added since, everywhere, for good. (Stricter than the mute list's majority rule,
 * lib/muteList.ts fetchRefusal: review of #674 round 2 showed one answering
 * write relay, or the general relays alone, could say "none" for a list
 * held elsewhere.) The list this device last published is laid beside what
 * the relays return, so a relay still catching up never hides it.
 * One ACTIVATE runs at a time. Nothing here runs untapped.
 *
 * Strict is not impatient (a real player, 2026-12-18: one ACTIVATE after
 * another refused on a phone, "Not every relay answered"). Each relay has
 * FETCH_MS, a hung one is dialled anyway (a relay that timed out twice is
 * otherwise left alone for five minutes, so every retry failed at once), and
 * the relays that did not answer are asked once more, on their own, before
 * ACTIVATE gives up. Giving up names them. No relay is ever let off: no
 * quorum, since the one that missed may be the only one holding the list.
 */

import type { EventTemplate, NostrEvent } from '../lib/events'
import type { RelayAnswer } from '../lib/relayOutcome'
import { parsePubkey } from '../lib/chains'
import { GENERAL_RELAYS, parseContacts } from '../lib/contacts'
import { RELAY_LIST_KIND } from '../lib/inbox'
import { writeRelaysOf } from '../lib/muteList'
import { normalizeURL } from 'nostr-tools/utils'
import { publishMany, queryEachAt, relaySet, type PublishResult } from '../lib/relay'
import { useCyberspace } from './useCyberspace'

export const CONTACTS_KIND = 3
/** How long the fetch waits on each relay: a phone's cold sockets, and the canonical relay busy just after a spawn. */
export const FETCH_MS = 12_000
/** A person is reading the signer's prompt. */
const SIGN_PATIENCE_MS = 120_000

/** What ACTIVATE says when it does not go. Short and plain. */
export const ACTIVATE_WORDS = {
  empty: "Paste your agent's npub first.",
  invalid: 'That is not an npub.',
  self: "That is your own npub. Paste your agent's.",
  already: 'You already follow that agent.',
  unread: 'Not every relay answered, so your follow list was left as it is. Try again.',
  /** One or more relays by name: `${names} did not answer, ...` (unreadWords). */
  silent: 'did not answer, so your follow list was left as it is. Try again.',
  /** Relays that would answer only once signed in: `${names} ...` (unreadWords). */
  signIn: 'would not answer until your signer lets this app sign in there, so your follow list was left as it is. Try again.',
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
  /** Each relay's answer to "this person's kind 3 and 10002": the base relays (baseRelays), or only `relays`. */
  fetch: (pubkey: string, relays?: string[]) => Promise<RelayAnswer[]>
  /** Publish to exactly `to`: the relays read from, fixed before the signer was asked (activateAgent). */
  publish: (event: NostrEvent, to: string[]) => Promise<PublishResult>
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
function baseRelays(): string[] {
  const out: string[] = []
  for (const r of [...GENERAL_RELAYS, ...relaySet()]) if (!out.some((x) => norm(x) === norm(r))) out.push(r)
  return out
}

const liveDeps: FollowDeps = {
  // evenHung: a relay this visit counted as hung is dialled anyway. Left out, it is "unreachable" without a dial,
  // and ACTIVATE refuses at once, every time, for the five minutes it stays hung.
  // perRelay: a relay that challenges and answers a reader it does not know with an empty EOSE is signed in to and
  // asked again, so its "nothing" is never taken for "none".
  fetch: (pubkey, relays) => queryEachAt(relays ?? baseRelays(), { kinds: [CONTACTS_KIND, RELAY_LIST_KIND], authors: [pubkey] }, FETCH_MS, { evenHung: true, perRelay: true }),
  publish: (event, to) => publishMany(to, event),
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

/** Whether every relay asked answered: only then is the newest list known, or "none" an answer. */
export function everyRelayAnswered(answers: readonly RelayAnswer[]): boolean {
  return answers.length > 0 && answers.every((a) => a.outcome === 'answered')
}

/** A relay's name as a person reads it: its host. */
function relayName(url: string): string {
  try { return new URL(url).host } catch { return url }
}

/** "a", "a and b", "a, b and c". */
function listed(names: string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** Why ACTIVATE stopped, naming the relays that did not answer: those that want a sign-in said apart. */
export function unreadWords(answers: readonly RelayAnswer[]): string {
  const missed = answers.filter((a) => a.outcome !== 'answered')
  if (missed.length === 0) return ACTIVATE_WORDS.unread
  const wantsSignIn = (a: RelayAnswer): boolean => a.outcome === 'refused' && /^auth-required:/i.test(a.reason)
  const gated = missed.filter(wantsSignIn).map((a) => relayName(a.url))
  const silent = missed.filter((a) => !wantsSignIn(a)).map((a) => relayName(a.url))
  if (gated.length === 0) return `${listed(silent)} ${ACTIVATE_WORDS.silent}`
  if (silent.length === 0) return `${listed(gated)} ${ACTIVATE_WORDS.signIn}`
  // Both kinds: each said for what it is, the follow list's fate once.
  return `${listed(silent)} did not answer, and ${listed(gated)} ${ACTIVATE_WORDS.signIn}`
}

/** `answers` with each relay's answer replaced by its answer in `again`, where it has one. */
function laterAnswers(answers: readonly RelayAnswer[], again: readonly RelayAnswer[]): RelayAnswer[] {
  return answers.map((a) => again.find((b) => norm(b.url) === norm(a.url)) ?? a)
}

/** The write relays the newest kind 10002 by `me` among the answers names. */
function writeRelaysIn(answers: readonly RelayAnswer[], me: string): string[] {
  const lists = answers.flatMap((a) => a.events).filter((e) => e.kind === RELAY_LIST_KIND && e.pubkey === me)
  return writeRelaysOf(lists.sort((a, b) => b.created_at - a.created_at)[0])
}

/** Rounds of "a write relay names a newer 10002 naming more write relays": past it, the ones left unasked refuse. */
const WRITE_ROUNDS = 3
/** The whole fetch, every asking together: past it, the relays still unanswered are named, and nothing is written. */
export const FETCH_TOTAL_MS = 45_000
/** The reason a relay carries when the fetch ran out of its whole time before it answered. */
const OUT_OF_TIME = 'out of time'

/**
 * Every relay's answer: the base relays, then the person's write relays (NIP-65) the base did not cover, then the
 * relays that did not answer asked once more, on their own. A write relay may hold a newer 10002 naming more write
 * relays: those are asked too, round after round (at most WRITE_ROUNDS), after the first asking and after the
 * second. Nothing is let off: the caller still needs every one answered (followsKnown).
 */
async function fetchAll(me: string): Promise<{ answers: RelayAnswer[]; writeRelays: string[]; base: string[] }> {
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
  let answers = await deps.fetch(me)
  // The relays the list goes to besides its write relays: these, as asked, never asked for again after the signer.
  const base = answers.map((a) => a.url)
  const askWriteRelays = async (): Promise<void> => {
    for (let round = 0; round < WRITE_ROUNDS; round++) {
      const extra = writeRelaysIn(answers, me).filter((w) => !answers.some((a) => norm(a.url) === norm(w)))
      if (extra.length === 0) return
      answers = [...answers, ...await ask(extra)]
    }
  }
  await askWriteRelays()
  const missed = answers.filter((a) => a.outcome !== 'answered').map((a) => a.url)
  if (missed.length > 0) {
    answers = laterAnswers(answers, await ask(missed))
    await askWriteRelays()
  }
  return { answers, writeRelays: writeRelaysIn(answers, me), base }
}

/**
 * Whether the newest list is known: every relay asked answered, and every write relay the list is about to go to was
 * one of them. A write relay never read from (a newer 10002 named it past WRITE_ROUNDS) may hold a newer list, and
 * publishing an older one there would wipe what it adds (review of #1330). The answers to say why, when not: the
 * unread write relays as unreachable.
 */
function followsKnown(answers: readonly RelayAnswer[], writeRelays: readonly string[]): { ok: true } | { ok: false; answers: RelayAnswer[] } {
  const unread: RelayAnswer[] = writeRelays
    .filter((w) => !answers.some((a) => norm(a.url) === norm(w)))
    .map((url) => ({ url, outcome: 'unreachable', reason: 'never asked', events: [] }))
  const all = [...answers, ...unread]
  return everyRelayAnswered(all) ? { ok: true } : { ok: false, answers: all }
}

/**
 * ACTIVATE: follow the agent whose npub was pasted. Fetches the newest kind
 * 3 again, refuses on too few answers, then signs and publishes the list
 * with the agent added. The pubkey on success, or the words for why not.
 */
export async function activateAgent(input: string): Promise<{ ok: true; pubkey: string } | { ok: false; error: string }> {
  const me = deps.self()
  const first = checkAgentKey(input, me)
  if ('error' in first) return { ok: false, error: first.error }
  if (running) return { ok: false, error: ACTIVATE_WORDS.busy }
  running = true
  try {
    let fetched: Awaited<ReturnType<typeof fetchAll>>
    try { fetched = await fetchAll(me) } catch { return { ok: false, error: ACTIVATE_WORDS.unread } }
    // Every relay asked, or nothing: a silent one may hold a newer list, and an edit of an older one, or a new list
    // made on the others' "none", would wipe follows for good (review of #674).
    // And never a write relay that was not read from: the list goes there too.
    const known = followsKnown(fetched.answers, fetched.writeRelays)
    if (!known.ok) return { ok: false, error: unreadWords(known.answers) }
    // Where it goes, fixed now, before the signer: the relays read from, and nothing the settings add meanwhile.
    const to: string[] = []
    for (const r of [...fetched.base, ...fetched.writeRelays]) if (!to.some((x) => norm(x) === norm(r))) to.push(r)
    // Every event heard, and the list this device last published, so the newest list is the one edited.
    const kept = lastPublished.get(me)
    const prev = newestContacts([...fetched.answers.flatMap((a) => a.events), ...(kept ? [kept] : [])], me)
    if (deps.self() !== me) return { ok: false, error: ACTIVATE_WORDS.switched }
    const checked = checkAgentKey(input, me, prev ? parseContacts(prev).map((c) => c.pubkey) : [])
    if ('error' in checked) return { ok: false, error: checked.error }
    const signed = await deps.sign(followTemplate(prev, checked.pubkey, deps.now()))
    if (signed.pubkey !== me || deps.self() !== me) return { ok: false, error: ACTIVATE_WORDS.switched }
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
