/**
 * savedMelodiesLive.ts: store/savedMelodies.ts wired to the app: the relays, the signer, the tutorial, other tabs and
 * the page going hidden. Started once from App, as the starred chunks' list is (store/starredChunksLive.ts).
 */

import { CYBERSPACE_RELAY, publishMany, queryChecked, relaySet } from '../lib/relay'
import { useCyberspace } from './useCyberspace'
import { tutorialRunFor } from './useTutorial'
import { heardElsewhere, identityChanged, nudgeSavedMelodies, schedule, setSavedMelodiesDeps, type SavedMelodiesDeps } from './savedMelodies'

const sameRelay = (a: string, b: string): boolean => a.trim().toLowerCase().replace(/\/+$/, '') === b.trim().toLowerCase().replace(/\/+$/, '')
/** A person may be reading the signer's prompt. */
const SIGN_PATIENCE_MS = 120_000

let started = false

export function startSavedMelodies(): void {
  if (started) return
  started = true
  const deps: Partial<SavedMelodiesDeps> = {
    self: () => useCyberspace.getState().identity.pubkey,
    live: () => useCyberspace.getState().live,
    tutorial: (me) => tutorialRunFor(me),
    crypto: () => {
      const c = useCyberspace.getState().selfCrypto()
      return { nip44Encrypt: c.nip44Encrypt, nip44Decrypt: c.nip44Decrypt }
    },
    fetch: async (filter) => { const r = await queryChecked(filter); return { events: r.events, trouble: !!r.trouble } },
    sign: (template) => useCyberspace.getState().signEvent(template, SIGN_PATIENCE_MS),
    // Saved means the canonical relay took it, as for the starred chunks.
    publish: async (event) => {
      const res = await publishMany(relaySet(), event)
      if (res.ok && res.accepted && !res.accepted.some((u) => sameRelay(u, CYBERSPACE_RELAY))) return { ok: false, reason: `${CYBERSPACE_RELAY.replace('wss://', '')} did not take it` }
      return res
    },
  }
  setSavedMelodiesDeps(deps)
  useCyberspace.subscribe((s, prev) => {
    if (s.identity.pubkey !== prev.identity.pubkey) identityChanged()
    // LIVE again: what LOCAL held back.
    else if (s.live && !prev.live) schedule()
  })
  // Another tab saved or deleted (kvStore raises `storage` for a record another tab wrote): this tab's list follows.
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e: StorageEvent) => heardElsewhere(e.key))
    window.addEventListener('pagehide', () => nudgeSavedMelodies('hide'))
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') nudgeSavedMelodies('hide') })
  // Anything left from the last visit.
  schedule()
}
