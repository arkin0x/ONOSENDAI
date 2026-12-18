/**
 * contacts.ts — a pubkey's follows, from wherever kind 3 lives.
 *
 * The cyberspace relay holds movement; contact lists live on the general
 * relays, so those are asked too and the newest list wins. Pure parsing is
 * separate from the fetch so it can be tested without a socket.
 */

import { queryAny, relaySet } from './relay'
import { DEFAULT_RELAY, isReadFallbackRelay } from '../store/useRelays'
import { normalizeURL } from 'nostr-tools/utils'
import type { NostrEvent } from './events'

/** Where kind 3 is most likely to be found. */
export const GENERAL_RELAYS = ['wss://relay.primal.net', 'wss://relay.damus.io', 'wss://nos.lol']

export interface Contact {
  pubkey: string
  /** The petname from the p tag, when the list carries one. */
  name: string | null
}

/** NIP-02: `["p", <pubkey>, <relay>, <petname>]`, deduplicated, order kept. */
export function parseContacts(ev: NostrEvent): Contact[] {
  const seen = new Set<string>()
  const out: Contact[] = []
  for (const t of ev.tags) {
    if (t[0] !== 'p' || !/^[0-9a-f]{64}$/.test(t[1] ?? '') || seen.has(t[1])) continue
    seen.add(t[1])
    out.push({ pubkey: t[1], name: t[3]?.trim() ? t[3].trim() : null })
  }
  return out
}

/**
 * Whether a relay's "no follow list" is worth believing: not ONOSENDAI's relay or a speakeasy on its host, not the
 * old cyberspace relay, and not one of the cyberspace relays configured here (`configured`, relay.ts relaySet). Those
 * hold only the kind 3s this app published, so their "none" says nothing of a list made in another client. The one
 * rule for heldFollows (readContacts) and ACTIVATE's new list (store/followAgent.ts), review of #1338.
 */
export function knowsFollowLists(url: string, configured: readonly string[]): boolean {
  let key: string
  try { key = normalizeURL(url.trim()) } catch { return false }
  try { if (new URL(key).host === new URL(normalizeURL(DEFAULT_RELAY)).host) return false } catch { return false }
  if (isReadFallbackRelay(key)) return false
  return !configured.some((c) => { try { return normalizeURL(c.trim()) === key } catch { return false } })
}

/** The newest kind 3 for a pubkey across the general relays and ours. */
export async function fetchContacts(pubkey: string): Promise<Contact[]> {
  return (await readContacts(pubkey)).contacts
}

/**
 * fetchContacts, saying whether the answer is known: a list came back, or a relay that knows follow lists
 * (knowsFollowLists) answered with none. The cyberspace relays hold only the kind 3s this app published, and a read
 * nobody answered brings back nothing too: neither is "follows nobody".
 */
async function readContacts(pubkey: string): Promise<{ contacts: Contact[]; known: boolean }> {
  let elsewhere = false
  const configured = relaySet()
  // The general relays and every configured one: the cyberspace relay and any you added.
  const events = await queryAny([...new Set([...GENERAL_RELAYS, ...configured])], { kinds: [3], authors: [pubkey] }, undefined, {
    onAnswers: (answers) => { elsewhere = answers.some((a) => a.outcome === 'answered' && knowsFollowLists(a.url, configured)) },
  })
  const newest = events.sort((a, b) => b.created_at - a.created_at)[0]
  return { contacts: newest ? parseContacts(newest) : [], known: !!newest || elsewhere }
}

/** Each pubkey's follows, read once per session (WALK's walls, store/walkWalls.ts). */
const followsRead = new Map<string, Promise<string[]>>()
/** The follows each read above brought, once it landed: what heldFollows says without waiting. */
const followsLanded = new Map<string, string[]>()

/**
 * The pubkeys `pubkey` follows as this session last read them (followsOf), or undefined when no read has landed with
 * a known answer (readContacts `known`): an empty read nobody but ONOSENDAI's relay answered is left unknown.
 * Only the pubkeys: never a list to rebuild a kind 3 from, which carries petnames, other tags and content. ACTIVATE
 * (store/followAgent.ts) reads it only to know that a follow list exists somewhere when no relay it asked had one.
 */
export function heldFollows(pubkey: string): readonly string[] | undefined {
  return followsLanded.get(pubkey)
}

/**
 * The pubkeys `pubkey` follows, from its newest kind 3, read once per session;
 * a read that failed is not kept, so the next asks again.
 */
export function followsOf(pubkey: string): Promise<string[]> {
  let got = followsRead.get(pubkey)
  if (!got) {
    const reading: Promise<string[]> = readContacts(pubkey).then(({ contacts, known }) => {
      const follows = contacts.map((c) => c.pubkey)
      if (known && followsRead.get(pubkey) === reading) followsLanded.set(pubkey, follows)
      return follows
    })
    got = reading
    followsRead.set(pubkey, got)
    void got.catch(() => { if (followsRead.get(pubkey) === got) followsRead.delete(pubkey) })
  }
  return got
}
