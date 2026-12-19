/**
 * codexPinsLive.ts - the live side of store/codexPins.ts: your kind 0 read from the relays profiles live on (as the
 * profile editor reads it, hud/ProfileModal.tsx), each relay's answer kept so a read that heard none of the general
 * relays is told apart; checked against the copy this device holds (store/useProfiles.ts); signed by your signer; sent to
 * the main relay alone, and kept in that cache once it took it. Lent the first time the CODEX is drawn, so nothing
 * of it runs for a player who never opens it.
 */

import { normalizeURL } from 'nostr-tools/utils'
import { GENERAL_RELAYS } from '../lib/contacts'
import { newest } from '../lib/profileEdit'
import { CYBERSPACE_RELAY, publishMany, queryEachAt, relaySet, troubleOf } from '../lib/relay'
import { mergeAnswers } from '../lib/relayOutcome'
import { setPinDeps, type PinDeps } from './codexPins'
import { useCyberspace } from './useCyberspace'
import { useProfiles } from './useProfiles'

/** How long the read of your kind 0 waits on the relays. */
const READ_WAIT_MS = 8000
/** How long the signer has. */
const SIGN_PATIENCE_MS = 120_000

const sameRelay = (a: string, b: string): boolean => a.trim().toLowerCase().replace(/\/+$/, '') === b.trim().toLowerCase().replace(/\/+$/, '')

let started = false

/** The live deps (exported for tests: where a pin is read from and sent to). */
export const LIVE_PIN_DEPS: PinDeps = {
  self: () => useCyberspace.getState().identity.pubkey,
  live: () => useCyberspace.getState().live,
  readProfile: async (me) => {
    const relays = [...new Set([...GENERAL_RELAYS, ...relaySet()].map((u) => normalizeURL(u)))]
    const answers = await queryEachAt(relays, { kinds: [0], authors: [me] }, READ_WAIT_MS)
    // Heard: one of the general relays answered (not a speakeasy or a relay you added, which may be the main
    // relay's own server and hold no other copy).
    const general = new Set(GENERAL_RELAYS.map((u) => normalizeURL(u)))
    return {
      event: newest(mergeAnswers(answers), me, 0),
      trouble: troubleOf(answers) !== null,
      heard: answers.some((a) => a.outcome === 'answered' && general.has(normalizeURL(a.url))),
    }
  },
  cached: (me) => {
    const p = useProfiles.getState().profiles[me]
    return p ? { at: p.at, id: p.id } : null
  },
  remember: (event) => useProfiles.getState().remember(event),
  sign: (template) => useCyberspace.getState().signEvent(template, SIGN_PATIENCE_MS),
  // The main relay alone; saved means it took it.
  publish: async (event) => {
    const res = await publishMany([CYBERSPACE_RELAY], event)
    if (res.ok && res.accepted && !res.accepted.some((u) => sameRelay(u, CYBERSPACE_RELAY))) return { ok: false, reason: `${CYBERSPACE_RELAY.replace('wss://', '')} did not take it` }
    return res
  },
  now: () => Date.now(),
}

export function startCodexPins(): void {
  if (started) return
  started = true
  setPinDeps(LIVE_PIN_DEPS)
}
