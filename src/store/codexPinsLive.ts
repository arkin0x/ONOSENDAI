/**
 * codexPinsLive.ts - the live side of store/codexPins.ts: your kind 0 read from the relays profiles live on (as the
 * profile editor reads it, hud/ProfileModal.tsx), signed by your signer, and sent to the main relay alone. Lent the
 * first time the CODEX is drawn, so nothing of it runs for a player who never opens it.
 */

import { GENERAL_RELAYS } from '../lib/contacts'
import { newest } from '../lib/profileEdit'
import { CYBERSPACE_RELAY, publishMany, queryAnyChecked, relaySet } from '../lib/relay'
import { setPinDeps } from './codexPins'
import { useCyberspace } from './useCyberspace'

/** How long the read of your kind 0 waits on the relays. */
const READ_WAIT_MS = 8000
/** How long the signer has. */
const SIGN_PATIENCE_MS = 120_000

const sameRelay = (a: string, b: string): boolean => a.trim().toLowerCase().replace(/\/+$/, '') === b.trim().toLowerCase().replace(/\/+$/, '')

let started = false

export function startCodexPins(): void {
  if (started) return
  started = true
  setPinDeps({
    self: () => useCyberspace.getState().identity.pubkey,
    live: () => useCyberspace.getState().live,
    readProfile: async (me) => {
      const r = await queryAnyChecked([...new Set([...GENERAL_RELAYS, ...relaySet()])], { kinds: [0], authors: [me] }, READ_WAIT_MS)
      return { event: newest(r.events, me, 0), trouble: r.trouble !== null }
    },
    sign: (template) => useCyberspace.getState().signEvent(template, SIGN_PATIENCE_MS),
    // The main relay alone; saved means it took it.
    publish: async (event) => {
      const res = await publishMany([CYBERSPACE_RELAY], event)
      if (res.ok && res.accepted && !res.accepted.some((u) => sameRelay(u, CYBERSPACE_RELAY))) return { ok: false, reason: `${CYBERSPACE_RELAY.replace('wss://', '')} did not take it` }
      return res
    },
    now: () => Date.now(),
  })
}
