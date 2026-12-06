/**
 * terrainShareLive.ts - what store/terrainShare.ts talks to in the app: the
 * canonical relay alone (wss://relay.onosendai.tech, never another) for
 * layers and for the movement actions that name and retire builder keys, the
 * blocks worker for the ground, the mute list, the follow list and presence.
 * Kept apart so tests hand terrainShare a mock relay and never load any of
 * this.
 */

import { setDefaultShareDeps, NEAR_GIBSONS, type ShareDeps } from './terrainShare'
import { useCyberspace } from './useCyberspace'
import { useMutes } from './useMutes'
import { usePresence } from './usePresence'
import { CYBERSPACE_RELAY, publishOnceTo, queryAnyChecked } from '../lib/relay'
import { followsOf } from '../lib/contacts'
import { verifyOnce } from '../lib/verifiedSigs'
import { keepAuthentic } from '../lib/sigCheck'
import { LayerCache } from '../lib/terrain/layerCache'
import { generateChunk } from '../lib/terrain/blocksClient'
import { IN_GAME_KEY_CHECKS, KeyChecks, type KeyHints } from '../lib/terrain/builderStatus'
import { askThinned } from '../lib/terrain/namingPageClient'
import type { KeyStatus } from '../lib/terrain/layerReader'
import type { NostrEvent } from '../lib/events'

/**
 * Whether some of an author's builder keys are valid (DECK-0009 §4.4), asked
 * of the canonical relay (lib/terrain/builderStatus.ts). The pages from the
 * newest first, then near each key's first use for a key they could not
 * reach (an author with a long history: the owner's naming lay 19,446 moves
 * back on 2026-12-02, and none of his builds showed in the game). Each
 * author's pages are kept for the visit and brought up to date every 10
 * minutes, from what is new: a naming, or a retirement written without its
 * R tag (against §4.3), made since is found then. Retirements with their R
 * tag are read on every check and void a key at once.
 */
const keyChecks = new KeyChecks({ ...IN_GAME_KEY_CHECKS, verify: verifyOnce })
function keyStatus(author: string, keys: string[], hints?: KeyHints, skipped?: Set<string>): Promise<Map<string, KeyStatus>> {
  // Not checked as they land: the lookup checks the signatures of the few actions that name or retire a key (AskRelay).
  // The author's actions are read in a worker, which hands back only those whole (lib/terrain/namingPageClient.ts).
  return keyChecks.status(askThinned([CYBERSPACE_RELAY], author), author, keys, hints, skipped)
}

/** The canonical relay's answer; it throws when the relay could not be heard, so nothing is taken as "none" on a failure. */
async function query(filter: Parameters<typeof queryAnyChecked>[1]): Promise<NostrEvent[]> {
  const r = await queryAnyChecked([CYBERSPACE_RELAY], filter)
  if (r.trouble) throw new Error(`canonical relay: ${r.trouble}`)
  return r.events
}

/**
 * Others' layers kept on this device, per identity (lib/terrain/layerCache.ts): a chunk you come back to draws at
 * once, and the relay is asked only for what changed since. One for the page; it opens its database on first use.
 */
const layerCache = new LayerCache()

function othersNear(): boolean {
  const cs = useCyberspace.getState()
  const me = cs.identity.pubkey
  const at = cs.walking ? cs.cursor : cs.position
  const now = Math.floor(Date.now() / 1000)
  const far = BigInt(NEAR_GIBSONS)
  const abs = (v: bigint): bigint => (v < 0n ? -v : v)
  return usePresence.getState().others().some((p) => p.pubkey !== me && p.plane === cs.plane && now - p.lastActive < 600
    && abs(p.position.x - at.x) <= far && abs(p.position.y - at.y) <= far && abs(p.position.z - at.z) <= far)
}

export function liveShareDeps(): ShareDeps {
  return {
    live: () => useCyberspace.getState().live,
    me: () => useCyberspace.getState().identity.pubkey,
    publish: async (ev) => {
      const r = await publishOnceTo(CYBERSPACE_RELAY, ev)
      return r.ok ? { ok: true } : { ok: false, reason: r.reason }
    },
    query,
    keyStatus,
    ground: (base, revision) => generateChunk(base, revision).then((g) => g.blocks),
    muted: () => useMutes.getState().muted.pubkeys,
    follows: (me) => followsOf(me),
    othersNear,
    verify: (ev) => verifyOnce(ev),
    now: () => Date.now(),
    cache: layerCache,
    // A revisit's kept layers checked again off the page (a worker from 32 on), and remembered, so the reader's own checks are free.
    verifyMany: keepAuthentic,
  }
}

setDefaultShareDeps(liveShareDeps)
