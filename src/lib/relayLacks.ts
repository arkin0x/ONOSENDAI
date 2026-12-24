/**
 * relayLacks.ts - do the relays have any of these moves? Every one of them asked, and every one heard to the end.
 *
 * For the one question whose wrong answer throws away something paid for (lib/paidHead.ts). A look before a move
 * (lib/chains.ts confirmChainEvents) goes on when the canonical relay has answered; here a relay that is silent, times
 * out, closes early or refuses may be the one that has the move, so without it there is no answer.
 */

import { normalizeURL } from 'nostr-tools/utils'
import { chainHolders } from './chainHolders'
import { HEAD_CONFIRM_MS } from './chains'
import type { NostrEvent } from './events'
import { CYBERSPACE_RELAY, queryEachSettled, readRelaySet } from './relay'
import { mergeAnswers } from './relayOutcome'
import { READ_FALLBACK_RELAY } from '../store/useRelays'

/** Those of `ids` any relay has, or null when not every relay answered to the end. */
export async function movesOnRelays(pubkey: string, ids: readonly string[]): Promise<NostrEvent[] | null> {
  const canonical = normalizeURL(CYBERSPACE_RELAY)
  // The former canonical relay too: every move is copied there (lib/relay.ts mirrorToOldRelay), and it is read.
  const relays = [...new Set([canonical, ...[...readRelaySet(), READ_FALLBACK_RELAY].map((r) => normalizeURL(r)), ...chainHolders(pubkey)])]
  const answers = await queryEachSettled(relays, { ids: [...ids], authors: [pubkey] }, HEAD_CONFIRM_MS, canonical, relays)
  const got = mergeAnswers(answers).filter((e) => ids.includes(e.id) && e.pubkey === pubkey)
  // One that has it settles it, whoever else is silent.
  if (got.length > 0) return got
  const heard = new Map(answers.map((a) => [normalizeURL(a.url), a.outcome === 'answered']))
  return relays.every((url) => heard.get(url) === true) ? [] : null
}
