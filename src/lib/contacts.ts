/**
 * contacts.ts — a pubkey's follows, from wherever kind 3 lives.
 *
 * The cyberspace relay holds movement; contact lists live on the general
 * relays, so those are asked too and the newest list wins. Pure parsing is
 * separate from the fetch so it can be tested without a socket.
 */

import { queryAny, relaySet } from './relay'
import { DEFAULT_RELAY } from '../store/useRelays'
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

/** The newest kind 3 for a pubkey across the general relays and ours. */
export async function fetchContacts(pubkey: string): Promise<Contact[]> {
  return (await readContacts(pubkey)).contacts
}

/**
 * fetchContacts, saying whether the answer is known: a list came back, or a relay other than ONOSENDAI's answered
 * with none. ONOSENDAI's relay holds only the kind 3s this app published, and a read nobody answered brings back
 * nothing too: neither is "follows nobody".
 */
async function readContacts(pubkey: string): Promise<{ contacts: Contact[]; known: boolean }> {
  let elsewhere = false
  const canonical = normalizeURL(DEFAULT_RELAY)
  // The general relays and every configured one: the cyberspace relay and any you added.
  const events = await queryAny([...new Set([...GENERAL_RELAYS, ...relaySet()])], { kinds: [3], authors: [pubkey] }, undefined, {
    onAnswers: (answers) => { elsewhere = answers.some((a) => a.outcome === 'answered' && a.url !== canonical) },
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
