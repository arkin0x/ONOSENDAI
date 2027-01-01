/**
 * client.ts: the name ONOSENDAI signs its events with.
 *
 * NIP-89 lets an event say which app published it with a `client` tag:
 * `["client", "<name>"]`, optionally followed by the address of the app's
 * kind 31990 handler event and a relay hint. ONOSENDAI has no app pubkey and
 * so no handler event yet, which leaves the name alone; that is a valid tag,
 * and every client that shows attribution reads it.
 *
 * Every event the app signs carries it (arkinox, 2026-10-04: "I want all
 * events published by it to carry the proper client tag"), added by the
 * signers themselves so no publishing path can forget it. Two exceptions:
 *
 * - A template that already names a client is left as it is. A seed is
 *   mined over its own tags (DECK-0008: NIP-13 work on the event id), so it
 *   carries the tag from the template and the work is done over it; adding
 *   it again at signing would change the id and void the work.
 * - Auth events are not attributed. They are proofs handed to one server
 *   (a relay's NIP-42 challenge, a Blossom upload, a HOSAKA request) and are
 *   never published, so there is no reader to tell.
 * - A NIP-17 seal (kind 13) and gift wrap (kind 1059) are not attributed
 *   either (arkinox, 2026-10-10, operator and agent DMs). NIP-17 requires the
 *   seal's tags to be empty, and the wrap exists to reveal nothing about who
 *   sent it or with what: a client tag on it would name the app outside the
 *   encryption. The rumor inside is never signed, so it is never attributed.
 * - A sealed entry (kind 33335, spec §7.6) is not attributed: the spec asks a
 *   writer not to add a `client` tag, so that one writer's sealed entries do
 *   not differ from another's in anything but their ciphertext, and forbids
 *   any other tag. Its emptied form, written to retract one, is the same kind.
 *   Nor is the NIP-09 deletion that retracts one (kind 5 with `k` 33335): it
 *   names the sealed entry's address, and a `client` tag on it would tie that
 *   address to the app all the same (review of #645).
 * - A block layer (kind 33339, DECK-0009 §5.1) is not attributed: the DECK
 *   forbids a `client` tag on it, as on a sealed entry, and like one it says
 *   nothing public beyond the tags the DECK requires.
 * - An Aurora entry (kind 3344, DECK-0010 §8.8.4) is not attributed: its
 *   writer writes the DECK's tags and no others.
 */

import type { EventTemplate } from './events'

export const CLIENT_NAME = 'ONOSENDAI'

/** NIP-89 client attribution, by name only until the app has a handler event. */
export const CLIENT_TAG: [string, string] = ['client', CLIENT_NAME]

/**
 * Auth events (NIP-42 relay auth, Blossom upload auth, NIP-98 HTTP auth), the NIP-17 seal and gift wrap, a sealed entry
 * (33335), a block layer (33339), a blueprint record (33343) and card (3343): a record carries only its listed tags
 * and a reader drops one with any other (DECK-0010 §5.1, §5.4), and a card is checked the same way; an Aurora entry (3344)
 * a gravity well entry (3345, whose tags are exactly the spec's: §8.12.4) and a Region Marker entry (3346, the same: §8.19.4).
 */
const UNATTRIBUTED_KINDS = new Set([22242, 24242, 27235, 13, 1059, 33335, 33339, 33343, 3343, 3344, 3345, 3346])

/** Whether a template is the deletion of a sealed entry (kind 5 whose `k` is 33335, lib/sealed.ts sealedDeletionTemplate). */
function deletesSealed(template: EventTemplate): boolean {
  return template.kind === 5 && template.tags.some((t) => t[0] === 'k' && t[1] === '33335')
}

/** The template with ONOSENDAI's client tag, unless it is an auth event, a seal or a wrap, a sealed entry or its deletion, or already names a client. */
export function attributed<T extends EventTemplate>(template: T): T {
  if (UNATTRIBUTED_KINDS.has(template.kind) || deletesSealed(template)) return template
  if (template.tags.some((t) => t[0] === 'client')) return template
  return { ...template, tags: [...template.tags, [...CLIENT_TAG]] }
}
